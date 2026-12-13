import fs from 'node:fs';
import path from 'node:path';

import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

import { z } from 'zod';

import { loadAuthConfig, resolveUserId, type AuthConfig } from './auth';
import { buildInsights } from './bills';
import { decodeEncryptionKey } from './crypto';
import {
  assertNoSecrets,
  draftSchema,
  ISSUER_IDS,
  jsonHasNonIntegerNumber,
  pdfFixtureSchema,
  sampleRequestSchema,
  patchSchema,
  zodDetails,
  type IssuerId,
} from './domain';
import { HttpError } from './errors';
import { defaultFixtureDir } from './fixture';
import { GoogleGmailClient } from './gmail/googleClient';
import { loadIssuerCatalog } from './gmail/issuers';
import { mergeHome } from './gmail/merge';
import { PdfJsTextExtractor } from './gmail/pdfText';
import { MemoryGmailRepository, type GmailRepository } from './gmail/repository';
import { PostgresGmailRepository } from './gmail/postgresRepository';
import { GmailSyncService } from './gmail/sync';
import { extractStatementPdf } from './pdf';
import { createStore, type Clock, type MemoryStore } from './store';

declare module 'fastify' {
  interface FastifyInstance {
    registeredRoutes: Array<{ method: string; url: string }>;
    gmailSync: GmailSyncService | null;
  }
  interface FastifyRequest {
    billoUserId: string;
  }
}

export type AppOptions = {
  today?: string;
  clock?: Clock;
  logger?: boolean;
  store?: MemoryStore;
  gmail?: GmailSyncService | null;
  gmailRepo?: GmailRepository;
  auth?: AuthConfig;
};

