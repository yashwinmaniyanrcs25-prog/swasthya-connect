# SwasthyaConnect Vercel deployment guide

## Current state

This guide is a preparation checklist, not a claim that the repository is deployable today. The API still uses local JSON persistence and local encrypted vault files; Vercel functions cannot provide durable writable local storage. Follow the status in `docs/VERCEL_DEPLOYMENT_STATUS.md`; do not point production users at a deployment until the remaining migration gates are complete.

## Provider setup after implementation is complete

1. **MongoDB Atlas:** create a Free cluster in a supported region, create an application database user with access only to the SwasthyaConnect database, restrict network access to the narrowest practical egress range, and copy the `mongodb+srv://` connection string. Keep a separately secured data export/backup; a free cluster is not a backup or availability commitment.
2. **Cloudflare R2:** create a private Standard bucket with public access disabled. Create a bucket-scoped access key with only the required object permissions. Record account ID, endpoint, key ID, secret, and bucket name. Do not enable public bucket domains.
3. **Groq:** create/use an API key and check account usage limits. This key must be configured as a server variable only.
4. **Google Identity Services:** add the final Vercel production origin to the OAuth/Web client authorized JavaScript origins. Keep the client ID public; any OAuth client secret stays server-side if used.
5. **Resend (if password reset email is enabled):** verify a sender domain and set a valid from address. Without a verified sender and API key, password-reset email delivery is not production-ready.

## Vercel project settings (once serverless conversion is complete)

1. Import the repository into Vercel without authorizing any repository write or deploy automation beyond the intended project connection.
2. Use the repository root as the project root for the Vite frontend plus `/api` functions. Configure the production branch deliberately.
3. Build command: `npm run build`. Output directory: `dist`. Install command: `npm ci` at the repository root after the monorepo dependency/lockfile layout is finalized.
4. Add the documented SPA fallback and `/api/*` function routing only after the serverless entrypoint exists. Static routes must fall back to `index.html`; API routes must never be rewritten to the SPA shell.
5. Add production environment variables through Project Settings → Environment Variables. Scope secrets to Production and Preview only as needed; never add them to `VITE_*` keys.
6. Deploy a Preview first. Verify `/api/health`, login/registration, role controls, Google Sign-In, AI, vault upload/download, direct SPA navigation, and service-worker behavior using non-production test data.
7. Configure Google authorized origin and explicit `ALLOWED_ORIGINS` to the actual production domain. Prefer same-origin API calls so browsers do not require permissive CORS.
8. Review function usage, Atlas storage/operations, R2 storage/operations, and Groq quotas. Set alerts where available. Do not enable paid upgrades without approval.
9. Production deployment and importing production data are operator actions. Back up first, review migration reports, and obtain approval before execution.

## Environment variable reference

All values below are examples/placeholders. Secrets are server-only. Never copy real values into source files or screenshots.

| Variable | Required | Scope | Purpose / where to obtain |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes in production | Server | Set by Vercel runtime; use `production` locally only for production-mode checks. |
| `MONGODB_URI` | Yes after DB cutover | Server secret | Atlas → Connect → Drivers; use a dedicated least-privilege database user. |
| `MONGODB_DB_NAME` | Yes after DB cutover | Server | Database name, e.g. `swasthya_connect`. |
| `SESSION_SECRET` | Yes | Server secret | Generate at least 32 random bytes using a trusted password/secret manager. Rotating it invalidates existing HMAC sessions. |
| `GOOGLE_CLIENT_ID` | Yes for Google Sign-In | Server configuration | Google Cloud OAuth Web client ID; also used in the browser as a public client ID. |
| `VITE_GOOGLE_CLIENT_ID` | Yes if frontend reads it | Public build value | Same public Google Web client ID. Never put a client secret here. |
| `GROQ_API_KEY` | Optional for AI; required to enable AI | Server secret | Groq console. Do not expose to Vite. |
| `GROQ_MODEL` | Optional | Server | Supported model name; verify availability in Groq console. |
| `FRONTEND_URL` | Yes if cross-origin CORS is used | Server | Exact frontend origin, e.g. `https://app.example.com`; omit trailing slash. |
| `ALLOWED_ORIGINS` | Yes in production | Server | Comma-separated exact origins. No wildcard. Include preview origins only when needed. |
| `RESEND_API_KEY` | Optional; needed for email delivery | Server secret | Resend API keys page. |
| `RESEND_FROM_EMAIL` | Optional with Resend; recommended | Server | Address on a verified sending domain, e.g. `SwasthyaConnect <care@example.com>`. |
| `OBJECT_STORAGE_ACCOUNT_ID` | Yes for R2 | Server | Cloudflare account overview. |
| `OBJECT_STORAGE_ACCESS_KEY_ID` | Yes for R2 | Server secret | Bucket-scoped R2 API token. |
| `OBJECT_STORAGE_SECRET_ACCESS_KEY` | Yes for R2 | Server secret | Shown when creating the scoped token; store securely. |
| `OBJECT_STORAGE_BUCKET` | Yes for R2 | Server | Private bucket name. |
| `OBJECT_STORAGE_ENDPOINT` | Yes for R2 | Server | S3 endpoint, `https://<account-id>.r2.cloudflarestorage.com`. |
| `VAULT_ENCRYPTION_KEY` | Yes if vault enabled | Server secret | 32-byte AES key encoded as 64 hexadecimal characters; preserve the existing production key when migrating files. |
| `VITE_API_BASE_URL` | No for same-origin | Public build value | Leave empty for same-origin `/api` requests. Never use localhost for production. |
| `AI_RATE_LIMIT_WINDOW_MS` | Optional | Server | Rate-limit window; final distributed limiter config depends on chosen repository implementation. |
| `AI_RATE_LIMIT_MAX` | Optional | Server | Max requests per window; set conservatively and monitor abuse. |
| `WORKER_REQUIRE_APPROVAL` | Optional | Server | Use `true` if new workers require administrator approval. |

Do not create fake production credentials. The server must validate required variables and their formats at startup; validation is pending until the integration is complete.

## Local commands

```powershell
cd Server
npm ci
npm run start
```

After the Mongo importer has a reviewed report and an operator approves the import, run it manually from `Server` with the Atlas variables available:

```powershell
npm run migrate:json
npm run migrate:json -- --apply
```

The first command is a dry run. The second performs insert-only upserts; do not run it against production until the cutover backup, report review, and explicit approval are complete. Existing encrypted vault blobs require a separate object migration and are not covered by the JSON importer.
