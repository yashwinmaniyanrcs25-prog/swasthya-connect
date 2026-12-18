import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureMongoIndexes, getMongoDatabase } from "../services/mongoDatabase.js";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(serverDir, ".env") });

const sources = {
  users: "users.json",
  facilities: "facilities.json",
  camps: "camps.json",
  reports: "reports.json",
  health_records: "health_records.json",
  notifications: "notifications.json",
  appointments: "appointments.json",
  camp_registrations: "camp_registrations.json",
  reminders: "reminders.json",
  feedback_complaints: "feedback_complaints.json",
  family_profiles: "family_profiles.json",
  family_sharing_invitations: "family_sharing_invitations.json",
  family_access_permissions: "family_access_permissions.json",
  emergency_contacts: "data/emergency_contacts.json",
  health_awareness_campaigns: "data/health_awareness_campaigns.json",
  health_campaign_registrations: "data/health_campaign_registrations.json",
  admin_audit_logs: "data/admin_audit_logs.json",
  medical_documents: "data/medical_documents.json",
};

// These checks report possible orphan references without rewriting legacy IDs.
const RELATIONSHIPS = [
  ["reports", "memberId", "users", false],
  ["health_records", "memberId", "users", false],
  ["appointments", "memberId", "users", false],
  ["appointments", "workerId", "users", true],
  ["camp_registrations", "memberId", "users", false],
  ["camp_registrations", "campId", "camps", false],
  ["reminders", "memberId", "users", false],
  ["feedback_complaints", "memberId", "users", false],
  ["family_profiles", "ownerMemberId", "users", false],
  ["family_profiles", "linkedUserId", "users", true],
  ["family_sharing_invitations", "ownerMemberId", "users", false],
  ["family_access_permissions", "ownerMemberId", "users", false],
  ["health_campaign_registrations", "memberId", "users", false],
  ["health_campaign_registrations", "campaignId", "health_awareness_campaigns", false],
  ["medical_documents", "ownerMemberId", "users", false],
];

