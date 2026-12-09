import express from "express";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import { processDueReminders } from "../services/reminderService.js";
import {
  computeOverviewStats,
  createNotification,
  DATA_FILES,
  readCollection,
  writeCollection,
} from "../services/dataStore.js";

const router = express.Router();

// ==========================================
// DASHBOARD OVERVIEW (PUBLIC AGGREGATES ONLY)
// ==========================================

router.get("/dashboard/overview", (req, res) => {
  try {
    const overview = computeOverviewStats();
    return res.json({
      success: true,
      overview,
      systemStatus: "active",
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load dashboard overview.",
    });
  }
});

// ==========================================
// ROLE-BASED DASHBOARD STATISTICS (AUTH)
// ==========================================

router.get("/dashboard/statistics", requireAuth, (req, res) => {
  try {
    const overview = computeOverviewStats();
    const reports = readCollection(DATA_FILES.reports);
    const camps = readCollection(DATA_FILES.camps);
    const facilities = readCollection(DATA_FILES.facilities);
    const appointments = readCollection(DATA_FILES.appointments);
    const campRegistrations = readCollection(DATA_FILES.campRegistrations);
    const feedbackComplaints = readCollection(DATA_FILES.feedbackComplaints);
    const familyProfiles = readCollection(DATA_FILES.familyProfiles);

    if (req.user.role === "worker") {
      return res.json({
        success: true,
        role: "worker",
        statistics: {
          facilitiesCount: overview.facilitiesCount,
          campsCount: overview.campsCount,
          reportsCount: overview.reportsCount,
          areasCovered: overview.areasCovered,
          healthStats: overview.healthStats,
          appointmentsCount: appointments.length,
          pendingAppointmentsCount: appointments.filter((a) => a.status === "Pending").length,
          campRegistrationsCount: campRegistrations.filter(
            (r) => r.status === "Registered" || r.status === "Completed"
          ).length,
          feedbackComplaintsCount: feedbackComplaints.length,
          openComplaintsCount: feedbackComplaints.filter(
            (fc) => !["Resolved", "Closed", "Withdrawn", "Rejected"].includes(fc.status)
          ).length,
        },
        recentReports: reports.slice(0, 5),
        upcomingCamps: camps
          .filter((c) => c.status !== "cancelled" && c.status !== "completed")
          .slice(0, 5),
        facilitiesCount: facilities.length,
        lastUpdated: overview.lastUpdated,
      });
    }

    const myReports = reports.filter((r) => r.userId === req.user.uid);
    const allRecords = readCollection(DATA_FILES.healthRecords);
    const myRecords = allRecords.filter((hr) => hr.userId === req.user.uid);
    const myAppointments = appointments.filter((a) => a.memberId === req.user.uid);
    const myRegistrations = campRegistrations.filter((r) => r.memberId === req.user.uid);
    const myFeedback = feedbackComplaints.filter((fc) => fc.memberId === req.user.uid);
    const myFamilyProfiles = familyProfiles.filter((fp) => fp.ownerMemberId === req.user.uid);

    return res.json({
      success: true,
      role: "member",
      statistics: {
        facilitiesCount: overview.facilitiesCount,
        campsCount: overview.campsCount,
        myReportsCount: myReports.length,
        myHealthRecordsCount: myRecords.length,
        myConcernsCount: myRecords.filter((hr) => hr.type === "concern").length,
        myMeasurementsCount: myRecords.filter((hr) => hr.type === "measurement").length,
        myMedicationsCount: myRecords.filter((hr) => hr.type === "medication").length,
        myAppointmentsCount: myAppointments.length,
        myPendingAppointmentsCount: myAppointments.filter((a) => a.status === "Pending").length,
        myCampRegistrationsCount: myRegistrations.filter(
          (r) => r.status === "Registered" || r.status === "Completed"
        ).length,
        myFeedbackComplaintsCount: myFeedback.length,
        myFamilyProfilesCount: myFamilyProfiles.length,
      },
      lastUpdated: overview.lastUpdated,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load dashboard statistics.",
    });
  }
});

// ==========================================
// AUTHENTICATED USER PROFILE
// ==========================================

router.get("/users/profile", requireAuth, (req, res) => {
  try {
    const users = readCollection(DATA_FILES.users);
    const user = users.find((u) => u.id === req.user.uid);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User profile not found.",
      });
    }

    return res.json({
      success: true,
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        authProvider: user.authProvider || "local",
        createdAt: user.createdAt,
      },
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load profile.",
    });
  }
});

// ==========================================
// FACILITIES (LIST / CREATE / UPDATE / DELETE)
// ==========================================

