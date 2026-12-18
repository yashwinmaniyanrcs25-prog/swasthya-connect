import { COLLECTIONS, listDocuments } from "./mongoRepository.js";

export const TIMELINE_EVENT_TYPES = new Set([
  "all",
  "health_record",
  "report",
  "appointment",
  "camp_attendance",
]);

function normalizeIsoTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function parseDateBoundary(dateStr, endOfDay = false) {
  if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    return null;
  }
  const [y, m, d] = dateStr.trim().split("-").map(Number);
  const dt = endOfDay
    ? new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999))
    : new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt.getTime();
}

function hasField(val) {
  return val !== undefined && val !== null && val !== "";
}

/**
 * Aggregates a Community Member's private chronological healthcare history
 * directly from existing JSON collections without duplicating storage.
 */
export async function buildMemberTimeline(
  memberId,
  { type = "all", startDate = "", endDate = "", search = "", limit = 50, offset = 0 } = {}
) {
  const normalizedType = (type || "all").toString().trim().toLowerCase();
  if (!TIMELINE_EVENT_TYPES.has(normalizedType)) {
    const err = new Error(
      "Invalid timeline event type. Expected all, health_record, report, appointment, or camp_attendance."
    );
    err.statusCode = 400;
    throw err;
  }

  let startMs = null;
  let endMs = null;
  if (startDate) {
    startMs = parseDateBoundary(startDate, false);
    if (startMs === null) {
      const err = new Error("Invalid startDate format. Expected YYYY-MM-DD.");
      err.statusCode = 400;
      throw err;
    }
  }
  if (endDate) {
    endMs = parseDateBoundary(endDate, true);
    if (endMs === null) {
      const err = new Error("Invalid endDate format. Expected YYYY-MM-DD.");
      err.statusCode = 400;
      throw err;
    }
  }
  if (startMs !== null && endMs !== null && startMs > endMs) {
    const err = new Error("startDate cannot be after endDate.");
    err.statusCode = 400;
    throw err;
  }

  const parsedLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const parsedOffset = Math.max(Number(offset) || 0, 0);

  const [healthRecords, reports, appointments, campRegistrations, facilities, camps] =
    await Promise.all([
      listDocuments(COLLECTIONS.healthRecords, { userId: memberId }),
      listDocuments(COLLECTIONS.reports, { userId: memberId }),
      listDocuments(COLLECTIONS.appointments, { memberId, status: "Completed" }),
      listDocuments(COLLECTIONS.campRegistrations, { memberId, status: "Completed" }),
      listDocuments(COLLECTIONS.facilities),
      listDocuments(COLLECTIONS.camps),
    ]);

  const facilityMap = new Map(facilities.map((f) => [String(f.id), f]));
  const campMap = new Map(camps.map((c) => [String(c.id), c]));

  const events = [];

  // 1. Personal Health Records (owner only)
  for (const hr of healthRecords) {
    if (hr.userId !== memberId) continue;
    const details = {};
    if (hasField(hr.value)) details.value = hr.value;
    if (hasField(hr.notes)) details.notes = hr.notes;

    events.push({
      id: `hr-${hr.id}`,
      sourceId: hr.id,
      sourceCollection: "health_records",
      eventType: "health_record",
      eventLabel: "Health Record",
      category: hr.type || "record",
      title: hr.title || "Health Record",
      recordedAt: normalizeIsoTimestamp(hr.createdAt),
      facilityName: null,
      status: null,
      details,
    });
  }

  // 2. Medical / Community Health Reports (owner only)
  for (const rep of reports) {
    if (rep.userId !== memberId) continue;
    const details = {};
    if (hasField(rep.description)) details.description = rep.description;
    if (hasField(rep.location)) details.location = rep.location;
    if (hasField(rep.category)) details.category = rep.category;

    events.push({
      id: `rep-${rep.id}`,
      sourceId: rep.id,
      sourceCollection: "reports",
      eventType: "report",
      eventLabel: "Health Report",
      category: rep.category || "report",
      title: rep.title || "Submitted Health Report",
      recordedAt: normalizeIsoTimestamp(rep.createdAt || rep.updatedAt),
      facilityName: null,
      status: hasField(rep.status) ? rep.status : null,
      details,
    });
  }

  // 3. Completed Appointments (owner only, strictly status === "Completed")
  for (const appt of appointments) {
    if (appt.memberId !== memberId || appt.status !== "Completed") continue;
    const fac = facilityMap.get(String(appt.facilityId));
    const facilityName = appt.facilityName || fac?.name || null;
    const details = {};
    if (hasField(appt.reason)) details.reason = appt.reason;
    if (hasField(appt.preferredDate)) details.preferredDate = appt.preferredDate;
    if (hasField(appt.preferredTime)) details.preferredTime = appt.preferredTime;
    if (hasField(appt.facilityLocation || fac?.location)) {
      details.location = appt.facilityLocation || fac?.location;
    }

    events.push({
      id: `appt-${appt.id}`,
      sourceId: appt.id,
      sourceCollection: "appointments",
      eventType: "appointment",
      eventLabel: "Completed Appointment",
      category: "appointment",
      title: facilityName ? `Visit at ${facilityName}` : "Completed Appointment",
      recordedAt: normalizeIsoTimestamp(appt.updatedAt || appt.createdAt),
      facilityName,
      status: appt.status,
      details,
    });
  }

  // 4. Completed Health Camp Attendance (owner only, strictly status === "Completed")
  for (const reg of campRegistrations) {
    if (reg.memberId !== memberId || reg.status !== "Completed") continue;
    const camp = campMap.get(String(reg.campId));
    const campTitle = reg.campTitle || camp?.title || "Health Camp";
    const campLocation = reg.campLocation || camp?.location || null;
    const details = {};
    if (hasField(campLocation)) details.location = campLocation;
    if (hasField(reg.campDate || camp?.date)) details.campDate = reg.campDate || camp?.date;
    if (hasField(reg.campTime || camp?.time)) details.campTime = reg.campTime || camp?.time;

    events.push({
      id: `camp-${reg.id}`,
      sourceId: reg.id,
      sourceCollection: "camp_registrations",
      eventType: "camp_attendance",
      eventLabel: "Camp Attendance",
      category: "camp_attendance",
      title: `Attended: ${campTitle}`,
      recordedAt: normalizeIsoTimestamp(reg.updatedAt || reg.registeredAt),
      facilityName: campLocation,
      status: reg.status,
      details,
    });
  }

  // Reverse chronological sort; records with missing timestamps go last
  events.sort((a, b) => {
    const tA = a.recordedAt ? new Date(a.recordedAt).getTime() : -1;
    const tB = b.recordedAt ? new Date(b.recordedAt).getTime() : -1;
    return tB - tA;
  });

  const searchTerm = (search || "").toString().trim().toLowerCase();

  const filtered = events.filter((ev) => {
    if (normalizedType !== "all" && ev.eventType !== normalizedType) return false;

    if (startMs !== null || endMs !== null) {
      if (!ev.recordedAt) return false;
      const evMs = new Date(ev.recordedAt).getTime();
      if (startMs !== null && evMs < startMs) return false;
      if (endMs !== null && evMs > endMs) return false;
    }

    if (searchTerm) {
      const haystack = [
        ev.title,
        ev.facilityName,
        ev.eventLabel,
        ev.category,
        ev.details?.description,
        ev.details?.notes,
        ev.details?.reason,
        ev.details?.location,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(searchTerm)) return false;
    }

    return true;
  });

  const paginated = filtered.slice(parsedOffset, parsedOffset + parsedLimit);
  return {
    events: paginated,
    total: filtered.length,
    limit: parsedLimit,
    offset: parsedOffset,
    hasMore: parsedOffset + paginated.length < filtered.length,
  };
}
