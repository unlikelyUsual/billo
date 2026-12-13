import assert from 'node:assert/strict';
import test from 'node:test';

import { buildInsights, classifyPayment, parsePaymentEmail, type BillRef } from '../src/bills';

const bill = (id: string, last4: string, full: number): BillRef => ({
  id,
  userId: 'demo',
  issuer: 'kbank',
  issuerNameEn: 'Kasikorn Bank',
  issuerNameTh: 'กสิกรไทย',
  last4,
  network: 'visa',
  cardId: 'card_kbank',
  statementDate: '2026-10-25',
  dueDate: '2026-11-12',
  fullDueSatang: full,
  minDueSatang: 100,
  reviewState: 'confirmed',
  source: 'seed',
  creditLimitSatang: 10000000,
});

test('a single matching receipt is applied and two bills stay possible', () => {
  const notice = parsePaymentEmail('K PLUS payment received\nCard ending 4412\nAmount 42,850.00\nPaid on 2026-11-08');
  assert.equal(notice.last4, '4412');
  assert.equal(notice.amountSatang, 4285000);
  const one = classifyPayment({
    issuer: 'kbank',
    notice,
    bills: [bill('stmt_a', '4412', 4285000)],
    today: '2026-11-08',
  });
  assert.deepEqual(one, { action: 'apply', statementId: 'stmt_a' });
  const two = classifyPayment({
    issuer: 'kbank',
    notice,
    bills: [bill('stmt_a', '4412', 4285000), bill('stmt_b', '4412', 4285000)],
    today: '2026-11-08',
  });
  assert.equal(two.action, 'possible');
  const partial = classifyPayment({
    issuer: 'kbank',
    notice: { ...notice, amountSatang: 100000 },
    bills: [bill('stmt_a', '4412', 4285000)],
    today: '2026-11-08',
  });
  assert.deepEqual(partial, { action: 'apply', statementId: 'stmt_a' });
  const missingLast4 = classifyPayment({
    issuer: 'kbank',
    notice: { ...notice, last4: null },
    bills: [bill('stmt_a', '4412', 4285000)],
    today: '2026-11-08',
  });
  assert.equal(missingLast4.action, 'possible');
});

test('insights sum outstanding bills and a known credit limit', () => {
  const open = bill('stmt_open', '4412', 4285000);
  const insights = buildInsights(
    [
      {
        ...open,
        status: 'open',
        paidSatang: 0,
        remainingSatang: 4285000,
        dueBucket: 'due_soon',
        paidOn: null,
      },
    ],
    '2026-11-08',
    6,
  );
  assert.equal(insights.outstandingSatang, 4285000);
  assert.equal(insights.months.length, 6);
  assert.equal(insights.utilisation[0]?.ratio, 0.429);
  assert.equal(insights.perCard[0]?.share, 1);
});
