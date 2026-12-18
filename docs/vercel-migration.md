# SwasthyaConnect Vercel migration

Status: audit and data-import foundation. The current application is **not yet safe to deploy as a Vercel serverless API**. Do not set production traffic to it until the request handlers have been migrated to await database operations and the deployment checklist below is complete.

## Current architecture findings

- Vite/React client lives at the repository root. Express API and its separate dependency manifest live under `Server/`.
- `Server/server.js` owns authentication, AI, and health endpoints and calls `app.listen()` at module load. It is not exported as a serverless handler yet.
- Eight route modules read and rewrite whole JSON arrays using synchronous `readCollection` / `writeCollection`; these read-modify-write patterns are unsafe across concurrent serverless invocations.
- There are 18 mutable JSON collections. The latest local dry run found 20 source records (6 users, 9 notifications, 2 reminders, and one each in facilities, camp registrations, and family profiles; the remaining mutable collections are empty). These are local workspace counts, not a promise of production data completeness.
- `health_education_articles.json` and `osm-healthcare-directory.json` are file-backed read data outside the 18 mutable collections. Both must be included in the final deployment bundle or moved to MongoDB. The OSM update script writes local files, which cannot be treated as persistent Vercel storage.
- Password reset state, AI rate buckets, location pairing state, and geocoding cache use process memory. Those cannot be relied on across cold starts or parallel instances.
- Vault ciphertext currently goes to a local private directory. Vercel function filesystems are ephemeral; only the function bundle is available as read-only deployment content. The current upload endpoint accepts up to 11 MB, which exceeds the ordinary function body limit.
- Root `.env` and `Server/.env` exist locally; their contents were not read. Keep them untracked and configure server-side variables in Vercel. Only `VITE_*` client variables are compiled into the frontend.

## Mutable collection map

Existing `id` values should remain strings and references should remain the current string IDs. Each collection gets a unique index on `id`. Add application indexes after confirming actual field names against every record from the production export.

| Mongo collection | JSON source | Main ownership / lookup fields |
| --- | --- | --- |
| `users` | `Server/users.json` | unique `email`; `role`, account status |
| `facilities` | `Server/facilities.json` | `status`, `type` |
| `camps` | `Server/camps.json` | `status`, date |
| `reports` | `Server/reports.json` | `memberId`, `status`, `createdAt` |
| `health_records` | `Server/health_records.json` | `memberId`, `createdAt` |
| `notifications` | `Server/notifications.json` | `targetUserId`, `targetRole`, `createdAt` |
| `appointments` | `Server/appointments.json` | `memberId`, `workerId`, status/date |
| `camp_registrations` | `Server/camp_registrations.json` | `memberId`, `campId` |
| `reminders` | `Server/reminders.json` | `memberId`, `dueAt`, `status` |
| `feedback_complaints` | `Server/feedback_complaints.json` | `memberId`, `status`, `createdAt` |
| `family_profiles` | `Server/family_profiles.json` | `ownerMemberId` |
| `family_sharing_invitations` | `Server/family_sharing_invitations.json` | owner, invitee email, status |
| `family_access_permissions` | `Server/family_access_permissions.json` | owner and family profile IDs |
| `emergency_contacts` | `Server/data/emergency_contacts.json` | `memberId` |
| `health_awareness_campaigns` | `Server/data/health_awareness_campaigns.json` | status, start date |
| `health_campaign_registrations` | `Server/data/health_campaign_registrations.json` | campaign and member IDs |
| `admin_audit_logs` | `Server/data/admin_audit_logs.json` | actor and `createdAt` |
| `medical_documents` | `Server/data/medical_documents.json` | `ownerMemberId`, `uploadedAt` |

`Server/services/mongoDatabase.js` defines connection reuse and initial indexes. `Server/scripts/migrateJsonToMongo.mjs` validates all 18 source files before writing and upserts by the existing `id` with `$setOnInsert`. It is a dry run by default; `--apply` is explicit, reruns do not duplicate IDs or overwrite records already in Mongo, and no source JSON is edited or deleted.

## Target design and required follow-up

