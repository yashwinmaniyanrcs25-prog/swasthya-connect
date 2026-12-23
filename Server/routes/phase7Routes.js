import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import { findUserById, listUsers, updateUserById } from "../services/userRepository.js";
import {
  COLLECTIONS,
  createNotificationRecord,
  findDocumentById,
  insertDocument,
  listDocuments,
  updateDocumentById,
} from "../services/mongoRepository.js";

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EDUCATION_FILE = path.resolve(__dirname, "..", "data", "health_education_articles.json");

const ARTICLE_STATUSES = new Set(["draft", "in_review", "published", "archived"]);
const CAMPAIGN_STATUSES = new Set(["Draft", "Published", "Active", "Completed", "Cancelled"]);
const CAMPAIGN_CATEGORIES = new Set([
  "General Health Awareness",
  "Diabetes Awareness",
  "Blood Pressure Awareness",
  "Nutrition and Healthy Living",
  "Maternal and Child Health",
  "Immunization Awareness",
  "Hygiene and Sanitation",
  "Mental Wellbeing",
  "Preventive Healthcare",
  "Community Health Camps",
]);

async function recordAdminAudit({ adminId, actionType, targetType, targetId, description }) {
  const entry = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    adminId,
    actionType,
    targetType,
    targetId: String(targetId),
    description,
    createdAt: new Date().toISOString(),
  };
  await insertDocument(COLLECTIONS.adminAuditLogs, entry);
  return entry;
}

function sanitizeUser(u) {
  return {
    id: u.id,
    name: u.name || "",
    email: u.email || "",
    role: u.role,
    authProvider: u.authProvider || "local",
    accountStatus: u.accountStatus || "active",
    approvalStatus: u.role === "worker" ? u.approvalStatus || "approved" : undefined,
    reviewedBy: u.reviewedBy || null,
    reviewedAt: u.reviewedAt || null,
    rejectionReason: u.rejectionReason || "",
    createdAt: u.createdAt || null,
  };
}

