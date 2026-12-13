import assert from 'node:assert/strict';
import test from 'node:test';

import { buildApp } from '../src/app';
import { ciphertextsDiffer, decryptString, encryptString } from '../src/crypto';
import type { GmailGateway, GmailMessageView } from '../src/gmail/gateway';
import { buildSearchQuery, loadIssuerCatalog, matchIssuer } from '../src/gmail/issuers';
import type { PdfTextExtractor } from '../src/gmail/pdfText';
import { MemoryGmailRepository } from '../src/gmail/repository';
import { learnStatementDay, syncWindow } from '../src/gmail/statementDay';
import { GmailSyncService } from '../src/gmail/sync';

const key = Buffer.alloc(32, 9);

test('token encryption round-trips and does not repeat ciphertext', () => {
  const first = encryptString('refresh-token', key);
  const second = encryptString('refresh-token', key);
  assert.equal(decryptString(first, key), 'refresh-token');
  assert.equal(ciphertextsDiffer(first, second), true);
  assert.throws(() => decryptString(first, Buffer.alloc(32, 1)));
  assert.throws(() => decryptString(`${first.slice(0, -2)}aa`, key));
});

test('issuer rules match statement mail and ignore marketing', () => {
  const catalog = loadIssuerCatalog();
  const kbank = matchIssuer(
    { from: 'KBank e-Statement <estatement@kasikornbank.com>', subject: 'Your credit card statement' },
    catalog.issuers,
  );
  assert.equal(kbank?.issuer, 'kbank');
  const promo = matchIssuer(
    { from: 'estatement@kasikornbank.com', subject: 'Special cashback offer' },
    catalog.issuers,
  );
  assert.equal(promo, null);
  assert.match(buildSearchQuery(catalog.issuers), /from:kasikornbank.com/);
  assert.match(buildSearchQuery(catalog.issuers), /filename:pdf/);
});

test('statement day learning uses the common day and breaks ties with the latest statement', () => {
  assert.equal(learnStatementDay([]), null);
  assert.equal(learnStatementDay(['2026-08-25', '2026-09-25', '2026-10-18']), 25);
  assert.equal(learnStatementDay(['2026-09-10', '2026-10-18']), 18);
  assert.equal(
    syncWindow({
      today: '2026-11-10',
      statementDay: 10,
      statementDates: ['2026-10-10'],
      missingAfterDays: 3,
    }),
    'check',
  );
  assert.equal(
    syncWindow({
      today: '2026-11-13',
      statementDay: 10,
      statementDates: ['2026-10-10'],
      missingAfterDays: 3,
    }),
    'missing',
  );
  assert.equal(
    syncWindow({
      today: '2026-11-13',
      statementDay: 10,
      statementDates: ['2026-11-10'],
      missingAfterDays: 3,
    }),
    'wait',
  );
});