router.get("/facilities", (req, res) => {
  try {
    const search = (req.query.search || "").toString().trim().toLowerCase();
    const type = (req.query.type || "All").toString().trim();
    const status = (req.query.status || "All").toString().trim();

    let facilities = readCollection(DATA_FILES.facilities);

    if (search) {
      facilities = facilities.filter(
        (f) =>
          (f.name || "").toLowerCase().includes(search) ||
          (f.location || "").toLowerCase().includes(search) ||
          (f.services || "").toLowerCase().includes(search)
      );
    }

    if (type && type !== "All") {
      facilities = facilities.filter((f) => f.type === type);
    }

    if (status && status !== "All") {
      facilities = facilities.filter((f) => f.status === status);
    }

    return res.json({
      success: true,
      facilities,
      total: facilities.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load facilities.",
    });
  }
});

router.post("/facilities", requireAuth, requireRole("worker"), (req, res) => {
  try {
    const { name, location, type, phone, status, services, hours } = req.body || {};

    if (!name?.trim() || !location?.trim() || !type?.trim() || !phone?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Facility name, location, type, and phone are required.",
      });
    }

    const facilities = readCollection(DATA_FILES.facilities);
    const duplicate = facilities.find(
      (f) =>
        f.name.toLowerCase() === name.trim().toLowerCase() &&
        f.location.toLowerCase() === location.trim().toLowerCase()
    );

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "A facility with this name and location already exists.",
      });
    }

    const newFacility = {
      id: `fac-${Date.now()}`,
      name: name.trim(),
      location: location.trim(),
      type: type.trim(),
      phone: phone.trim(),
      status: (status || "Available").trim(),
      services: (services || "General Healthcare").trim(),
      hours: (hours || "9:00 AM - 5:00 PM").trim(),
      createdBy: req.user.uid,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    facilities.unshift(newFacility);
    writeCollection(DATA_FILES.facilities, facilities);
    createNotification({
      title: "New Healthcare Facility Added",
      message: `${newFacility.name} (${newFacility.location}) is now listed.`,
      targetRole: "all",
      type: "facility",
    });

    return res.status(201).json({
      success: true,
      message: "Healthcare facility added successfully.",
      facility: newFacility,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to add facility.",
    });
  }
});

router.patch("/facilities/:id", requireAuth, requireRole("worker"), (req, res) => {
  try {
    const facilities = readCollection(DATA_FILES.facilities);
    const idx = facilities.findIndex((f) => String(f.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({
        success: false,
        message: "Facility not found.",
      });
    }

    const allowedFields = ["name", "location", "type", "phone", "status", "services", "hours"];
    const updated = { ...facilities[idx] };
    for (const field of allowedFields) {
      if (typeof req.body?.[field] === "string" && req.body[field].trim()) {
        updated[field] = req.body[field].trim();
      }
    }
    updated.updatedAt = new Date().toISOString();

    facilities[idx] = updated;
    writeCollection(DATA_FILES.facilities, facilities);

    return res.json({
      success: true,
      message: "Facility updated successfully.",
      facility: updated,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to update facility.",
    });
  }
});

router.delete("/facilities/:id", requireAuth, requireRole("worker"), (req, res) => {
  try {
    const facilities = readCollection(DATA_FILES.facilities);
    const next = facilities.filter((f) => String(f.id) !== String(req.params.id));
    if (next.length === facilities.length) {
      return res.status(404).json({
        success: false,
        message: "Facility not found.",
      });
    }

    writeCollection(DATA_FILES.facilities, next);
    return res.json({
      success: true,
      message: "Facility deleted successfully.",
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to delete facility.",
    });
  }
});

// ==========================================
// HEALTH CAMPS (LIST / CREATE / UPDATE / DELETE)
// ==========================================

router.get("/camps", (req, res) => {
  try {
    let camps = readCollection(DATA_FILES.camps);
    const registrations = readCollection(DATA_FILES.campRegistrations);
    const status = (req.query.status || "All").toString().trim();
    if (status && status !== "All") {
      camps = camps.filter((c) => c.status === status);
    }

    const enrichedCamps = camps.map((camp) => {
      const registeredCount = registrations.filter(
        (r) =>
          String(r.campId) === String(camp.id) &&
          (r.status === "Registered" || r.status === "Completed")
      ).length;
      const hasCapacity = typeof camp.capacity === "number" && camp.capacity > 0;
      return {
        ...camp,
        registeredCount,
        ...(hasCapacity
          ? { availableSpots: Math.max(0, camp.capacity - registeredCount) }
          : {}),
      };
    });

    return res.json({
      success: true,
      camps: enrichedCamps,
      total: enrichedCamps.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load health camps.",
    });
  }
});

router.post("/camps", requireAuth, requireRole("worker"), (req, res) => {
  try {
    const { title, location, date, time, description, capacity } = req.body || {};
    if (!title?.trim() || !location?.trim() || !date?.trim() || !time?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Camp title, location, date, and time are required.",
      });
    }

    let parsedCapacity;
    if (capacity !== undefined && capacity !== null && capacity !== "") {
      const num = Number(capacity);
      if (!Number.isInteger(num) || num <= 0) {
        return res.status(400).json({
          success: false,
          message: "Camp capacity must be a positive whole number.",
        });
      }
      parsedCapacity = num;
    }

    const camps = readCollection(DATA_FILES.camps);
    const duplicate = camps.find(
      (c) =>
        c.title.toLowerCase() === title.trim().toLowerCase() &&
        c.date === date.trim() &&
        c.location.toLowerCase() === location.trim().toLowerCase()
    );
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "This health camp is already scheduled.",
      });
    }

    const newCamp = {
      id: `camp-${Date.now()}`,
      title: title.trim(),
      location: location.trim(),
      date: date.trim(),
      time: time.trim(),
      description: (description || "").trim(),
      ...(parsedCapacity ? { capacity: parsedCapacity } : {}),
      status: "upcoming",
      createdBy: req.user.uid,
      createdAt: new Date().toISOString(),
    };

    camps.unshift(newCamp);
    writeCollection(DATA_FILES.camps, camps);
    createNotification({
      title: "Upcoming Health Camp",
      message: `${newCamp.title} at ${newCamp.location} on ${newCamp.date}.`,
      targetRole: "all",
      type: "camp",
    });

    return res.status(201).json({
      success: true,
      message: "Health camp created successfully.",
      camp: newCamp,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to create health camp.",
    });
  }
});