async function loadArticles() {
  const dbArticles = await listDocuments(COLLECTIONS.healthEducation, {}, { sort: { lastReviewed: -1 } });
  if (dbArticles.length > 0) return dbArticles;
  if (!fs.existsSync(EDUCATION_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(EDUCATION_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isValidHttpUrl(url) {
  if (typeof url !== "string") return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function isValidDateOnly(str) {
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str.trim())) return false;
  const d = new Date(str.trim());
  return !Number.isNaN(d.getTime());
}

// ==========================================
// ADMIN OVERVIEW & ANALYTICS
// ==========================================

router.get("/admin/overview", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const [
      users,
      facilities,
      appointments,
      camps,
      reports,
      feedback,
      articles,
      campaigns,
      campaignRegs,
    ] = await Promise.all([
      listUsers(),
      listDocuments(COLLECTIONS.facilities),
      listDocuments(COLLECTIONS.appointments),
      listDocuments(COLLECTIONS.camps),
      listDocuments(COLLECTIONS.reports),
      listDocuments(COLLECTIONS.feedbackComplaints),
      loadArticles(),
      listDocuments(COLLECTIONS.awarenessCampaigns),
      listDocuments(COLLECTIONS.campaignRegistrations),
    ]);

    const members = users.filter((u) => u.role === "member");
    const workers = users.filter((u) => u.role === "worker");
    const activeWorkers = workers.filter(
      (w) => (w.accountStatus || "active") === "active" && (w.approvalStatus || "approved") === "approved"
    );
    const pendingWorkers = workers.filter((w) => w.approvalStatus === "pending");

    const activeFacilities = facilities.filter(
      (f) => f.isActive !== false && String(f.status || "").toLowerCase() !== "inactive"
    );
    const verifiedFacilities = facilities.filter((f) => f.verificationStatus === "verified");
    const pendingFacilities = facilities.filter(
      (f) => !f.verificationStatus || f.verificationStatus === "pending"
    );
    const pendingConcerns = reports.filter(
      (r) => String(r.status || "Pending").toLowerCase() !== "resolved"
    );
    const activeOrUpcomingCamps = camps.filter(
      (c) => c.status !== "cancelled" && c.status !== "completed"
    );
    const unresolvedComplaints = feedback.filter(
      (fc) => !["Resolved", "Closed", "Withdrawn", "Rejected"].includes(fc.status)
    );

    const publishedArticles = articles.filter((a) => (a.status || "published") === "published");
    const publishedCampaigns = campaigns.filter((c) => c.status !== "Draft");
    const activeCampaigns = campaigns.filter((c) => c.status === "Active");

    // Real breakdown counts for charts (no invented history)
    const facilityByType = facilities.reduce((acc, f) => {
      const key = f.type || "Other";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    const appointmentsByStatus = appointments.reduce((acc, a) => {
      const key = a.status || "Pending";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    const campaignsByCategory = campaigns.reduce((acc, c) => {
      const key = c.category || "Other";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    return res.json({
      success: true,
      metrics: {
        totalMembers: members.length,
        totalWorkers: workers.length,
        activeWorkers: activeWorkers.length,
        pendingWorkers: pendingWorkers.length,
        totalFacilities: facilities.length,
        activeFacilities: activeFacilities.length,
        inactiveFacilities: facilities.length - activeFacilities.length,
        verifiedFacilities: verifiedFacilities.length,
        pendingFacilities: pendingFacilities.length,
        totalAppointments: appointments.length,
        pendingAppointments: appointments.filter((a) => a.status === "Pending").length,
        totalCamps: camps.length,
        activeCamps: activeOrUpcomingCamps.length,
        totalHealthConcerns: reports.length,
        pendingHealthConcerns: pendingConcerns.length,
        totalFeedbackComplaints: feedback.length,
        unresolvedComplaints: unresolvedComplaints.length,
        pendingModeration:
          pendingWorkers.length + pendingFacilities.length + unresolvedComplaints.length,
        publishedEducationArticles: publishedArticles.length,
        totalEducationArticles: articles.length,
        publishedCampaigns: publishedCampaigns.length,
        activeCampaigns: activeCampaigns.length,
        totalCampaignRegistrations: campaignRegs.filter((r) => r.status !== "cancelled").length,
      },
      breakdowns: {
        facilityByType,
        appointmentsByStatus,
        campaignsByCategory,
      },
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load administrator overview.",
    });
  }
});

// ==========================================
// ADMIN USER & WORKER MANAGEMENT
// ==========================================

router.get("/admin/users", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    let users = (await listUsers()).map(sanitizeUser);
    const roleFilter = (req.query.role || "").toString().trim().toLowerCase();
    const statusFilter = (req.query.status || "").toString().trim().toLowerCase();
    const approvalFilter = (req.query.approvalStatus || "").toString().trim().toLowerCase();
    const search = (req.query.search || "").toString().trim().toLowerCase();

    if (roleFilter && roleFilter !== "all") {
      users = users.filter((u) => u.role === roleFilter);
    }
    if (statusFilter && statusFilter !== "all") {
      users = users.filter((u) => u.accountStatus === statusFilter);
    }
    if (approvalFilter && approvalFilter !== "all") {
      users = users.filter((u) => u.approvalStatus === approvalFilter);
    }
    if (search) {
      users = users.filter(
        (u) =>
          u.name.toLowerCase().includes(search) || u.email.toLowerCase().includes(search)
      );
    }

    return res.json({ success: true, users, total: users.length });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load users." });
  }
});

router.patch("/admin/users/:id/status", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const { accountStatus } = req.body || {};
    if (accountStatus !== "active" && accountStatus !== "deactivated") {
      return res.status(400).json({
        success: false,
        message: "Account status must be 'active' or 'deactivated'.",
      });
    }
    if (String(req.params.id) === String(req.user.uid)) {
      return res.status(400).json({
        success: false,
        message: "Administrators cannot deactivate their own active account.",
      });
    }

    const existing = await findUserById(req.params.id);
    let result;
    if (!existing) {
      result = { errorStatus: 404, errorMessage: "User account not found." };
    } else if (existing.role === "admin") {
      result = {
        errorStatus: 403,
        errorMessage: "Cannot modify another administrator's account status.",
      };
    } else {
      const updated = await updateUserById(existing.id, {
        accountStatus,
        updatedAt: new Date().toISOString(),
      });
      result = { user: sanitizeUser(updated || { ...existing, accountStatus }) };
    }

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ success: false, message: result.errorMessage });
    }

    await recordAdminAudit({
      adminId: req.user.uid,
      actionType: accountStatus === "deactivated" ? "ACCOUNT_DEACTIVATED" : "ACCOUNT_ACTIVATED",
      targetType: "user",
      targetId: result.user.id,
      description: `Set account ${result.user.email} status to ${accountStatus}`,
    });

    return res.json({
      success: true,
      message: `Account marked as ${accountStatus}.`,
      user: result.user,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update account status." });
  }
});

router.patch(
  "/admin/workers/:id/approval",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const { approvalStatus, rejectionReason = "" } = req.body || {};
      if (approvalStatus !== "approved" && approvalStatus !== "rejected") {
        return res.status(400).json({
          success: false,
          message: "Approval decision must be 'approved' or 'rejected'.",
        });
      }
      const trimmedReason =
        typeof rejectionReason === "string" ? rejectionReason.trim().slice(0, 300) : "";
      if (approvalStatus === "rejected" && !trimmedReason) {
        return res.status(400).json({
          success: false,
          message: "A rejection reason is required when rejecting a Health Worker.",
        });
      }

      const nowIso = new Date().toISOString();
      const existing = await findUserById(req.params.id);
      let result;
      if (!existing) {
        result = { errorStatus: 404, errorMessage: "Worker account not found." };
      } else if (existing.role !== "worker") {
        result = { errorStatus: 400, errorMessage: "Selected user is not a Health Worker." };
      } else {
        const patch = {
          approvalStatus,
          reviewedBy: req.user.uid,
          reviewedAt: nowIso,
          rejectionReason: approvalStatus === "rejected" ? trimmedReason : "",
          updatedAt: nowIso,
        };
        const updated = await updateUserById(existing.id, patch);
        result = { user: sanitizeUser(updated || { ...existing, ...patch }) };
      }

      if (result.errorStatus) {
        return res.status(result.errorStatus).json({ success: false, message: result.errorMessage });
      }

      await createNotificationRecord({
        title: `Health Worker Application ${approvalStatus === "approved" ? "Approved" : "Rejected"}`,
        message:
          approvalStatus === "approved"
            ? "Your Health Worker account has been approved by an administrator."
            : `Your Health Worker application was rejected. Reason: ${trimmedReason}`,
        targetRole: "worker",
        targetUserId: result.user.id,
        type: "worker_approval",
      });

      await recordAdminAudit({
        adminId: req.user.uid,
        actionType: approvalStatus === "approved" ? "WORKER_APPROVED" : "WORKER_REJECTED",
        targetType: "worker",
        targetId: result.user.id,
        description: `Worker ${result.user.email} ${approvalStatus}`,
      });

      return res.json({
        success: true,
        message: `Worker account ${approvalStatus}.`,
        user: result.user,
      });
    } catch {
      return res.status(500).json({ success: false, message: "Unable to review worker." });
    }
  }
);

