import crypto from "crypto";
import { validateCoordinates } from "./nearbyFacilitiesService.js";

const PAIRING_TTL_MS = 2 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 200;
const pairingSessions = new Map();

export class LocationBridgeError extends Error {
  constructor(message, statusCode = 400, code = "BRIDGE_ERROR") {
    super(message);
    this.name = "LocationBridgeError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function resetPairingSessionsForTests() {
  pairingSessions.clear();
}

function purgeExpiredSessions() {
  const now = Date.now();
  for (const [token, session] of pairingSessions.entries()) {
    if (now >= session.expiresAt) {
      pairingSessions.delete(token);
    }
  }
}

export function createPairingSession(ownerUid, { ttlMs = PAIRING_TTL_MS } = {}) {
  if (!ownerUid) {
    throw new LocationBridgeError("Authentication required.", 401, "UNAUTHORIZED");
  }

  purgeExpiredSessions();

  if (pairingSessions.size >= MAX_ACTIVE_SESSIONS) {
    const oldestKey = pairingSessions.keys().next().value;
    if (oldestKey) pairingSessions.delete(oldestKey);
  }

  const token = crypto.randomBytes(32).toString("base64url");
  const now = Date.now();
  const session = {
    token,
    ownerUid,
    status: "waiting",
    createdAt: now,
    expiresAt: now + ttlMs,
    location: null,
  };

  pairingSessions.set(token, session);

  return {
    token,
    expiresAt: session.expiresAt,
    ttlSeconds: Math.round(ttlMs / 1000),
  };
}

function getAuthorizedSession(token, actorUid) {
  purgeExpiredSessions();

  if (typeof token !== "string" || token.trim().length < 16) {
    throw new LocationBridgeError("Invalid pairing token.", 400, "INVALID_PAIRING_TOKEN");
  }

  const session = pairingSessions.get(token);
  if (!session) {
    throw new LocationBridgeError(
      "Pairing session expired or does not exist.",
      404,
      "PAIRING_NOT_FOUND"
    );
  }

  if (Date.now() >= session.expiresAt) {
    pairingSessions.delete(token);
    throw new LocationBridgeError("Pairing session has expired.", 410, "PAIRING_EXPIRED");
  }

  if (session.ownerUid !== actorUid) {
    throw new LocationBridgeError(
      "This pairing session belongs to a different account. Sign in with the same account on both devices.",
      403,
      "PAIRING_ACCOUNT_MISMATCH"
    );
  }

  return session;
}

export function markPhoneConnected(token, actorUid) {
  const session = getAuthorizedSession(token, actorUid);
  if (session.status === "waiting") {
    session.status = "connected";
  }
  return {
    status: session.status,
    expiresAt: session.expiresAt,
  };
}

export function submitPhoneLocation(token, actorUid, payload = {}) {
  const session = getAuthorizedSession(token, actorUid);

  if (session.status === "received" || session.location !== null) {
    throw new LocationBridgeError(
      "Location has already been submitted for this pairing session.",
      409,
      "PAIRING_ALREADY_USED"
    );
  }

  const { lat, lng } = validateCoordinates(payload.lat, payload.lng);
  const accuracy =
    typeof payload.accuracy === "number" && Number.isFinite(payload.accuracy) && payload.accuracy >= 0
      ? payload.accuracy
      : null;
  const timestamp =
    typeof payload.timestamp === "number" && Number.isFinite(payload.timestamp)
      ? payload.timestamp
      : Date.now();

  session.location = {
    lat,
    lng,
    accuracy,
    timestamp,
    source: "Paired phone GPS",
  };
  session.status = "received";

  return {
    status: "received",
  };
}

export function pollPairingStatus(token, actorUid) {
  const session = getAuthorizedSession(token, actorUid);

  if (session.status === "received" && session.location) {
    const location = session.location;
    // One-time handoff: invalidate and remove immediately upon retrieval
    pairingSessions.delete(token);
    return {
      status: "received",
      location,
    };
  }

  return {
    status: session.status,
    expiresAt: session.expiresAt,
  };
}

export function cancelPairingSession(token, actorUid) {
  const session = getAuthorizedSession(token, actorUid);
  pairingSessions.delete(session.token);
  return { cancelled: true };
}