function loadAndValidateSources() {
  const data = {};
  for (const [name, relativePath] of Object.entries(sources)) {
    const filePath = path.join(serverDir, relativePath);
    if (!fs.existsSync(filePath)) throw new Error(`Missing source collection: ${relativePath}`);
    let rows;
    try {
      rows = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch {
      throw new Error(`Invalid JSON in source collection: ${relativePath}`);
    }
    if (!Array.isArray(rows)) throw new Error(`${relativePath} must contain a JSON array.`);
    const ids = new Set();
    const emails = new Set();
    for (const [index, row] of rows.entries()) {
      if (!row || typeof row !== "object" || Array.isArray(row) || row.id === undefined || row.id === null || String(row.id) === "") {
        throw new Error(`${relativePath}[${index}] has no usable id.`);
      }
      const id = String(row.id);
      if (ids.has(id)) throw new Error(`${relativePath} contains duplicate id ${id}.`);
      ids.add(id);
      if (name === "users" && row.email) {
        const email = String(row.email).trim().toLowerCase();
        if (emails.has(email)) throw new Error(`${relativePath} contains duplicate normalized email addresses.`);
        emails.add(email);
      }
    }
    data[name] = rows;
  }
  return data;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function relationshipReport(data) {
  return RELATIONSHIPS.flatMap(([source, field, target, optional]) => {
    const ids = new Set(data[target].map((record) => String(record.id)));
    const references = data[source]
      .filter((record) => record[field] !== undefined && record[field] !== null && record[field] !== "")
      .map((record) => ({ recordId: String(record.id), referenceId: String(record[field]) }))
      .filter((reference) => !ids.has(reference.referenceId));
    return references.length
      ? [{ source, field, target, optional, danglingCount: references.length, danglingRecordIds: references.map((r) => r.recordId) }]
      : [];
  });
}

const data = loadAndValidateSources();
const apply = process.argv.includes("--apply");
const report = {
  mode: apply ? "apply" : "dry-run",
  createdAt: new Date().toISOString(),
  sourceFilesPreserved: true,
  collections: {},
  danglingRelationships: relationshipReport(data),
  errors: [],
};

for (const [name, rows] of Object.entries(data)) {
  report.collections[name] = {
    sourceFile: sources[name],
    sourceCount: rows.length,
    wouldInsert: apply ? 0 : rows.length,
    inserted: 0,
    skippedIdentical: 0,
    conflictingExistingIds: 0,
    failed: 0,
    destinationCount: null,
    sourceIdsVerified: null,
  };
}

if (apply) {
  let db;
  try {
    db = await getMongoDatabase();
    await ensureMongoIndexes(db);
  } catch {
    report.errors.push({ collection: null, message: "MongoDB connection or index setup failed; no source files were changed." });
  }

  for (const [name, rows] of Object.entries(data)) {
    if (!db) break;
    const result = report.collections[name];
    const collection = db.collection(name);
    if (!rows.length) {
      try {
        result.destinationCount = await collection.countDocuments();
        result.sourceIdsVerified = 0;
      } catch {
        result.failed = 0;
        report.errors.push({ collection: name, message: "Could not verify the destination collection count." });
      }
      continue;
    }
    const ids = rows.map((row) => row.id);
    try {
      const existing = await collection.find({ id: { $in: ids } }).toArray();
      const byId = new Map(existing.map((row) => [String(row.id), row]));
      const operations = rows.map((row) => ({
        updateOne: {
          filter: { id: row.id },
          update: { $setOnInsert: row },
          upsert: true,
        },
      }));
      const writeResult = await collection.bulkWrite(operations, { ordered: false });
      result.inserted = writeResult.upsertedCount;
      const insertedIndexes = new Set(Object.keys(writeResult.upsertedIds || {}).map(Number));
      // Read after upserts too, so a concurrent insert is classified as identical or conflict.
      const finalRows = await collection.find({ id: { $in: ids } }).toArray();
      const finalById = new Map(finalRows.map((row) => [String(row.id), row]));
      for (const [index, row] of rows.entries()) {
        if (insertedIndexes.has(index)) continue;
        const current = finalById.get(String(row.id)) || byId.get(String(row.id));
        if (!current) {
          result.failed += 1;
          continue;
        }
        const persistedRecord = { ...current };
        delete persistedRecord._id;
        if (stableJson(persistedRecord) === stableJson(row)) result.skippedIdentical += 1;
        else result.conflictingExistingIds += 1;
      }
      result.destinationCount = await collection.countDocuments();
      result.sourceIdsVerified = finalRows.length;
    } catch (error) {
      // Preserve a useful report even if a bulk write partially succeeded.
      try {
        result.inserted = Math.max(result.inserted, error?.result?.upsertedCount || 0);
        const finalRows = await collection.find({ id: { $in: ids } }).toArray();
        const finalById = new Map(finalRows.map((row) => [String(row.id), row]));
        for (const row of rows) {
          const current = finalById.get(String(row.id));
          if (!current) continue;
          const persistedRecord = { ...current };
          delete persistedRecord._id;
          if (stableJson(persistedRecord) === stableJson(row)) result.skippedIdentical += 1;
          else result.conflictingExistingIds += 1;
        }
        result.destinationCount = await collection.countDocuments();
        result.sourceIdsVerified = finalRows.length;
        result.failed = Math.max(0, rows.length - result.inserted - result.skippedIdentical - result.conflictingExistingIds);
      } catch {
        result.failed = rows.length;
      }
      report.errors.push({ collection: name, message: error?.code === 11000 ? "A unique index conflict prevented one or more inserts." : "Collection import failed; inspect the destination and rerun after resolving the issue." });
    }
  }
}

const summary = Object.values(report.collections).reduce((totals, item) => {
  for (const field of ["sourceCount", "wouldInsert", "inserted", "skippedIdentical", "conflictingExistingIds", "failed"]) totals[field] += item[field];
  return totals;
}, { sourceCount: 0, wouldInsert: 0, inserted: 0, skippedIdentical: 0, conflictingExistingIds: 0, failed: 0 });
report.summary = summary;
console.log(JSON.stringify(report, null, 2));
if (report.errors.length || report.danglingRelationships.some((item) => !item.optional)) process.exitCode = 1;