// ==========================================
// ADMIN FACILITY VERIFICATION
// ==========================================

router.get("/admin/facilities", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    let facilities = await listDocuments(COLLECTIONS.facilities, {}, { sort: { createdAt: -1 } });
    const vFilter = (req.query.verificationStatus || "").toString().trim().toLowerCase();
    const search = (req.query.search || "").toString().trim().toLowerCase();

    if (vFilter && vFilter !== "all") {
      facilities = facilities.filter(
        (f) => (f.verificationStatus || "pending").toLowerCase() === vFilter
      );
    }
    if (search) {
      facilities = facilities.filter(
        (f) =>
          (f.name || "").toLowerCase().includes(search) ||
          (f.location || "").toLowerCase().includes(search)
      );
    }

    return res.json({ success: true, facilities, total: facilities.length });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load managed facilities." });
  }
});

router.patch("/admin/facilities/:id/verify", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const { verificationStatus, rejectionReason = "", isActive } = req.body || {};
    if (
      verificationStatus !== undefined &&
      !["verified", "rejected", "pending"].includes(verificationStatus)
    ) {
      return res.status(400).json({
        success: false,
        message: "Verification status must be verified, rejected, or pending.",
      });
    }
    const trimmedReason =
      typeof rejectionReason === "string" ? rejectionReason.trim().slice(0, 300) : "";
    if (verificationStatus === "rejected" && !trimmedReason) {
      return res.status(400).json({
        success: false,
        message: "A rejection reason is required when rejecting a facility.",
      });
    }

    const nowIso = new Date().toISOString();
    const current = await findDocumentById(COLLECTIONS.facilities, req.params.id);
    let result;
    if (!current) {
      result = { errorStatus: 404, errorMessage: "Facility not found." };
    } else {
      const nextStatus = verificationStatus || current.verificationStatus || "pending";
      const nextActive = typeof isActive === "boolean" ? isActive : current.isActive !== false;

      const historyEntry = {
        status: nextStatus,
        isActive: nextActive,
        reviewedBy: req.user.uid,
        reason: nextStatus === "rejected" ? trimmedReason : "",
        reviewedAt: nowIso,
      };

      const patch = {
        verificationStatus: nextStatus,
        isActive: nextActive,
        rejectionReason: nextStatus === "rejected" ? trimmedReason : "",
        verificationHistory: [...(current.verificationHistory || []), historyEntry],
        updatedAt: nowIso,
      };
      const updated = await updateDocumentById(COLLECTIONS.facilities, current.id, patch);
      result = { facility: updated || { ...current, ...patch } };
    }

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ success: false, message: result.errorMessage });
    }

    await recordAdminAudit({
      adminId: req.user.uid,
      actionType: `FACILITY_${(result.facility.verificationStatus || "updated").toUpperCase()}`,
      targetType: "facility",
      targetId: result.facility.id,
      description: `Facility "${result.facility.name}" set to ${result.facility.verificationStatus} (active: ${result.facility.isActive})`,
    });

    return res.json({
      success: true,
      message: "Facility verification updated.",
      facility: result.facility,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to verify facility." });
  }
});