export function buildApp(options: AppOptions = {}): FastifyInstance {
  const clock = options.clock ?? (() => new Date());
  const store = options.store ?? createStore({ today: options.today, clock });
  const gmailRepo = options.gmailRepo ?? createGmailRepository();
  const gmail = options.gmail === undefined ? createGmailService(gmailRepo, clock) : options.gmail;
  const auth = options.auth ?? loadAuthConfig();
  const registeredRoutes: Array<{ method: string; url: string }> = [];
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 2 * 1024 * 1024,
  });
  app.decorate('registeredRoutes', registeredRoutes);
  app.decorate('gmailSync', gmail);
  app.decorateRequest('billoUserId', '');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    const text = typeof body === 'string' ? body : '';
    if (text.trim() === '') {
      done(null, {});
      return;
    }
    if (jsonHasNonIntegerNumber(text)) {
      done(new HttpError(400, 'amount_not_integer', 'Amounts must be integers in satang.'), undefined);
      return;
    }
    try {
      done(null, JSON.parse(text) as unknown);
    } catch {
      done(new HttpError(400, 'invalid_json', 'Request body is not valid JSON.'), undefined);
    }
  });
  app.addContentTypeParser('application/pdf', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Idempotency-Key, X-Billo-User, X-Billo-Cron-Secret',
    );
    reply.header('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
    reply.header('Access-Control-Expose-Headers', 'Idempotency-Replay');
    if (request.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });
  app.addHook('preHandler', async (request) => {
    const body = request.body;
    if (body && typeof body === 'object' && !Buffer.isBuffer(body)) {
      assertNoSecrets(body);
    }
    if (isPublicRoute(request.method, request.url)) {
      request.billoUserId = 'demo';
      return;
    }
    request.billoUserId = await resolveUserId(request.headers as Record<string, string | string[] | undefined>, auth);
  });
  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      error: { code: 'not_found', message: `No route ${request.method} ${request.url}` },
    });
  });
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.status).send(error.body());
    }
    const statusCode = readNumber(error, 'statusCode');
    const code = readString(error, 'code');
    if (statusCode === 413) {
      return reply.code(413).send({
        error: { code: 'payload_too_large', message: 'Request is too large.' },
      });
    }
    if (code === 'FST_ERR_CTP_INVALID_JSON' || statusCode === 400) {
      return reply.code(400).send({
        error: { code: 'invalid_json', message: 'Request body is not valid JSON.' },
      });
    }
    return reply.code(500).send({
      error: { code: 'internal_error', message: 'Unexpected error' },
    });
  });

  const route = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    handler: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
  ): void => {
    registeredRoutes.push({ method, url });
    app.route({ method, url, handler });
  };

  route('GET', '/health', async () => ({
    ok: true,
    service: 'billo-api',
    demo: auth.demoMode,
    timeZone: 'Asia/Bangkok',
  }));
  route('GET', '/v1/meta', async () => ({
    ...store.meta(),
    demoMode: auth.demoMode,
    authRequired: !auth.demoMode,
  }));
  route('GET', '/v1/home', async (request) => {
    const demo = store.home();
    if (!gmail) return demo;
    const extra = await gmail.listStatementDtos(request.billoUserId, demo.demo.today);
    return mergeHome(demo, extra);
  });
  route('GET', '/v1/cards', async (request) => {
    const cards = store.listCards();
    if (!gmail) return { cards };
    const synced = await gmail.listStatementDtos(request.billoUserId, store.home().demo.today);
    const extra = new Map<string, (typeof cards)[number]>();
    for (const bill of synced) {
      const current = extra.get(bill.cardId) ?? {
        id: bill.cardId,
        issuer: bill.issuer,
        issuerNameEn: bill.issuerNameEn,
        issuerNameTh: bill.issuerNameTh,
        network: bill.network,
        last4: bill.last4,
        openFullDueSatang: 0,
        openStatementCount: 0,
        creditLimitSatang: null,
      };
      if (bill.remainingSatang > 0) {
        current.openFullDueSatang += bill.remainingSatang;
        current.openStatementCount += 1;
      }
      extra.set(bill.cardId, current);
    }
    return { cards: [...cards, ...extra.values()] };
  });
  route('GET', '/v1/cards/:id', async (request) => store.getCard(param(request, 'id')));
  route('GET', '/v1/statements', async () => ({ statements: store.listStatements() }));
  route('GET', '/v1/statements/:id', async (request) => {
    const id = param(request, 'id');
    if (gmail) {
      const synced = await gmail.listStatementDtos(request.billoUserId, store.home().demo.today);
      const found = synced.find((bill) => bill.id === id);
      if (found) return { statement: found };
    }
    return { statement: store.getStatement(id) };
  });
  route('PATCH', '/v1/statements/:id', async (request) => {
    const parsed = patchSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'validation_error', 'Statement update is invalid.', zodDetails(parsed.error));
    }
    const id = param(request, 'id');
    if (gmail) {
      const userId = request.billoUserId;
      const synced = (await gmail.listStatementDtos(userId, store.home().demo.today)).find((bill) => bill.id === id);
      if (synced) {
        const merged = draftSchema.safeParse({
          issuer: synced.issuer,
          last4: synced.last4,
          network: synced.network,
          periodStart: synced.periodStart,
          periodEnd: synced.periodEnd,
          statementDate: parsed.data.statementDate ?? synced.statementDate,
          dueDate: parsed.data.dueDate ?? synced.dueDate,
          fullDueSatang: parsed.data.fullDueSatang ?? synced.fullDueSatang,
          minDueSatang: parsed.data.minDueSatang ?? synced.minDueSatang,
        });
        if (!merged.success) {
          throw new HttpError(400, 'validation_error', 'Statement update is invalid.', zodDetails(merged.error));
        }
        const updated = await gmail.patchStatement(userId, id, merged.data);
        if (!updated) throw new HttpError(404, 'not_found', 'Statement not found.');
        const dto = (await gmail.listStatementDtos(userId, store.home().demo.today)).find((bill) => bill.id === id);
        return { statement: dto };
      }
    }
    return { statement: store.statementDto(store.patchStatement(id, parsed.data)) };
  });
  route('POST', '/v1/statements/:id/confirm', async (request) => {
    const id = param(request, 'id');
    if (gmail) {
      const userId = request.billoUserId;
      const synced = (await gmail.listStatementDtos(userId, store.home().demo.today)).find((bill) => bill.id === id);
      if (synced) {
        await gmail.confirmStatement(userId, id);
        const dto = (await gmail.listStatementDtos(userId, store.home().demo.today)).find((bill) => bill.id === id);
        return { statement: dto };
      }
    }
    return { statement: store.statementDto(store.confirmStatement(id)) };
  });
  route('GET', '/v1/samples', async () => ({ samples: store.listSamples() }));
  route('POST', '/v1/imports/sample', async (request, reply) => {
    const parsed = sampleRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'validation_error', 'Sample import is invalid.', zodDetails(parsed.error));
    }
    const statement = store.importSample(parsed.data.sampleId);
    return reply.code(201).send({ statement: store.statementDto(statement) });
  });
  route('POST', '/v1/imports/pdf', async (request, reply) => {
    const bytes = await readPdfBytes(request);
    const extracted = extractStatementPdf(bytes);
    if (extracted.status === 'unavailable') {
      return reply.code(422).send({
        status: 'unavailable',
        error: {
          code: 'pdf_extraction_unavailable',
          reason: extracted.reason,
          message: extracted.message,
        },
      });
    }
    const statement = store.importDraft(extracted.draft, 'pdf_import');
    return reply.code(201).send({
      status: 'extracted',
      statement: store.statementDto(statement),
    });
  });
  route('POST', '/v1/statements/:id/mark-paid', async (request) => {
    const parsed = markPaidSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'validation_error', 'Payment note is invalid.', zodDetails(parsed.error));
    }
    const id = param(request, 'id');
    if (gmail) {
      const userId = request.billoUserId;
      const synced = (await gmail.listStatementDtos(userId, store.home().demo.today)).find((bill) => bill.id === id);
      if (synced) return { statement: await gmail.markManual(userId, id, parsed.data.amountSatang, parsed.data.paidOn) };
    }
    return { statement: store.markPaid(id, parsed.data) };
  });
  route('POST', '/v1/statements/:id/undo-paid', async (request) => {
    const id = param(request, 'id');
    if (gmail) {
      const userId = request.billoUserId;
      const synced = (await gmail.listStatementDtos(userId, store.home().demo.today)).find((bill) => bill.id === id);
      if (synced) return { statement: await gmail.undoManual(userId, id) };
    }
    return { statement: store.undoPaid(id) };
  });
  route('GET', '/v1/insights', async (request) => {
    const today = store.home().demo.today;
    const demo = store.insightBills();
    const extra = gmail ? await gmail.insightBills(request.billoUserId, today) : [];
    return buildInsights([...demo, ...extra], today);
  });
  route('GET', '/v1/possible-payments', async (request) => {
    if (!gmail) return { possible: [] };
    return { possible: await gmail.listPossibles(request.billoUserId) };
  });
  route('POST', '/v1/possible-payments/:id/confirm', async (request) => {
    const parsed = confirmPossibleSchema.safeParse(request.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'validation_error', 'Choose a statement.', zodDetails(parsed.error));
    return requireGmail(gmail).confirmPossible(request.billoUserId, param(request, 'id'), parsed.data.statementId);
  });
  route('POST', '/v1/possible-payments/:id/reject', async (request) => {
    return requireGmail(gmail).rejectPossible(request.billoUserId, param(request, 'id'));
  });
  route('POST', '/v1/bill-payments/:id/reject', async (request) => {
    const id = param(request, 'id');
    if (gmail) {
      const rejected = await gmail.rejectDetection(request.billoUserId, id);
      if (rejected) return { rejected: true };
    }
    return { rejected: store.rejectDetection(id) };
  });
  route('POST', '/v1/demo/reset', async () => {
    store.reset();
    return { reset: true };
  });
  route('GET', '/v1/gmail/status', async (request) => {
    if (!gmail) return { configured: false, connected: false, email: null, passwordIssuers: [], alerts: [] };
    return gmail.status(request.billoUserId);
  });
  route('POST', '/v1/gmail/connect', async (request) => {
    const parsed = serverCodeSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'validation_error', 'Send the Google server auth code.', zodDetails(parsed.error));
    }
    return requireGmail(gmail).connect(request.billoUserId, parsed.data.serverAuthCode);
  });
  route('POST', '/v1/gmail/disconnect', async (request) => requireGmail(gmail).disconnect(request.billoUserId));
  route('PUT', '/v1/gmail/issuer-passwords', async (request) => {
    const parsed = issuerPasswordSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'validation_error', 'Issuer password is invalid.', zodDetails(parsed.error));
    }
    await requireGmail(gmail).setIssuerPassword(request.billoUserId, parsed.data.issuer, parsed.data.pdfPassword);
    return { saved: true, issuer: parsed.data.issuer };
  });
  route('DELETE', '/v1/gmail/issuer-passwords/:issuer', async (request) => {
    const issuer = param(request, 'issuer');
    if (!ISSUER_IDS.includes(issuer as IssuerId)) {
      throw new HttpError(400, 'validation_error', 'Unknown issuer.');
    }
    await requireGmail(gmail).clearIssuerPassword(request.billoUserId, issuer as IssuerId);
    return { deleted: true };
  });
  route('POST', '/v1/gmail/sync', async (request) => requireGmail(gmail).syncUser(request.billoUserId));
  route('GET', '/v1/gmail/alerts', async (request) => {
    const status = gmail ? await gmail.status(request.billoUserId) : { alerts: [] };
    return { alerts: status.alerts };
  });
  route('POST', '/v1/gmail/push', async (request) => {
    const expected = process.env.GMAIL_PUBSUB_VERIFICATION_TOKEN ?? '';
    if (!expected) {
      throw new HttpError(503, 'gmail_push_not_configured', 'Set GMAIL_PUBSUB_VERIFICATION_TOKEN before accepting Gmail push.');
    }
    const query = request.query as { token?: string };
    const header = request.headers['x-billo-pubsub-token'];
    const provided = query.token ?? (Array.isArray(header) ? header[0] : header);
    if (provided !== expected) {
      throw new HttpError(401, 'unauthorized', 'Pub/Sub verification token was rejected.');
    }
    const body = request.body as { message?: { data?: string } };
    const data = body.message?.data;
    if (!data) throw new HttpError(400, 'validation_error', 'Pub/Sub message data is missing.');
    const decoded = JSON.parse(Buffer.from(data, 'base64').toString('utf8')) as {
      emailAddress?: string;
      historyId?: string | number;
    };
    if (!decoded.emailAddress || decoded.historyId === undefined) {
      throw new HttpError(400, 'validation_error', 'Gmail push payload is missing emailAddress or historyId.');
    }
    await requireGmail(gmail).handlePush(decoded.emailAddress, String(decoded.historyId));
    return { ok: true };
  });
  /**
   * External daily cron (Railway / GitHub Actions / crontab).
   * Uses stored Gmail refresh tokens for users due today — no interactive login.
   */
  route('POST', '/v1/internal/gmail/daily-sync', async (request) => {
    const expected = process.env.CRON_SECRET ?? '';
    if (!expected) {
      throw new HttpError(503, 'cron_not_configured', 'Set CRON_SECRET before calling the daily Gmail sync.');
    }
    const header = request.headers['x-billo-cron-secret'];
    const provided = Array.isArray(header) ? header[0] : header;
    if (provided !== expected) {
      throw new HttpError(401, 'unauthorized', 'Cron secret was rejected.');
    }
    return requireGmail(gmail).runScheduled();
  });

  return app;
}

