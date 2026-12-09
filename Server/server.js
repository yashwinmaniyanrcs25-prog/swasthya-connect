import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { screenEmergency } from "./services/emergencyScreening.js";
import { detectConversationLanguage } from "./services/languageDetection.js";
import {
  AiServiceError,
  generateHealthGuidance,
  getGroqConfig,
} from "./services/groqService.js";
import { createAiRateLimiter } from "./middleware/rateLimit.js";
import { createSessionToken, validateProductionSessionSecret } from "./services/sessionService.js";
import {
  authenticateGoogleUser,
  GoogleAuthError,
  isAllowedWorkerEmail,
  verifyGoogleIdToken,
} from "./services/googleAuthService.js";
import dataRoutes from "./routes/dataRoutes.js";
import nearbyRoutes from "./routes/nearbyRoutes.js";
import locationBridgeRoutes from "./routes/locationBridgeRoutes.js";
import communityRoutes from "./routes/communityRoutes.js";
import phase2Routes from "./routes/phase2Routes.js";
import phase3Routes from "./routes/phase3Routes.js";
import phase6Routes from "./routes/phase6Routes.js";
import phase7Routes from "./routes/phase7Routes.js";
import phase8Routes from "./routes/phase8Routes.js";
import { validateProductionVaultKey } from "./services/vaultCryptoService.js";
import { ensureDataFiles } from "./services/dataStore.js";
import { requireAuth, requireRole } from "./middleware/authMiddleware.js";

dotenv.config();

const app = express();
app.disable("x-powered-by");

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});


// ==========================================
// BASIC SETUP & CORS
// ==========================================

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://localhost:5000",
  "http://127.0.0.1:5000",
];