1. Replace whole-array file operations with asynchronous repository methods using filtered Mongo queries and atomic update operators. Convert every route and auth middleware call site to `await` those methods. Do not emulate synchronous file reads with a per-instance cache.
2. Add indexes based on verified query patterns and uniqueness rules. Use conditional updates for approvals, appointment transitions, quotas, invitation acceptance, and other contested state. Test concurrent requests before cutover.
3. Export `app` from `Server/server.js` without listening during imports; use a Vercel Node function entry point that imports the exported app. Make startup configuration validation run once and fail closed. Keep local `app.listen()` behind a direct-execution guard.
4. Move reset tokens/OTP data to a TTL collection; use a shared, atomic limiter (e.g. Mongo token buckets with TTL cleanup, or an explicitly selected KV provider) for login, reset, Google auth, and AI. A Mongo-backed limiter shares state but consumes M0 operations; a process `Map` is not an adequate production limiter.
5. Replace the location bridge `Map` with expiring, one-time records and authorize both ends of every pairing. Remove the module-level geocode cache or accept that it only warms one function instance.
6. Store AES-256-GCM encrypted blobs in a private Cloudflare R2 bucket with opaque object keys. Keep access mediated by authenticated API routes; never return public URLs. **Do not presign a browser PUT of plaintext:** that would put unencrypted health files in object storage and violate the current server-side key boundary. The existing 10 MB upload exceeds the ordinary 4.5 MB Vercel request limit. A free-plan-compatible path needs a reviewed chunked upload protocol in which each sub-limit chunk is encrypted by the server with AES-256-GCM and independently authenticated, with a versioned container format, abort cleanup, ownership-bound upload sessions, quota reservation, and streaming authorized downloads. Preserve v1 decryption for existing ciphertext. Otherwise the documented 20 MiB Vercel beta requires 4 GB performance memory and must not be assumed available in Hobby; any plan upgrade needs approval.
7. Use same-origin `/api` routing in production where possible. Set explicit production origins and reject unconfigured origins. Keep Google OAuth client ID public and configure the exact Vercel production domain in Google Identity Services; all OAuth secrets, Groq, Mongo, session, vault, R2, and email keys stay server-side.
8. Check `public/sw.js` before deployment: cache only static app shell and public health education. Never cache API responses, auth/session material, health data, or vault documents. Ensure Vercel rewrites client-side routes to `index.html` while `/api/*` goes to functions.
9. Use Vercel Hobby only for personal/non-commercial use. Its current terms exclude commercial use, so a real public health service or organizational use may require a paid Vercel plan even at low traffic.

### Feature parity checklist

Every feature below depends on its associated data access and authorization being migrated, not merely on serving the UI:

- Registration/login, worker approval, admin auth, and Google Sign-In: users, password/reset state, role checks, session secret, explicit OAuth origins.
- Appointments, health records/timeline, family profiles/sharing, reminders, camps/registrations, feedback/complaints, notifications, and admin metrics: Mongo repositories, preserved IDs, indexes, ownership checks, race-safe writes.
- Healthcare discovery: ship or migrate the OSM directory and remove reliance on local writes; respect public OSM/Nominatim/Overpass rate and usage policies.
- Emergency assistance and trusted contacts: persistent owner-scoped records and careful handling of private location/contact data.
- Groq AI/emergency screening: server-only key, shared abuse limits, short function duration, no health content in logs.
- Vault: encrypted R2 objects, server-side key, ownership checks, size-limited upload/download, private cache headers.
- Education and PWA: bundled or database-backed public articles, SPA fallback, static-only service worker caching.

No feature has been removed or mocked in this migration foundation. Feature parity is not yet verified because the repository still uses local JSON persistence and ephemeral in-memory state.

## Free-tier and operational limits checked 2026-12-15

