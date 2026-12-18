import crypto from "crypto";
import { validateCoordinates } from "./nearbyFacilitiesService.js";
import { COLLECTIONS, deleteDocuments, getCollection } from "./mongoRepository.js";

const PAIRING_TTL_MS = 2 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 200;

export class LocationBridgeError extends Error {
  constructor(message, statusCode = 400, code = "BRIDGE_ERROR") {
    super(message);
    this.name = "LocationBridgeError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function resetPairingSessionsForTests() {
  await deleteDocuments(COLLECTIONS.locationBridgeSessions, {});
}

async function purgeExpiredSessions(col) {
  const nowMs = Date.now();
  await col.deleteMany({ expiresAtMs: { $lte: nowMs } });
}

export async function createPairingSession(ownerUid, { ttlMs = PAIRING_TTL_MS } = {}) {
  if (!ownerUid) {
    throw new LocationBridgeError("Authentication required.", 401, "UNAUTHORIZED");
  }

  const col = await getCollection(COLLECTIONS.locationBridgeSessions);
  await purgeExpiredSessions(col);

  const activeCount = await col.countDocuments({});
  if (activeCount >= MAX_ACTIVE_SESSIONS) {
    const oldest = await col.find({}).sort({ createdAt: 1 }).limit(1).toArray();
    if (oldest[0]?.token) {
      await col.deleteOne({ token: oldest[0].token });
    }
  }

  const token = crypto.randomBytes(32).toString("base64url");
  const now = Date.now();
  const expiresAtMs = now + ttlMs;
  const session = {
    token,
    ownerUid,
    status: "waiting",
    createdAt: now,
    expiresAtMs,
    expiresAt: new Date(expiresAtMs),
    location: null,
  };

  await col.insertOne(session);

  return {
    token,
    expiresAt: expiresAtMs,
    ttlSeconds: Math.round(ttlMs / 1000),
  };
}

async function getAuthorizedSession(token, actorUid) {
  if (typeof token !== "string" || token.trim().length < 16) {
    throw new LocationBridgeError("Invalid pairing token.", 400, "INVALID_PAIRING_TOKEN");
  }

  const col = await getCollection(COLLECTIONS.locationBridgeSessions);
  await purgeExpiredSessions(col);
  const session = await col.findOne({ token });
  if (!session) {
    throw new LocationBridgeError(
      "Pairing session expired or does not exist.",
      404,
      "PAIRING_NOT_FOUND"
    );
  }

  if (Date.now() >= session.expiresAtMs) {
    await col.deleteOne({ token });
    throw new LocationBridgeError("Pairing session has expired.", 410, "PAIRING_EXPIRED");
  }

  if (session.ownerUid !== actorUid) {
    throw new LocationBridgeError(
      "This pairing session belongs to a different account. Sign in with the same account on both devices.",
      403,
      "PAIRING_ACCOUNT_MISMATCH"
    );
  }

  return { col, session };
}

export async function markPhoneConnected(token, actorUid) {
  const { col, session } = await getAuthorizedSession(token, actorUid);
  let status = session.status;
  if (status === "waiting") {
    status = "connected";
    await col.updateOne({ token }, { $set: { status: "connected" } });
  }
  return {
    status,
    expiresAt: session.expiresAtMs,
  };
}

export async function submitPhoneLocation(token, actorUid, payload = {}) {
  const { col, session } = await getAuthorizedSession(token, actorUid);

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

  const location = {
    lat,
    lng,
    accuracy,
    timestamp,
    source: "Paired phone GPS",
  };

  await col.updateOne(
    { token, status: { $ne: "received" } },
    { $set: { location, status: "received" } }
  );

  return {
    status: "received",
  };
}

export async function pollPairingStatus(token, actorUid) {
  const { col, session } = await getAuthorizedSession(token, actorUid);

  if (session.status === "received" && session.location) {
    const location = session.location;
    // One-time handoff: invalidate and remove immediately upon retrieval
    await col.deleteOne({ token });
    return {
      status: "received",
      location,
    };
  }

  return {
    status: session.status,
    expiresAt: session.expiresAtMs,
  };
}

export async function cancelPairingSession(token, actorUid) {
  const { col, session } = await getAuthorizedSession(token, actorUid);
  await col.deleteOne({ token: session.token });
  return { cancelled: true };
}
