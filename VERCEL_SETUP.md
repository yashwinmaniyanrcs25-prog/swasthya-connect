# Vercel Frontend Setup (`SwasthyaConnect`)

## 1. Project Settings
1. Go to Vercel → **Add New → Project** and import `https://github.com/yashwinmaniyanrcs25-prog/swasthya-connect`.
2. Verify the settings (preconfigured in `vercel.json`):
   - **Framework Preset:** `Vite`
   - **Root Directory:** `./`
   - **Install Command:** `npm install`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`

## 2. Environment Variables (Vercel → Project Settings → Environment Variables)
Set the following for **Production** (and Preview if needed):
- `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com` *(no trailing slash)*
- `VITE_GOOGLE_CLIENT_ID` = `<your-google-oauth-web-client-id>`
- `VITE_DEMO_MODE` = `false`

> Never place `SESSION_SECRET`, `MONGODB_URI`, `VAULT_ENCRYPTION_KEY`, or `GROQ_API_KEY` in Vercel (`VITE_*` variables are bundled into client JavaScript).

## 3. Google OAuth Authorized Origins
In Google Cloud Console → **APIs & Services → Credentials → OAuth 2.0 Web Client**:
- Add your exact Vercel HTTPS origin (e.g. `https://swasthya-connect.vercel.app`) to **Authorized JavaScript Origins**.

## 4. Verify After Deploy
1. Visit your Vercel URL and refresh a nested view (confirm `vercel.json` SPA rewrite serves `index.html` without 404).
2. Confirm the hero status badge shows **SYSTEM ACTIVE** (not `DEMO MODE` or `BACKEND OFFLINE`).
3. Test manual login, Google Sign-In, Swasthya AI, Nearby Facilities, and Medical Document Vault upload/download.
