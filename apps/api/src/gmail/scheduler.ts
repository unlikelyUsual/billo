import { formatBangkokIso } from '../domain';
import type { GmailSyncService } from './sync';

export type DailyCronOptions = {
  /** Hour in Asia/Bangkok (0–23). Default 6. */
  hourBangkok?: number;
  /** Minute in Asia/Bangkok (0–59). Default 0. */
  minuteBangkok?: number;
  clock?: () => Date;
  /** Injected for tests. */
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
};

/**
 * Runs `runScheduled` once per Asia/Bangkok calendar day at the configured local time.
 * Uses refresh tokens stored on the server — no interactive login.
 */
export function startGmailDailyCron(
  service: GmailSyncService,
  options: DailyCronOptions = {},
): { stop: () => void } {
  const hour = clamp(options.hourBangkok ?? 6, 0, 23);
  const minute = clamp(options.minuteBangkok ?? 0, 0, 59);
  const clock = options.clock ?? (() => new Date());
  const setTimeoutFn = options.setTimeoutFn ?? setTimeout;
  const clearTimeoutFn = options.clearTimeoutFn ?? clearTimeout;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let lastRunDay: string | null = null;

  const tick = async (): Promise<void> => {
    if (stopped) return;
    const now = clock();
    const today = formatBangkokIso(now).slice(0, 10);
    if (lastRunDay !== today) {
      lastRunDay = today;
      try {
        await service.runScheduled();
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gmail daily sync failed';
        console.error(message);
      }
    }
    if (stopped) return;
    const delay = msUntilNextBangkokTime(clock(), hour, minute);
    timer = setTimeoutFn(() => {
      void tick();
    }, delay);
    if (typeof timer === 'object' && timer && 'unref' in timer) {
      (timer as NodeJS.Timeout).unref();
    }
  };

  const initialDelay = msUntilNextBangkokTime(clock(), hour, minute);
  timer = setTimeoutFn(() => {
    void tick();
  }, initialDelay);
  if (typeof timer === 'object' && timer && 'unref' in timer) {
    (timer as NodeJS.Timeout).unref();
  }

  return {
    stop: () => {
      stopped = true;
      if (timer !== null) clearTimeoutFn(timer);
    },
  };
}

/** @deprecated Prefer startGmailDailyCron. Kept for callers that want a fixed interval. */
export function startGmailScheduler(service: GmailSyncService, intervalMs: number): NodeJS.Timeout {
  const timer = setInterval(() => {
    service.runScheduled().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Gmail sync failed';
      console.error(message);
    });
  }, intervalMs);
  timer.unref();
  return timer;
}

export function msUntilNextBangkokTime(now: Date, hour: number, minute: number): number {
  const bangkokNow = bangkokParts(now);
  const next = new Date(
    Date.UTC(bangkokNow.year, bangkokNow.month - 1, bangkokNow.day, hour - 7, minute, 0, 0),
  );
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return Math.max(1_000, next.getTime() - now.getTime());
}

function bangkokParts(now: Date): { year: number; month: number; day: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? NaN);
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
  };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}
