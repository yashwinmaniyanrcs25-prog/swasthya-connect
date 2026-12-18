# SwasthyaConnect — Free-Tier Production Deployment Guide

SwasthyaConnect uses a 100% free-tier production architecture with zero credit-card-required services, persistent MongoDB Atlas storage, and encrypted MongoDB GridFS medical document storage.

## Architecture Overview

| Layer | Provider | Plan & Cost | Notes |
|---|---|---|---|
| **Frontend (React 19 + Vite)** | **Vercel** | Hobby (\$0/month) | 100 GB Fast Data Transfer/mo, 1M CDN requests/mo, SPA routing via `vercel.json`. |
| **Backend (Node.js + Express)** | **Render** | Free Web Service (\$0/month) | 750 free instance hours/mo, sleeps after 15 min idle (30–60s cold start), configured via `render.yaml`. |
| **Database & Encrypted Vault** | **MongoDB Atlas** | M0 Shared Cluster (\$0/month) | 512 MB shared storage across 18 collections + TTL state + `medical_vault` GridFS chunks. |
| **AI Guidance** | **Groq** | Free Tier (\$0/month) | Rate-limited via MongoDB-backed `ai_rate_limits` + deterministic emergency screening. |
| **Maps & Directory** | **Leaflet + OpenStreetMap** | Free Public Tiles / Local Extract | Bundled `Server/data/osm-healthcare-directory.json`; Nominatim restricted to manual searches. |

## Important Free-Tier Limitations
- **Render Sleep (15 min idle):** After 15 minutes with no inbound requests, Render spins down the backend. The first request after idle takes ~30–60 seconds to wake up.
- **Render Ephemeral Filesystem:** Local files are wiped on spin-down/redeploy. All runtime state and encrypted Medical Document Vault files are stored in MongoDB Atlas + GridFS (`VAULT_STORAGE_PROVIDER=gridfs`).
- **MongoDB Atlas M0 Storage (512 MB):** GridFS chunks (`255 KB` per chunk) and Base64/BSON overhead share the 512 MB quota with all 18 collections and indexes.
- **Vercel Hobby Non-Commercial Policy:** Restricted to personal, academic, and non-commercial projects.

## Related Guides
- [VERCEL_SETUP.md](./VERCEL_SETUP.md) — Frontend deployment steps on Vercel.
- [BACKEND_HOSTING_SETUP.md](./BACKEND_HOSTING_SETUP.md) — Express backend deployment on Render.
- [PRODUCTION_CHECKLIST.md](./PRODUCTION_CHECKLIST.md) — Pre-launch security and verification checklist.
