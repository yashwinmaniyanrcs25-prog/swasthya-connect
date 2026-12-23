import { ensureMongoIndexes, getMongoDatabase } from "./mongoDatabase.js";

const indexedDbs = new WeakSet();
const indexPromises = new WeakMap();

export const COLLECTIONS = {
  users: "users",
  facilities: "facilities",
  camps: "camps",
  reports: "reports",
  healthRecords: "health_records",
  notifications: "notifications",
  appointments: "appointments",
  campRegistrations: "camp_registrations",
  reminders: "reminders",
  feedbackComplaints: "feedback_complaints",
  familyProfiles: "family_profiles",
  familyInvitations: "family_sharing_invitations",
  familyPermissions: "family_access_permissions",
  emergencyContacts: "emergency_contacts",
  awarenessCampaigns: "health_awareness_campaigns",
  campaignRegistrations: "health_campaign_registrations",
  adminAuditLogs: "admin_audit_logs",
  medicalDocuments: "medical_documents",
  healthEducation: "health_education",
  aiRateLimits: "ai_rate_limits",
  locationBridgeSessions: "location_bridge_sessions",
};

export async function getCollection(collectionName) {
  const db = await getMongoDatabase();
  if (!indexedDbs.has(db)) {
    let promise = indexPromises.get(db);
    if (!promise) {
      promise = ensureMongoIndexes(db)
        .then(() => {
          indexedDbs.add(db);
        })
        .catch((err) => {
          indexPromises.delete(db);
          throw err;
        });
      indexPromises.set(db, promise);
    }
    await promise;
  }
  return db.collection(collectionName);
}

export async function listDocuments(collectionName, query = {}, { sort, limit } = {}) {
  const col = await getCollection(collectionName);
  let cursor = col.find(query);
  if (sort) cursor = cursor.sort(sort);
  if (typeof limit === "number") cursor = cursor.limit(limit);
  return cursor.toArray();
}

export async function findDocument(collectionName, query) {
  const col = await getCollection(collectionName);
  return col.findOne(query);
}

export async function findDocumentById(collectionName, id) {
  if (!id) return null;
  const col = await getCollection(collectionName);
  return col.findOne({ id });
}

export async function insertDocument(collectionName, doc) {
  const col = await getCollection(collectionName);
  await col.insertOne({ ...doc });
  return doc;
}

export async function updateDocumentById(collectionName, id, patch) {
  const col = await getCollection(collectionName);
  return col.findOneAndUpdate(
    { id },
    { $set: patch },
    { returnDocument: "after" }
  );
}

export async function upsertDocument(collectionName, query, doc) {
  const col = await getCollection(collectionName);
  await col.updateOne(query, { $set: doc }, { upsert: true });
  return doc;
}

export async function deleteDocumentById(collectionName, id) {
  const col = await getCollection(collectionName);
  const res = await col.deleteOne({ id });
  return res.deletedCount > 0;
}

export async function deleteDocuments(collectionName, query = {}) {
  const col = await getCollection(collectionName);
  return col.deleteMany(query);
}

export async function countDocuments(collectionName, query = {}) {
  const col = await getCollection(collectionName);
  return col.countDocuments(query);
}

export async function createNotificationRecord({
  title,
  message,
  targetRole = "all",
  targetUserId = null,
  type = "info",
}) {
  const entry = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    message,
    targetRole,
    targetUserId,
    type,
    readBy: [],
    createdAt: new Date().toISOString(),
  };
  await insertDocument(COLLECTIONS.notifications, entry);
  return entry;
}

export async function createAuditLogRecord({
  actorUserId,
  actorRole,
  actorEmail,
  action,
  targetType,
  targetId,
  details = {},
}) {
  const entry = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    actorUserId: actorUserId || "",
    actorRole: actorRole || "",
    actorEmail: actorEmail || "",
    action,
    targetType,
    targetId: targetId || "",
    details,
    createdAt: new Date().toISOString(),
  };
  await insertDocument(COLLECTIONS.adminAuditLogs, entry);
  return entry;
}

export const VALID_FACILITY_TYPES = new Set([
  "Hospital",
  "PHC",
  "CHC",
  "Community Health Centre",
  "Clinic",
  "Pharmacy",
  "Diagnostic Centre",
  "Health Centre",
]);

export function isFacilityActive(fac) {
  if (!fac || typeof fac !== "object") return false;
  if (fac.isActive === false) return false;
  return String(fac.status || "Available").trim().toLowerCase() !== "inactive";
}

export function isGenuineFacility(fac) {
  if (!fac || typeof fac !== "object") return false;
  const name = String(fac.name || "").trim();
  const type = String(fac.type || "").trim();
  if (!name || !type) return false;
  if (/\b(camp|checking)\b/i.test(name)) return false;
  return VALID_FACILITY_TYPES.has(type);
}

export async function computeOverviewStatsMongo() {
  const [allFacilities, camps, reports, healthRecords] = await Promise.all([
    listDocuments(COLLECTIONS.facilities, {}, { sort: { createdAt: -1 } }),
    listDocuments(COLLECTIONS.camps, {}, { sort: { createdAt: -1 } }),
    listDocuments(COLLECTIONS.reports, {}, { sort: { createdAt: -1 } }),
    listDocuments(COLLECTIONS.healthRecords, {}, { sort: { createdAt: -1 } }),
  ]);
  const facilities = allFacilities.filter(isGenuineFacility);

  const activeCamps = camps.filter(
    (c) => c.status !== "cancelled" && c.status !== "completed"
  );

  const areaSet = new Set();
  for (const f of facilities) {
    if (f.location && typeof f.location === "string") {
      areaSet.add(f.location.trim().toLowerCase());
    }
  }
  for (const c of camps) {
    if (c.location && typeof c.location === "string") {
      areaSet.add(c.location.trim().toLowerCase());
    }
  }
  for (const r of reports) {
    if (r.location && typeof r.location === "string") {
      areaSet.add(r.location.trim().toLowerCase());
    }
  }

  const resolvedReports = reports.filter(
    (r) => String(r.status || "").toLowerCase() === "resolved"
  ).length;
  const pendingReports = reports.length - resolvedReports;
  const healthConcerns = reports.length;
  const measurementsCount = healthRecords.filter(
    (hr) => hr.type === "measurement"
  ).length;

  return {
    facilitiesCount: facilities.length,
    campsCount: activeCamps.length,
    reportsCount: reports.length,
    areasCovered: areaSet.size,
    healthStats: {
      healthConcerns,
      userMeasurements: measurementsCount,
      resolvedReports,
      pendingReports,
    },
    recentFacilities: facilities.slice(0, 3),
    upcomingCamps: activeCamps.slice(0, 3),
    lastUpdated: new Date().toISOString(),
  };
}
