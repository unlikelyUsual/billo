import { syncWindow } from './statementDay';
import type { GmailRepository } from './repository';

/**
 * Users with a Gmail connection and at least one card whose expected statement
 * window includes `today` (Asia/Bangkok civil date YYYY-MM-DD).
 */
export async function listDueUserIds(
  repo: GmailRepository,
  today: string,
  missingAfterDays: number,
): Promise<string[]> {
  const due: string[] = [];
  for (const connection of await repo.listConnections()) {
    const cards = await repo.listCards(connection.userId);
    for (const card of cards) {
      if (card.statementDay === null) continue;
      const dates = await repo.statementDates(connection.userId, card.id);
      const window = syncWindow({
        today,
        statementDay: card.statementDay,
        statementDates: dates,
        missingAfterDays,
      });
      if (window !== 'wait') {
        due.push(connection.userId);
        break;
      }
    }
  }
  return due;
}
