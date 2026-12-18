# Render Backend Setup (`SwasthyaConnect API`)

## 1. Service Configuration (`render.yaml`)
Create a **Web Service** on Render (Free plan) connected to your GitHub repo:
- **Plan:** `Free` (no credit card required; 750 hours/month workspace limit; sleeps after 15 min idle)
- **Root Directory:** `Server`
- **Build Command:** `npm install`
- **Start Command:** `npm start` *(runs `node server.js`)*
- **Health Check Path:** `/health`

## 2. Required Backend Environment Variables
Set these in Render → **Environment** (never commit values to Git):
- `NODE_ENV` = `production`
- `MONGODB_URI` = `<your-mongodb-atlas-srv-connection-string>`
- `MONGODB_DB_NAME` = `swasthya_connect`
- `VAULT_STORAGE_PROVIDER` = `gridfs`
- `SESSION_SECRET` = `<64-hex-char random secret>`
- `VAULT_ENCRYPTION_KEY` = `<64-hex-char (32-byte) AES-256-GCM key>`
- `GROQ_API_KEY` = `<your-groq-api-key>`
- `GROQ_MODEL` = `llama-3.3-70b-versatile`
- `GOOGLE_CLIENT_ID` = `<your-google-oauth-web-client-id>`
- `FRONTEND_URL` = `https://<your-vercel-app>.vercel.app`
- `ALLOWED_ORIGINS` = `https://<your-vercel-app>.vercel.app`
- `WORKER_REQUIRE_APPROVAL` = `true`

Generate fresh production secrets locally with:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 3. MongoDB Atlas Network Access
In MongoDB Atlas → **Network Access**:
- Render free-tier outbound IPs are dynamic. Add `0.0.0.0/0` (or Render's published outbound CIDR list if you prefer IP allowlisting) so Render can reach your Atlas cluster, protected by SCRAM authentication and TLS.

## 4. Verify Backend Health
```bash
curl https://<your-render-service>.onrender.com/health
# Expected: {"success":true,"status":"ok",...}
```
