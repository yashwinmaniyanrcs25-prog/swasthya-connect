import express from "express";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import { findUserById, listUsers } from "../services/userRepository.js";
import { processDueReminders } from "../services/reminderService.js";
import {
  COLLECTIONS,
  computeOverviewStatsMongo,
  createNotificationRecord,
  deleteDocumentById,
  findDocumentById,
  insertDocument,
  isFacilityActive,
  isGenuineFacility,
  listDocuments,
  updateDocumentById,
  VALID_FACILITY_TYPES,
} from "../services/mongoRepository.js";

const router = express.Router();

// ==========================================
// DASHBOARD OVERVIEW (PUBLIC AGGREGATES ONLY)
// ==========================================

router.get("/dashboard/overview", async (req, res) => {
  try {
    const overview = await computeOverviewStatsMongo();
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
// COMMUNITY HEALTH ANALYTICS (PUBLIC AGGREGATES ONLY)
// ==========================================

router.get("/community/analytics", async (req, res) => {
  try {
    const [allFacilities, camps, reports, healthRecords] = await Promise.all([
      listDocuments(COLLECTIONS.facilities, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.camps, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.reports, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.healthRecords, {}, { sort: { createdAt: -1 } }),
    ]);

    const genuineFacilities = allFacilities.filter(isGenuineFacility);
    const activeCamps = camps.filter(
      (c) => c.status !== "cancelled" && c.status !== "completed"
    );

    let pendingConcerns = 0;
    let underReviewConcerns = 0;
    let resolvedConcerns = 0;

    const categoryMap = new Map();
    const trendMap = new Map();

    for (const r of reports) {
      const s = String(r.status || "Pending").toLowerCase();
      if (s === "resolved" || s === "closed") {
        resolvedConcerns += 1;
      } else if (s === "under review" || s === "in progress") {
        underReviewConcerns += 1;
      } else {
        pendingConcerns += 1;
      }

      const cat = String(r.category || "concern").trim() || "concern";
      categoryMap.set(cat, (categoryMap.get(cat) || 0) + 1);

      const dateKey = r.createdAt
        ? String(r.createdAt).slice(0, 10)
        : "Unknown";
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        trendMap.set(dateKey, (trendMap.get(dateKey) || 0) + 1);
      }
    }

    const facilityTypeMap = new Map();
    const areaSet = new Set();
    for (const f of genuineFacilities) {
      const type = String(f.type || "Other").trim();
      facilityTypeMap.set(type, (facilityTypeMap.get(type) || 0) + 1);
      if (f.location) areaSet.add(String(f.location).trim().toLowerCase());
    }
    for (const c of camps) {
      if (c.location) areaSet.add(String(c.location).trim().toLowerCase());
    }
    for (const r of reports) {
      if (r.location) areaSet.add(String(r.location).trim().toLowerCase());
    }

    const healthMeasurements = healthRecords.filter(
      (hr) => hr.type === "measurement"
    ).length;

    const categoryBreakdown = Array.from(categoryMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

    const concernTrends = Array.from(trendMap.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);

    const facilityTypes = Array.from(facilityTypeMap.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);

    return res.json({
      success: true,
      analytics: {
        totals: {
          totalConcerns: reports.length,
          pendingConcerns,
          underReviewConcerns,
          resolvedConcerns,
          availableFacilities: genuineFacilities.length,
          upcomingCamps: activeCamps.length,
          healthMeasurements,
          areasCovered: areaSet.size,
        },
        statusBreakdown: {
          pending: pendingConcerns,
          underReview: underReviewConcerns,
          resolved: resolvedConcerns,
        },
        categoryBreakdown,
        concernTrends,
        facilityTypes,
        upcomingCamps: activeCamps.slice(0, 6).map((c) => ({
          id: c.id,
          title: c.title,
          location: c.location,
          date: c.date,
          time: c.time,
          status: c.status || "scheduled",
        })),
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load community health analytics.",
    });
  }
});

// ==========================================
// ROLE-BASED DASHBOARD STATISTICS (AUTH)
// ==========================================

router.get("/dashboard/statistics", requireAuth, async (req, res) => {
  try {
    const [
      overview,
      reports,
      camps,
      appointments,
      campRegistrations,
      feedbackComplaints,
      familyProfiles,
    ] = await Promise.all([
      computeOverviewStatsMongo(),
      listDocuments(COLLECTIONS.reports, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.camps, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.appointments, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.campRegistrations, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.feedbackComplaints, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.familyProfiles, {}, { sort: { createdAt: -1 } }),
    ]);

    if (req.user.role === "worker" || req.user.role === "admin") {
      return res.json({
        success: true,
        role: req.user.role,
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
        facilitiesCount: overview.facilitiesCount,
        lastUpdated: overview.lastUpdated,
      });
    }

    const myReports = reports.filter((r) => r.userId === req.user.uid);
    const myRecords = await listDocuments(COLLECTIONS.healthRecords, { userId: req.user.uid }, { sort: { createdAt: -1 } });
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

router.get("/users/profile", requireAuth, async (req, res) => {
  try {
    const user = await findUserById(req.user.uid);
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

router.get("/facilities", async (req, res) => {
  try {
    const search = (req.query.search || "").toString().trim().toLowerCase();
    const type = (req.query.type || "All").toString().trim();
    const status = (req.query.status || "All").toString().trim();
    const activeOnly = String(req.query.activeOnly || "").toLowerCase() === "true";

    const allGenuine = (
      await listDocuments(COLLECTIONS.facilities, {}, { sort: { createdAt: -1 } })
    )
      .filter(isGenuineFacility)
      .map((f) => ({
        ...f,
        isActive: isFacilityActive(f),
      }));

    const activeCount = allGenuine.filter((f) => f.isActive).length;
    const inactiveCount = allGenuine.length - activeCount;

    let facilities = allGenuine;

    if (activeOnly) {
      facilities = facilities.filter((f) => f.isActive);
    }

    if (search) {
      facilities = facilities.filter(
        (f) =>
          (f.name || "").toLowerCase().includes(search) ||
          (f.location || "").toLowerCase().includes(search) ||
          (f.address || "").toLowerCase().includes(search) ||
          (f.district || "").toLowerCase().includes(search) ||
          (f.locality || "").toLowerCase().includes(search) ||
          (f.services || "").toLowerCase().includes(search)
      );
    }

    if (type && type !== "All") {
      facilities = facilities.filter((f) => f.type === type);
    }

    if (status && status !== "All") {
      facilities = facilities.filter((f) => (f.status || "Available") === status);
    }

    return res.json({
      success: true,
      facilities,
      total: facilities.length,
      totalRegistered: allGenuine.length,
      activeCount,
      inactiveCount,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load facilities.",
    });
  }
});

function validateFacilityOptionalFields({ email, latitude, longitude }) {
  if (email !== undefined && email !== null && String(email).trim() !== "") {
    const emailStr = String(email).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailStr)) {
      return "Please enter a valid facility email address.";
    }
  }
  const hasLat = latitude !== undefined && latitude !== null && String(latitude).trim() !== "";
  const hasLng = longitude !== undefined && longitude !== null && String(longitude).trim() !== "";
  if (hasLat !== hasLng) {
    return "Both latitude and longitude must be provided together.";
  }
  if (hasLat && hasLng) {
    const pLat = Number(latitude);
    const pLng = Number(longitude);
    if (!Number.isFinite(pLat) || pLat < -90 || pLat > 90) {
      return "Latitude must be a number between -90 and 90.";
    }
    if (!Number.isFinite(pLng) || pLng < -180 || pLng > 180) {
      return "Longitude must be a number between -180 and 180.";
    }
  }
  return null;
}

router.post("/facilities", requireAuth, requireRole("worker", "admin"), async (req, res) => {
  try {
    const {
      name,
      location,
      address,
      district,
      locality,
      type,
      phone,
      email,
      latitude,
      longitude,
      status,
      services,
      hours,
      description,
      isActive,
    } = req.body || {};

    const resolvedLocation =
      (location || "").trim() ||
      [locality, district].filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()).join(", ") ||
      (address || "").trim();

    if (!name?.trim() || !resolvedLocation || !type?.trim() || !phone?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Facility name, location/address, type, and phone are required.",
      });
    }

    if (!VALID_FACILITY_TYPES.has(type.trim())) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid facility type. Choose Hospital, PHC, CHC, Community Health Centre, Clinic, Pharmacy, Diagnostic Centre, or Health Centre.",
      });
    }

    if (/\b(camp|checking)\b/i.test(name.trim())) {
      return res.status(400).json({
        success: false,
        message:
          "Health camps and screening drives should be scheduled under Upcoming Health Camps (+ Add Camp), not Healthcare Facilities.",
      });
    }

    const optErr = validateFacilityOptionalFields({ email, latitude, longitude });
    if (optErr) {
      return res.status(400).json({ success: false, message: optErr });
    }

    const facilities = await listDocuments(COLLECTIONS.facilities);
    const duplicate = facilities.find(
      (f) =>
        (f.name || "").toLowerCase() === name.trim().toLowerCase() &&
        (f.location || "").toLowerCase() === resolvedLocation.toLowerCase()
    );

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "A facility with this name and location already exists.",
      });
    }

    const nextActive =
      typeof isActive === "boolean"
        ? isActive
        : String(status || "Available").trim().toLowerCase() !== "inactive";
    const nextStatus = nextActive
      ? String(status || "Available").trim().toLowerCase() === "inactive"
        ? "Available"
        : (status || "Available").trim()
      : "Inactive";

    const hasCoords =
      latitude !== undefined &&
      latitude !== null &&
      String(latitude).trim() !== "" &&
      longitude !== undefined &&
      longitude !== null &&
      String(longitude).trim() !== "";

    const newFacility = {
      id: `fac-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: name.trim(),
      location: resolvedLocation,
      address: (address || resolvedLocation).trim(),
      district: (district || "").trim(),
      locality: (locality || "").trim(),
      type: type.trim(),
      phone: phone.trim(),
      email: (email || "").trim(),
      ...(hasCoords ? { latitude: Number(latitude), longitude: Number(longitude) } : {}),
      status: nextStatus,
      isActive: nextActive,
      verificationStatus: req.user.role === "admin" ? "verified" : "pending",
      services: (services || "General Healthcare").trim(),
      hours: (hours || "9:00 AM - 5:00 PM").trim(),
      description: (description || "").trim(),
      createdBy: req.user.uid,
      createdByRole: req.user.role,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await insertDocument(COLLECTIONS.facilities, newFacility);
    await createNotificationRecord({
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

router.patch("/facilities/:id", requireAuth, requireRole("worker", "admin"), async (req, res) => {
  try {
    const existing = await findDocumentById(COLLECTIONS.facilities, req.params.id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Facility not found.",
      });
    }

    if (req.body?.type !== undefined && !VALID_FACILITY_TYPES.has(String(req.body.type).trim())) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid facility type. Choose Hospital, PHC, CHC, Community Health Centre, Clinic, Pharmacy, Diagnostic Centre, or Health Centre.",
      });
    }

    const optErr = validateFacilityOptionalFields({
      email: req.body?.email,
      latitude: req.body?.latitude,
      longitude: req.body?.longitude,
    });
    if (optErr) {
      return res.status(400).json({ success: false, message: optErr });
    }

    const stringFields = [
      "name",
      "location",
      "address",
      "district",
      "locality",
      "type",
      "phone",
      "email",
      "status",
      "services",
      "hours",
      "description",
    ];
    const patch = {};
    for (const field of stringFields) {
      if (typeof req.body?.[field] === "string") {
        const trimmed = req.body[field].trim();
        if (["name", "location", "type", "phone", "status"].includes(field)) {
          if (trimmed) patch[field] = trimmed;
        } else {
          patch[field] = trimmed;
        }
      }
    }

    if (
      req.body?.latitude !== undefined &&
      req.body?.latitude !== null &&
      String(req.body.latitude).trim() !== ""
    ) {
      patch.latitude = Number(req.body.latitude);
      patch.longitude = Number(req.body.longitude);
    }

    if (typeof req.body?.isActive === "boolean") {
      patch.isActive = req.body.isActive;
      if (!req.body.isActive && !patch.status) {
        patch.status = "Inactive";
      } else if (req.body.isActive && (patch.status === "Inactive" || (!patch.status && existing.status === "Inactive"))) {
        patch.status = "Available";
      }
    } else if (patch.status) {
      patch.isActive = patch.status.toLowerCase() !== "inactive";
    }

    patch.updatedAt = new Date().toISOString();

    const updated = (await updateDocumentById(COLLECTIONS.facilities, existing.id, patch)) || {
      ...existing,
      ...patch,
    };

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

router.delete("/facilities/:id", requireAuth, requireRole("worker", "admin"), async (req, res) => {
  try {
    const existing = await findDocumentById(COLLECTIONS.facilities, req.params.id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Facility not found.",
      });
    }

    const [linkedAppointments, linkedComplaints] = await Promise.all([
      listDocuments(COLLECTIONS.appointments, { facilityId: String(existing.id) }, { limit: 1 }),
      listDocuments(COLLECTIONS.feedbackComplaints, { facilityId: String(existing.id) }, { limit: 1 }),
    ]);

    if (linkedAppointments.length > 0 || linkedComplaints.length > 0) {
      return res.status(409).json({
        success: false,
        code: "FACILITY_IN_USE",
        message:
          "This facility is referenced by existing appointments or complaints and cannot be deleted. Please deactivate it instead.",
      });
    }

    await deleteDocumentById(COLLECTIONS.facilities, existing.id);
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

router.get("/camps", async (req, res) => {
  try {
    let [camps, registrations] = await Promise.all([
      listDocuments(COLLECTIONS.camps, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.campRegistrations),
    ]);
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

router.post("/camps", requireAuth, requireRole("worker", "admin"), async (req, res) => {
  try {
    const {
      title,
      location,
      date,
      time,
      endTime,
      description,
      capacity,
      organizer,
      facilityId,
      services,
      contactInfo,
      status,
    } = req.body || {};
    if (!title?.trim() || !location?.trim() || !date?.trim() || !time?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Camp title, location, date, and time are required.",
      });
    }

    const validCampStatuses = new Set(["upcoming", "active", "completed", "cancelled"]);
    const nextStatus = validCampStatuses.has(String(status || "upcoming").toLowerCase())
      ? String(status || "upcoming").toLowerCase()
      : "upcoming";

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

    const camps = await listDocuments(COLLECTIONS.camps);
    const duplicate = camps.find(
      (c) =>
        (c.title || "").toLowerCase() === title.trim().toLowerCase() &&
        c.date === date.trim() &&
        (c.location || "").toLowerCase() === location.trim().toLowerCase()
    );
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "This health camp is already scheduled.",
      });
    }

    const newCamp = {
      id: `camp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: title.trim(),
      location: location.trim(),
      date: date.trim(),
      time: time.trim(),
      endTime: (endTime || "").trim(),
      description: (description || "").trim(),
      organizer: (organizer || "").trim(),
      facilityId: facilityId ? String(facilityId) : null,
      services: (services || "").trim(),
      contactInfo: (contactInfo || "").trim(),
      ...(parsedCapacity ? { capacity: parsedCapacity } : {}),
      status: nextStatus,
      createdBy: req.user.uid,
      createdByRole: req.user.role,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await insertDocument(COLLECTIONS.camps, newCamp);
    await createNotificationRecord({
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

router.patch("/camps/:id", requireAuth, requireRole("worker", "admin"), async (req, res) => {
  try {
    const existing = await findDocumentById(COLLECTIONS.camps, req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Health camp not found." });
    }
    const allowed = [
      "title",
      "location",
      "date",
      "time",
      "endTime",
      "description",
      "organizer",
      "services",
      "contactInfo",
      "status",
    ];
    const validCampStatuses = new Set(["upcoming", "active", "completed", "cancelled"]);
    const patch = {};
    for (const f of allowed) {
      if (typeof req.body?.[f] === "string") {
        const trimmed = req.body[f].trim();
        if (f === "status") {
          const low = trimmed.toLowerCase();
          if (!validCampStatuses.has(low)) {
            return res.status(400).json({
              success: false,
              message: "Invalid camp status. Use upcoming, active, completed, or cancelled.",
            });
          }
          patch.status = low;
        } else if (["title", "location", "date", "time"].includes(f)) {
          if (trimmed) patch[f] = trimmed;
        } else {
          patch[f] = trimmed;
        }
      }
    }
    if (req.body?.capacity !== undefined) {
      if (req.body.capacity === null || req.body.capacity === "") {
        patch.capacity = null;
      } else {
        const num = Number(req.body.capacity);
        if (!Number.isInteger(num) || num <= 0) {
          return res.status(400).json({
            success: false,
            message: "Camp capacity must be a positive whole number.",
          });
        }
        patch.capacity = num;
      }
    }
    if (req.body?.facilityId !== undefined) {
      patch.facilityId = req.body.facilityId ? String(req.body.facilityId) : null;
    }
    patch.updatedAt = new Date().toISOString();
    const updated = (await updateDocumentById(COLLECTIONS.camps, existing.id, patch)) || {
      ...existing,
      ...patch,
    };

    if (patch.status === "cancelled" && existing.status !== "cancelled") {
      const regs = await listDocuments(COLLECTIONS.campRegistrations, {
        campId: String(existing.id),
      });
      for (const r of regs.filter((x) => x.status === "Registered")) {
        await createNotificationRecord({
          title: "Health Camp Cancelled",
          message: `The health camp "${updated.title}" on ${updated.date} has been cancelled.`,
          targetRole: "member",
          targetUserId: r.memberId,
          type: "camp",
        });
      }
    }

    return res.json({ success: true, message: "Health camp updated.", camp: updated });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update health camp." });
  }
});

router.delete("/camps/:id", requireAuth, requireRole("worker", "admin"), async (req, res) => {
  try {
    const deleted = await deleteDocumentById(COLLECTIONS.camps, req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: "Health camp not found." });
    }
    return res.json({ success: true, message: "Health camp deleted." });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to delete health camp." });
  }
});

// ==========================================
// HEALTH CONCERNS / COMMUNITY REPORTS (AUTH + ROLE SCOPED)
// ==========================================

const HEALTH_CONCERN_CATEGORIES = new Set([
  "concern",
  "symptom_alert",
  "water_sanitation",
  "vector_control",
  "clinic_access",
  "maternal_child",
  "medication_shortage",
  "general",
]);

const HEALTH_CONCERN_STATUSES = new Set([
  "Pending",
  "Under Review",
  "Resolved",
  "new",
  "reviewed",
  "resolved",
]);

router.get("/reports", requireAuth, async (req, res) => {
  try {
    let visible;
    if (req.user.role === "worker" || req.user.role === "admin") {
      const [allReports, allUsers] = await Promise.all([
        listDocuments(COLLECTIONS.reports, {}, { sort: { createdAt: -1 } }),
        listUsers(),
      ]);
      const userMap = new Map(allUsers.map((u) => [String(u.id), u]));
      visible = allReports.map((r) => {
        const member = userMap.get(String(r.userId));
        return {
          ...r,
          memberName: r.memberName || member?.name || "Community Member",
        };
      });
    } else {
      visible = await listDocuments(
        COLLECTIONS.reports,
        { userId: req.user.uid },
        { sort: { createdAt: -1 } }
      );
    }

    return res.json({
      success: true,
      reports: visible,
      total: visible.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load health concerns.",
    });
  }
});

router.post("/reports", requireAuth, async (req, res) => {
  try {
    const { title, location, category, description } = req.body || {};
    const trimmedTitle = typeof title === "string" ? title.trim() : "";
    const trimmedLocation = typeof location === "string" ? location.trim() : "";
    const trimmedDesc = typeof description === "string" ? description.trim() : "";
    const normalizedCategory = typeof category === "string" && category.trim()
      ? category.trim()
      : "concern";

    if (!trimmedTitle || !trimmedLocation) {
      return res.status(400).json({
        success: false,
        message: "Health concern title and location are required.",
      });
    }
    if (trimmedTitle.length > 140 || trimmedLocation.length > 120 || trimmedDesc.length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Title (140), location (120), or description (1000) exceeds maximum length.",
      });
    }
    if (!HEALTH_CONCERN_CATEGORIES.has(normalizedCategory)) {
      return res.status(400).json({
        success: false,
        message: "Invalid health concern category.",
      });
    }

    const submitter = await findUserById(req.user.uid);
    const newReport = {
      id: `rep-${Date.now()}`,
      userId: req.user.uid,
      memberName: submitter?.name || "Community Member",
      title: trimmedTitle,
      location: trimmedLocation,
      category: normalizedCategory,
      description: trimmedDesc,
      status: "Pending",
      workerNote: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await insertDocument(COLLECTIONS.reports, newReport);
    await createNotificationRecord({
      title: "New Health Concern Submitted",
      message: `${newReport.title} reported in ${newReport.location}.`,
      targetRole: "worker",
      type: "report",
    });

    return res.status(201).json({
      success: true,
      message: "Health concern submitted successfully.",
      report: newReport,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to submit health concern.",
    });
  }
});

router.patch("/reports/:id", requireAuth, requireRole("worker", "admin"), async (req, res) => {
  try {
    const { status, workerNote } = req.body || {};
    if (!HEALTH_CONCERN_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status. Expected Pending, Under Review, or Resolved.",
      });
    }

    const existing = await findDocumentById(COLLECTIONS.reports, req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Health concern not found." });
    }

    const trimmedNote = typeof workerNote === "string" ? workerNote.trim().slice(0, 300) : existing.workerNote || "";
    const patch = {
      status,
      workerNote: trimmedNote,
      reviewedBy: req.user.uid,
      updatedAt: new Date().toISOString(),
    };
    const updatedReport = (await updateDocumentById(COLLECTIONS.reports, existing.id, patch)) || {
      ...existing,
      ...patch,
    };

    if (updatedReport.userId) {
      await createNotificationRecord({
        title: "Health Concern Status Updated",
        message: `Your health concern "${updatedReport.title}" is now marked as ${status}.${trimmedNote ? ` Note: ${trimmedNote}` : ""}`,
        targetRole: "member",
        targetUserId: updatedReport.userId,
        type: "report",
      });
    }

    return res.json({
      success: true,
      message: "Health concern status updated.",
      report: updatedReport,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update health concern." });
  }
});

router.delete("/reports/:id", requireAuth, async (req, res) => {
  try {
    const target = await findDocumentById(COLLECTIONS.reports, req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: "Report not found." });
    }
    if (req.user.role !== "worker" && req.user.role !== "admin" && target.userId !== req.user.uid) {
      return res.status(403).json({ success: false, message: "Not authorized to delete this report." });
    }

    await deleteDocumentById(COLLECTIONS.reports, target.id);
    return res.json({ success: true, message: "Report deleted." });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to delete report." });
  }
});

