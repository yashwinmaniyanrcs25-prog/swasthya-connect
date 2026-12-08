import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { screenEmergency } from "./services/emergencyScreening.js";
import {
  AiServiceError,
  generateHealthGuidance,
  getGroqConfig,
} from "./services/groqService.js";
import { createAiRateLimiter } from "./middleware/rateLimit.js";

dotenv.config();

const app = express();


// ==========================================
// BASIC SETUP & CORS
// ==========================================

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
];

function getAllowedOrigins() {
  const configured = [
    process.env.FRONTEND_URL || "",
    ...(process.env.ALLOWED_ORIGINS || "").split(","),
  ]
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...configured]);
}

const allowedOrigins = getAllowedOrigins();

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }
      const normalizedOrigin = origin.replace(/\/+$/, "");
      if (allowedOrigins.has(normalizedOrigin)) {
        return callback(null, true);
      }
      return callback(new Error("Origin not allowed by CORS"));
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "32kb" }));

app.use((err, req, res, next) => {
  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      code: "PAYLOAD_TOO_LARGE",
      message: "Request payload is too large. Please shorten your message.",
    });
  }
  if (err?.message === "Origin not allowed by CORS") {
    return res.status(403).json({
      success: false,
      code: "CORS_FORBIDDEN",
      message: "Request origin is not permitted.",
    });
  }
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      success: false,
      code: "INVALID_JSON",
      message: "Invalid JSON request body.",
    });
  }
  return next(err);
});


// ==========================================
// FILE PATH SETUP
// ==========================================

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const usersFile = path.join(__dirname, "users.json");
const facilitiesFile = path.join(__dirname, "facilities.json");





// ==========================================
// CREATE FILES IF THEY DON'T EXIST
// ==========================================

if (!fs.existsSync(usersFile)) {

    fs.writeFileSync(
        usersFile,
        JSON.stringify([], null, 2)
    );

}

if (!fs.existsSync(facilitiesFile)) {

    fs.writeFileSync(
        facilitiesFile,
        JSON.stringify([], null, 2)
    );

}


// ==========================================
// USER HELPER FUNCTIONS
// ==========================================

function getUsers() {

    try {

        const data = fs.readFileSync(
            usersFile,
            "utf-8"
        );

        return JSON.parse(data);

    } catch (error) {

        console.error("Unable to read users file.");

        return [];

    }

}


function saveUsers(users) {

    fs.writeFileSync(
        usersFile,
        JSON.stringify(
            users,
            null,
            2
        )
    );

}


// ==========================================
// FACILITY HELPER FUNCTIONS
// ==========================================

function getFacilities() {

    try {

        const data = fs.readFileSync(
            facilitiesFile,
            "utf-8"
        );

        return JSON.parse(data);

    } catch (error) {

        console.error(
            "Unable to read facilities file."
        );

        return [];

    }

}


function saveFacilities(facilities) {

    fs.writeFileSync(
        facilitiesFile,
        JSON.stringify(
            facilities,
            null,
            2
        )
    );

}


// ==========================================
// HOME / TEST ROUTE
// ==========================================

app.get("/", (req, res) => {

    res.json({
        success: true,
        message:
            "Swasthya Connect backend is running."
    });

});


// ==========================================
// REGISTER
// ==========================================

