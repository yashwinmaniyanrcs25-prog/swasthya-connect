# SwasthyaConnect

## Problem Statement
Community members can find it difficult to locate nearby hospitals, Primary Health Centres (PHCs) and clinics, keep track of basic health information, and communicate local health concerns to healthcare workers. Information about healthcare services and health camps may be scattered across different sources, while health workers may lack a simple, shared view of concerns reported by the communities they serve. These gaps can make healthcare information and community-level coordination harder to access.

## Description
SwasthyaConnect is a community healthcare web application prototype intended to connect community members and health workers through one platform. It provides separate dashboard experiences for the two user groups, account registration and login, and a healthcare-facility interface backed by server endpoints for viewing and adding facility records. The dashboards also present community-report and health-camp information as part of the prototype interface. The project is designed to make healthcare information easier to access and support communication between communities and healthcare workers.

## Key Features
- Separate dashboard interfaces for community members and health workers.
- User registration and login, with password hashing handled by the backend.
- Healthcare-facility listing for discovering hospitals and health centres.
- Backend endpoints to retrieve and add healthcare-facility records.
- Dashboard sections presenting community-report and health-camp information.

## Technologies Used
- **Frontend:** React, JavaScript (JSX), HTML and CSS.
- **Frontend development/build tool:** Vite.
- **Backend:** Node.js and Express.js.
- **Data storage:** JSON files for user and healthcare-facility data.
- **Backend libraries:** bcryptjs, CORS and dotenv.

## Tools Used
- Google Antigravity IDE — application development.
- Git and GitHub — source-code version control and repository hosting.
- Windows PowerShell — command-line development and project execution.
- Web browser — running and checking the local application.

## Team Members
| Name | Roll Number | Role |
|---|---|---|
| Hammaad Khan I | 7376251CS197 | Captain |
| Yashwin Maniyan R | 7376251CS477| Member |
| Kirshik S P | 7376251CS260 | Member |
| Dharshini P | 7376251CS159 | Member |
| Harsha Vardhini S | 7376251CS206 | Member |
| Anushya S | 7376251CS119 | Member |

## How to Run
1. Install Node.js and npm on your computer.
2. Clone the repository:

   ```bash
   git clone https://github.com/yashwinmaniyanrcs25-prog/swasthya-connect.git
   ```

3. Open the project folder:

   ```bash
   cd swasthya-connect
   ```

4. Install the frontend dependencies:

   ```bash
   npm install
   ```

5. Open a separate terminal, go to the backend folder and install its dependencies:

   ```bash
   cd Server
   npm install
   ```

6. Start the backend from the `Server` folder:

   ```bash
   npm run dev
   ```

   Keep this terminal running. If your local setup requires environment variables, configure them in `Server/.env`. Do not commit that file or share its secret values.

7. Open a second terminal at the project root (the folder containing the root `package.json`) and start the frontend:

   ```bash
   npm run dev
   ```

8. Open the local URL printed by Vite in the terminal (usually `http://localhost:5173`).


## Swasthya AI (Groq Integration)

SwasthyaConnect includes **Swasthya AI Guide**, a dedicated conversational health-information assistant powered by the Groq JavaScript SDK (`groq-sdk`) on the Express backend.

### Features
- Dedicated **Swasthya AI** navigation item immediately after **Reports**, opening a full-page conversational interface.
- Welcome screen with 6 quick-prompt symptom cards (`Fever and headache`, `Cough and cold`, `Stomach discomfort`, `Unusual tiredness`, `Skin irritation`, `General health questions`).
- Structured, cautious AI guidance cards (summary, follow-up question, possible explanations, warning signs, recommended next steps, safe precautions, and informational disclaimer).
- **Deterministic Emergency Safety Layer**: screens for critical warning signs (severe breathing difficulty, chest pain, stroke symptoms, unconsciousness, severe bleeding, poisoning, seizures) before any AI call and displays an immediate **Call 112** alert.
- **Privacy & Consent**: requires explicit user consent before sending messages to Groq, keeps history only in temporary client-side memory, and includes **New Conversation** and **Clear Conversation** controls.
- **Backend Protection**: request size limit (`32kb`), input length limit (`1000` chars), conversation history limit (`10` turns), IP-based rate limiting, and origin-based CORS.

### Environment Variables

#### Backend (`Server/.env`)
Copy `Server/.env.example` to `Server/.env` and configure:
- `PORT=5000`
- `GROQ_API_KEY=` *(required for live AI responses; never expose in frontend or commit to Git)*
- `GROQ_MODEL=llama-3.3-70b-versatile`
- `FRONTEND_URL=https://your-site-name.netlify.app`
- `ALLOWED_ORIGINS=https://your-site-name.netlify.app`
- `RESEND_API_KEY=` *(existing email config)*

#### Frontend (`.env` / Netlify Environment Variables)
Copy `.env.example` to `.env` for local overrides, or set in Netlify Site Settings:
- `VITE_API_BASE_URL=https://your-deployed-backend-url.example.com` *(defaults to `http://localhost:5000` only when running on `localhost`)*

### Deployment (Netlify Frontend + Standalone Express Backend)
1. **Deploy the Express backend (`Server/`)** to a Node.js host (such as Render, Railway, or Fly.io) with root directory `Server`, build command `npm install`, and start command `node server.js`.
2. Set `GROQ_API_KEY`, `GROQ_MODEL=llama-3.3-70b-versatile`, `FRONTEND_URL`, and `ALLOWED_ORIGINS` (your live Netlify URL) in the backend host's environment variables.
3. **Deploy the Vite frontend** on Netlify (`npm run build`, publish directory `dist`, configured in `netlify.toml`) and set `VITE_API_BASE_URL` in Netlify's environment variables to your deployed backend URL.

