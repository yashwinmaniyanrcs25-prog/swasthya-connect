import express from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { DATA_FILES, readCollection, writeCollection } from "../services/dataStore.js";
import { buildMemberTimeline } from "../services/timelineService.js";
import {
  computeNextOccurrenceIso,
  parseValidIsoDate,
  processDueReminders,
  RECURRENCE_OPTIONS,
  REMINDER_STATUSES,
  REMINDER_TYPES,
} from "../services/reminderService.js";

const router = express.Router();

// ==========================================
// PERSONAL HEALTH TIMELINE (OWNER ONLY)
// ==========================================

router.get("/health-timeline", requireAuth, (req, res) => {
  try {
    const result = buildMemberTimeline(req.user.uid, {
      type: req.query.type,
      startDate: req.query.startDate,
      endDate: req.query.endDate,
      search: req.query.search,
      limit: req.query.limit,
      offset: req.query.offset,
    });

    return res.json({
      success: true,
      ...result,
      lastUpdated: new Date().toISOString(),
    });
  } catch (err) {
    if (err?.statusCode === 400) {
      return res.status(400).json({
        success: false,
        message: err.message,
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to load personal health timeline.",
    });
  }
});

// ==========================================
// PERSONAL HEALTH REMINDERS (OWNER ONLY)
// ==========================================

router.get("/reminders", requireAuth, (req, res) => {
  try {
    const { reminders: allReminders } = processDueReminders(req.user.uid);
    const mine = allReminders.filter((r) => r.memberId === req.user.uid);
    const nowMs = Date.now();

    const statusFilter = (req.query.status || "").toString().trim().toLowerCase();
    const typeFilter = (req.query.type || "").toString().trim().toLowerCase();

    const upcomingCount = mine.filter(
      (r) => r.status === "scheduled" && new Date(r.dueAt).getTime() >= nowMs
    ).length;
    const overdueCount = mine.filter(
      (r) => r.status === "scheduled" && new Date(r.dueAt).getTime() < nowMs
    ).length;
    const completedCount = mine.filter(
      (r) => r.status === "completed" || (r.completedCount || 0) > 0
    ).length;

    let filtered = mine;
    if (statusFilter && statusFilter !== "all") {
      if (statusFilter === "upcoming") {
        filtered = filtered.filter(
          (r) => r.status === "scheduled" && new Date(r.dueAt).getTime() >= nowMs
        );
      } else if (statusFilter === "overdue") {
        filtered = filtered.filter(
          (r) => r.status === "scheduled" && new Date(r.dueAt).getTime() < nowMs
        );
      } else {
        filtered = filtered.filter((r) => r.status === statusFilter);
      }
    }

    if (typeFilter && typeFilter !== "all") {
      filtered = filtered.filter((r) => r.type === typeFilter);
    }

    filtered.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());

    return res.json({
      success: true,
      reminders: filtered,
      counts: {
        upcoming: upcomingCount,
        overdue: overdueCount,
        completed: completedCount,
        total: mine.length,
      },
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load health reminders.",
    });
  }
});

router.get("/reminders/:id", requireAuth, (req, res) => {
  try {
    const reminders = readCollection(DATA_FILES.reminders);
    const item = reminders.find((r) => String(r.id) === String(req.params.id));
    if (!item) {
      return res.status(404).json({ success: false, message: "Reminder not found." });
    }
    if (item.memberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to access this reminder.",
      });
    }
    return res.json({ success: true, reminder: item });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load reminder." });
  }
});

router.post("/reminders", requireAuth, (req, res) => {
  try {
    const { type, title, notes, dueAt, recurrence = "none" } = req.body || {};
    const normalizedType = (type || "").toString().trim().toLowerCase();
    const normalizedRecurrence = (recurrence || "none").toString().trim().toLowerCase();
    const trimmedTitle = typeof title === "string" ? title.trim() : "";
    const trimmedNotes = typeof notes === "string" ? notes.trim() : "";

    if (!REMINDER_TYPES.has(normalizedType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid reminder category. Choose medicine, appointment, checkup, followup, or custom.",
      });
    }
    if (!trimmedTitle || trimmedTitle.length > 140) {
      return res.status(400).json({
        success: false,
        message: "Reminder title is required (up to 140 characters).",
      });
    }
    if (trimmedNotes.length > 300) {
      return res.status(400).json({
        success: false,
        message: "Reminder notes cannot exceed 300 characters.",
      });
    }
    if (!RECURRENCE_OPTIONS.has(normalizedRecurrence)) {
      return res.status(400).json({
        success: false,
        message: "Invalid recurrence schedule. Choose none, daily, weekly, or monthly.",
      });
    }

    const dueIso = parseValidIsoDate(dueAt);
    if (!dueIso) {
      return res.status(400).json({
        success: false,
        message: "A valid ISO 8601 date and time is required.",
      });
    }

    const reminders = readCollection(DATA_FILES.reminders);
    const duplicate = reminders.find(
      (r) =>
        r.memberId === req.user.uid &&
        r.status === "scheduled" &&
        r.type === normalizedType &&
        r.title.toLowerCase() === trimmedTitle.toLowerCase() &&
        r.dueAt === dueIso
    );
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "An identical scheduled reminder already exists for this date and time.",
      });
    }

    const nowIso = new Date().toISOString();
    const newReminder = {
      id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId: req.user.uid,
      type: normalizedType,
      title: trimmedTitle,
      notes: trimmedNotes,
      dueAt: dueIso,
      recurrence: normalizedRecurrence,
      status: "scheduled",
      lastNotifiedOccurrence: null,
      lastNotifiedAt: null,
      completedCount: 0,
      lastCompletedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    reminders.unshift(newReminder);
    writeCollection(DATA_FILES.reminders, reminders);

    return res.status(201).json({
      success: true,
      message: "Health reminder scheduled.",
      reminder: newReminder,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to create health reminder.",
    });
  }
});

