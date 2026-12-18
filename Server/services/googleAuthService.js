import { OAuth2Client } from "google-auth-library";
import {
  findUserByEmail,
  findUserByGoogleSub,
  insertUser,
  normalizeEmail,
  updateUserById,
} from "./userRepository.js";

const VALID_GOOGLE_ISSUERS = new Set([
  "https://accounts.google.com",
  "accounts.google.com",
]);

export const ALLOWED_WORKER_EMAIL_DOMAIN = "bitsathy.ac.in";

export function isAllowedWorkerEmail(email) {
  if (typeof email !== "string") return false;
  const normalized = email.trim().toLowerCase();
  const parts = normalized.split("@");
  if (parts.length !== 2) return false;
  const [localPart, domainPart] = parts;
  if (!localPart || !domainPart) return false;
  return domainPart === ALLOWED_WORKER_EMAIL_DOMAIN;
}

let cachedClient = null;
let cachedClientId = "";

function getOAuthClient(clientId) {
  if (!cachedClient || cachedClientId !== clientId) {
    cachedClient = new OAuth2Client(clientId);
    cachedClientId = clientId;
  }
  return cachedClient;
}

export class GoogleAuthError extends Error {
  constructor(message, statusCode = 401, code = "GOOGLE_AUTH_ERROR") {
    super(message);
    this.name = "GoogleAuthError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function verifyGoogleIdToken(
  idToken,
  { expectedAudience = (process.env.GOOGLE_CLIENT_ID || "").trim(), verifier = null } = {}
) {
  if (!expectedAudience) {
    throw new GoogleAuthError(
      "Google Sign-In is not configured on the server (GOOGLE_CLIENT_ID missing).",
      503,
      "GOOGLE_NOT_CONFIGURED"
    );
  }

  if (typeof idToken !== "string" || idToken.trim().length < 20) {
    throw new GoogleAuthError("Invalid Google ID token.", 400, "INVALID_TOKEN_FORMAT");
  }

  let payload;
  try {
    if (verifier) {
      payload = await verifier(idToken, expectedAudience);
    } else {
      const client = getOAuthClient(expectedAudience);
      const ticket = await client.verifyIdToken({
        idToken: idToken.trim(),
        audience: expectedAudience,
      });
      payload = ticket.getPayload();
    }
  } catch (err) {
    if (err instanceof GoogleAuthError) {
      throw err;
    }
    const msg = (err?.message || "").toLowerCase();
    if (msg.includes("token used too late") || msg.includes("expired")) {
      throw new GoogleAuthError(
        "Google Sign-In token has expired. Please try signing in again.",
        401,
        "TOKEN_EXPIRED"
      );
    }
    if (msg.includes("wrong recipient") || msg.includes("audience")) {
      throw new GoogleAuthError(
        "Google Sign-In token audience mismatch.",
        401,
        "INVALID_AUDIENCE"
      );
    }
    throw new GoogleAuthError(
      "Unable to verify Google Sign-In token.",
      401,
      "INVALID_ID_TOKEN"
    );
  }

  if (!payload || typeof payload !== "object") {
    throw new GoogleAuthError("Invalid Google token payload.", 401, "INVALID_ID_TOKEN");
  }

  if (!VALID_GOOGLE_ISSUERS.has(payload.iss)) {
    throw new GoogleAuthError("Invalid Google token issuer.", 401, "INVALID_ISSUER");
  }

  if (payload.aud !== expectedAudience) {
    throw new GoogleAuthError("Google token audience mismatch.", 401, "INVALID_AUDIENCE");
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) {
    throw new GoogleAuthError(
      "Google Sign-In token has expired. Please try signing in again.",
      401,
      "TOKEN_EXPIRED"
    );
  }

  if (payload.email_verified !== true) {
    throw new GoogleAuthError(
      "Your Google email address is not verified. Please verify your email with Google first.",
      403,
      "EMAIL_NOT_VERIFIED"
    );
  }

  if (typeof payload.sub !== "string" || !payload.sub.trim()) {
    throw new GoogleAuthError("Missing Google account identifier (sub).", 401, "MISSING_SUB");
  }

  if (typeof payload.email !== "string" || !payload.email.trim()) {
    throw new GoogleAuthError("Missing email in Google token.", 401, "MISSING_EMAIL");
  }

  return {
    sub: payload.sub.trim(),
    email: payload.email.trim().toLowerCase(),
    name: typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : payload.email.split("@")[0],
    emailVerified: true,
  };
}

export async function authenticateGoogleUser({ payload, role, getUsers, saveUsers }) {
  if (role !== "member" && role !== "worker" && role !== "admin") {
    throw new GoogleAuthError("Invalid user role selected.", 400, "INVALID_ROLE");
  }

  const normalizedEmail = normalizeEmail(payload?.email);

  if (role === "worker" && !isAllowedWorkerEmail(normalizedEmail)) {
    throw new GoogleAuthError(
      "Health Workers must use a @bitsathy.ac.in email.",
      400,
      "WORKER_DOMAIN_REQUIRED"
    );
  }

  const useMemoryInjectedStore = typeof getUsers === "function" && typeof saveUsers === "function";
  const memoryUsers = useMemoryInjectedStore ? getUsers() : null;

  // 1. Match by stable Google `sub` identifier first
  const existingBySub = useMemoryInjectedStore
    ? memoryUsers.find((u) => u.googleSub && u.googleSub === payload.sub)
    : await findUserByGoogleSub(payload.sub);

  if (existingBySub) {
    if (existingBySub.role !== role) {
      throw new GoogleAuthError(
        "This account does not belong to the selected role.",
        401,
        "ROLE_MISMATCH"
      );
    }

    return {
      isNewUser: false,
      user: existingBySub,
    };
  }

  // 2. Check if email already exists under a local password account or different Google sub
  const existingByEmail = useMemoryInjectedStore
    ? memoryUsers.find((u) => normalizeEmail(u.email) === normalizedEmail)
    : await findUserByEmail(normalizedEmail);

  if (existingByEmail) {
    if (existingByEmail.googleSub && existingByEmail.googleSub !== payload.sub) {
      throw new GoogleAuthError(
        "This email is linked to a different Google account.",
        409,
        "ACCOUNT_CONFLICT"
      );
    }

    // Provisioned admin/dual-enabled accounts can explicitly opt into Google linking
    if (existingByEmail.role === role && existingByEmail.allowGoogleSignIn === true) {
      const nextProvider = existingByEmail.password ? "dual" : "google";
      if (useMemoryInjectedStore) {
        existingByEmail.googleSub = payload.sub;
        existingByEmail.emailVerified = true;
        existingByEmail.authProvider = nextProvider;
        saveUsers(memoryUsers);
        return { isNewUser: false, user: existingByEmail };
      }
      const updated = await updateUserById(existingByEmail.id, {
        googleSub: payload.sub,
        emailVerified: true,
        authProvider: nextProvider,
      });
      return {
        isNewUser: false,
        user: updated || {
          ...existingByEmail,
          googleSub: payload.sub,
          emailVerified: true,
          authProvider: nextProvider,
        },
      };
    }

    // Never overwrite passwords or silently merge local email/password accounts
    throw new GoogleAuthError(
      "An account with this email already exists using email/password sign-in. Please sign in with your password instead.",
      409,
      "PASSWORD_ACCOUNT_EXISTS"
    );
  }

  // Never allow public self-registration for administrators via Google Sign-In
  if (role === "admin") {
    throw new GoogleAuthError(
      "Administrator accounts must be provisioned by a system administrator.",
      403,
      "ADMIN_PROVISION_REQUIRED"
    );
  }

  // 3. Create new user in MongoDB `users` collection
  const newUser = {
    id: Date.now().toString(),
    name: payload.name,
    email: normalizedEmail,
    password: null,
    role,
    accountStatus: "active",
    ...(role === "worker"
      ? {
          approvalStatus:
            process.env.WORKER_REQUIRE_APPROVAL === "true" ? "pending" : "approved",
        }
      : {}),
    authProvider: "google",
    googleSub: payload.sub,
    emailVerified: true,
    createdAt: new Date().toISOString(),
  };

  if (useMemoryInjectedStore) {
    memoryUsers.push(newUser);
    saveUsers(memoryUsers);
  } else {
    try {
      await insertUser(newUser);
    } catch (err) {
      if (err?.code === 11000) {
        throw new GoogleAuthError(
          "An account with this email already exists.",
          409,
          "ACCOUNT_CONFLICT"
        );
      }
      throw err;
    }
  }

  return {
    isNewUser: true,
    user: newUser,
  };
}
