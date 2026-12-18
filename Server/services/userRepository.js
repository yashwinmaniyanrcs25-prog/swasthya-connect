import { ensureAuthIndexes, getMongoDatabase } from "./mongoDatabase.js";

const EMAIL_COLLATION = { locale: "en", strength: 2 };

export function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

async function authCollections() {
  const db = await getMongoDatabase();
  await ensureAuthIndexes(db);
  return {
    users: db.collection("users"),
    resets: db.collection("password_reset_tokens"),
  };
}

export async function findUserById(id) {
  const { users } = await authCollections();
  return users.findOne({ id: String(id) });
}

export async function findUserByEmail(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return null;
  const { users } = await authCollections();
  return users.findOne({ email: normalizedEmail }, { collation: EMAIL_COLLATION });
}

export async function findUserByGoogleSub(googleSub) {
  if (!googleSub) return null;
  const { users } = await authCollections();
  return users.findOne({ googleSub });
}

export async function listUsers() {
  const { users } = await authCollections();
  return users.find({}).toArray();
}

export async function insertUser(user) {
  const normalizedEmail = normalizeEmail(user?.email);
  if (!normalizedEmail) throw new Error("A normalized user email is required.");
  const candidate = { ...user, email: normalizedEmail };
  const { users } = await authCollections();
  await users.insertOne(candidate);
  return candidate;
}

export async function updateUserById(id, fields, options = {}) {
  const { users } = await authCollections();
  const filter = { id: String(id) };
  if (options.onlyActive) filter.accountStatus = { $ne: "deactivated" };
  const result = await users.findOneAndUpdate(
    filter,
    { $set: fields },
    { returnDocument: "after" }
  );
  return result || null;
}

export async function createPasswordResetRecord({ key, email, role, codeHash, expiresAt }) {
  const { resets } = await authCollections();
  await resets.updateOne(
    { key },
    {
      $set: {
        key,
        email: normalizeEmail(email),
        role,
        codeHash,
        expiresAt,
        attempts: 0,
        createdAt: new Date(),
      },
      $unset: { usedAt: "" },
    },
    { upsert: true }
  );
}

export async function findPasswordResetRecord(key) {
  const { resets } = await authCollections();
  return resets.findOne({ key });
}

export async function incrementPasswordResetAttempts(key, attempts, now = new Date()) {
  const { resets } = await authCollections();
  const result = await resets.updateOne(
    { key, attempts, expiresAt: { $gt: now }, usedAt: { $exists: false } },
    { $inc: { attempts: 1 } }
  );
  return result.modifiedCount === 1;
}

export async function consumePasswordResetRecord(key, codeHash, now = new Date()) {
  const { resets } = await authCollections();
  return resets.findOneAndUpdate(
    {
      key,
      codeHash,
      attempts: { $lt: 5 },
      expiresAt: { $gt: now },
      usedAt: { $exists: false },
    },
    { $set: { usedAt: now } },
    { returnDocument: "after" }
  );
}

export async function deletePasswordResetRecord(key) {
  const { resets } = await authCollections();
  await resets.deleteOne({ key });
}
