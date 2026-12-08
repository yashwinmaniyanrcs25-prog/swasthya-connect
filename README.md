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