// ==========================================
// ADMIN HEALTH EDUCATION CONTENT MANAGEMENT
// ==========================================

router.get("/admin/education", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const articles = (await loadArticles()).map((a) => ({
      ...a,
      status: a.status || "published",
    }));
    return res.json({ success: true, articles, total: articles.length });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load educational articles." });
  }
});

router.post("/admin/education", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const {
      category,
      sourceOrganization,
      referenceLinks = [],
      featured = false,
      status = "draft",
      en,
      ta,
    } = req.body || {};

    if (!category?.trim() || !sourceOrganization?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Category and source organization are required.",
      });
    }
    if (!ARTICLE_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: "Invalid article status." });
    }
    if (!en?.title?.trim() || !Array.isArray(en?.content) || en.content.length === 0) {
      return res.status(400).json({
        success: false,
        message: "English title and at least one content paragraph are required.",
      });
    }
    const validRefs = Array.isArray(referenceLinks)
      ? referenceLinks.filter((r) => r?.label?.trim() && isValidHttpUrl(r?.url))
      : [];
    if (validRefs.length === 0) {
      return res.status(400).json({
        success: false,
        message: "At least one valid official http/https reference link is required.",
      });
    }

    const nowDate = new Date().toISOString().slice(0, 10);
    const hasTa = Boolean(ta?.title?.trim() && Array.isArray(ta?.content) && ta.content.length > 0);

    const newArticle = {
      id: `edu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category: category.trim(),
      featured: Boolean(featured),
      status,
      sourceOrganization: sourceOrganization.trim(),
      referenceLinks: validRefs.map((r) => ({ label: r.label.trim(), url: r.url.trim() })),
      lastReviewed: nowDate,
      publishedBy: status === "published" ? req.user.uid : null,
      translations: {
        en: {
          available: true,
          reviewed: status === "published" || Boolean(en.reviewed),
          readingTimeMinutes: Number(en.readingTimeMinutes) || 3,
          title: en.title.trim(),
          shortDescription: (en.shortDescription || "").trim(),
          content: en.content.map((p) => String(p).trim()).filter(Boolean),
          keyTakeaways: Array.isArray(en.keyTakeaways)
            ? en.keyTakeaways.map((k) => String(k).trim()).filter(Boolean)
            : [],
        },
        ta: hasTa
          ? {
              available: true,
              reviewed: Boolean(ta.reviewed),
              readingTimeMinutes: Number(ta.readingTimeMinutes) || 3,
              title: ta.title.trim(),
              shortDescription: (ta.shortDescription || "").trim(),
              content: ta.content.map((p) => String(p).trim()).filter(Boolean),
              keyTakeaways: Array.isArray(ta.keyTakeaways)
                ? ta.keyTakeaways.map((k) => String(k).trim()).filter(Boolean)
                : [],
            }
          : { available: false, reviewed: false },
      },
    };
    await insertDocument(COLLECTIONS.healthEducation, newArticle);
    const result = newArticle;

    await recordAdminAudit({
      adminId: req.user.uid,
      actionType: `EDUCATION_${status.toUpperCase()}`,
      targetType: "education_article",
      targetId: result.id,
      description: `Created educational article "${result.translations.en.title}" (${status})`,
    });

    return res.status(201).json({
      success: true,
      message: "Educational article saved.",
      article: result,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to create article." });
  }
});

router.patch("/admin/education/:id", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const { status, category, sourceOrganization, featured, en, ta } = req.body || {};
    if (status !== undefined && !ARTICLE_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: "Invalid article status." });
    }

    const current = await findDocumentById(COLLECTIONS.healthEducation, req.params.id);
    let result;
    if (!current) {
      result = { errorStatus: 404, errorMessage: "Article not found." };
    } else {
      const nextStatus = status || current.status || "published";
      const nextEn = en
        ? { ...current.translations?.en, ...en }
        : current.translations?.en;
      const nextTa = ta
        ? { ...current.translations?.ta, ...ta }
        : current.translations?.ta;

      if (nextStatus === "published" && (!nextEn?.title?.trim() || !nextEn?.content?.length)) {
        result = {
          errorStatus: 400,
          errorMessage: "Cannot publish an article without reviewed English title and content.",
        };
      } else {
        const patch = {
          ...(category ? { category: category.trim() } : {}),
          ...(sourceOrganization ? { sourceOrganization: sourceOrganization.trim() } : {}),
          ...(typeof featured === "boolean" ? { featured } : {}),
          status: nextStatus,
          lastReviewed: new Date().toISOString().slice(0, 10),
          publishedBy: nextStatus === "published" ? req.user.uid : current.publishedBy || null,
          translations: { en: nextEn, ta: nextTa },
        };
        const updated = await updateDocumentById(COLLECTIONS.healthEducation, current.id, patch);
        result = { article: updated || { ...current, ...patch } };
      }
    }

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ success: false, message: result.errorMessage });
    }

    await recordAdminAudit({
      adminId: req.user.uid,
      actionType: `EDUCATION_${(result.article.status || "updated").toUpperCase()}`,
      targetType: "education_article",
      targetId: result.article.id,
      description: `Updated educational article "${result.article.translations?.en?.title}" (${result.article.status})`,
    });

    return res.json({
      success: true,
      message: "Educational article updated.",
      article: result.article,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update article." });
  }
});

// ==========================================
// ADMIN AUDIT LOGS
// ==========================================

router.get("/admin/audit-logs", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const logs = await listDocuments(COLLECTIONS.adminAuditLogs, {}, { sort: { createdAt: -1 }, limit: 100 });
    return res.json({ success: true, logs, total: logs.length });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load audit logs." });
  }
});

// ==========================================
// COMMUNITY HEALTH AWARENESS CAMPAIGNS
// ==========================================

router.get("/admin/campaigns", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const [campaigns, regs] = await Promise.all([
      listDocuments(COLLECTIONS.awarenessCampaigns, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.campaignRegistrations),
    ]);
    const enriched = campaigns.map((c) => ({
      ...c,
      registeredCount: regs.filter(
        (r) => String(r.campId || r.campaignId) === String(c.id) && r.status !== "cancelled"
      ).length,
    }));
    return res.json({ success: true, campaigns: enriched, total: enriched.length });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load campaigns." });
  }
});

router.post("/admin/campaigns", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const {
      title,
      description,
      category,
      objectives = "",
      startDate,
      endDate,
      venue,
      address,
      lat = null,
      lng = null,
      organizer,
      contactInfo = "",
      targetAudience = "Community Members",
      language = "English / Tamil",
      registrationRequired = true,
      capacity = null,
      assignedWorkerId = null,
      status = "Draft",
    } = req.body || {};

    if (
      !title?.trim() ||
      !description?.trim() ||
      !CAMPAIGN_CATEGORIES.has(category) ||
      !isValidDateOnly(startDate) ||
      !isValidDateOnly(endDate) ||
      startDate > endDate ||
      !venue?.trim() ||
      !address?.trim() ||
      !organizer?.trim()
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Title, description, valid category, startDate <= endDate (YYYY-MM-DD), venue, address, and organizer are required.",
      });
    }

    if (!CAMPAIGN_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: "Invalid campaign status." });
    }

    let parsedCap = null;
    if (capacity !== null && capacity !== undefined && capacity !== "") {
      const n = Number(capacity);
      if (!Number.isInteger(n) || n <= 0) {
        return res.status(400).json({
          success: false,
          message: "Campaign capacity must be a positive whole number.",
        });
      }
      parsedCap = n;
    }

    let coords = null;
    if (lat !== null && lng !== null && lat !== "" && lng !== "") {
      const pLat = Number(lat);
      const pLng = Number(lng);
      if (!Number.isFinite(pLat) || !Number.isFinite(pLng) || pLat < -90 || pLat > 90 || pLng < -180 || pLng > 180) {
        return res.status(400).json({ success: false, message: "Invalid campaign coordinates." });
      }
      coords = { lat: pLat, lng: pLng };
    }

    const nowIso = new Date().toISOString();
    const newCampaign = {
      id: `campg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      description: description.trim(),
      category,
      objectives: (objectives || "").trim(),
      startDate: startDate.trim(),
      endDate: endDate.trim(),
      venue: venue.trim(),
      address: address.trim(),
      coordinates: coords,
      organizer: organizer.trim(),
      contactInfo: (contactInfo || "").trim(),
      targetAudience: (targetAudience || "Community Members").trim(),
      language: (language || "English / Tamil").trim(),
      registrationRequired: Boolean(registrationRequired),
      capacity: parsedCap,
      assignedWorkerId: assignedWorkerId ? String(assignedWorkerId) : null,
      status,
      createdBy: req.user.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await insertDocument(COLLECTIONS.awarenessCampaigns, newCampaign);

    await recordAdminAudit({
      adminId: req.user.uid,
      actionType: "CAMPAIGN_CREATED",
      targetType: "campaign",
      targetId: newCampaign.id,
      description: `Created awareness campaign "${newCampaign.title}" (${newCampaign.status})`,
    });

    return res.status(201).json({
      success: true,
      message: "Community health awareness campaign created.",
      campaign: newCampaign,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to create campaign." });
  }
});

