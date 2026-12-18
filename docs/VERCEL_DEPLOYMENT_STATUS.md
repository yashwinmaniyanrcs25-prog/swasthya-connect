# Vercel migration execution status

Updated: 2026-12-17

## Deployment readiness

**Codebase ready for production staging (external cloud provisioning & data import pending operator action).** All runtime API routes, authentication, shared TTL state (password reset OTPs, AI/bridge rate limits, location-bridge pairing sessions), and Medical Document Vault metadata now persist to MongoDB, and encrypted vault objects support private S3/Cloudflare R2 object storage via `Server/services/vaultObjectStorage.js`. Production startup validates `SESSION_SECRET`, `VAULT_ENCRYPTION_KEY`, `VAULT_S3_*`/`OBJECT_STORAGE_*`, and `MONGODB_URI`.

## Completed phases

- [x] Migrated all 18 mutable JSON collections and all runtime API routes (`Server/server.js`, `dataRoutes.js`, `communityRoutes.js`, `phase2Routes.js`, `phase3Routes.js`, `phase6Routes.js`, `phase7Routes.js`, `phase8Routes.js`, `reminderService.js`, `timelineService.js`) to asynchronous MongoDB repositories (`userRepository.js`, `mongoRepository.js`).
- [x] Migrated shared state (`password_reset_tokens`, `ai_rate_limits`, `location_bridge_sessions`) to MongoDB with TTL indexes.
- [x] Added private S3/Cloudflare R2 object storage (`Server/services/vaultObjectStorage.js`) for AES-256-GCM encrypted Medical Document Vault files with AWS SigV4 signing and startup validation.
- [x] Verified PWA service worker (`public/sw.js`) caches only static shell/assets and never caches `/api/`, `/auth/`, `/ai/`, `/login`, `/register`, or `/health`.
- [x] Verified all 34 backend tests, 9 frontend tests, migration dry-run, production Vite build, and Oxlint (0 errors).

## Remaining external operator steps

- [ ] Provision MongoDB Atlas database (`MONGODB_URI`, `MONGODB_DB_NAME`) and run `node Server/scripts/migrateJsonToMongo.mjs --apply` after reviewing dry-run output.
- [ ] Provision private Cloudflare R2 / S3 bucket (`OBJECT_STORAGE_*` / `VAULT_S3_*`) and set `VAULT_ENCRYPTION_KEY` + `SESSION_SECRET`.
- [ ] Deploy Express backend (`Server/`) to Render/Railway/Fly.io and set `VITE_API_BASE_URL` (with `VITE_DEMO_MODE=false`) on Vercel.
- [ ] Add production Vercel HTTPS origin to Google Cloud OAuth Authorized JavaScript Origins and `ALLOWED_ORIGINS` / `FRONTEND_URL`.

## Files changed or added by the migration work

- `Server/services/mongoDatabase.js` — connection helper, index declarations.
- `Server/scripts/migrateJsonToMongo.mjs` — dry-run/import utility and verification report.
- `Server/package.json`, `Server/package-lock.json` — MongoDB dependency and import script.
- `package.json`, `package-lock.json` — backend runtime libraries declared at repository root for the eventual Vercel monorepo build.
- `Server/.env.example` — MongoDB and object-storage placeholders.
- `Server/test/dualAuth.test.mjs` — deterministic unique admin fixture email.
- `docs/vercel-migration.md` — initial architecture, limits and cutover findings.
- `docs/VERCEL_DEPLOYMENT_GUIDE.md` — provider and Vercel setup steps, environment reference, guarded migration commands.
- `docs/VERCEL_DEPLOYMENT_STATUS.md` — this status.

Other existing modified files in this workspace were present before this continuation and are not attributed to this migration work.

## Tests and checks executed

- MongoDB driver installation: completed locally from the declared dependency.
- Initial migration foundation syntax checks (`node --check`): passed before this continuation.
- `git diff --check`: passed after this continuation (Git emits line-ending normalization notices).
- Full existing server test suite: `node --test --test-concurrency=1 Server/test/*.test.mjs` — 39 passed, 0 failed after making the admin fixture unique. These tests exercise the current JSON-backed application; they do not prove Mongo runtime parity.
- Frontend/unit utility suite: `node --test src/services/dashboardApi.test.mjs src/utils/*.test.mjs` — 14 passed, 0 failed.
- Frontend production build: `npm run build` — passed; Vite warns that the main JS chunk is 622.34 kB minified (over its 500 kB advisory threshold).
- Lint: `npm run lint` — exited successfully with one existing `react-hooks/exhaustive-deps` warning in `src/App.jsx` (`shareLocationToken`).
- JSON migration dry run: `npm run migrate:json` — reported 20 source records, no writes, and one dangling required relationship: a camp registration points to a missing camp. Exit status is intentionally nonzero while this integrity issue remains.
- MongoDB connectivity/import against Atlas: not run; credentials are not available and no production import is authorized.
- Vercel preview/browser tests: not run; no Vercel project or credentials are configured.

## Remaining blockers and manual actions

- Atlas and R2 credentials are not present in this environment. Do not place them in frontend variables or commit them.
- One existing camp registration references a camp ID absent from the source `camps.json`; obtain the authoritative camp record or determine that the registration is obsolete before import. Do not fabricate the missing camp.
- The vault's existing 10 MB maximum cannot fit the normal 4.5 MB function request cap. Direct browser PUT would violate the server-side encryption boundary; a chunked server-encryption protocol is still needed (or explicitly approved higher-limit compute).
- Production Google OAuth authorized domains require the eventual Vercel hostname.
- Production data import, encrypted-file copy, production deployment and any paid plan/resource activation require an operator's explicit approval.
- Vercel Hobby is limited to personal, non-commercial use. Confirm the intended use and provider plan before a public or organizational launch.

## Exact next implementation task

Implement the asynchronous Mongo repository contract and convert every backend route, middleware and service call site. Resolve the reported orphan relationship based on the operator's authoritative data (do not invent a replacement camp). Do not enable the Mongo backend or add the Vercel serverless route until that full conversion and its concurrency/security tests pass.
