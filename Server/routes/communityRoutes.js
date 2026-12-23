import express from "express";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import { findUserById } from "../services/userRepository.js";
import {
  COLLECTIONS,
  createNotificationRecord,
  findDocumentById,
  insertDocument,
  listDocuments,
  updateDocumentById,
} from "../services/mongoRepository.js";

const router = express.Router();

const APPOINTMENT_STATUSES = new Set([
  "Pending",
  "Approved",
  "Rejected",
  "Completed",
  "Cancelled",
]);

const REGISTRATION_STATUSES = new Set([
  "Registered",
  "Cancelled",
  "Completed",
]);

async function getAuthenticatedMemberProfile(uid) {
  const user = await findUserById(uid);
  return {
    id: uid,
    name: user?.name || "Community Member",
    email: user?.email || "",
  };
}

function isPastDateString(dateStr) {
  if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    return { invalid: true, isPast: false };
  }
  const [y, m, d] = dateStr.trim().split("-").map(Number);
  const parsed = new Date(y, m - 1, d);
  if (
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return { invalid: true, isPast: false };
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return { invalid: false, isPast: parsed < today };
}

// ==========================================
// APPOINTMENT REQUESTS
// ==========================================

router.get("/appointments", requireAuth, async (req, res) => {
  try {
    let items = await listDocuments(
      COLLECTIONS.appointments,
      req.user.role === "member" ? { memberId: req.user.uid } : {},
      { sort: { createdAt: -1 } }
    );

    const statusFilter = (req.query.status || "").toString().trim();
    const dateFilter = (req.query.date || "").toString().trim();

    if (statusFilter && statusFilter !== "All") {
      items = items.filter((a) => a.status === statusFilter);
    }
    if (dateFilter) {
      items = items.filter((a) => a.preferredDate === dateFilter);
    }

    return res.json({
      success: true,
      appointments: items,
      total: items.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load appointment requests.",
    });
  }
});

router.get("/appointments/:id", requireAuth, async (req, res) => {
  try {
    const appt = await findDocumentById(COLLECTIONS.appointments, req.params.id);
    if (!appt) {
      return res.status(404).json({ success: false, message: "Appointment request not found." });
    }
    if (req.user.role === "member" && appt.memberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to view this appointment request.",
      });
    }
    return res.json({ success: true, appointment: appt });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load appointment." });
  }
});

