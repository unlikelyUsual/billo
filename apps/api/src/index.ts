import path from 'node:path';

import { assertProductionReady, loadAuthConfig } from './auth';
import { buildApp } from './app';
import { isRealDate } from './domain';
import { loadEnvFile } from './env';
import { startGmailDailyCron, startGmailScheduler } from './gmail/scheduler';

loadEnvFile(path.resolve(__dirname, '../../../.env'));

function main(): void {
  try {
    assertProductionReady(loadAuthConfig());
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Invalid production config';
    console.error(message);
    process.exit(1);
  }
  const port = Number(process.env.API_PORT ?? 4317);
  const host = process.env.API_HOST ?? '0.0.0.0';
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('API_PORT must be an integer port.');
    process.exit(1);
  }
  const today = process.env.DEMO_TODAY;
  if (today && !isRealDate(today)) {
    console.error('DEMO_TODAY must be a real YYYY-MM-DD calendar date.');
    process.exit(1);
  }
  const app = buildApp(today ? { today, logger: false } : { logger: false });
  if (process.env.GMAIL_SYNC_ENABLED === 'true' && app.gmailSync) {
    const mode = (process.env.GMAIL_SYNC_MODE ?? 'daily').trim().toLowerCase();
    if (mode === 'interval') {
      const interval = Number(process.env.GMAIL_SYNC_INTERVAL_MS ?? 60 * 60 * 1000);
      startGmailScheduler(app.gmailSync, interval);
      console.log(`Gmail interval sync every ${interval}ms`);
    } else {
      const hour = Number(process.env.GMAIL_DAILY_CRON_HOUR ?? 6);
      const minute = Number(process.env.GMAIL_DAILY_CRON_MINUTE ?? 0);
      startGmailDailyCron(app.gmailSync, { hourBangkok: hour, minuteBangkok: minute });
      console.log(`Gmail daily cron at ${hour}:${String(minute).padStart(2, '0')} Asia/Bangkok`);
    }
  }
  app.listen({ port, host }).then(
    (address) => {
      const demo = loadAuthConfig().demoMode;
      console.log(`Billo API listening on ${address} (${demo ? 'demo' : 'supabase'} mode)`);
    },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Failed to start';
      console.error(message);
      process.exit(1);
    },
  );
}

const entry = process.argv[1] ?? '';
if (entry.endsWith('index.ts') || entry.endsWith('index.js')) {
  main();
}