function getAllowedOrigins() {
  const configured = [
    process.env.FRONTEND_URL || "",
    process.env.TUNNEL_ORIGIN || "",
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
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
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

ensureDataFiles();
app.use("/api", dataRoutes);
app.use("/api", nearbyRoutes);
app.use("/api", locationBridgeRoutes);
app.use("/api", communityRoutes);
app.use("/api", phase2Routes);
app.use("/api", phase3Routes);
app.use("/api", phase6Routes);
app.use("/api", phase7Routes);
app.use("/api", phase8Routes);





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
            !isAllowedWorkerEmail(normalizedEmail)
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "Health Workers must use a @bitsathy.ac.in email."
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

            accountStatus: "active",

            ...(role === "worker"
              ? {
                  approvalStatus:
                    process.env.WORKER_REQUIRE_APPROVAL === "true" ? "pending" : "approved",
                }
              : {}),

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

        if (user.accountStatus === "deactivated") {
            return res.status(403).json({
                success: false,
                message: "This account has been deactivated by an administrator.",
            });
        }

        if (
            user.role === "worker" &&
            (user.approvalStatus === "pending" || user.approvalStatus === "rejected")
        ) {
            return res.status(403).json({
                success: false,
                message:
                    user.approvalStatus === "rejected"
                        ? `Your Health Worker application was rejected.${user.rejectionReason ? ` Reason: ${user.rejectionReason}` : ""}`
                        : "Your Health Worker account is pending administrator approval.",
            });
        }


        // --------------------------------------
        // CHECK PASSWORD
        // --------------------------------------

        if (!user.password) {

            return res.status(401).json({

                success: false,

                message:
                    "This account uses Google Sign-In. Please click Continue with Google."

            });

        }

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


        const sessionToken = createSessionToken(user);

        return res.json({

            success: true,

            message:
                "Login successful.",

            sessionToken,

            user: {

                id:
                    user.id,

                name:
                    user.name,

                email:
                    user.email,

                role:
                    user.role,

                authProvider:
                    user.authProvider || "local"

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
// GOOGLE SIGN-IN AUTHENTICATION
// ==========================================

app.post("/auth/google", async (req, res) => {
  try {
    // CSRF protection: require explicit custom request header or allowed origin
    const requestedWith = (req.headers["x-requested-with"] || "").toString();
    const originHeader = (req.headers.origin || "").toString().replace(/\/+$/, "");
    if (requestedWith !== "XMLHttpRequest" && (!originHeader || !allowedOrigins.has(originHeader))) {
      return res.status(403).json({
        success: false,
        code: "CSRF_CHECK_FAILED",
        message: "Missing required security header for authentication request.",
      });
    }

    const { idToken, role } = req.body || {};

    if (typeof idToken !== "string" || !idToken.trim()) {
      return res.status(400).json({
        success: false,
        code: "MISSING_ID_TOKEN",
        message: "Google ID token is required.",
      });
    }

    if (role !== "member" && role !== "worker") {
      return res.status(400).json({
        success: false,
        code: "INVALID_ROLE",
        message: "Please select a valid role (member or worker).",
      });
    }

    const verifiedPayload = await verifyGoogleIdToken(idToken);
    const { isNewUser, user } = authenticateGoogleUser({
      payload: verifiedPayload,
      role,
      getUsers,
      saveUsers,
    });

    const sessionToken = createSessionToken(user);

    return res.status(isNewUser ? 201 : 200).json({
      success: true,
      isNewUser,
      message: isNewUser
        ? "Google account registered and signed in successfully."
        : "Google sign-in successful.",
      sessionToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        authProvider: user.authProvider || "google",
      },
    });
  } catch (error) {
    if (error instanceof GoogleAuthError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("GOOGLE AUTH ERROR:", error?.name || "UnknownError");
    return res.status(500).json({
      success: false,
      code: "GOOGLE_AUTH_FAILED",
      message: "Unable to complete Google Sign-In right now.",
    });
  }
});

app.post("/auth/logout", (req, res) => {
  return res.json({
    success: true,
    message: "Signed out successfully.",
  });
});

// ==========================================
// GET USERS
// ==========================================
// Used by the Health Worker dashboard
// to see registered community members.
// ==========================================

app.get("/users", requireAuth, requireRole("worker"), (req, res) => {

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
          ...(typeof item.responseType === "string"
            ? { responseType: item.responseType }
            : {}),
          ...(typeof item.language === "string"
            ? { language: item.language }
            : {}),
        }));
    }

    const detectedLang = detectConversationLanguage(trimmedMessage, sanitizedHistory);

    // 1. Deterministic emergency screening BEFORE any Groq request
    const emergencyCheck = screenEmergency(trimmedMessage, detectedLang.language);
    if (emergencyCheck.isEmergency) {
      return res.json({
        success: true,
        emergency: true,
        language: detectedLang.language,
        language_label: detectedLang.label,
        emergency_info: emergencyCheck,
        reply: {
          response_type: "medical_guidance",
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
      detectedLanguage: detectedLang,
    });

    return res.json({
      success: true,
      emergency: false,
      language: detectedLang.language,
      language_label: detectedLang.label,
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
// HEALTH CHECK & START SERVER
// ==========================================

app.get("/health", (req, res) => {
  res.json({
    success: true,
    status: "ok",
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

const PORT = Number(process.env.PORT) || 5000;

const sessionCheck = validateProductionSessionSecret(process.env);
if (!sessionCheck.valid) {
  console.error(`STARTUP ERROR: ${sessionCheck.reason}`);
  process.exit(1);
}

const vaultKeyCheck = validateProductionVaultKey(process.env);
if (!vaultKeyCheck.valid) {
  console.error(`STARTUP ERROR: ${vaultKeyCheck.reason}`);
  process.exit(1);
}

const server = app.listen(PORT, () => {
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

function shutdownGracefully(signal) {
  console.log(`\nReceived ${signal}. Closing SwasthyaConnect server...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", () => shutdownGracefully("SIGINT"));
process.on("SIGTERM", () => shutdownGracefully("SIGTERM"));