// ==========================================
// PERSONAL HEALTH RECORDS (OWNER ONLY)
// ==========================================

router.get("/health-records", requireAuth, async (req, res) => {
  try {
    const records = await listDocuments(
      COLLECTIONS.healthRecords,
      { userId: req.user.uid },
      { sort: { createdAt: -1 } }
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

router.post("/health-records", requireAuth, async (req, res) => {
  try {
    const { type, title, value, notes } = req.body || {};
    const validTypes = new Set(["concern", "measurement", "medication"]);
    if (!validTypes.has(type) || !title?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Valid record type (concern, measurement, medication) and title are required.",
      });
    }

    const newRecord = {
      id: `hr-${Date.now()}`,
      userId: req.user.uid,
      type,
      title: title.trim(),
      value: (value || "").trim(),
      notes: (notes || "").trim(),
      createdAt: new Date().toISOString(),
    };

    await insertDocument(COLLECTIONS.healthRecords, newRecord);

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

router.delete("/health-records/:id", requireAuth, async (req, res) => {
  try {
    const target = await findDocumentById(COLLECTIONS.healthRecords, req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: "Health record not found." });
    }
    if (target.userId !== req.user.uid) {
      return res.status(403).json({ success: false, message: "Not authorized to delete this record." });
    }

    await deleteDocumentById(COLLECTIONS.healthRecords, target.id);
    return res.json({ success: true, message: "Health record deleted." });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to delete health record." });
  }
});

// ==========================================
// NOTIFICATIONS (AUTH)
// ==========================================

router.get("/notifications", requireAuth, async (req, res) => {
  try {
    if (req.user.role === "member") {
      await processDueReminders(req.user.uid);
    }
    const all = await listDocuments(COLLECTIONS.notifications, {}, { sort: { createdAt: -1 } });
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

router.patch("/notifications/:id/read", requireAuth, async (req, res) => {
  try {
    const target = await findDocumentById(COLLECTIONS.notifications, req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: "Notification not found." });
    }
    const readBy = Array.isArray(target.readBy) ? [...target.readBy] : [];
    if (!readBy.includes(req.user.uid)) {
      readBy.push(req.user.uid);
    }
    await updateDocumentById(COLLECTIONS.notifications, target.id, { readBy });
    return res.json({ success: true, message: "Notification marked as read." });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update notification." });
  }
});

export default router;