### Running Tests
```bash
# Backend suites (run sequentially because suites share JSON fixtures)
node --test --test-concurrency=1 Server/test/phase3Features.test.mjs Server/test/phase2Features.test.mjs Server/test/communityFeatures.test.mjs Server/test/dynamicData.test.mjs Server/test/googleAuth.test.mjs Server/test/nearbyFacilities.test.mjs Server/test/locationBridge.test.mjs Server/test/ai.test.mjs

# Frontend unit tests
node --test src/utils/dobUtils.test.mjs src/services/dashboardApi.test.mjs src/utils/gpsAccuracy.test.mjs
```

---

## Deployment Readiness & Operations

### Deployment Architecture
- **Frontend (Netlify / Static Host)**: Serves the `dist/` Vite React 19 SPA (`netlify.toml` handles `/* -> /index.html` SPA fallback). **Note:** Netlify static hosting does not run Express APIs or store JSON collections; `VITE_API_BASE_URL` must point to the deployed Express backend.
- **Backend (Render / Railway / VPS / Node Host)**: Runs `npm start` (`node server.js`) from `Server/` with persistent disk mounted for `Server/*.json` and `Server/data/osm-healthcare-directory.json`. Exposes `GET /health` for readiness checks and handles `SIGINT`/`SIGTERM` gracefully.

### Production Environment-Variable Checklist
**Backend (`Server/.env` or Host Env)**
- `NODE_ENV=production`
- `PORT=5000`
- `SESSION_SECRET=` *(32+ byte random secret; required in production)*
- `GOOGLE_CLIENT_ID=` *(Google OAuth Web Client ID)*
- `GROQ_API_KEY=` & `GROQ_MODEL=openai/gpt-oss-120b` *(optional; AI reports `Not Configured` safely if omitted)*
- `FRONTEND_URL=` & `ALLOWED_ORIGINS=` *(exact HTTPS origin(s), e.g. `https://your-site.netlify.app`; never `*`)*
- `TUNNEL_ORIGIN=` *(only for temporary HTTPS mobile testing; leave blank in production)*

**Frontend (`.env` / Netlify Env)**
- `VITE_API_BASE_URL=` *(deployed HTTPS Express URL)*
- `VITE_GOOGLE_CLIENT_ID=` *(public Web Client ID only — never put secrets in `VITE_*`)*

### Backup & Restore (JSON Storage)
All persistent state lives in `Server/*.json` (`users.json`, `facilities.json`, `camps.json`, `reports.json`, `health_records.json`, `appointments.json`, `camp_registrations.json`, `reminders.json`, `feedback_complaints.json`, `family_profiles.json`, `family_sharing_invitations.json`, `family_access_permissions.json`, `notifications.json`).
- **Backup**: Stop writes or snapshot `Server/*.json` to an encrypted off-host backup location.
- **Restore**: Stop the Express process, restore the `Server/*.json` files, and restart `npm start`.

### Local OpenStreetMap Dataset & Attribution
- Nearby Healthcare Facilities searches the local `Server/data/osm-healthcare-directory.json` extract (zero paid map/places APIs).
- Refresh manually when needed with `npm run update:osm-healthcare` (requires `pyosmium` or `osmium-tool` depending on host setup).
- OpenStreetMap data is © OpenStreetMap contributors (ODbL); Nominatim geocoding is restricted to explicit manual searches at <= 1 req/sec.

### Deployment Preflight Checklist
1. Confirm `.env` and `Server/.env` are excluded from Git (`.gitignore`) and `.env.example` contains only safe placeholders.
2. Run `npm run build` and `npm run lint` (0 errors).
3. Run backend suites sequentially (`--test-concurrency=1`) and frontend unit tests.
4. Verify `GET /health` returns `{ status: "ok" }` and `ALLOWED_ORIGINS` matches your HTTPS frontend origin.
5. Verify Google OAuth Authorized JavaScript Origins include the exact HTTPS frontend origin.
6. Verify mobile testing uses HTTPS (`navigator.geolocation` requires a secure context).

---

## Vercel Deployment (One-Day Faculty Demo)

For a standalone public frontend demonstration on **Vercel** (without deploying the Express backend or migrating JSON storage), SwasthyaConnect includes an isolated `DEMO_MODE` (`src/config/demoMode.js`, `src/demo/demoData.js`, `src/demo/demoApiHandler.js`) and `vercel.json` SPA routing.

### Exact Vercel Project Settings
- **Import Git Repository:** `https://github.com/yashwinmaniyanrcs25-prog/swasthya-connect`
- **Framework Preset:** `Vite`
- **Root Directory:** `./` (repository root)
- **Install Command:** `npm install`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`


### Vercel Environment Variables
Add the following in **Project Settings → Environment Variables**:
- `VITE_DEMO_MODE` = `true` *(enables realistic fictional demo data across dashboards, facilities, appointments, health education, document vault, and Swasthya AI without a live backend)*
- Leave `VITE_API_BASE_URL` unset in standalone Demo Mode (or set it to your deployed Express URL and set `VITE_DEMO_MODE=false` when connecting to a live backend).

### Demo Credentials (Faculty Walkthrough)
In Demo Mode, the Access Gateway displays a **Demo Mode Active** panel with **Fill Demo Credentials** and **One-Click Demo Sign In**:
- **Community Member:** `demo.member@swasthyaconnect.demo` / `DemoMember@2026`
- **Health Worker:** `demo.worker@bitsathy.ac.in` / `DemoWorker@2026`
- **Administrator:** `demo.admin@swasthyaconnect.demo` / `DemoAdmin@2026`
