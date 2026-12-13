import { draftSchema, type Draft, type IssuerId, type Network } from '../domain';

const TOTAL_LABELS = ['total amount due', 'total due', 'new balance', 'ยอดเงินที่ต้องชำระ', 'ยอดรวม', 'ยอดที่ต้องชำระ'];
const MIN_LABELS = ['minimum payment', 'minimum due', 'minimum amount', 'ยอดชำระขั้นต่ำ', 'ยอดขั้นต่ำ'];
const DUE_LABELS = ['payment due date', 'due date', 'วันครบกำหนด'];
const STATEMENT_LABELS = ['statement date', 'วันสรุปยอด', 'วันที่ตัดรอบ'];

/**
 * Rule-based reader for text already extracted from a statement.
 * Returns null when a required field is missing. Amounts are never guessed.
 */
export function parseIssuerStatement(issuer: IssuerId, text: string): Draft | null {
  const last4 = matchLast4(text);
  const statementDate = matchLabeledDate(text, STATEMENT_LABELS);
  const dueDate = matchLabeledDate(text, DUE_LABELS);
  const full = matchLabeledAmount(text, TOTAL_LABELS);
  const min = matchLabeledAmount(text, MIN_LABELS);
  if (!last4 || !statementDate || !dueDate || full === null || min === null) return null;
  const network = /mastercard/i.test(text) ? 'mastercard' : 'visa';
  const periodEnd = statementDate;
  const periodStart = shiftMonth(statementDate, -1);
  const parsed = draftSchema.safeParse({
    issuer,
    last4,
    network: network satisfies Network,
    periodStart,
    periodEnd,
    statementDate,
    dueDate,
    fullDueSatang: full,
    minDueSatang: min,
  });
  return parsed.success ? parsed.data : null;
}

function matchLast4(text: string): string | null {
  const labeled = text.match(/(?:ending|ลงท้าย|xx+|\*{2,}|x{2,})\s*(\d{4})\b/i);
  return labeled?.[1] ?? null;
}

function matchLabeledDate(text: string, labels: readonly string[]): string | null {
  const lower = text.toLowerCase();
  for (const label of labels) {
    const at = lower.indexOf(label.toLowerCase());
    if (at < 0) continue;
    const window = text.slice(at, at + label.length + 40);
    const iso = window.match(/(20\d{2})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const slash = window.match(/(\d{1,2})[/-](\d{1,2})[/-](20\d{2})/);
    if (slash?.[1] && slash[2] && slash[3]) {
      return `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`;
    }
  }
  return null;
}

function matchLabeledAmount(text: string, labels: readonly string[]): number | null {
  const lower = text.toLowerCase();
  for (const label of labels) {
    const at = lower.indexOf(label.toLowerCase());
    if (at < 0) continue;
    const window = text.slice(at + label.length, at + label.length + 40);
    const amount = window.match(/(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/);
    if (!amount?.[1]) continue;
    const baht = Number(amount[1].replace(/,/g, ''));
    const frac = (amount[2] ?? '').padEnd(2, '0');
    if (!Number.isInteger(baht) || frac.length !== 2) continue;
    return baht * 100 + Number(frac);
  }
  return null;
}

function shiftMonth(iso: string, delta: number): string {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(day, last);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}-${String(clamped).padStart(2, '0')}`;
}