function requireGmail(gmail: GmailSyncService | null): GmailSyncService {
  if (!gmail) {
    throw new HttpError(
      503,
      'gmail_not_configured',
      'Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and TOKEN_ENCRYPTION_KEY before connecting Gmail.',
    );
  }
  return gmail;
}

function createGmailRepository(): GmailRepository {
  if (process.env.GMAIL_REPOSITORY === 'postgres') {
    const url = process.env.DATABASE_URL ?? '';
    if (!url) throw new Error('GMAIL_REPOSITORY=postgres requires DATABASE_URL.');
    return new PostgresGmailRepository(url);
  }
  return new MemoryGmailRepository();
}

function createGmailService(repo: GmailRepository, clock: Clock): GmailSyncService | null {
  const key = process.env.TOKEN_ENCRYPTION_KEY ?? '';
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID ?? '';
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '';
  if (!key || !clientId || !clientSecret) return null;
  return new GmailSyncService(
    repo,
    new GoogleGmailClient(clientId, clientSecret),
    new PdfJsTextExtractor(),
    decodeEncryptionKey(key),
    loadIssuerCatalog(),
    clock,
    process.env.GMAIL_PUBSUB_TOPIC || null,
  );
}

const issuerPasswordSchema = z
  .object({
    issuer: z.enum(ISSUER_IDS),
    pdfPassword: z.string().min(1).max(80),
  })
  .strict();

