import { addDays, dueBucket, type DueBucket, type IssuerId, type ReviewState } from './domain';

export type BillStatus = 'open' | 'overdue' | 'partial' | 'paid_manual' | 'paid_detected';

export type PaymentKind = 'manual' | 'detected';

export type BillPayment = {
  id: string;
  statementId: string;
  userId: string;
  kind: PaymentKind;
  state: 'applied' | 'rejected';
  amountSatang: number;
  paidOn: string;
  gmailMessageId: string | null;
};

export type PossiblePayment = {
  id: string;
  userId: string;
  gmailMessageId: string;
  issuer: IssuerId | null;
  last4: string | null;
  amountSatang: number | null;
  paidOn: string | null;
  candidateStatementIds: string[];
  state: 'open' | 'confirmed' | 'rejected';
};

export type BillRef = {
  id: string;
  userId: string;
  issuer: IssuerId;
  issuerNameEn: string;
  issuerNameTh: string;
  last4: string;
  network: 'visa' | 'mastercard';
  cardId: string;
  statementDate: string;
  dueDate: string;
  fullDueSatang: number;
  minDueSatang: number;
  reviewState: ReviewState;
  source: string;
  creditLimitSatang: number | null;
};

export function paidSatang(statementId: string, payments: readonly BillPayment[]): number {
  return payments
    .filter((payment) => payment.statementId === statementId && payment.state === 'applied')
    .reduce((total, payment) => total + payment.amountSatang, 0);
}

export function billStatus(
  bill: Pick<BillRef, 'id' | 'dueDate' | 'fullDueSatang'>,
  payments: readonly BillPayment[],
  today: string,
): BillStatus {
  const applied = payments.filter((payment) => payment.statementId === bill.id && payment.state === 'applied');
  const paid = applied.reduce((total, payment) => total + payment.amountSatang, 0);
  if (paid <= 0) {
    return bill.dueDate < today ? 'overdue' : 'open';
  }
  if (paid < bill.fullDueSatang) return 'partial';
  if (applied.some((payment) => payment.kind === 'detected')) return 'paid_detected';
  return 'paid_manual';
}

export function remainingSatang(bill: Pick<BillRef, 'id' | 'fullDueSatang'>, payments: readonly BillPayment[]): number {
  return Math.max(0, bill.fullDueSatang - paidSatang(bill.id, payments));
}

export type PaymentNotice = {
  last4: string | null;
  amountSatang: number | null;
  paidOn: string | null;
};

export function parsePaymentEmail(text: string): PaymentNotice {
  const last4 = text.match(/(?:ending|ลงท้าย|xx+|\*{2,}|x{2,}|last\s*4)\s*(\d{4})\b/i)?.[1] ?? null;
  const paidOn = matchDate(text);
  const amount = matchAmount(text);
  return { last4, amountSatang: amount, paidOn };
}

export function classifyPayment(input: {
  issuer: IssuerId;
  notice: PaymentNotice;
  bills: readonly BillRef[];
  today: string;
}): { action: 'apply'; statementId: string } | { action: 'possible'; candidateIds: string[] } | { action: 'ignore' } {
  const openBills = input.bills.filter((bill) => {
    const status = billStatus(bill, [], input.today);
    return status === 'open' || status === 'overdue' || status === 'partial';
  }).filter((bill) => bill.issuer === input.issuer);
  // Callers pass payments separately via remaining. Here open means remaining handled by caller
  // by pre-filtering. We still filter issuer.
  const dated = input.notice.paidOn
    ? openBills.filter((bill) => inWindow(input.notice.paidOn as string, bill))
    : openBills;
  const withLast4 = input.notice.last4 ? dated.filter((bill) => bill.last4 === input.notice.last4) : dated;
  if (!input.notice.last4 || input.notice.amountSatang === null || !input.notice.paidOn) {
    if (withLast4.length === 0 && dated.length === 0) return { action: 'ignore' };
    return { action: 'possible', candidateIds: (input.notice.last4 ? withLast4 : dated).map((bill) => bill.id) };
  }
  const affordable = withLast4.filter((bill) => input.notice.amountSatang! > 0 && input.notice.amountSatang! <= bill.fullDueSatang);
  if (affordable.length === 1) {
    const only = affordable[0];
    if (only) return { action: 'apply', statementId: only.id };
  }
  const pool = withLast4.length > 0 ? withLast4 : dated;
  if (pool.length === 0) return { action: 'ignore' };
  return { action: 'possible', candidateIds: pool.map((bill) => bill.id) };
}

function inWindow(paidOn: string, bill: BillRef): boolean {
  const start = bill.statementDate;
  const end = addDays(bill.dueDate, 14);
  return paidOn >= start && paidOn <= end;
}