app.post("/register", async (req, res) => {

    try {

        const {
            name,
            email,
            password,
            role
        } = req.body;


        // --------------------------------------
        // CHECK REQUIRED FIELDS
        // --------------------------------------

        if (
            !name ||
            !email ||
            !password ||
            !role
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "All fields are required."
            });

        }


        // --------------------------------------
        // CHECK ROLE
        // --------------------------------------

        if (
            role !== "member" &&
            role !== "worker"
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "Invalid user role."
            });

        }


        const normalizedEmail =
            email.trim().toLowerCase();


        // --------------------------------------
        // HEALTH WORKER EMAIL CHECK
        // --------------------------------------

        if (
            role === "worker" &&
            !normalizedEmail.endsWith("@bitsync.in")
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "Health Workers must use a @bitsync.in email."
            });

        }


        // --------------------------------------
        // PASSWORD LENGTH
        // --------------------------------------

        if (password.length < 6) {

            return res.status(400).json({
                success: false,
                message:
                    "Password must contain at least 6 characters."
            });

        }


        // --------------------------------------
        // GET USERS
        // --------------------------------------

        const users = getUsers();


        // --------------------------------------
        // CHECK EXISTING USER
        // --------------------------------------

        const existingUser =
            users.find(
                user =>
                    user.email === normalizedEmail
            );


        if (existingUser) {

            return res.status(409).json({
                success: false,
                message:
                    "An account with this email already exists."
            });

        }


        // --------------------------------------
        // HASH PASSWORD
        // --------------------------------------

        const hashedPassword =
            await bcrypt.hash(password, 10);


        // --------------------------------------
        // CREATE USER
        // --------------------------------------

        const newUser = {

            id:
                Date.now().toString(),

            name:
                name.trim(),

            email:
                normalizedEmail,

            password:
                hashedPassword,

            role:
                role,

            createdAt:
                new Date().toISOString()

        };


        // --------------------------------------
        // SAVE USER
        // --------------------------------------

        users.push(newUser);

        saveUsers(users);


        console.log("--------------------------------");
        console.log("NEW USER REGISTERED");
        console.log("Name:", newUser.name);
        console.log("Email:", newUser.email);
        console.log("Role:", newUser.role);
        console.log("--------------------------------");


        return res.status(201).json({

            success: true,

            message:
                "Account created successfully.",

            user: {

                id:
                    newUser.id,

                name:
                    newUser.name,

                email:
                    newUser.email,

                role:
                    newUser.role

            }

        });


    } catch (error) {

        console.error(
            "REGISTER ERROR:",
            error
        );


        return res.status(500).json({

            success: false,

            message:
                "Unable to create account."

        });

    }

});


// ==========================================
// LOGIN
// ==========================================

app.post("/login", async (req, res) => {

    try {

        const {
            email,
            password,
            role
        } = req.body;


        // --------------------------------------
        // CHECK INPUT
        // --------------------------------------

        if (
            !email ||
            !password ||
            !role
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Email, password and role are required."

            });

        }


        const normalizedEmail =
            email.trim().toLowerCase();


        // --------------------------------------
        // FIND USER
        // --------------------------------------

        const users = getUsers();


        const user =
            users.find(
                existingUser =>
                    existingUser.email ===
                    normalizedEmail
            );


        if (!user) {

            return res.status(401).json({

                success: false,

                message:
                    "Account not found. Please register first."

            });

        }


        // --------------------------------------
        // CHECK ROLE
        // --------------------------------------

        if (user.role !== role) {

            return res.status(401).json({

                success: false,

                message:
                    "This account does not belong to the selected role."

            });

        }


        // --------------------------------------
        // CHECK PASSWORD
        // --------------------------------------

        const passwordMatch =
            await bcrypt.compare(
                password,
                user.password
            );


        if (!passwordMatch) {

            return res.status(401).json({

                success: false,

                message:
                    "Incorrect password."

            });

        }


        // --------------------------------------
        // LOGIN SUCCESS
        // --------------------------------------

        console.log("--------------------------------");
        console.log("USER LOGIN");
        console.log("Name:", user.name);
        console.log("Email:", user.email);
        console.log("Role:", user.role);
        console.log("--------------------------------");


        return res.json({

            success: true,

            message:
                "Login successful.",

            user: {

                id:
                    user.id,

                name:
                    user.name,

                email:
                    user.email,

                role:
                    user.role

            }

        });


    } catch (error) {

        console.error(
            "LOGIN ERROR:",
            error
        );


        return res.status(500).json({

            success: false,

            message:
                "Unable to login."

        });

    }

});


// ==========================================
// GET USERS
// ==========================================
// Used by the Health Worker dashboard
// to see registered community members.
// ==========================================

app.get("/users", (req, res) => {

    try {

        const users = getUsers();


        const safeUsers =
            users.map(user => ({

                id:
                    user.id,

                name:
                    user.name,

                email:
                    user.email,

                role:
                    user.role,

                createdAt:
                    user.createdAt

            }));


        return res.json({

            success: true,

            users:
                safeUsers

        });


    } catch (error) {

        console.error(
            "USERS ERROR:",
            error
        );


        return res.status(500).json({

            success: false,

            message:
                "Unable to load users."

        });

    }

});
// ==========================================
// GET FACILITIES
// ==========================================

app.get("/facilities", (req, res) => {

    try {

        const facilities =
            getFacilities();

        return res.json({

            success: true,

            facilities:
                facilities

        });

    } catch (error) {

        console.error(
            "FACILITIES ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Unable to load facilities."

        });

    }

});



// ==========================================
// ADD FACILITY
// ==========================================