router.post("/appointments", requireAuth, requireRole("member"), async (req, res) => {
  try {
    const { facilityId, preferredDate, preferredTime, reason } = req.body || {};

    if (!facilityId || !preferredDate || !preferredTime?.trim() || !reason?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Facility, preferred date, preferred time, and reason are required.",
      });
    }

    const dateCheck = isPastDateString(preferredDate);
    if (dateCheck.invalid) {
      return res.status(400).json({
        success: false,
        message: "Invalid appointment date format. Use YYYY-MM-DD.",
      });
    }
    if (dateCheck.isPast) {
      return res.status(400).json({
        success: false,
        message: "Appointment date cannot be in the past.",
      });
    }

    const trimmedReason = reason.trim();
    if (trimmedReason.length > 300) {
      return res.status(400).json({
        success: false,
        message: "Reason must be 300 characters or fewer.",
      });
    }

    const facility = await findDocumentById(COLLECTIONS.facilities, String(facilityId));
    if (!facility) {
      return res.status(404).json({
        success: false,
        message: "Selected healthcare facility was not found.",
      });
    }
    if (facility.isActive === false || String(facility.status || "").toLowerCase() === "inactive") {
      return res.status(400).json({
        success: false,
        code: "FACILITY_INACTIVE",
        message: "Selected healthcare facility is currently inactive and cannot accept new appointments.",
      });
    }

    const appointments = await listDocuments(COLLECTIONS.appointments, { memberId: req.user.uid });
    const duplicate = appointments.find(
      (a) =>
        String(a.facilityId) === String(facility.id) &&
        a.preferredDate === preferredDate.trim() &&
        a.preferredTime === preferredTime.trim() &&
        (a.status === "Pending" || a.status === "Approved")
    );

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "You already have an active appointment request for this facility and slot.",
      });
    }

    const member = await getAuthenticatedMemberProfile(req.user.uid);
    const nowIso = new Date().toISOString();

    const newAppt = {
      id: `appt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId: member.id,
      memberName: member.name,
      memberEmail: member.email,
      facilityId: String(facility.id),
      facilityName: facility.name,
      facilityLocation: facility.location,
      preferredDate: preferredDate.trim(),
      preferredTime: preferredTime.trim(),
      reason: trimmedReason,
      status: "Pending",
      rejectionReason: "",
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await insertDocument(COLLECTIONS.appointments, newAppt);

    await createNotificationRecord({
      title: "New Appointment Request",
      message: `${member.name} requested an appointment at ${facility.name} on ${newAppt.preferredDate} (${newAppt.preferredTime}).`,
      targetRole: "worker",
      type: "appointment",
    });

    return res.status(201).json({
      success: true,
      message: "Appointment request submitted (Pending review).",
      appointment: newAppt,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to submit appointment request.",
    });
  }
});

router.patch("/appointments/:id/status", requireAuth, async (req, res) => {
  try {
    const { status, rejectionReason } = req.body || {};
    if (!APPOINTMENT_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid appointment status.",
      });
    }

    const current = await findDocumentById(COLLECTIONS.appointments, req.params.id);
    if (!current) {
      return res.status(404).json({
        success: false,
        message: "Appointment request not found.",
      });
    }

    if (req.user.role === "member") {
      if (current.memberId !== req.user.uid) {
        return res.status(403).json({
          success: false,
          message: "Not authorized to modify another member's appointment.",
        });
      }
      if (status !== "Cancelled" || current.status !== "Pending") {
        return res.status(403).json({
          success: false,
          message: "Members can only cancel their own Pending appointment requests.",
        });
      }
    } else if (req.user.role === "worker" || req.user.role === "admin") {
      const allowedTransitions = {
        Pending: new Set(["Approved", "Rejected"]),
        Approved: new Set(["Completed", "Cancelled"]),
      };
      const allowedNext = allowedTransitions[current.status];
      if (!allowedNext || !allowedNext.has(status)) {
        return res.status(400).json({
          success: false,
          message: `Cannot transition appointment from ${current.status} to ${status}.`,
        });
      }
    } else {
      return res.status(403).json({ success: false, message: "Forbidden." });
    }

    const trimmedRejection =
      status === "Rejected" ? (rejectionReason || "").toString().trim().slice(0, 300) : "";

    if (status === "Rejected" && !trimmedRejection) {
      return res.status(400).json({
        success: false,
        message: "Please provide a rejection reason.",
      });
    }

    const patch = {
      status,
      rejectionReason: trimmedRejection,
      updatedAt: new Date().toISOString(),
    };
    const updatedAppt = (await updateDocumentById(COLLECTIONS.appointments, current.id, patch)) || {
      ...current,
      ...patch,
    };

    if (req.user.role === "worker" || req.user.role === "admin") {
      await createNotificationRecord({
        title: `Appointment ${status}`,
        message: `Your appointment request at ${current.facilityName} (${current.preferredDate}) is now ${status}.${trimmedRejection ? ` Reason: ${trimmedRejection}` : ""}`,
        targetRole: "member",
        targetUserId: current.memberId,
        type: "appointment",
      });
    } else {
      await createNotificationRecord({
        title: "Appointment Cancelled by Member",
        message: `${current.memberName} cancelled their appointment request at ${current.facilityName} (${current.preferredDate}).`,
        targetRole: "worker",
        type: "appointment",
      });
    }

    return res.json({
      success: true,
      message: `Appointment marked as ${status}.`,
      appointment: updatedAppt,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to update appointment status.",
    });
  }
});

router.delete("/appointments/:id", requireAuth, async (req, res) => {
  try {
    const current = await findDocumentById(COLLECTIONS.appointments, req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: "Appointment request not found." });
    }
    if (req.user.role !== "worker" && req.user.role !== "admin" && current.memberId !== req.user.uid) {
      return res.status(403).json({ success: false, message: "Not authorized." });
    }
    if (current.status !== "Pending") {
      return res.status(400).json({
        success: false,
        message: "Only Pending appointment requests can be cancelled.",
      });
    }

    const patch = {
      status: "Cancelled",
      updatedAt: new Date().toISOString(),
    };
    const updatedAppt = (await updateDocumentById(COLLECTIONS.appointments, current.id, patch)) || {
      ...current,
      ...patch,
    };

    return res.json({
      success: true,
      message: "Appointment request cancelled.",
      appointment: updatedAppt,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to cancel appointment." });
  }
});

// ==========================================
// HEALTH CAMP REGISTRATIONS
// ==========================================

router.get("/camp-registrations", requireAuth, async (req, res) => {
  try {
    let items = await listDocuments(
      COLLECTIONS.campRegistrations,
      req.user.role === "member" ? { memberId: req.user.uid } : {},
      { sort: { createdAt: -1 } }
    );

    const campIdFilter = (req.query.campId || "").toString().trim();
    const statusFilter = (req.query.status || "").toString().trim();

    if (campIdFilter) {
      items = items.filter((r) => String(r.campId) === campIdFilter);
    }
    if (statusFilter && statusFilter !== "All") {
      items = items.filter((r) => r.status === statusFilter);
    }

    return res.json({
      success: true,
      registrations: items,
      total: items.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load camp registrations.",
    });
  }
});

router.post("/camp-registrations", requireAuth, requireRole("member"), async (req, res) => {
  try {
    const { campId } = req.body || {};
    if (!campId) {
      return res.status(400).json({
        success: false,
        message: "Health camp ID is required.",
      });
    }

    const camp = await findDocumentById(COLLECTIONS.camps, String(campId));
    if (!camp) {
      return res.status(404).json({
        success: false,
        message: "Selected health camp was not found.",
      });
    }

    if (camp.status === "cancelled" || camp.status === "completed") {
      return res.status(400).json({
        success: false,
        message: "This health camp is no longer open for registration.",
      });
    }

    const registrations = await listDocuments(COLLECTIONS.campRegistrations, {
      campId: String(camp.id),
    });
    const existingActive = registrations.find(
      (r) =>
        r.memberId === req.user.uid &&
        r.status === "Registered"
    );

    if (existingActive) {
      return res.status(409).json({
        success: false,
        message: "You are already registered for this health camp.",
      });
    }

    // Enforce capacity ONLY when reliable capacity data exists on the camp
    if (typeof camp.capacity === "number" && Number.isFinite(camp.capacity) && camp.capacity > 0) {
      const activeCount = registrations.filter(
        (r) => r.status === "Registered" || r.status === "Completed"
      ).length;
      if (activeCount >= camp.capacity) {
        return res.status(409).json({
          success: false,
          message: "This health camp has reached its registration capacity.",
        });
      }
    }

    const member = await getAuthenticatedMemberProfile(req.user.uid);
    const nowIso = new Date().toISOString();

    const newReg = {
      id: `creg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      campId: String(camp.id),
      campTitle: camp.title,
      campLocation: camp.location,
      campDate: camp.date,
      campTime: camp.time,
      memberId: member.id,
      memberName: member.name,
      memberEmail: member.email,
      status: "Registered",
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await insertDocument(COLLECTIONS.campRegistrations, newReg);

    await createNotificationRecord({
      title: "Health Camp Registration Confirmed",
      message: `You are registered for ${camp.title} at ${camp.location} on ${camp.date}.`,
      targetRole: "member",
      targetUserId: member.id,
      type: "camp",
    });

    await createNotificationRecord({
      title: "New Camp Registration",
      message: `${member.name} registered for ${camp.title} (${camp.date}).`,
      targetRole: "worker",
      type: "camp",
    });

    return res.status(201).json({
      success: true,
      message: "Registered for health camp successfully.",
      registration: newReg,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to complete camp registration.",
    });
  }
});

