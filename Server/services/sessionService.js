import crypto from "crypto";

const PROCESS_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");
const DEFAULT_SESSION_TTL_SECONDS = 24 * 60 * 60;

function getSessionSecret() {
  return (process.env.SESSION_SECRET || "").trim() || PROCESS_FALLBACK_SECRET;
}

export function validateProductionSessionSecret(env = process.env) {
  if ((env.NODE_ENV || "").trim().toLowerCase() !== "production") {
    return { valid: true };
  }
  const secret = (env.SESSION_SECRET || "").trim();
  if (!secret || secret.length < 32) {
    return {
      valid: false,
      reason: "SESSION_SECRET must be set to at least 32 characters in production.",
    };
  }
  if (secret.startsWith("GOCSPX-") || secret.toLowerCase().includes("replace-with-")) {
    return {
      valid: false,
      reason: "SESSION_SECRET must be a dedicated random secret, not a placeholder or OAuth credential.",
    };
  }
  return { valid: true };
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  return Buffer.from(padded, "base64").toString("utf8");
}

export function createSessionToken(user, ttlSeconds = DEFAULT_SESSION_TTL_SECONDS) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const payload = {
    uid: user.id,
    email: user.email,
    role: user.role,
    provider: user.authProvider || "local",
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };

  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const signature = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encodedPayload)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token) {
  if (typeof token !== "string" || !token.includes(".")) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }

  const [encodedPayload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encodedPayload)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const payload = JSON.parse(fromBase64Url(encodedPayload));
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSeconds) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