router.patch("/reminders/:id", requireAuth, (req, res) => {
  try {
    const reminders = readCollection(DATA_FILES.reminders);
    const idx = reminders.findIndex((r) => String(r.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Reminder not found." });
    }

    const current = reminders[idx];
    if (current.memberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to modify this reminder.",
      });
    }

    const { type, title, notes, dueAt, recurrence, status } = req.body || {};
    const nowIso = new Date().toISOString();
    let next = { ...current };

    if (type !== undefined) {
      const normalizedType = String(type).trim().toLowerCase();
      if (!REMINDER_TYPES.has(normalizedType)) {
        return res.status(400).json({ success: false, message: "Invalid reminder category." });
      }
      next.type = normalizedType;
    }

    if (title !== undefined) {
      const trimmedTitle = typeof title === "string" ? title.trim() : "";
      if (!trimmedTitle || trimmedTitle.length > 140) {
        return res.status(400).json({
          success: false,
          message: "Reminder title is required (up to 140 characters).",
        });
      }
      next.title = trimmedTitle;
    }

    if (notes !== undefined) {
      const trimmedNotes = typeof notes === "string" ? notes.trim() : "";
      if (trimmedNotes.length > 300) {
        return res.status(400).json({
          success: false,
          message: "Reminder notes cannot exceed 300 characters.",
        });
      }
      next.notes = trimmedNotes;
    }

    if (recurrence !== undefined) {
      const normalizedRecurrence = String(recurrence).trim().toLowerCase();
      if (!RECURRENCE_OPTIONS.has(normalizedRecurrence)) {
        return res.status(400).json({ success: false, message: "Invalid recurrence schedule." });
      }
      next.recurrence = normalizedRecurrence;
    }

    if (dueAt !== undefined) {
      const dueIso = parseValidIsoDate(dueAt);
      if (!dueIso) {
        return res.status(400).json({ success: false, message: "Invalid reminder date and time." });
      }
      if (dueIso !== current.dueAt) {
        next.dueAt = dueIso;
        next.lastNotifiedOccurrence = null;
      }
    }

    if (status !== undefined) {
      const normalizedStatus = String(status).trim().toLowerCase();
      if (!REMINDER_STATUSES.has(normalizedStatus)) {
        return res.status(400).json({ success: false, message: "Invalid reminder status." });
      }

      if (current.status === "cancelled" && normalizedStatus !== "cancelled") {
        return res.status(400).json({
          success: false,
          message: "Cancelled reminders cannot be reactivated.",
        });
      }

      if (normalizedStatus === "completed") {
        if (next.recurrence && next.recurrence !== "none") {
          // Advance recurring reminder to next occurrence and reset occurrence notification
          next.dueAt = computeNextOccurrenceIso(next.dueAt, next.recurrence);
          next.status = "scheduled";
          next.lastNotifiedOccurrence = null;
          next.lastCompletedAt = nowIso;
          next.completedCount = (current.completedCount || 0) + 1;
        } else {
          next.status = "completed";
          next.lastCompletedAt = nowIso;
          next.completedCount = (current.completedCount || 0) + 1;
        }
      } else {
        next.status = normalizedStatus;
      }
    }

    next.updatedAt = nowIso;
    reminders[idx] = next;
    writeCollection(DATA_FILES.reminders, reminders);

    return res.json({
      success: true,
      message: "Health reminder updated.",
      reminder: next,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to update health reminder.",
    });
  }
});

router.delete("/reminders/:id", requireAuth, (req, res) => {
  try {
    const reminders = readCollection(DATA_FILES.reminders);
    const idx = reminders.findIndex((r) => String(r.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Reminder not found." });
    }
    const current = reminders[idx];
    if (current.memberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to cancel this reminder.",
      });
    }
    if (current.status === "cancelled") {
      return res.json({
        success: true,
        message: "Reminder is already cancelled.",
        reminder: current,
      });
    }

    reminders[idx] = {
      ...current,
      status: "cancelled",
      updatedAt: new Date().toISOString(),
    };
    writeCollection(DATA_FILES.reminders, reminders);

    return res.json({
      success: true,
      message: "Health reminder cancelled.",
      reminder: reminders[idx],
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to cancel health reminder.",
    });
  }
});

export default router;