router.patch("/camps/:id", requireAuth, requireRole("worker"), (req, res) => {
  try {
    const camps = readCollection(DATA_FILES.camps);
    const idx = camps.findIndex((c) => String(c.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Health camp not found." });
    }
    const allowed = ["title", "location", "date", "time", "description", "status"];
    const updated = { ...camps[idx] };
    for (const f of allowed) {
      if (typeof req.body?.[f] === "string" && req.body[f].trim()) {
        updated[f] = req.body[f].trim();
      }
    }
    updated.updatedAt = new Date().toISOString();
    camps[idx] = updated;
    writeCollection(DATA_FILES.camps, camps);
    return res.json({ success: true, message: "Health camp updated.", camp: updated });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update health camp." });
  }
});

router.delete("/camps/:id", requireAuth, requireRole("worker"), (req, res) => {
  try {
    const camps = readCollection(DATA_FILES.camps);
    const next = camps.filter((c) => String(c.id) !== String(req.params.id));
    if (next.length === camps.length) {
      return res.status(404).json({ success: false, message: "Health camp not found." });
    }
    writeCollection(DATA_FILES.camps, next);
    return res.json({ success: true, message: "Health camp deleted." });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to delete health camp." });
  }
});

// ==========================================
// COMMUNITY REPORTS (AUTH + ROLE SCOPED)
// ==========================================

router.get("/reports", requireAuth, (req, res) => {
  try {
    const reports = readCollection(DATA_FILES.reports);
    const visible =
      req.user.role === "worker"
        ? reports
        : reports.filter((r) => r.userId === req.user.uid);

    return res.json({
      success: true,
      reports: visible,
      total: visible.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load reports.",
    });
  }
});

router.post("/reports", requireAuth, (req, res) => {
  try {
    const { title, location, category, description } = req.body || {};
    if (!title?.trim() || !location?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Report title and location are required.",
      });
    }

    const reports = readCollection(DATA_FILES.reports);
    const newReport = {
      id: `rep-${Date.now()}`,
      userId: req.user.uid,
      title: title.trim(),
      location: location.trim(),
      category: (category || "concern").trim(),
      description: (description || "").trim(),
      status: "new",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    reports.unshift(newReport);
    writeCollection(DATA_FILES.reports, reports);
    createNotification({
      title: "New Community Health Report",
      message: `${newReport.title} reported in ${newReport.location}.`,
      targetRole: "worker",
      type: "report",
    });

    return res.status(201).json({
      success: true,
      message: "Health report submitted successfully.",
      report: newReport,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to submit health report.",
    });
  }
});

