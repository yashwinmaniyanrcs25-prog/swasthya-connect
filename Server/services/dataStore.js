import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = path.resolve(__dirname, "..");
export const STORAGE_ROOT = process.env.DATA_DIR?.trim()
  ? path.resolve(process.env.DATA_DIR.trim())
  : SERVER_DIR;

export const DATA_FILES = {
  users: path.join(STORAGE_ROOT, "users.json"),
  facilities: path.join(STORAGE_ROOT, "facilities.json"),
  camps: path.join(STORAGE_ROOT, "camps.json"),
  reports: path.join(STORAGE_ROOT, "reports.json"),
  healthRecords: path.join(STORAGE_ROOT, "health_records.json"),
  notifications: path.join(STORAGE_ROOT, "notifications.json"),
  appointments: path.join(STORAGE_ROOT, "appointments.json"),
  campRegistrations: path.join(STORAGE_ROOT, "camp_registrations.json"),
  reminders: path.join(STORAGE_ROOT, "reminders.json"),
  feedbackComplaints: path.join(STORAGE_ROOT, "feedback_complaints.json"),
  familyProfiles: path.join(STORAGE_ROOT, "family_profiles.json"),
  familyInvitations: path.join(STORAGE_ROOT, "family_sharing_invitations.json"),
  familyPermissions: path.join(STORAGE_ROOT, "family_access_permissions.json"),
  emergencyContacts: path.join(STORAGE_ROOT, "data", "emergency_contacts.json"),
  awarenessCampaigns: path.join(STORAGE_ROOT, "data", "health_awareness_campaigns.json"),
  campaignRegistrations: path.join(STORAGE_ROOT, "data", "health_campaign_registrations.json"),
  adminAuditLogs: path.join(STORAGE_ROOT, "data", "admin_audit_logs.json"),
  medicalDocuments: path.join(STORAGE_ROOT, "data", "medical_documents.json"),
};

export function ensureDataFiles() {
  for (const filePath of Object.values(DATA_FILES)) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify([], null, 2));
    }
  }
}

export function readCollection(filePath) {
  try {
    if (!fs.existsSync(filePath)) {
      return [];
    }
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const collectionQueues = new Map();

export function withCollectionLock(filePath, fn) {
  const prev = collectionQueues.get(filePath) || Promise.resolve();
  const next = prev.then(() => fn(), () => fn());
  const tracked = next.catch(() => {}).finally(() => {
    if (collectionQueues.get(filePath) === tracked) {
      collectionQueues.delete(filePath);
    }
  });
  collectionQueues.set(filePath, tracked);
  return next;
}

export function updateCollection(filePath, updaterFn) {
  return withCollectionLock(filePath, () => {
    const current = readCollection(filePath);
    const next = updaterFn(current);
    writeCollection(filePath, next);
    return next;
  });
}

export function writeCollection(filePath, items) {
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const serialized = JSON.stringify(items, null, 2);
  try {
    fs.writeFileSync(tempPath, serialized, "utf-8");
    try {
      fs.renameSync(tempPath, filePath);
    } catch (renameErr) {
      if (renameErr?.code === "EPERM" || renameErr?.code === "EBUSY") {
        fs.writeFileSync(filePath, serialized, "utf-8");
        try {
          fs.unlinkSync(tempPath);
        } catch {
          // ignore cleanup failure
        }
      } else {
        throw renameErr;
      }
    }
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore cleanup failure
      }
    }
    throw err;
  }
}

export function createNotification({
  title,
  message,
  targetRole = "all",
  targetUserId = null,
  type = "info",
}) {
  const notifications = readCollection(DATA_FILES.notifications);
  const entry = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: String(title || "Update").trim(),
    message: String(message || "").trim(),
    targetRole,
    targetUserId,
    type,
    readBy: [],
    createdAt: new Date().toISOString(),
  };
  notifications.unshift(entry);
  writeCollection(DATA_FILES.notifications, notifications.slice(0, 100));
  return entry;
}

export function computeOverviewStats() {
  const facilities = readCollection(DATA_FILES.facilities);
  const camps = readCollection(DATA_FILES.camps);
  const reports = readCollection(DATA_FILES.reports);
  const healthRecords = readCollection(DATA_FILES.healthRecords);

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

  const resolvedReports = reports.filter((r) => r.status === "resolved").length;
  const pendingReports = reports.length - resolvedReports;
  const healthConcerns = reports.filter(
    (r) => !r.category || r.category === "concern"
  ).length;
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
