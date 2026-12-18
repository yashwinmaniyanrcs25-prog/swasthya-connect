import {
  COLLECTIONS,
  createNotificationRecord,
  listDocuments,
  updateDocumentById,
} from "./mongoRepository.js";

export const REMINDER_TYPES = new Set([
  "medicine",
  "appointment",
  "checkup",
  "followup",
  "custom",
]);

export const RECURRENCE_OPTIONS = new Set(["none", "daily", "weekly", "monthly"]);

export const REMINDER_STATUSES = new Set([
  "scheduled",
  "completed",
  "dismissed",
  "cancelled",
]);

export function parseValidIsoDate(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const d = new Date(value.trim());
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function computeNextOccurrenceIso(currentDueIso, recurrence) {
  const base = new Date(currentDueIso);
  if (Number.isNaN(base.getTime())) return currentDueIso;

  const next = new Date(base.getTime());
  if (recurrence === "daily") {
    next.setUTCDate(next.getUTCDate() + 1);
  } else if (recurrence === "weekly") {
    next.setUTCDate(next.getUTCDate() + 7);
  } else if (recurrence === "monthly") {
    const targetMonth = next.getUTCMonth() + 1;
    next.setUTCMonth(targetMonth);
  }
  return next.toISOString();
}

/**
 * Idempotently processes due scheduled reminders and generates at most one
 * in-app notification per reminder occurrence (persisted via lastNotifiedOccurrence).
 */
export async function processDueReminders(memberId = null, now = new Date()) {
  const reminders = await listDocuments(
    COLLECTIONS.reminders,
    memberId ? { memberId } : {}
  );
  const nowMs = now.getTime();
  let generatedCount = 0;

  const updated = [];
  for (const rem of reminders) {
    if (rem.status !== "scheduled") {
      updated.push(rem);
      continue;
    }

    const dueMs = new Date(rem.dueAt).getTime();
    if (Number.isNaN(dueMs) || dueMs > nowMs) {
      updated.push(rem);
      continue;
    }

    // Occurrence key is the scheduled dueAt ISO timestamp
    if (rem.lastNotifiedOccurrence === rem.dueAt) {
      updated.push(rem);
      continue;
    }

    await createNotificationRecord({
      title: "Health Reminder Due",
      message: `${rem.title}${rem.notes ? ` — ${rem.notes}` : ""}`,
      targetRole: "member",
      targetUserId: rem.memberId,
      type: "reminder",
    });

    generatedCount += 1;
    const patch = {
      lastNotifiedOccurrence: rem.dueAt,
      lastNotifiedAt: now.toISOString(),
    };
    await updateDocumentById(COLLECTIONS.reminders, rem.id, patch);
    updated.push({ ...rem, ...patch });
  }

  return { generatedCount, reminders: updated };
}