const serverCodeSchema = z.object({ serverAuthCode: z.string().min(8).max(2048) }).strict();
const markPaidSchema = z
  .object({
    amountSatang: z.number().int().positive().optional(),
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();
const confirmPossibleSchema = z.object({ statementId: z.string().min(1) }).strict();

async function readPdfBytes(request: FastifyRequest): Promise<Buffer> {
  if (Buffer.isBuffer(request.body)) {
    return request.body;
  }
  const parsed = pdfFixtureSchema.safeParse(request.body ?? {});
  if (!parsed.success) {
    throw new HttpError(
      400,
      'validation_error',
      'Send a PDF body or a known demo fixture name.',
      zodDetails(parsed.error),
    );
  }
  const fileName =
    parsed.data.fixture === 'verified-sample' ? 'verified-sample.pdf' : 'unsupported-letter.pdf';
  return fs.readFileSync(path.join(defaultFixtureDir(), fileName));
}

function isPublicRoute(method: string, url: string): boolean {
  const path = url.split('?')[0] ?? url;
  if (method === 'GET' && (path === '/health' || path === '/v1/meta')) return true;
  if (method === 'POST' && path === '/v1/gmail/push') return true;
  if (method === 'POST' && path === '/v1/internal/gmail/daily-sync') return true;
  return false;
}

function param(request: FastifyRequest, name: string): string {
  const params = request.params as Record<string, unknown>;
  const value = params[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new HttpError(400, 'validation_error', `Missing ${name}.`);
  }
  return value;
}

function readNumber(error: unknown, key: string): number | undefined {
  if (!error || typeof error !== 'object' || !(key in error)) return undefined;
  const value = (error as Record<string, unknown>)[key];
  return typeof value === 'number' ? value : undefined;
}

function readString(error: unknown, key: string): string | undefined {
  if (!error || typeof error !== 'object' || !(key in error)) return undefined;
  const value = (error as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}