function matchDate(text: string): string | null {
  const iso = text.match(/(20\d{2})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const slash = text.match(/(\d{1,2})[/-](\d{1,2})[/-](20\d{2})/);
  if (slash?.[1] && slash[2] && slash[3]) {
    return `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`;
  }
  return null;
}

function matchAmount(text: string): number | null {
  const labeled = text.match(
    /(?:amount|paid|payment|ยอด|จำนวนเงิน)\D{0,12}(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/i,
  );
  const raw = labeled ?? text.match(/(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})/);
  if (!raw?.[1]) return null;
  const baht = Number(raw[1].replace(/,/g, ''));
  const frac = (raw[2] ?? '00').padEnd(2, '0').slice(0, 2);
  if (!Number.isSafeInteger(baht)) return null;
  return baht * 100 + Number(frac);
}

export type InsightBill = BillRef & {
  status: BillStatus;
  paidSatang: number;
  remainingSatang: number;
  dueBucket: DueBucket;
  paidOn: string | null;
};

export type Insights = {
  today: string;
  outstandingSatang: number;
  dueThisMonthSatang: number;
  cycle: { paidSatang: number; unpaidSatang: number; paidCount: number; unpaidCount: number };
  onTimeRate: number | null;
  months: Array<{ month: string; satang: number }>;
  perCard: Array<{
    cardId: string;
    issuer: IssuerId;
    issuerNameEn: string;
    last4: string;
    outstandingSatang: number;
    share: number;
  }>;
  upcoming: Array<{ statementId: string; dueDate: string; remainingSatang: number; status: BillStatus; issuer: IssuerId; last4: string }>;
  utilisation: Array<{ cardId: string; last4: string; issuer: IssuerId; limitSatang: number; statementSatang: number; ratio: number }>;
};

export function buildInsights(bills: readonly InsightBill[], today: string, monthCount = 12): Insights {
  const monthKey = today.slice(0, 7);
  const outstanding = bills.filter((bill) => bill.remainingSatang > 0);
  const dueThisMonth = outstanding.filter((bill) => bill.dueDate.startsWith(monthKey));
  const cycleBills = bills.filter((bill) => bill.dueDate.startsWith(monthKey) || bill.statementDate.startsWith(monthKey));
  const paidCycle = cycleBills.filter((bill) => bill.status === 'paid_manual' || bill.status === 'paid_detected');
  const unpaidCycle = cycleBills.filter((bill) => bill.remainingSatang > 0);
  const considered = bills.filter(
    (bill) =>
      (bill.status === 'paid_manual' || bill.status === 'paid_detected') &&
      bill.paidOn !== null &&
      bill.dueDate >= addDays(today, -365),
  );
  const onTime = considered.filter((bill) => (bill.paidOn as string) <= bill.dueDate).length;
  const months = monthSeries(today, monthCount).map((month) => ({
    month,
    satang: bills.filter((bill) => bill.statementDate.startsWith(month)).reduce((total, bill) => total + bill.fullDueSatang, 0),
  }));
  const byCard = new Map<string, InsightBill[]>();
  for (const bill of outstanding) {
    const list = byCard.get(bill.cardId) ?? [];
    list.push(bill);
    byCard.set(bill.cardId, list);
  }
  const outstandingTotal = outstanding.reduce((total, bill) => total + bill.remainingSatang, 0);
  const perCard = [...byCard.entries()].map(([cardId, rows]) => {
    const first = rows[0];
    const amount = rows.reduce((total, bill) => total + bill.remainingSatang, 0);
    return {
      cardId,
      issuer: first?.issuer ?? 'kbank',
      issuerNameEn: first?.issuerNameEn ?? '',
      last4: first?.last4 ?? '',
      outstandingSatang: amount,
      share: outstandingTotal === 0 ? 0 : Math.round((amount / outstandingTotal) * 1000) / 1000,
    };
  });
  const latestByCard = new Map<string, InsightBill>();
  for (const bill of bills) {
    const current = latestByCard.get(bill.cardId);
    if (!current || bill.statementDate > current.statementDate) latestByCard.set(bill.cardId, bill);
  }
  const utilisation = [...latestByCard.values()]
    .filter((bill) => bill.creditLimitSatang && bill.creditLimitSatang > 0)
    .map((bill) => ({
      cardId: bill.cardId,
      last4: bill.last4,
      issuer: bill.issuer,
      limitSatang: bill.creditLimitSatang as number,
      statementSatang: bill.fullDueSatang,
      ratio: Math.round((bill.fullDueSatang / (bill.creditLimitSatang as number)) * 1000) / 1000,
    }));
  return {
    today,
    outstandingSatang: outstandingTotal,
    dueThisMonthSatang: dueThisMonth.reduce((total, bill) => total + bill.remainingSatang, 0),
    cycle: {
      paidSatang: paidCycle.reduce((total, bill) => total + bill.paidSatang, 0),
      unpaidSatang: unpaidCycle.reduce((total, bill) => total + bill.remainingSatang, 0),
      paidCount: paidCycle.length,
      unpaidCount: unpaidCycle.length,
    },
    onTimeRate: considered.length === 0 ? null : Math.round((onTime / considered.length) * 1000) / 1000,
    months,
    perCard,
    upcoming: outstanding
      .slice()
      .sort((left, right) => (left.dueDate < right.dueDate ? -1 : 1))
      .slice(0, 8)
      .map((bill) => ({
        statementId: bill.id,
        dueDate: bill.dueDate,
        remainingSatang: bill.remainingSatang,
        status: bill.status,
        issuer: bill.issuer,
        last4: bill.last4,
      })),
    utilisation,
  };
}

function monthSeries(today: string, count: number): string[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const months: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - offset, 1));
    months.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return months;
}

export function toInsightBill(
  bill: BillRef,
  payments: readonly BillPayment[],
  today: string,
): InsightBill {
  const status = billStatus(bill, payments, today);
  const paid = paidSatang(bill.id, payments);
  const applied = payments
    .filter((payment) => payment.statementId === bill.id && payment.state === 'applied')
    .sort((left, right) => (left.paidOn < right.paidOn ? 1 : -1));
  return {
    ...bill,
    status,
    paidSatang: paid,
    remainingSatang: Math.max(0, bill.fullDueSatang - paid),
    dueBucket: dueBucket(bill.dueDate, today),
    paidOn: applied[0]?.paidOn ?? null,
  };
}
