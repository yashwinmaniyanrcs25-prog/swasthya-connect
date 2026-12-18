import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DATA_FILES } from "../../services/dataStore.js";

function equalValue(actual, expected, caseInsensitive = false) {
  if (caseInsensitive && typeof actual === "string" && typeof expected === "string") {
    return actual.toLowerCase() === expected.toLowerCase();
  }
  return actual === expected;
}

function matches(document, query = {}, caseInsensitive = false) {
  return Object.entries(query).every(([key, expected]) => {
    if (key === "$or") return expected.some((part) => matches(document, part, caseInsensitive));
    const actual = document[key];
    if (expected && typeof expected === "object" && !Array.isArray(expected) && !(expected instanceof Date)) {
      return Object.entries(expected).every(([operator, value]) => {
        if (operator === "$exists") return value ? actual !== undefined : actual === undefined;
        if (operator === "$gt") return new Date(actual).getTime() > new Date(value).getTime();
        if (operator === "$gte") return new Date(actual).getTime() >= new Date(value).getTime();
        if (operator === "$lt") return Number(actual) < Number(value);
        if (operator === "$lte") return new Date(actual).getTime() <= new Date(value).getTime();
        if (operator === "$ne") return actual !== value;
        if (operator === "$in") return value.some((item) => equalValue(actual, item, caseInsensitive));
        return false;
      });
    }
    return equalValue(actual, expected, caseInsensitive);
  });
}

function applyUpdate(document, update, inserting = false) {
  const next = { ...document };
  if (update.$set) Object.assign(next, update.$set);
  if (inserting && update.$setOnInsert) Object.assign(next, update.$setOnInsert);
  if (update.$inc) {
    for (const [key, value] of Object.entries(update.$inc)) next[key] = (Number(next[key]) || 0) + value;
  }
  if (update.$unset) for (const key of Object.keys(update.$unset)) delete next[key];
  return next;
}