app.post("/facilities", (req, res) => {

    try {

        const {
            name,
            location,
            type,
            phone
        } = req.body;


        // CHECK REQUIRED FIELDS

        if (
            !name ||
            !location ||
            !type ||
            !phone
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "All facility fields are required."

            });

        }


        const facilities =
            getFacilities();


        // CREATE FACILITY

        const newFacility = {

            id:
                Date.now().toString(),

            name:
                name.trim(),

            location:
                location.trim(),

            type:
                type.trim(),

            phone:
                phone.trim(),

            createdAt:
                new Date().toISOString()

        };


        // SAVE FACILITY

        facilities.push(
            newFacility
        );

        saveFacilities(
            facilities
        );


        console.log(
            "NEW FACILITY ADDED:",
            newFacility.name
        );


        return res.status(201).json({

            success: true,

            message:
                "Healthcare facility added successfully.",

            facility:
                newFacility

        });

    } catch (error) {

        console.error(
            "ADD FACILITY ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Unable to add facility."

        });

    }

});

// ==========================================
// SWASTHYA AI (GROQ) ENDPOINTS
// ==========================================

const MAX_MESSAGE_CHARS = 1000;
const MAX_HISTORY_TURNS = 10;
const MAX_HISTORY_ITEM_CHARS = 1500;
const aiRateLimiter = createAiRateLimiter();

app.get("/ai/status", (req, res) => {
  const config = getGroqConfig();
  return res.json({
    success: true,
    available: config.configured,
    model: config.model,
    provider: config.provider,
  });
});

app.post("/ai/chat", aiRateLimiter, async (req, res) => {
  try {
    const { message, history, consent } = req.body || {};

    if (consent !== true) {
      return res.status(400).json({
        success: false,
        code: "CONSENT_REQUIRED",
        message:
          "Please confirm your consent to external AI processing before sending symptoms.",
      });
    }

    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({
        success: false,
        code: "INVALID_MESSAGE",
        message: "Please enter a non-empty message describing your question or symptoms.",
      });
    }

    const trimmedMessage = message.trim();
    if (trimmedMessage.length > MAX_MESSAGE_CHARS) {
      return res.status(400).json({
        success: false,
        code: "MESSAGE_TOO_LONG",
        message: `Message is too long. Please keep it under ${MAX_MESSAGE_CHARS} characters.`,
      });
    }

    let sanitizedHistory = [];
    if (history !== undefined) {
      if (!Array.isArray(history)) {
        return res.status(400).json({
          success: false,
          code: "INVALID_HISTORY",
          message: "Conversation history must be an array.",
        });
      }

      sanitizedHistory = history
        .slice(-MAX_HISTORY_TURNS)
        .filter(
          (item) =>
            item &&
            (item.role === "user" || item.role === "assistant") &&
            typeof item.content === "string" &&
            item.content.trim().length > 0
        )
        .map((item) => ({
          role: item.role,
          content: item.content.trim().slice(0, MAX_HISTORY_ITEM_CHARS),
        }));
    }

    // 1. Deterministic emergency screening BEFORE any Groq request
    const emergencyCheck = screenEmergency(trimmedMessage);
    if (emergencyCheck.isEmergency) {
      return res.json({
        success: true,
        emergency: true,
        emergency_info: emergencyCheck,
        reply: {
          summary: emergencyCheck.message,
          possible_explanations: [],
          warning_signs: [emergencyCheck.title],
          urgency: "urgent",
          recommended_actions: emergencyCheck.actions,
          safe_precautions: [],
          follow_up_question: "",
          disclaimer: emergencyCheck.note,
        },
      });
    }

    // 2. Call Groq service
    const reply = await generateHealthGuidance({
      message: trimmedMessage,
      history: sanitizedHistory,
    });

    return res.json({
      success: true,
      emergency: false,
      reply,
    });
  } catch (error) {
    if (error instanceof AiServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("AI CHAT ERROR:", error?.name || "UnknownError");
    return res.status(500).json({
      success: false,
      code: "INTERNAL_ERROR",
      message: "Unable to process your request right now. Please try again.",
    });
  }
});

// ==========================================
// START SERVER
// ==========================================

const PORT = Number(process.env.PORT) || 5000;

app.listen(PORT, () => {
    const aiConfig = getGroqConfig();

    console.log("");
    console.log("================================");
    console.log("SWASTHYA CONNECT SERVER");
    console.log("================================");

    console.log(
        `Backend: http://localhost:${PORT}`
    );

    console.log("Authentication: Enabled");
    console.log(`Swasthya AI (Groq): ${aiConfig.configured ? "Configured" : "Not Configured"}`);
    console.log(`Swasthya AI Model: ${aiConfig.model}`);

    console.log("================================");
    console.log("");

});
