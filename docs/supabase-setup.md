# Supabase setup for Billo

Create a Supabase project, apply migrations, then point the Node API and Flutter app at it. Demo mode (`DEMO_MODE=true`) still runs without Supabase.

## 1. Create the project

1. Open [https://supabase.com/dashboard](https://supabase.com/dashboard) and create a project (region close to Bangkok is fine).
2. Wait until the database is ready.
3. In **Project Settings → API**, copy:
   - Project URL → `SUPABASE_URL`
   - `anon` `public` key → `SUPABASE_ANON_KEY` (mobile only)
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (API only; never ship in the app)
4. In **Project Settings → API → JWT Settings**, copy the JWT secret → `SUPABASE_JWT_SECRET` (API verifies Bearer tokens with this).
5. In **Project Settings → Database**, copy the connection string (URI) → `DATABASE_URL`. Prefer the pooled URI for the Node process if Supabase shows one.

## 2. Apply migrations

In the SQL editor (or with the Supabase CLI), run in order:

1. `supabase/migrations/0001_billo.sql`
2. `supabase/migrations/0002_gmail.sql`
3. `supabase/migrations/0003_bill_status.sql`
4. `supabase/migrations/0004_profiles_auth.sql`

CLI example (from the repo root, after `supabase link`):

```bash
supabase db push
```

Gmail and ledger tables keep RLS enabled with **no** client policies. The Node API uses `DATABASE_URL` (service connection), not the anon key.

## 3. Enable Google Auth in Supabase

1. Supabase **Authentication → Providers → Google**: enable it.
2. Use the same Google Cloud OAuth **Web client** id/secret as the API (`GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET`).
3. Add the Supabase callback URL that the dashboard shows (usually `https://<project-ref>.supabase.co/auth/v1/callback`) to the Web client’s authorized redirect URIs in Google Cloud Console.
4. Keep the separate mobile OAuth clients (Android / iOS) from `docs/gmail-setup.md` for Google Sign-In on device.

Sign-in gives Billo a **user id** (`auth.users.id`). Connecting Gmail is a second step that stores an encrypted **refresh token** so the daily cron can read mail offline.

## 4. API `.env`

```bash
DEMO_MODE=false
DATABASE_URL=postgresql://...
GMAIL_REPOSITORY=postgres
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_JWT_SECRET=
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=
TOKEN_ENCRYPTION_KEY=   # 32-byte base64
GMAIL_SYNC_ENABLED=true
GMAIL_SYNC_MODE=daily
GMAIL_DAILY_CRON_HOUR=6
GMAIL_DAILY_CRON_MINUTE=0
CRON_SECRET=            # for POST /v1/internal/gmail/daily-sync
```

`DEMO_MODE=false` refuses to start unless those pieces are set. Tokens stay encrypted at rest; the API never returns them.

## 5. Flutter dart-defines

```bash
flutter run \
  --dart-define=API_BASE=https://YOUR_API \
  --dart-define=SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=YOUR_ANON_KEY \
  --dart-define=GOOGLE_SERVER_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com \
  --dart-define=GOOGLE_IOS_CLIENT_ID=YOUR_IOS_CLIENT_ID.apps.googleusercontent.com \
  --dart-define=REQUIRE_AUTH=true
```

Flow on device:

1. **Sign in with Google** → Supabase Auth session (Bearer token on every API call).
2. **Connect Gmail** → `gmail.readonly` server auth code → API stores refresh token under that user’s id.
3. Daily cron loads users whose `statement_day` window includes today and refreshes Gmail with those tokens.

## 6. Daily cron options

**In-process (default):** `GMAIL_SYNC_ENABLED=true` and `GMAIL_SYNC_MODE=daily` run once per Asia/Bangkok day at `GMAIL_DAILY_CRON_HOUR`.

**External scheduler:** hit the API once a day:

```bash
curl -X POST https://YOUR_API/v1/internal/gmail/daily-sync \
  -H "X-Billo-Cron-Secret: $CRON_SECRET"
```

Only users with an expected statement window today are synced.
