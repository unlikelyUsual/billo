# Deploying the Billo API

The demo process is a normal Node server. It is not a Supabase Edge Function, and it should not be moved there when the data becomes real.

Edge Functions are a poor fit for a long-running Node process that syncs Gmail and keeps refresh tokens. Keep Supabase as Postgres and Auth. Keep this API as a separate Node service.

## What runs today

`npm run dev:api` or, after `npm run build:api`, `npm run start:api`. The process listens on `API_HOST` and `API_PORT` (default `0.0.0.0:4317`). `GET /health` returns `{ "ok": true }`.

`DEMO_MODE` unset or `true` keeps the in-memory demo ledger. `DEMO_MODE=false` starts only when Supabase/Postgres and Gmail secrets are configured (see `docs/supabase-setup.md`).

The demo ledger is in memory. One process is the whole demo. Restarting it drops imported bills and manual marks. Gmail tokens and detected payments move to Postgres when `GMAIL_REPOSITORY=postgres`. Billo does not send payments.

## With Supabase

1. Create a Supabase project and apply all files under `supabase/migrations/` (through `0004_profiles_auth.sql`).
2. Put `DATABASE_URL`, `SUPABASE_JWT_SECRET`, and the Google/token secrets on the API only. Set `GMAIL_REPOSITORY=postgres` and `DEMO_MODE=false`.
3. Give the mobile app `SUPABASE_URL` + anon key for Auth, never the service role.
4. Ledger/Gmail tables stay RLS-denied to clients; the Node process uses `DATABASE_URL`. Profiles allow each user to read their own row.
5. Enable `GMAIL_SYNC_ENABLED=true` for the Asia/Bangkok daily cron, or call `POST /v1/internal/gmail/daily-sync` with `X-Billo-Cron-Secret`.
6. Terminate TLS at the reverse proxy. Delete `usesCleartextTraffic` from the Android manifest and do not send the API over plain HTTP.

Do not log PAN, CVV, PDF passwords, refresh tokens, or the service role. The request hook already rejects card numbers and passwords. Keep that rejection in front of any parser.