router.patch("/admin/campaigns/:id", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const { status, title, startDate, endDate, venue, address, capacity, assignedWorkerId } =
      req.body || {};

    if (status !== undefined && !CAMPAIGN_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: "Invalid campaign status." });
    }

    const current = await findDocumentById(COLLECTIONS.awarenessCampaigns, req.params.id);
    let result;
    if (!current) {
      result = { errorStatus: 404, errorMessage: "Campaign not found." };
    } else {
      const nextStart = startDate ? startDate.trim() : current.startDate;
      const nextEnd = endDate ? endDate.trim() : current.endDate;
      if (!isValidDateOnly(nextStart) || !isValidDateOnly(nextEnd) || nextStart > nextEnd) {
        result = { errorStatus: 400, errorMessage: "Invalid campaign date range." };
      } else {
        const patch = {
          ...(title ? { title: title.trim() } : {}),
          ...(venue ? { venue: venue.trim() } : {}),
          ...(address ? { address: address.trim() } : {}),
          ...(status ? { status } : {}),
          ...(capacity !== undefined ? { capacity: capacity ? Number(capacity) : null } : {}),
          ...(assignedWorkerId !== undefined
            ? { assignedWorkerId: assignedWorkerId ? String(assignedWorkerId) : null }
            : {}),
          startDate: nextStart,
          endDate: nextEnd,
          updatedAt: new Date().toISOString(),
        };
        const updated = await updateDocumentById(COLLECTIONS.awarenessCampaigns, current.id, patch);
        result = { campaign: updated || { ...current, ...patch }, previousStatus: current.status };
      }
    }

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ success: false, message: result.errorMessage });
    }

    if (result.campaign.status === "Cancelled" && result.previousStatus !== "Cancelled") {
      const regs = (
        await listDocuments(COLLECTIONS.campaignRegistrations, {
          campaignId: String(result.campaign.id),
        })
      ).filter((r) => r.status !== "cancelled");
      for (const r of regs) {
        await createNotificationRecord({
          title: "Awareness Campaign Cancelled",
          message: `"${result.campaign.title}" scheduled for ${result.campaign.startDate} has been cancelled.`,
          targetRole: "member",
          targetUserId: r.memberId,
          type: "campaign",
        });
      }
    }

    await recordAdminAudit({
      adminId: req.user.uid,
      actionType: result.campaign.status === "Cancelled" ? "CAMPAIGN_CANCELLED" : "CAMPAIGN_UPDATED",
      targetType: "campaign",
      targetId: result.campaign.id,
      description: `Updated campaign "${result.campaign.title}" (${result.campaign.status})`,
    });

    return res.json({
      success: true,
      message: "Campaign updated.",
      campaign: result.campaign,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update campaign." });
  }
});