router.patch("/reports/:id", requireAuth, requireRole("worker"), (req, res) => {
  try {
    const { status } = req.body || {};
    const validStatuses = new Set(["new", "reviewed", "resolved"]);
    if (!validStatuses.has(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid report status. Expected new, reviewed, or resolved.",
      });
    }

    const reports = readCollection(DATA_FILES.reports);
    const idx = reports.findIndex((r) => String(r.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Report not found." });
    }

    reports[idx] = {
      ...reports[idx],
      status,
      updatedAt: new Date().toISOString(),
    };
    writeCollection(DATA_FILES.reports, reports);

    if (reports[idx].userId) {
      createNotification({
        title: "Report Status Updated",
        message: `Your report "${reports[idx].title}" is now marked as ${status}.`,
        targetRole: "member",
        targetUserId: reports[idx].userId,
        type: "report",
      });
    }

    return res.json({
      success: true,
      message: "Report status updated.",
      report: reports[idx],
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update report." });
  }
});

router.delete("/reports/:id", requireAuth, (req, res) => {
  try {
    const reports = readCollection(DATA_FILES.reports);
    const target = reports.find((r) => String(r.id) === String(req.params.id));
    if (!target) {
      return res.status(404).json({ success: false, message: "Report not found." });
    }
    if (req.user.role !== "worker" && target.userId !== req.user.uid) {
      return res.status(403).json({ success: false, message: "Not authorized to delete this report." });
    }

    const next = reports.filter((r) => String(r.id) !== String(req.params.id));
    writeCollection(DATA_FILES.reports, next);
    return res.json({ success: true, message: "Report deleted." });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to delete report." });
  }
});

// ==========================================
// PERSONAL HEALTH RECORDS (OWNER ONLY)
// ==========================================

router.get("/health-records", requireAuth, (req, res) => {
  try {
    const records = readCollection(DATA_FILES.healthRecords).filter(
      (hr) => hr.userId === req.user.uid
    );
    return res.json({
      success: true,
      records,
      total: records.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load health records.",
    });
  }
});

router.post("/health-records", requireAuth, (req, res) => {
  try {
    const { type, title, value, notes } = req.body || {};
    const validTypes = new Set(["concern", "measurement", "medication"]);
    if (!validTypes.has(type) || !title?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Valid record type (concern, measurement, medication) and title are required.",
      });
    }

    const records = readCollection(DATA_FILES.healthRecords);
    const newRecord = {
      id: `hr-${Date.now()}`,
      userId: req.user.uid,
      type,
      title: title.trim(),
      value: (value || "").trim(),
      notes: (notes || "").trim(),
      createdAt: new Date().toISOString(),
    };

    records.unshift(newRecord);
    writeCollection(DATA_FILES.healthRecords, records);

    return res.status(201).json({
      success: true,
      message: "Health record saved.",
      record: newRecord,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to save health record.",
    });
  }
});

router.delete("/health-records/:id", requireAuth, (req, res) => {
  try {
    const records = readCollection(DATA_FILES.healthRecords);
    const target = records.find((hr) => String(hr.id) === String(req.params.id));
    if (!target) {
      return res.status(404).json({ success: false, message: "Health record not found." });
    }
    if (target.userId !== req.user.uid) {
      return res.status(403).json({ success: false, message: "Not authorized to delete this record." });
    }

    const next = records.filter((hr) => String(hr.id) !== String(req.params.id));
    writeCollection(DATA_FILES.healthRecords, next);
    return res.json({ success: true, message: "Health record deleted." });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to delete health record." });
  }
});

// ==========================================
// NOTIFICATIONS (AUTH)
// ==========================================

router.get("/notifications", requireAuth, (req, res) => {
  try {
    if (req.user.role === "member") {
      processDueReminders(req.user.uid);
    }
    const all = readCollection(DATA_FILES.notifications);
    const mine = all.filter(
      (n) =>
        (!n.targetUserId && (n.targetRole === "all" || n.targetRole === req.user.role)) ||
        n.targetUserId === req.user.uid
    );
    const unreadCount = mine.filter(
      (n) => !Array.isArray(n.readBy) || !n.readBy.includes(req.user.uid)
    ).length;

    return res.json({
      success: true,
      notifications: mine.slice(0, 20),
      unreadCount,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load notifications.",
    });
  }
});

router.patch("/notifications/:id/read", requireAuth, (req, res) => {
  try {
    const all = readCollection(DATA_FILES.notifications);
    const idx = all.findIndex((n) => String(n.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Notification not found." });
    }
    const readBy = Array.isArray(all[idx].readBy) ? all[idx].readBy : [];
    if (!readBy.includes(req.user.uid)) {
      readBy.push(req.user.uid);
    }
    all[idx] = { ...all[idx], readBy };
    writeCollection(DATA_FILES.notifications, all);
    return res.json({ success: true, message: "Notification marked as read." });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update notification." });
  }
});

export default router;