router.patch("/camp-registrations/:id/status", requireAuth, async (req, res) => {
  try {
    const { status } = req.body || {};
    if (!REGISTRATION_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid registration status.",
      });
    }

    const current = await findDocumentById(COLLECTIONS.campRegistrations, req.params.id);
    if (!current) {
      return res.status(404).json({
        success: false,
        message: "Camp registration not found.",
      });
    }

    if (req.user.role === "member") {
      if (current.memberId !== req.user.uid) {
        return res.status(403).json({
          success: false,
          message: "Not authorized to modify another member's registration.",
        });
      }
      if (status !== "Cancelled" || current.status !== "Registered") {
        return res.status(403).json({
          success: false,
          message: "Members can only cancel their own active registration.",
        });
      }
    } else if (req.user.role === "worker" || req.user.role === "admin") {
      if (current.status !== "Registered" || (status !== "Completed" && status !== "Cancelled")) {
        return res.status(400).json({
          success: false,
          message: `Cannot transition registration from ${current.status} to ${status}.`,
        });
      }
    } else {
      return res.status(403).json({ success: false, message: "Forbidden." });
    }

    const patch = {
      status,
      updatedAt: new Date().toISOString(),
    };
    const updatedReg =
      (await updateDocumentById(COLLECTIONS.campRegistrations, current.id, patch)) || {
        ...current,
        ...patch,
      };

    await createNotificationRecord({
      title: `Camp Registration ${status}`,
      message: `Registration for ${current.campTitle} (${current.campDate}) is now ${status}.`,
      targetRole: req.user.role === "worker" ? "member" : "worker",
      targetUserId: req.user.role === "worker" ? current.memberId : null,
      type: "camp",
    });

    return res.json({
      success: true,
      message: `Camp registration marked as ${status}.`,
      registration: updatedReg,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to update camp registration.",
    });
  }
});

router.delete("/camp-registrations/:id", requireAuth, async (req, res) => {
  try {
    const current = await findDocumentById(COLLECTIONS.campRegistrations, req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: "Camp registration not found." });
    }
    if (req.user.role !== "worker" && current.memberId !== req.user.uid) {
      return res.status(403).json({ success: false, message: "Not authorized." });
    }
    if (current.status !== "Registered") {
      return res.status(400).json({
        success: false,
        message: "Only active Registered entries can be cancelled.",
      });
    }

    const patch = {
      status: "Cancelled",
      updatedAt: new Date().toISOString(),
    };
    const updatedReg =
      (await updateDocumentById(COLLECTIONS.campRegistrations, current.id, patch)) || {
        ...current,
        ...patch,
      };

    return res.json({
      success: true,
      message: "Camp registration cancelled.",
      registration: updatedReg,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to cancel registration." });
  }
});

export default router;