test('sync saves a parsed statement once and asks for a password when the PDF is locked', async () => {
  const repo = new MemoryGmailRepository();
  const messages = new Map<string, GmailMessageView>([
    [
      'msg-1',
      {
        id: 'msg-1',
        from: 'estatement@kasikornbank.com',
        subject: 'e-statement',
        attachments: [{ attachmentId: 'att-1', filename: 'stmt.pdf', mimeType: 'application/pdf' }],
      },
    ],
  ]);
  const gateway = new FakeGmail(messages);
  const pdf = new FakePdf({
    'att-1':
      'Card ending 4412\nStatement date 2026-10-25\nPayment due date 2026-11-12\nTotal amount due 42,850.00\nMinimum payment 2,143.00\n',
  });
  const catalog = loadIssuerCatalog();
  const service = new GmailSyncService(repo, gateway, pdf, key, catalog, () => new Date('2026-11-08T02:00:00Z'), null);
  await service.connect('user-a', 'server-auth-code-12345678');
  const first = await service.syncUser('user-a');
  assert.equal(first.created, 1);
  assert.equal(first.duplicates, 0);
  const second = await service.syncUser('user-a');
  assert.equal(second.created, 0);
  assert.equal(second.duplicates, 1);
  const bills = await service.listStatementDtos('user-a', '2026-11-08');
  assert.equal(bills.length, 1);
  assert.equal(bills[0]?.fullDueSatang, 4285000);
  assert.equal(bills[0]?.source, 'gmail');
  assert.equal(bills[0]?.reviewState, 'needs_review');
  const cards = await repo.listCards('user-a');
  assert.equal(cards[0]?.statementDay, 25);

  messages.set('msg-locked', {
    id: 'msg-locked',
    from: 'estatement@kasikornbank.com',
    subject: 'statement',
    attachments: [{ attachmentId: 'att-locked', filename: 'locked.pdf', mimeType: 'application/pdf' }],
  });
  pdf.locked.add('att-locked');
  const locked = await service.syncUser('user-a');
  assert.deepEqual(locked.needsPassword, ['kbank']);
  await service.setIssuerPassword('user-a', 'kbank', 'secret-pass');
  pdf.passwords.set('att-locked', 'secret-pass');
  pdf.texts.set(
    'att-locked',
    'Card ending 7781\nStatement date 2026-10-31\nDue date 2026-11-21\nTotal amount due 1,500.00\nMinimum payment 75.00\n',
  );
  const unlocked = await service.syncUser('user-a');
  assert.equal(unlocked.created, 1);
  assert.equal(pdf.seenPassword.get('att-locked'), 'secret-pass');
});

test('incremental history is used after the first cursor, and a missing cycle raises one alert', async () => {
  const repo = new MemoryGmailRepository();
  const gateway = new FakeGmail(new Map());
  gateway.historyIds = [];
  const pdf = new FakePdf({});
  const catalog = { ...loadIssuerCatalog(), missingAfterDays: 3 };
  const service = new GmailSyncService(
    repo,
    gateway,
    pdf,
    key,
    catalog,
    () => new Date('2026-11-20T02:00:00Z'),
    'projects/demo/topics/billo',
  );
  await repo.saveConnection({
    userId: 'user-b',
    googleSub: 'sub',
    email: 'person@example.com',
    refreshTokenEncrypted: encryptString('refresh', key),
    historyId: 'hist-1',
    watchExpiration: null,
  });
  await repo.upsertCard({
    id: 'gcard_user-b_kbank_4412',
    userId: 'user-b',
    issuer: 'kbank',
    nameEn: 'Kasikorn Bank',
    nameTh: 'กสิกรไทย',
    network: 'visa',
    last4: '4412',
    statementDay: 10,
  });
  const report = await service.syncUser('user-b');
  assert.equal(gateway.historyStarts[0], 'hist-1');
  assert.equal(report.alerts, 1);
  const again = await service.syncUser('user-b');
  assert.equal(again.alerts, 0);
  assert.equal(gateway.watchTopics.at(-1), 'projects/demo/topics/billo');
});