export function createMemoryMongoDatabase() {
  const collections = new Map();
  const indexes = new Map();
  const seededCollections = new Set();
  const stateFile = process.env.MONGODB_TEST_STATE_FILE || "";

  if (stateFile && fs.existsSync(stateFile)) {
    try {
      const saved = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      for (const [colName, colRows] of Object.entries(saved || {})) {
        if (Array.isArray(colRows)) {
          collections.set(colName, colRows);
          seededCollections.add(colName);
        }
      }
    } catch {
      // ignore corrupted test state
    }
  }

  function persistState() {
    if (!stateFile) return;
    const obj = {};
    for (const [colName, colRows] of collections.entries()) {
      obj[colName] = colRows;
    }
    fs.writeFileSync(stateFile, JSON.stringify(obj));
  }

  const COLLECTION_FILE_MAP = {
    facilities: DATA_FILES.facilities,
    camps: DATA_FILES.camps,
    reports: DATA_FILES.reports,
    health_records: DATA_FILES.healthRecords,
    notifications: DATA_FILES.notifications,
    appointments: DATA_FILES.appointments,
    camp_registrations: DATA_FILES.campRegistrations,
    reminders: DATA_FILES.reminders,
    feedback_complaints: DATA_FILES.feedbackComplaints,
    family_profiles: DATA_FILES.familyProfiles,
    family_sharing_invitations: DATA_FILES.familyInvitations,
    family_access_permissions: DATA_FILES.familyPermissions,
    emergency_contacts: DATA_FILES.emergencyContacts,
    health_awareness_campaigns: DATA_FILES.awarenessCampaigns,
    health_campaign_registrations: DATA_FILES.campaignRegistrations,
    admin_audit_logs: DATA_FILES.adminAuditLogs,
    medical_documents: DATA_FILES.medicalDocuments,
  };

  function collection(name) {
    if (!collections.has(name)) collections.set(name, []);
    if (name === "users" && !seededCollections.has(name)) {
      seededCollections.add(name);
      const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
      const filePath = path.join(serverDir, "users.json");
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
        if (Array.isArray(parsed)) collections.set(name, parsed.map((item) => ({ ...item })));
      }
      if (process.env.MONGODB_TEST_SEED_USERS) {
        const extra = JSON.parse(process.env.MONGODB_TEST_SEED_USERS);
        const current = collections.get(name);
        for (const item of extra) {
          const idx = current.findIndex(
            (existing) =>
              (item.id && existing.id === item.id) ||
              (item.email && existing.email?.toLowerCase() === item.email.toLowerCase())
          );
          if (idx >= 0) {
            current[idx] = { ...current[idx], ...item };
          } else {
            current.push({ ...item });
          }
        }
      }
    } else if (COLLECTION_FILE_MAP[name] && !seededCollections.has(name)) {
      seededCollections.add(name);
      const fp = COLLECTION_FILE_MAP[name];
      if (fs.existsSync(fp)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
          if (Array.isArray(parsed)) collections.set(name, parsed.map((item) => ({ ...item })));
        } catch {
          // ignore malformed test fixture
        }
      }
    }
    const rows = collections.get(name);
    return {
      async createIndex(keys, options = {}) {
        const key = `${name}:${JSON.stringify(keys)}`;
        indexes.set(key, options);
        if (options.unique) {
          const field = Object.keys(keys)[0];
          const values = rows.map((row) => row[field]).filter((value) => value !== undefined);
          if (new Set(values.map((value) => options.collation?.strength === 2 && typeof value === "string" ? value.toLowerCase() : value)).size !== values.length) {
            const error = new Error("duplicate key");
            error.code = 11000;
            throw error;
          }
        }
        return `${Object.keys(keys).join("_")}_1`;
      },
      find(query = {}, options = {}) {
        const insensitive = options.collation?.strength === 2;
        let sortSpec = options.sort || null;
        let limitCount = options.limit || null;
        const cursor = {
          sort(spec) {
            sortSpec = spec;
            return cursor;
          },
          limit(n) {
            limitCount = n;
            return cursor;
          },
          async toArray() {
            let result = rows.filter((row) => matches(row, query, insensitive)).map((row) => ({ ...row }));
            if (sortSpec && typeof sortSpec === "object") {
              const entries = Object.entries(sortSpec);
              result.sort((a, b) => {
                for (const [field, dir] of entries) {
                  const av = a[field] ?? "";
                  const bv = b[field] ?? "";
                  if (av < bv) return dir < 0 ? 1 : -1;
                  if (av > bv) return dir < 0 ? -1 : 1;
                }
                return 0;
              });
            }
            if (typeof limitCount === "number" && limitCount >= 0) {
              result = result.slice(0, limitCount);
            }
            return result;
          },
        };
        return cursor;
      },
      async findOne(query = {}, options = {}) {
        const insensitive = options.collation?.strength === 2;
        const row = rows.find((item) => matches(item, query, insensitive));
        return row ? { ...row } : null;
      },
      async insertOne(document) {
        const uniqueEmail = name === "users" && rows.some((row) => row.email?.toLowerCase() === document.email?.toLowerCase());
        const uniqueId = document.id !== undefined && rows.some((row) => row.id === document.id);
        const uniqueGoogle = name === "users" && document.googleSub && rows.some((row) => row.googleSub === document.googleSub);
        if (uniqueEmail || uniqueId || uniqueGoogle) {
          const error = new Error("duplicate key");
          error.code = 11000;
          throw error;
        }
        rows.push({ ...document });
        persistState();
        return { acknowledged: true, insertedId: document._id };
      },
      async updateOne(query, update, options = {}) {
        const row = rows.find((item) => matches(item, query));
        if (row) {
          Object.assign(row, applyUpdate(row, update));
          persistState();
          return { acknowledged: true, matchedCount: 1, modifiedCount: 1, upsertedCount: 0 };
        }
        if (options.upsert) {
          const base = Object.fromEntries(Object.entries(query).filter(([, value]) => value === null || typeof value !== "object"));
          rows.push(applyUpdate(base, update, true));
          persistState();
          return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
        }
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
      },
      async findOneAndUpdate(query, update) {
        const row = rows.find((item) => matches(item, query));
        if (!row) return null;
        Object.assign(row, applyUpdate(row, update));
        persistState();
        return { ...row };
      },
      async deleteOne(query) {
        const index = rows.findIndex((item) => matches(item, query));
        if (index === -1) return { deletedCount: 0 };
        rows.splice(index, 1);
        persistState();
        return { deletedCount: 1 };
      },
      async deleteMany(query = {}) {
        let deletedCount = 0;
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (matches(rows[i], query)) {
            rows.splice(i, 1);
            deletedCount += 1;
          }
        }
        if (deletedCount > 0) persistState();
        return { deletedCount };
      },
      async updateMany(query, update) {
        let modifiedCount = 0;
        for (const row of rows) {
          if (matches(row, query)) {
            Object.assign(row, applyUpdate(row, update));
            modifiedCount += 1;
          }
        }
        if (modifiedCount > 0) persistState();
        return { acknowledged: true, modifiedCount };
      },
      async insertMany(docs) {
        for (const doc of docs) {
          await this.insertOne(doc);
        }
        persistState();
        return { acknowledged: true, insertedCount: docs.length };
      },
      async countDocuments(query = {}) { return rows.filter((row) => matches(row, query)).length; },
    };
  }
  return { __isMemoryMongo: true, collection };
}
