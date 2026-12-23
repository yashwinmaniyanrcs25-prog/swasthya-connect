import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import crypto from "crypto";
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
import {
  createPasswordResetRecord,
  consumePasswordResetRecord,
  deletePasswordResetRecord,
  findPasswordResetRecord,
  findUserByEmail,
  findUserById,
  incrementPasswordResetAttempts,
  insertUser,
  listUsers,
  normalizeEmail,
  updateUserById,
} from "./services/userRepository.js";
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
import { validateVaultStorageConfig } from "./services/vaultObjectStorage.js";
import { requireMongoConfig } from "./services/mongoDatabase.js";
import { COLLECTIONS, insertDocument, listDocuments } from "./services/mongoRepository.js";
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
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "X-Document-Category",
      "X-Original-Filename",
      "X-Display-Name",
    ],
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
// FILE PATH SETUP (NON-PRODUCTION FIXTURES)
// ==========================================

if ((process.env.NODE_ENV || "").trim().toLowerCase() !== "production") {
  ensureDataFiles();
}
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
// USER HELPER FUNCTIONS
// ==========================================

// ==========================================
// FACILITY HELPER FUNCTIONS (LEGACY ALIAS)
// ==========================================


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

const authRateLimiter = createAiRateLimiter({ scope: "auth", windowMs: 60_000, maxRequests: 60 });

app.post("/register", authRateLimiter, async (req, res) => {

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

        try {
          await insertUser(newUser);
        } catch (error) {
          if (error?.code === 11000) {
            return res.status(409).json({
              success: false,
              message: "An account with this email already exists.",
            });
          }
          throw error;
        }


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

        console.error("REGISTER ERROR:", error?.code || "DATABASE_ERROR");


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

app.post("/login", authRateLimiter, async (req, res) => {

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

        const user = await findUserByEmail(normalizedEmail);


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

                code: "PASSWORD_NOT_SET",

                message:
                    "No password is set for this account yet. Use Forgot / Set Password to create a password, or continue with Google."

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

        console.error("LOGIN ERROR:", error?.code || "DATABASE_ERROR");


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

app.post("/auth/google", authRateLimiter, async (req, res) => {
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

    if (role !== "member" && role !== "worker" && role !== "admin") {
      return res.status(400).json({
        success: false,
        code: "INVALID_ROLE",
        message: "Please select a valid role (member, worker, or admin).",
      });
    }

    const verifiedPayload = await verifyGoogleIdToken(idToken);
    const { isNewUser, user } = await authenticateGoogleUser({
      payload: verifiedPayload,
      role,
    });

    if (user.accountStatus === "deactivated") {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DEACTIVATED",
        message: "This account has been deactivated by an administrator.",
      });
    }

    if (
      user.role === "worker" &&
      (user.approvalStatus === "pending" || user.approvalStatus === "rejected")
    ) {
      return res.status(403).json({
        success: false,
        code: "WORKER_APPROVAL_REQUIRED",
        message:
          user.approvalStatus === "rejected"
            ? `Your Health Worker application was rejected.${user.rejectionReason ? ` Reason: ${user.rejectionReason}` : ""}`
            : "Your Health Worker account is pending administrator approval.",
      });
    }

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
// PASSWORD RESET & SETUP (DUAL AUTH SUPPORT)
// ==========================================

const RESET_TTL_MS = 10 * 60 * 1000;

function hashResetCode(code) {
  return crypto.createHash("sha256").update(String(code)).digest("hex");
}

app.post("/auth/password-reset/request", authRateLimiter, async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const role = (req.body?.role || "").trim().toLowerCase();

    if (!email || !["member", "worker", "admin"].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Valid email and role are required.",
      });
    }

    const user = await findUserByEmail(email);

    if (user && user.role === role && user.accountStatus !== "deactivated" && process.env.RESEND_API_KEY) {
      const code = String(crypto.randomInt(100000, 999999));
      const key = `${role}:${email}`;
      await createPasswordResetRecord({
        key,
        email,
        role,
        codeHash: hashResetCode(code),
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
      });

      try {
        const { Resend } = await import("resend");
        const resend = new Resend(process.env.RESEND_API_KEY);
        const { error: sendError } = await resend.emails.send({
          from: process.env.RESEND_FROM_EMAIL || "SwasthyaConnect <onboarding@resend.dev>",
          to: email,
          subject: "SwasthyaConnect Password Reset Code",
          text: `Your SwasthyaConnect password reset code is: ${code}. It expires in 10 minutes.`,
        });
        if (sendError) throw sendError;
      } catch {
        await deletePasswordResetRecord(key);
        console.error("PASSWORD RESET EMAIL ERROR: delivery failed");
      }
    }

    return res.json({
      success: true,
      message: "If a matching account exists, a 6-digit verification code has been issued.",
    });
  } catch (error) {
    console.error("PASSWORD RESET REQUEST ERROR:", error?.code || "DATABASE_OR_EMAIL_ERROR");
    return res.status(500).json({
      success: false,
      message: "Unable to process password reset request.",
    });
  }
});

