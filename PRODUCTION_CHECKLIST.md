# SwasthyaConnect Production Launch Checklist

## Security & Secrets
- [ ] Fresh `SESSION_SECRET` (32+ bytes) generated and set in Render (never reuse test secrets).
- [ ] Fresh `VAULT_ENCRYPTION_KEY` (64 hex chars / 32 bytes) generated and backed up securely offline.
- [ ] `.env` and `Server/.env` are excluded from Git (`.gitignore`).
- [ ] `VITE_DEMO_MODE=false` in Vercel Production environment variables.
- [ ] `ALLOWED_ORIGINS` and `FRONTEND_URL` match the exact HTTPS Vercel origin.
- [ ] Google OAuth Web Client ID includes the live Vercel HTTPS origin in Authorized JavaScript Origins.

## Database & Vault
- [ ] MongoDB Atlas `swasthya_connect` contains migrated data (21 records across 18 collections).
- [ ] `VAULT_STORAGE_PROVIDER=gridfs` set in Render (no local disk or paid S3/R2 required).
- [ ] Atlas M0 storage usage monitored (< 512 MB).

## Functional Verification on Live URLs
- [ ] `GET https://<render-url>/health` returns `200 OK`.
- [ ] Community Member registration, manual login, Google Sign-In, and logout work.
- [ ] Health Worker approval gate and Admin dashboard work.
- [ ] Medical Document Vault upload (AES-256-GCM + GridFS), download, and delete work; cross-user download returns `403`.
- [ ] Swasthya AI returns structured guidance and triggers `Call 112` emergency alert on red-flag symptoms.
- [ ] PWA installs cleanly and never caches `/api/`, `/auth/`, `/ai/`, or private documents.