// ==========================================
// MEMBER & WORKER CAMPAIGN DISCOVERY & REG
// ==========================================

router.get("/campaigns", requireAuth, async (req, res) => {
  try {
    const [allCampaigns, regs] = await Promise.all([
      listDocuments(COLLECTIONS.awarenessCampaigns, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.campaignRegistrations),
    ]);
    let campaigns = allCampaigns.filter((c) => c.status !== "Draft");

    const category = (req.query.category || "All").toString().trim();
    const statusFilter = (req.query.status || "All").toString().trim();
    const location = (req.query.location || "").toString().trim().toLowerCase();
    const dateFilter = (req.query.date || "").toString().trim();
    const search = (req.query.search || "").toString().trim().toLowerCase();

    if (category && category !== "All") {
      campaigns = campaigns.filter((c) => c.category === category);
    }
    if (statusFilter && statusFilter !== "All") {
      campaigns = campaigns.filter((c) => c.status === statusFilter);
    }
    if (location) {
      campaigns = campaigns.filter(
        (c) =>
          (c.venue || "").toLowerCase().includes(location) ||
          (c.address || "").toLowerCase().includes(location)
      );
    }
    if (dateFilter) {
      campaigns = campaigns.filter((c) => c.startDate <= dateFilter && c.endDate >= dateFilter);
    }
    if (search) {
      campaigns = campaigns.filter(
        (c) =>
          (c.title || "").toLowerCase().includes(search) ||
          (c.description || "").toLowerCase().includes(search) ||
          (c.category || "").toLowerCase().includes(search) ||
          (c.venue || "").toLowerCase().includes(search)
      );
    }

    const enriched = campaigns.map((c) => {
      const campRegs = regs.filter(
        (r) => String(r.campaignId) === String(c.id) && r.status !== "cancelled"
      );
      const myReg = campRegs.find((r) => r.memberId === req.user.uid) || null;
      const hasCap = typeof c.capacity === "number" && c.capacity > 0;
      return {
        ...c,
        registeredCount: campRegs.length,
        ...(hasCap ? { availableSpots: Math.max(0, c.capacity - campRegs.length) } : {}),
        myRegistration: myReg,
      };
    });

    return res.json({ success: true, campaigns: enriched, total: enriched.length });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load awareness campaigns." });
  }
});