app.post("/auth/password-reset/confirm", authRateLimiter, async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const role = (req.body?.role || "").trim().toLowerCase();
    const code = (req.body?.code || "").trim();
    const newPassword = req.body?.newPassword || "";

    if (!email || !["member", "worker", "admin"].includes(role) || !code || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Email, role, verification code, and new password are required.",
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 6 characters.",
      });
    }

    const key = `${role}:${email}`;
    const entry = await findPasswordResetRecord(key);
    if (!entry || new Date(entry.expiresAt).getTime() < Date.now()) {
      await deletePasswordResetRecord(key);
      return res.status(400).json({
        success: false,
        message: "Verification code is invalid or has expired.",
      });
    }

    if (entry.attempts >= 5) {
      await deletePasswordResetRecord(key);
      return res.status(429).json({
        success: false,
        message: "Too many invalid attempts. Please request a new verification code.",
      });
    }

    if (entry.codeHash !== hashResetCode(code)) {
      await incrementPasswordResetAttempts(key, entry.attempts);
      return res.status(400).json({
        success: false,
        message: "Incorrect verification code.",
      });
    }

    const consumed = await consumePasswordResetRecord(key, hashResetCode(code));
    if (!consumed) {
      return res.status(400).json({
        success: false,
        message: "Verification code is invalid or has expired.",
      });
    }

    const user = await findUserByEmail(email);
    if (!user || user.role !== role || user.accountStatus === "deactivated") {
      await deletePasswordResetRecord(key);
      return res.status(404).json({
        success: false,
        message: "Account not found or deactivated.",
      });
    }

    const password = await bcrypt.hash(newPassword, 10);
    await updateUserById(user.id, {
      password,
      authProvider: user.googleSub ? "dual" : "local",
    }, { onlyActive: true });
    await deletePasswordResetRecord(key);

    return res.json({
      success: true,
      message: "Password updated successfully. You can now sign in with your email and password.",
    });
  } catch (error) {
    console.error("PASSWORD RESET CONFIRM ERROR:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Unable to reset password.",
    });
  }
});

app.post("/auth/set-password", authRateLimiter, requireAuth, async (req, res) => {
  try {
    const newPassword = req.body?.newPassword || "";
    if (typeof newPassword !== "string" || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 6 characters.",
      });
    }

    const user = await findUserById(req.user?.uid);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Account not found.",
      });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.authProvider = user.googleSub ? "dual" : "local";
    await updateUserById(user.id, {
      password: user.password,
      authProvider: user.authProvider,
    }, { onlyActive: true });

    return res.json({
      success: true,
      message: "Password saved. You can now sign in with Email & Password as well as Google.",
      authProvider: user.authProvider,
    });
  } catch (error) {
    console.error("SET PASSWORD ERROR:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Unable to save password.",
    });
  }
});

// ==========================================
// GET USERS
// ==========================================
// Used by the Health Worker dashboard
// to see registered community members.
// ==========================================

app.get("/users", requireAuth, requireRole("worker"), async (req, res) => {

    try {

        const users = await listUsers();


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

        console.error("USERS ERROR:", error?.code || "DATABASE_ERROR");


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

app.get("/facilities", async (req, res) => {

    try {

        const facilities = await listDocuments(COLLECTIONS.facilities, {}, { sort: { createdAt: -1 } });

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

app.post("/facilities", requireAuth, requireRole("worker", "admin"), async (req, res) => {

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


        // CREATE FACILITY

        const newFacility = {

            id:
                `fac-${Date.now()}`,

            name:
                name.trim(),

            location:
                location.trim(),

            type:
                type.trim(),

            phone:
                phone.trim(),

            createdBy:
                req.user.uid,

            createdAt:
                new Date().toISOString()

        };


        // SAVE FACILITY

        await insertDocument(COLLECTIONS.facilities, newFacility);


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

    const preferredLangRaw =
      typeof req.body?.preferredLanguage === "string"
        ? req.body.preferredLanguage.trim().toLowerCase()
        : "";
    const detectedLang =
      preferredLangRaw === "ta" || preferredLangRaw === "tamil"
        ? { language: "tamil", label: "தமிழ் (Tamil)", isExplicit: true }
        : detectConversationLanguage(trimmedMessage, sanitizedHistory);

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

const vaultStorageCheck = validateVaultStorageConfig(process.env);
if (!vaultStorageCheck.valid) {
  console.error(`STARTUP ERROR: ${vaultStorageCheck.reason}`);
  process.exit(1);
}

if ((process.env.NODE_ENV || "").trim().toLowerCase() === "production") {
  try {
    requireMongoConfig(process.env);
  } catch (err) {
    console.error(`STARTUP ERROR: ${err.message}`);
    process.exit(1);
  }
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