- **MongoDB Atlas Free (M0):** 512 MB storage is listed in Atlas shared-tier guidance; 500 simultaneous connections, 100 operations/second, and a 32 MB in-memory sort limit are documented for Free clusters. Free clusters may pause after 30 days without connections. No backups/SLA should be assumed; budget external backups and test restore. A handful of small JSON collections may fit initially, but health records and vault metadata grow over time. Avoid unbounded full-collection reads.
- **Vercel Hobby:** personal, non-commercial use only. Current included figures list 1M function invocations, 100 GB fast data transfer, 4 CPU-hours, 360 GB-hours provisioned memory, and 6,000 build minutes. Overages generally stop access until the limit window resets; Hobby is not a safe assumption for a commercial/clinical deployment. Typical legacy function max is 60 seconds; Fluid Compute docs list up to 300 seconds for Hobby. Functions have a 250 MB uncompressed bundle cap.
- **Request/response sizes:** the usual Node function cap is 4.5 MB. Vercel announced an opt-in public beta for 20 MiB inbound bodies on Node/Bun/Python with Fluid Compute and 4 GB performance memory; this is not a safe free-tier baseline. The current 11 MB vault upload cannot be passed through the normal function request. Direct-to-object-storage upload is required for larger files. Function response body limits also make large downloads unsuitable for proxy buffering.
- **Vault upload design constraint:** direct browser-to-R2 PUT is not an acceptable workaround while the vault master key remains server-only, because it would store plaintext at rest unless the client-side key model changes. Use server-encrypted chunks or an approved higher-limit server runtime; this implementation has not yet chosen/deployed either path.
- **Cloudflare R2 Standard:** current free allowance is 10 GB-month storage, 1M Class A ops/month, 10M Class B ops/month, and free internet egress. Standard storage beyond allowance is listed at $0.0185/GB-month as of the current pricing page; operation overages are usage-based. Keep a billing alert and bucket access locked down. The free allowance is not an availability guarantee.
- **Database connections:** Atlas Free's 500-connection maximum is a cluster total, not a per-function quota. The driver connection promise is reused per warm function instance and pool capped at five here; serverless scale-out can still multiply pools. Load test and consider a lower pool if using many instances.
- **Cold start and timeouts:** functions can cold start, idle Atlas Free may pause, and external Groq/R2/Mongo calls share the request execution budget. AI, email, and OSM requests need explicit timeouts and graceful error responses. Background jobs and high-volume reminders are a poor fit for a low invocation/runtime budget.
- **Potential charges:** Atlas Free itself has no automatic M0 usage charge, but upgrading tiers, backup products, or related cloud resources can cost money. R2 usage above its free allowance is billed. Vercel Hobby cannot purchase ordinary overages; upgrading to Pro can incur usage charges. Groq free usage is separately rate-limited and can change; Resend/email, custom domains, and other vendors may introduce costs.

Limits can change. Recheck provider pages and the account plan before production setup:
[Atlas Free cluster limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/), [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Vercel function limits](https://vercel.com/docs/functions/limitations), [Vercel Hobby terms and limits](https://vercel.com/docs/limits), [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/).

## Environment variables to provision in Vercel

Server-only: `MONGODB_URI`, `MONGODB_DB_NAME`, `SESSION_SECRET`, `VAULT_ENCRYPTION_KEY`, `GROQ_API_KEY`, `GOOGLE_CLIENT_ID`, explicit `ALLOWED_ORIGINS`, and (after the R2 refactor) R2 account/access/bucket values. Do not prefix server secrets with `VITE_`. Client-side: only `VITE_GOOGLE_CLIENT_ID` if needed. `VITE_API_BASE_URL` should be empty for same-origin `/api` calls.

## Cutover gates

- Complete async data-access refactor and ensure no production request writes JSON/local files or depends on process-local state.
- Add Mongo/R2 integration tests for ownership, role restrictions, idempotency, and concurrent updates. Test import against a disposable database first; back up Atlas before cutover.
- Migrate existing vault files separately; the metadata importer does not copy encrypted blobs. Reconcile object count and checksums before switching reads.
- Verify CORS, production Google authorized origins, cookies/session behavior, PWA cache rules, Vercel rewrites, cron behavior, secrets, and provider quotas on a preview deployment.
- Review privacy, consent, retention, breach response, and applicable health-data obligations before storing real patient data. Free tiers are not a compliance certification or clinical availability commitment.
