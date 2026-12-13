import { dueBucket, type DueBucket } from '../domain';
import type { StatementDto } from '../store';

type HomeShape = {
  demo: {
    today: string;
    timeZone: 'Asia/Bangkok';
    noRealMoney: true;
    currency: 'THB';
    amountUnit: 'satang';
  };
  totals: {
    openFullDueSatang: number;
    openMinDueSatang: number;
    openCount: number;
    dueSoonFullDueSatang: number;
    dueSoonCount: number;
    overdueFullDueSatang: number;
    overdueCount: number;
    pendingFullDueSatang: number;
    pendingCount: number;
    needsReviewCount: number;
  };
  bills: StatementDto[];
};

const rank: Record<DueBucket, number> = { overdue: 0, due_soon: 1, later: 2 };

export function mergeHome(demo: HomeShape, synced: readonly StatementDto[]): HomeShape {
  if (synced.length === 0) return demo;
  const bills = [...demo.bills, ...synced].sort((left, right) => {
    const byBucket = rank[left.dueBucket] - rank[right.dueBucket];
    if (byBucket !== 0) return byBucket;
    if (left.dueDate !== right.dueDate) return left.dueDate < right.dueDate ? -1 : 1;
    return left.id < right.id ? -1 : 1;
  });
  const open = bills.filter((bill) => bill.remainingSatang > 0);
  const dueSoon = open.filter((bill) => dueBucket(bill.dueDate, demo.demo.today) === 'due_soon');
  const overdue = open.filter((bill) => bill.status === 'overdue');
  return {
    demo: demo.demo,
    bills,
    totals: {
      openFullDueSatang: sum(open, (bill) => bill.remainingSatang),
      openMinDueSatang: sum(open, (bill) => bill.minDueSatang),
      openCount: open.length,
      dueSoonFullDueSatang: sum(dueSoon, (bill) => bill.remainingSatang),
      dueSoonCount: dueSoon.length,
      overdueFullDueSatang: sum(overdue, (bill) => bill.remainingSatang),
      overdueCount: overdue.length,
      pendingFullDueSatang: 0,
      pendingCount: 0,
      needsReviewCount: open.filter((bill) => bill.reviewState === 'needs_review').length,
    },
  };
}

function sum(items: readonly StatementDto[], pick: (bill: StatementDto) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}
