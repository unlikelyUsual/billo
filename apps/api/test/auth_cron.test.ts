import assert from 'node:assert/strict';
import test from 'node:test';

import { SignJWT } from 'jose';

import { assertProductionReady, loadAuthConfig, resolveUserId, verifyAccessToken } from '../src/auth';
import { buildApp } from '../src/app';
import { encryptString } from '../src/crypto';
import { listDueUserIds } from '../src/gmail/dueUsers';
import type { GmailGateway, GmailMessageView } from '../src/gmail/gateway';
import { loadIssuerCatalog } from '../src/gmail/issuers';
import type { PdfTextExtractor } from '../src/gmail/pdfText';
import { MemoryGmailRepository } from '../src/gmail/repository';
import { msUntilNextBangkokTime } from '../src/gmail/scheduler';
import { GmailSyncService } from '../src/gmail/sync';

const key = Buffer.alloc(32, 9);
const jwtSecret = 'test-supabase-jwt-secret-at-least-32-chars!!';

test('demo mode accepts X-Billo-User without a Bearer token', async () => {
  const userId = await resolveUserId(
    { 'x-billo-user': 'household-1' },
    { demoMode: true, jwtSecret: null, supabaseUrl: null, supabaseAnonKey: null },
  );
  assert.equal(userId, 'household-1');
});

test('production mode rejects missing Bearer token', async () => {
  await assert.rejects(
    () =>
      resolveUserId(
        {},
        { demoMode: false, jwtSecret, supabaseUrl: null, supabaseAnonKey: null },
      ),
    /Sign in/,
  );
});

