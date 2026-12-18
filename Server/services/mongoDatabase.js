import { MongoClient } from "mongodb";

let clientPromise;
let dbInstance;
let authIndexesPromise;
let testDbInstance;

export function requireMongoConfig(env = process.env) {
  const uri = env.MONGODB_URI?.trim();
  const databaseName = env.MONGODB_DB_NAME?.trim();
  if (!uri) throw new Error("MONGODB_URI is required.");
  if (!databaseName) throw new Error("MONGODB_DB_NAME is required.");
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error("MONGODB_URI must be a valid MongoDB connection URL.");
  }
  if (!["mongodb:", "mongodb+srv:"].includes(parsed.protocol)) {
    throw new Error("MONGODB_URI must use mongodb:// or mongodb+srv://.");
  }
  return { uri, databaseName };
}

export async function getMongoDatabase(env = process.env) {
  if (env.NODE_ENV === "test") {
    if (!testDbInstance) {
      const { createMemoryMongoDatabase } = await import("../test/support/memoryMongoDatabase.js");
      testDbInstance = createMemoryMongoDatabase();
    }
    return testDbInstance;
  }
  if (dbInstance) return dbInstance;
  const { uri, databaseName } = requireMongoConfig(env);
  if (!clientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 5,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 10_000,
      maxIdleTimeMS: 60_000,
    });
    clientPromise = client.connect().catch((error) => {
      clientPromise = undefined;
      throw error;
    });
  }
  const client = await clientPromise;
  dbInstance = client.db(databaseName);
  return dbInstance;
}

export async function ensureAuthIndexes(db) {
  if (!authIndexesPromise) {
    authIndexesPromise = (async () => {
      const users = db.collection("users");
      await users.createIndex({ id: 1 }, { unique: true });
      await users.createIndex(
        { email: 1 },
        { unique: true, collation: { locale: "en", strength: 2 } }
      );
      await users.createIndex({ googleSub: 1 }, { unique: true, sparse: true });
      const resets = db.collection("password_reset_tokens");
      await resets.createIndex({ key: 1 }, { unique: true });
      await resets.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    })().catch((error) => {
      authIndexesPromise = undefined;
      throw error;
    });
  }
  await authIndexesPromise;
}

export const COLLECTION_INDEXES = {
  users: [[{ id: 1 }, { unique: true }], [{ email: 1 }, { unique: true, collation: { locale: "en", strength: 2 } }]],
  facilities: [[{ id: 1 }, { unique: true }], [{ status: 1, type: 1 }]],
  camps: [[{ id: 1 }, { unique: true }], [{ status: 1, date: 1 }]],
  reports: [[{ id: 1 }, { unique: true }], [{ memberId: 1, createdAt: -1 }], [{ status: 1 }]],
  health_records: [[{ id: 1 }, { unique: true }], [{ memberId: 1, createdAt: -1 }]],
  notifications: [[{ id: 1 }, { unique: true }], [{ targetUserId: 1, createdAt: -1 }], [{ targetRole: 1 }]],
  appointments: [[{ id: 1 }, { unique: true }], [{ memberId: 1, createdAt: -1 }], [{ workerId: 1, createdAt: -1 }]],
  camp_registrations: [[{ id: 1 }, { unique: true }], [{ memberId: 1, campId: 1 }], [{ campId: 1 }]],
  reminders: [[{ id: 1 }, { unique: true }], [{ memberId: 1, dueAt: 1, status: 1 }]],
  feedback_complaints: [[{ id: 1 }, { unique: true }], [{ memberId: 1, createdAt: -1 }], [{ status: 1 }]],
  family_profiles: [[{ id: 1 }, { unique: true }], [{ ownerMemberId: 1 }]],
  family_sharing_invitations: [[{ id: 1 }, { unique: true }], [{ ownerMemberId: 1, createdAt: -1 }], [{ inviteeEmail: 1, status: 1 }]],
  family_access_permissions: [[{ id: 1 }, { unique: true }], [{ ownerMemberId: 1, familyProfileId: 1 }]],
  emergency_contacts: [[{ id: 1 }, { unique: true }], [{ memberId: 1 }]],
  health_awareness_campaigns: [[{ id: 1 }, { unique: true }], [{ status: 1, startDate: 1 }]],
  health_campaign_registrations: [[{ id: 1 }, { unique: true }], [{ campaignId: 1, memberId: 1 }]],
  admin_audit_logs: [[{ id: 1 }, { unique: true }], [{ createdAt: -1 }], [{ actorUserId: 1, createdAt: -1 }]],
  medical_documents: [[{ id: 1 }, { unique: true }], [{ ownerMemberId: 1, uploadedAt: -1 }]],
  health_education: [[{ id: 1 }, { unique: true }], [{ category: 1, status: 1 }]],
  ai_rate_limits: [[{ key: 1 }, { unique: true }], [{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
  location_bridge_sessions: [[{ token: 1 }, { unique: true }], [{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
};

export async function ensureMongoIndexes(db) {
  for (const [name, indexes] of Object.entries(COLLECTION_INDEXES)) {
    const collection = db.collection(name);
    for (const [keys, options] of indexes) {
      await collection.createIndex(keys, options);
    }
  }
}
