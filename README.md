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
| Hammaad Khan I | 7376251CS183 | Captain |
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
cd Server
node --test test/ai.test.mjs
```