test('Supabase HS256 access token resolves to sub', async () => {
  const token = await new SignJWT({ email: 'a@example.com', role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('11111111-1111-4111-8111-111111111111')
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(new TextEncoder().encode(jwtSecret));
  const verified = await verifyAccessToken(token, {
    demoMode: false,
    jwtSecret,
    supabaseUrl: null,
    supabaseAnonKey: null,
  });
  assert.equal(verified.userId, '11111111-1111-4111-8111-111111111111');
  assert.equal(verified.email, 'a@example.com');
});

test('assertProductionReady fails when DEMO_MODE=false without secrets', () => {
  const keys = [
    'DEMO_MODE',
    'DATABASE_URL',
    'GMAIL_REPOSITORY',
    'SUPABASE_JWT_SECRET',
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'TOKEN_ENCRYPTION_KEY',
    'GOOGLE_OAUTH_CLIENT_ID',
    'GOOGLE_OAUTH_CLIENT_SECRET',
  ] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.DEMO_MODE = 'false';
  for (const key of keys) {
    if (key !== 'DEMO_MODE') delete process.env[key];
  }
  try {
    assert.throws(() => assertProductionReady(loadAuthConfig()), /DEMO_MODE=false requires/);
  } finally {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('listDueUserIds only returns users in the statement window', async () => {
  const repo = new MemoryGmailRepository();
  await repo.saveConnection({
    userId: 'due-user',
    googleSub: 'g1',
    email: 'due@example.com',
    refreshTokenEncrypted: encryptString('refresh', key),
    historyId: null,
    watchExpiration: null,
  });
  await repo.saveConnection({
    userId: 'wait-user',
    googleSub: 'g2',
    email: 'wait@example.com',
    refreshTokenEncrypted: encryptString('refresh', key),
    historyId: null,
    watchExpiration: null,
  });
  await repo.upsertCard({
    id: 'card-due',
    userId: 'due-user',
    issuer: 'kbank',
    nameEn: 'Kasikorn',
    nameTh: 'กสิกร',
    network: 'visa',
    last4: '1111',
    statementDay: 10,
  });
  await repo.upsertCard({
    id: 'card-wait',
    userId: 'wait-user',
    issuer: 'scb',
    nameEn: 'SCB',
    nameTh: 'ไทยพาณิชย์',
    network: 'mastercard',
    last4: '2222',
    statementDay: 25,
  });
  const due = await listDueUserIds(repo, '2026-11-10', 3);
  assert.deepEqual(due, ['due-user']);
});

test('runScheduled syncs only due users', async () => {
  const repo = new MemoryGmailRepository();
  const synced: string[] = [];
  const gateway = new FakeGmail(new Map());
  const service = new GmailSyncService(
    repo,
    gateway,
    new FakePdf({}),
    key,
    { ...loadIssuerCatalog(), missingAfterDays: 3 },
    () => new Date('2026-11-10T02:00:00Z'),
    null,
  );
  await repo.saveConnection({
    userId: 'due-user',
    googleSub: 'g1',
    email: 'due@example.com',
    refreshTokenEncrypted: encryptString('refresh', key),
    historyId: null,
    watchExpiration: null,
  });
  await repo.saveConnection({
    userId: 'wait-user',
    googleSub: 'g2',
    email: 'wait@example.com',
    refreshTokenEncrypted: encryptString('refresh', key),
    historyId: null,
    watchExpiration: null,
  });
  await repo.upsertCard({
    id: 'card-due',
    userId: 'due-user',
    issuer: 'kbank',
    nameEn: 'Kasikorn',
    nameTh: 'กสิกร',
    network: 'visa',
    last4: '1111',
    statementDay: 10,
  });
  await repo.upsertCard({
    id: 'card-wait',
    userId: 'wait-user',
    issuer: 'scb',
    nameEn: 'SCB',
    nameTh: 'ไทยพาณิชย์',
    network: 'mastercard',
    last4: '2222',
    statementDay: 25,
  });
  const original = service.syncUser.bind(service);
  service.syncUser = async (userId: string) => {
    synced.push(userId);
    return original(userId);
  };
  const report = await service.runScheduled();
  assert.equal(report.dueUsers, 1);
  assert.equal(report.synced, 1);
  assert.deepEqual(synced, ['due-user']);
});

test('daily sync cron route requires CRON_SECRET', async () => {
  const repo = new MemoryGmailRepository();
  const service = new GmailSyncService(
    repo,
    new FakeGmail(new Map()),
    new FakePdf({}),
    key,
    loadIssuerCatalog(),
    () => new Date('2026-11-08T02:00:00Z'),
    null,
  );
  const app = buildApp({ gmail: service, gmailRepo: repo });
  const denied = await app.inject({ method: 'POST', url: '/v1/internal/gmail/daily-sync' });
  assert.equal(denied.statusCode, 503);
  process.env.CRON_SECRET = 'cron-test-secret';
  try {
    const bad = await app.inject({
      method: 'POST',
      url: '/v1/internal/gmail/daily-sync',
      headers: { 'x-billo-cron-secret': 'nope' },
    });
    assert.equal(bad.statusCode, 401);
    const ok = await app.inject({
      method: 'POST',
      url: '/v1/internal/gmail/daily-sync',
      headers: { 'x-billo-cron-secret': 'cron-test-secret' },
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().dueUsers, 0);
  } finally {
    delete process.env.CRON_SECRET;
    await app.close();
  }
});

test('Bearer JWT is accepted on home in production auth config', async () => {
  const token = await new SignJWT({ email: 'a@example.com', role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('22222222-2222-4222-8222-222222222222')
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(new TextEncoder().encode(jwtSecret));
  const app = buildApp({
    auth: { demoMode: false, jwtSecret, supabaseUrl: null, supabaseAnonKey: null },
  });
  const denied = await app.inject({ method: 'GET', url: '/v1/home' });
  assert.equal(denied.statusCode, 401);
  const ok = await app.inject({
    method: 'GET',
    url: '/v1/home',
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(ok.statusCode, 200);
  await app.close();
});

test('msUntilNextBangkokTime is positive', () => {
  const delay = msUntilNextBangkokTime(new Date('2026-11-08T10:00:00Z'), 6, 0);
  assert.equal(delay > 0, true);
});

class FakeGmail implements GmailGateway {
  constructor(private readonly messages: Map<string, GmailMessageView>) {}
  async exchangeServerCode() {
    return { refreshToken: 'refresh-token', email: 'person@example.com', googleSub: 'google-sub' };
  }
  async revoke(): Promise<void> {}
  async searchMessages(): Promise<string[]> {
    return [...this.messages.keys()];
  }
  async listHistory() {
    return { historyId: 'hist', messageIds: [] as string[] };
  }
  async getMessage(_r: string, id: string) {
    const message = this.messages.get(id);
    if (!message) throw new Error(`missing ${id}`);
    return message;
  }
  async getAttachment() {
    return Buffer.from('pdf');
  }
  async watch() {
    return { historyId: 'hist', expirationMs: '0' };
  }
}

class FakePdf implements PdfTextExtractor {
  constructor(private readonly texts: Record<string, string>) {}
  async extract() {
    return { ok: false as const, reason: 'unavailable' as const, message: 'none' };
  }
}