test('connect and sync HTTP routes keep the demo ledger unchanged', async () => {
  const repo = new MemoryGmailRepository();
  const gateway = new FakeGmail(
    new Map([
      [
        'msg-http',
        {
          id: 'msg-http',
          from: 'notice@ktc.co.th',
          subject: 'ใบแจ้งยอด',
          attachments: [{ attachmentId: 'att-http', filename: 'ktc.pdf', mimeType: 'application/pdf' }],
        },
      ],
    ]),
  );
  const pdf = new FakePdf({
    'att-http':
      'Card ending 5564\nStatement date 2026-10-15\nPayment due date 2026-12-02\nTotal amount due 6,750.00\nMinimum payment 337.50\n',
  });
  const service = new GmailSyncService(
    repo,
    gateway,
    pdf,
    key,
    loadIssuerCatalog(),
    () => new Date('2026-11-08T02:00:00Z'),
    null,
  );
  const app = buildApp({ gmail: service, gmailRepo: repo });
  const homeBefore = (await app.inject({ method: 'GET', url: '/v1/home' })).json() as {
    totals: { openFullDueSatang: number };
  };
  const connected = await app.inject({
    method: 'POST',
    url: '/v1/gmail/connect',
    headers: { 'x-billo-user': 'household-1' },
    payload: { serverAuthCode: 'server-auth-code-abcdef' },
  });
  assert.equal(connected.statusCode, 200);
  assert.equal(connected.json().email, 'person@example.com');
  const synced = await app.inject({
    method: 'POST',
    url: '/v1/gmail/sync',
    headers: { 'x-billo-user': 'household-1' },
  });
  assert.equal(synced.statusCode, 200);
  assert.equal(synced.json().created, 1);
  const home = (await app.inject({
    method: 'GET',
    url: '/v1/home',
    headers: { 'x-billo-user': 'household-1' },
  })).json() as { totals: { openFullDueSatang: number }; bills: Array<{ source: string }> };
  assert.equal(home.totals.openFullDueSatang, homeBefore.totals.openFullDueSatang + 675000);
  assert.equal(home.bills.some((bill) => bill.source === 'gmail'), true);
  const untouched = (await app.inject({ method: 'GET', url: '/v1/home' })).json() as {
    totals: { openFullDueSatang: number };
  };
  assert.equal(untouched.totals.openFullDueSatang, homeBefore.totals.openFullDueSatang);
  const disconnected = await app.inject({
    method: 'POST',
    url: '/v1/gmail/disconnect',
    headers: { 'x-billo-user': 'household-1' },
  });
  assert.equal(disconnected.json().revoked, true);
  await app.close();
});

class FakeGmail implements GmailGateway {
  readonly historyStarts: string[] = [];
  readonly watchTopics: string[] = [];
  historyIds: string[] = [];
  private revoked = false;

  constructor(private readonly messages: Map<string, GmailMessageView>) {}

  async exchangeServerCode(): Promise<{ refreshToken: string; email: string; googleSub: string }> {
    return { refreshToken: 'refresh-token', email: 'person@example.com', googleSub: 'google-sub' };
  }

  async revoke(): Promise<void> {
    this.revoked = true;
  }

  async searchMessages(): Promise<string[]> {
    return [...this.messages.keys()];
  }

  async listHistory(_refresh: string, startHistoryId: string): Promise<{ historyId: string; messageIds: string[] }> {
    this.historyStarts.push(startHistoryId);
    return { historyId: 'hist-2', messageIds: this.historyIds };
  }

  async getMessage(_refresh: string, id: string): Promise<GmailMessageView> {
    const message = this.messages.get(id);
    if (!message) throw new Error(`missing ${id}`);
    return message;
  }

  async getAttachment(_refresh: string, _messageId: string, attachmentId: string): Promise<Buffer> {
    return Buffer.from(`pdf:${attachmentId}`);
  }

  async watch(_refresh: string, topic: string): Promise<{ historyId: string; expirationMs: string }> {
    this.watchTopics.push(topic);
    return { historyId: 'hist-watch', expirationMs: String(Date.parse('2026-11-15T00:00:00Z')) };
  }
}

class FakePdf implements PdfTextExtractor {
  readonly locked = new Set<string>();
  readonly passwords = new Map<string, string>();
  readonly texts: Map<string, string>;
  readonly seenPassword = new Map<string, string | undefined>();

  constructor(texts: Record<string, string>) {
    this.texts = new Map(Object.entries(texts));
  }

  async extract(bytes: Buffer, password?: string): Promise<Awaited<ReturnType<PdfTextExtractor['extract']>>> {
    const attachmentId = bytes.toString('utf8').replace(/^pdf:/, '');
    this.seenPassword.set(attachmentId, password);
    if (this.locked.has(attachmentId)) {
      if (!password) return { ok: false, reason: 'password_required', message: 'locked' };
      if (this.passwords.get(attachmentId) !== password) {
        return { ok: false, reason: 'password_incorrect', message: 'bad' };
      }
    }
    const text = this.texts.get(attachmentId);
    if (!text) return { ok: false, reason: 'unavailable', message: 'no text' };
    return { ok: true, text };
  }
}
