import { addDays, isRealDate } from '../domain';

/** Most common statement day. Ties go to the day of the latest statement when that day is tied, otherwise the latest tied day. */
export function learnStatementDay(dates: readonly string[]): number | null {
  const valid = dates.filter((date) => isRealDate(date));
  if (valid.length === 0) return null;
  const counts = new Map<number, number>();
  let latest = valid[0] ?? '';
  for (const date of valid) {
    const day = Number(date.slice(8, 10));
    counts.set(day, (counts.get(day) ?? 0) + 1);
    if (date > latest) latest = date;
  }
  let bestCount = -1;
  const tied: number[] = [];
  for (const count of counts.values()) {
    if (count > bestCount) bestCount = count;
  }
  for (const [day, count] of counts) {
    if (count === bestCount) tied.push(day);
  }
  const latestDay = Number(latest.slice(8, 10));
  if (tied.includes(latestDay)) return latestDay;
  return Math.max(...tied);
}

export type SyncWindow = 'wait' | 'check' | 'missing';

/**
 * A card is checked from its expected day until N days later.
 * On day N after the expected day, with no statement dated in that month, it is missing.
 */
export function syncWindow(input: {
  today: string;
  statementDay: number;
  statementDates: readonly string[];
  missingAfterDays: number;
}): SyncWindow {
  if (!isRealDate(input.today) || input.missingAfterDays < 1) return 'wait';
  const year = Number(input.today.slice(0, 4));
  const month = Number(input.today.slice(5, 7));
  const monthKey = input.today.slice(0, 7);
  const arrived = input.statementDates.some((date) => date.startsWith(monthKey));
  if (arrived) return 'wait';
  const expected = clampDay(year, month, input.statementDay);
  const missingOn = addDays(expected, input.missingAfterDays);
  if (input.today < expected) return 'wait';
  if (input.today < missingOn) return 'check';
  return 'missing';
}

function clampDay(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clamped = Math.min(Math.max(day, 1), last);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}
