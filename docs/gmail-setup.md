# Connect Gmail to Billo

Billo reads credit-card statement mail with the restricted Gmail scope `https://www.googleapis.com/auth/gmail.readonly`. Household identity is Supabase Auth (Google sign-in); mailbox access is a **second** consent. The mobile app asks Google for a **server auth code**. The API exchanges that code with `googleapis` / `google-auth-library`, stores the refresh token encrypted (AES-256-GCM) under the Supabase user id, and never sends the token back to the phone. The daily cron uses that refresh token offline — see `docs/supabase-setup.md`.

The demo ledger keeps working when these values are empty. Connect, sync, and push then return `gmail_not_configured` or `gmail_push_not_configured`.

## Google Cloud project

1. Create or choose a project in Google Cloud Console.
2. Enable the **Gmail API**.
3. Configure the OAuth consent screen as **External**.
4. Add the scope `https://www.googleapis.com/auth/gmail.readonly` and the non-sensitive scopes needed for the sign-in button (`openid`, `email`, `profile` are requested by Google Sign-In itself).
5. While the app is unverified, add every Google account that will connect under **Test users**. Unverified apps are capped at **100 test users** and show a warning. Scopes cannot be used by the public until verification finishes.
6. `gmail.readonly` is a **restricted** scope. Before a public launch Google requires OAuth verification and a security assessment (CASA). The assessment is renewed on Google's yearly cycle. Do not request `gmail.modify` or send scopes.
7. Create OAuth clients:
   - **Web application** — this is the server client. Its id is `GOOGLE_OAUTH_CLIENT_ID` and its secret is `GOOGLE_OAUTH_CLIENT_SECRET`. The mobile app passes the same id as `GOOGLE_SERVER_CLIENT_ID` so Google will mint a server auth code.
   - **Android** — package name `com.billo.demo`. Add the SHA-1 of the keystore you run with. Debug SHA-1: `cd apps/mobile/android && ./gradlew signingReport`.
   - **iOS** — bundle id `com.billo.demo`. Copy the iOS client id.

## App config

API (`.env`, never commit it):

```bash
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=
TOKEN_ENCRYPTION_KEY=
GMAIL_REPOSITORY=
DATABASE_URL=
GMAIL_SYNC_ENABLED=false
GMAIL_SYNC_INTERVAL_MS=3600000
GMAIL_PUBSUB_TOPIC=
GMAIL_PUBSUB_VERIFICATION_TOKEN=
```

`TOKEN_ENCRYPTION_KEY` is 32 bytes of base64:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Leave `GMAIL_REPOSITORY` empty to keep tokens in process memory. Set `GMAIL_REPOSITORY=postgres` and `DATABASE_URL` (the Supabase Postgres connection string used by the Node process, not the anon key) after applying `supabase/migrations/0002_gmail.sql`. Row Level Security is on and there are no policies, so the anon key cannot read tokens. The API uses the database URL from the server only.

Mobile, at run time:

```bash
flutter run \
  --dart-define=API_BASE=http://127.0.0.1:4317 \
  --dart-define=GOOGLE_SERVER_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com \
  --dart-define=GOOGLE_IOS_CLIENT_ID=YOUR_IOS_CLIENT_ID.apps.googleusercontent.com
```

iOS also needs the client id in `apps/mobile/ios/Runner/Info.plist`:

- `GIDClientID` = the iOS client id (`....apps.googleusercontent.com`)
- `CFBundleURLSchemes` = the reversed client id (`com.googleusercontent.apps.` + the id prefix)

Replace the `REPLACE_WITH_IOS_CLIENT_ID` placeholders. Android does not embed the client id in a file; the Web client id is the dart-define above, and the Android OAuth client is matched by package name plus SHA-1.

## What sync does

Issuer sender and subject rules live in `packages/contracts/gmail-issuers.json`. A message is imported only when both a sender and a subject rule match, and only the PDF attachment is downloaded.

Many Thai banks password-protect that PDF. The app asks for a password per bank. It is encrypted at rest and is not returned by the API. PDF.js opens the file with that password. If a required field (last 4, statement date, due date, total due, minimum due) is not labeled in the text, the message is counted as unparsed and no amount is invented. The existing marked-sample parser is unchanged.

Each save is deduped by Gmail message id and by issuer + last 4 + statement period. After at least one statement, Billo stores that card's usual statement day. With `GMAIL_SYNC_ENABLED=true`, the process checks Gmail from that day until `missingAfterDays` (default 3) days later, using `historyId` when it has one. If the month's statement is still absent after that window, it records a `statement_missing` alert. The same check runs on **Sync now**.

## Gmail push

Optional. Create a Pub/Sub topic, grant `gmail-api-push@system.gserviceaccount.com` the Publisher role, and set `GMAIL_PUBSUB_TOPIC` to `projects/PROJECT/topics/TOPIC`. Point a push subscription at:

```text
https://YOUR_API/v1/gmail/push?token=YOUR_GMAIL_PUBSUB_VERIFICATION_TOKEN
```

The route rejects calls when the token is unset, so it is not an open webhook. Gmail watches expire after 7 days. Billo renews a watch when it is missing or inside the last day of that window.

Disconnect revokes the refresh token at Google and deletes the local ciphertext. If revoke fails, the local copy is still deleted; remove Billo from the Google Account permissions page as well.