router.get("/campaign-registrations/me", requireAuth, async (req, res) => {
  try {
    const mine = await listDocuments(
      COLLECTIONS.campaignRegistrations,
      { memberId: req.user.uid },
      { sort: { registeredAt: -1 } }
    );
    return res.json({ success: true, registrations: mine, total: mine.length });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load registrations." });
  }
});

router.post("/campaigns/:id/register", requireAuth, async (req, res) => {
  try {
    if (req.user.role !== "member") {
      return res.status(403).json({
        success: false,
        message: "Only Community Members can register for awareness campaigns.",
      });
    }

    const campaign = await findDocumentById(COLLECTIONS.awarenessCampaigns, req.params.id);
    if (!campaign || campaign.status === "Draft") {
      return res.status(404).json({ success: false, message: "Awareness campaign not found." });
    }
    if (campaign.status !== "Published" && campaign.status !== "Active") {
      return res.status(400).json({
        success: false,
        message: `Cannot register for a ${campaign.status} campaign.`,
      });
    }

    const regs = await listDocuments(COLLECTIONS.campaignRegistrations, {
      campaignId: String(campaign.id),
    });
    const duplicate = regs.find(
      (r) => r.memberId === req.user.uid && r.status !== "cancelled"
    );
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "You are already registered for this awareness campaign.",
      });
    }

    if (typeof campaign.capacity === "number" && campaign.capacity > 0) {
      const activeCount = regs.filter((r) => r.status !== "cancelled").length;
      if (activeCount >= campaign.capacity) {
        return res.status(409).json({
          success: false,
          message: "This awareness campaign has reached full participant capacity.",
        });
      }
    }

    const user = await findUserById(req.user.uid);
    const nowIso = new Date().toISOString();

    const reg = {
      id: `creg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      campaignId: String(campaign.id),
      campaignTitle: campaign.title,
      venue: campaign.venue,
      startDate: campaign.startDate,
      endDate: campaign.endDate,
      memberId: req.user.uid,
      memberName: user?.name || "Community Member",
      status: "registered",
      registeredAt: nowIso,
      updatedAt: nowIso,
    };
    await insertDocument(COLLECTIONS.campaignRegistrations, reg);

    await createNotificationRecord({
      title: "Campaign Registration Confirmed",
      message: `You are registered for "${campaign.title}" (${campaign.startDate} at ${campaign.venue}).`,
      targetRole: "member",
      targetUserId: req.user.uid,
      type: "campaign",
    });

    return res.status(201).json({
      success: true,
      message: "Registered for awareness campaign.",
      registration: reg,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to register for campaign." });
  }
});

router.delete("/campaigns/:id/register", requireAuth, async (req, res) => {
  try {
    const regs = await listDocuments(COLLECTIONS.campaignRegistrations, {
      campaignId: String(req.params.id),
      memberId: req.user.uid,
    });
    const current = regs.find((r) => r.status !== "cancelled");
    if (!current) {
      return res.status(404).json({ success: false, message: "Active campaign registration not found." });
    }

    const patch = {
      status: "cancelled",
      updatedAt: new Date().toISOString(),
    };
    const updatedReg =
      (await updateDocumentById(COLLECTIONS.campaignRegistrations, current.id, patch)) || {
        ...current,
        ...patch,
      };

    await createNotificationRecord({
      title: "Campaign Registration Cancelled",
      message: `Your registration for "${updatedReg.campaignTitle}" has been cancelled.`,
      targetRole: "member",
      targetUserId: req.user.uid,
      type: "campaign",
    });

    return res.json({
      success: true,
      message: "Campaign registration cancelled.",
      registration: updatedReg,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to cancel registration." });
  }
});

// Worker participation (organizer-scoped)
router.get("/worker/campaigns", requireAuth, requireRole("worker"), async (req, res) => {
  try {
    const [allCampaigns, regs] = await Promise.all([
      listDocuments(COLLECTIONS.awarenessCampaigns, {}, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.campaignRegistrations),
    ]);
    const campaigns = allCampaigns.filter((c) => c.status !== "Draft");

    const items = campaigns.map((c) => {
      const isAuthorizedOrganizer =
        String(c.assignedWorkerId || "") === String(req.user.uid) ||
        String(c.createdBy || "") === String(req.user.uid);
      const activeCount = regs.filter(
        (r) => String(r.campaignId) === String(c.id) && r.status !== "cancelled"
      ).length;
      return {
        ...c,
        isAuthorizedOrganizer,
        ...(isAuthorizedOrganizer ? { registeredCount: activeCount } : {}),
      };
    });

    return res.json({ success: true, campaigns: items });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load worker campaigns." });
  }
});

router.get(
  "/worker/campaigns/:id/registrations",
  requireAuth,
  requireRole("worker"),
  async (req, res) => {
    try {
      const campaign = await findDocumentById(COLLECTIONS.awarenessCampaigns, req.params.id);
      if (!campaign) {
        return res.status(404).json({ success: false, message: "Campaign not found." });
      }
      if (String(campaign.assignedWorkerId || "") !== String(req.user.uid)) {
        return res.status(403).json({
          success: false,
          message: "You are not assigned as an authorized organizer for this campaign.",
        });
      }

      const regs = await listDocuments(COLLECTIONS.campaignRegistrations, {
        campaignId: String(campaign.id),
      });
      return res.json({ success: true, registrations: regs, total: regs.length });
    } catch {
      return res.status(500).json({ success: false, message: "Unable to load participants." });
    }
  }
);

router.patch(
  "/worker/campaigns/:id/registrations/:regId",
  requireAuth,
  requireRole("worker"),
  async (req, res) => {
    try {
      const { status } = req.body || {};
      if (status !== "attended" && status !== "registered") {
        return res.status(400).json({
          success: false,
          message: "Attendance status must be 'attended' or 'registered'.",
        });
      }

      const campaign = await findDocumentById(COLLECTIONS.awarenessCampaigns, req.params.id);
      if (!campaign) {
        return res.status(404).json({ success: false, message: "Campaign not found." });
      }
      if (String(campaign.assignedWorkerId || "") !== String(req.user.uid)) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to record attendance for this campaign.",
        });
      }

      const current = await findDocumentById(COLLECTIONS.campaignRegistrations, req.params.regId);
      if (!current || String(current.campaignId) !== String(campaign.id)) {
        return res.status(404).json({ success: false, message: "Registration not found." });
      }
      if (current.status === "cancelled") {
        return res.status(400).json({
          success: false,
          message: "Cannot mark attendance for a cancelled registration.",
        });
      }

      const patch = { status, updatedAt: new Date().toISOString() };
      const updatedReg =
        (await updateDocumentById(COLLECTIONS.campaignRegistrations, current.id, patch)) || {
          ...current,
          ...patch,
        };

      return res.json({
        success: true,
        message: "Attendance updated.",
        registration: updatedReg,
      });
    } catch {
      return res.status(500).json({ success: false, message: "Unable to update attendance." });
    }
  }
);

export default router;
