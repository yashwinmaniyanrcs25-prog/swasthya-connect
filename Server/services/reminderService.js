import {
  createNotification,
  DATA_FILES,
  readCollection,
  writeCollection,
} from "./dataStore.js";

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
export function processDueReminders(memberId = null, now = new Date()) {
  const reminders = readCollection(DATA_FILES.reminders);
  const nowMs = now.getTime();
  let modified = false;
  let generatedCount = 0;

  const updated = reminders.map((rem) => {
    if (memberId && rem.memberId !== memberId) return rem;
    if (rem.status !== "scheduled") return rem;

    const dueMs = new Date(rem.dueAt).getTime();
    if (Number.isNaN(dueMs) || dueMs > nowMs) return rem;

    // Occurrence key is the scheduled dueAt ISO timestamp
    if (rem.lastNotifiedOccurrence === rem.dueAt) {
      return rem;
    }

    createNotification({
      title: "Health Reminder Due",
      message: `${rem.title}${rem.notes ? ` — ${rem.notes}` : ""}`,
      targetRole: "member",
      targetUserId: rem.memberId,
      type: "reminder",
    });

    modified = true;
    generatedCount += 1;

    return {
      ...rem,
      lastNotifiedOccurrence: rem.dueAt,
      lastNotifiedAt: now.toISOString(),
    };
  });

  if (modified) {
    writeCollection(DATA_FILES.reminders, updated);
  }

  return { generatedCount, reminders: updated };
}
