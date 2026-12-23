import crypto from "crypto";
import express from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { findUserByEmail, findUserById } from "../services/userRepository.js";
import {
  COLLECTIONS,
  createNotificationRecord,
  deleteDocumentById,
  findDocumentById,
  getCollection,
  insertDocument,
  listDocuments,
  updateDocumentById,
} from "../services/mongoRepository.js";

const router = express.Router();

// ==========================================
// FEATURE 5: FEEDBACK & COMPLAINTS
// ==========================================

const FEEDBACK_TYPES = new Set(["feedback", "complaint"]);
const FEEDBACK_CATEGORIES = new Set([
  "staff_behaviour",
  "cleanliness",
  "waiting_time",
  "service_quality",
  "infrastructure",
  "appointment",
  "other",
]);
const WORKER_TRANSITIONS = {
  Submitted: new Set(["Under Review", "Awaiting Member Response", "Resolved", "Rejected"]),
  "Under Review": new Set(["Awaiting Member Response", "Resolved", "Rejected"]),
  "Awaiting Member Response": new Set(["Under Review", "Resolved", "Rejected"]),
  Resolved: new Set(["Closed"]),
};

async function getSafeUserInfo(uid) {
  const user = await findUserById(uid);
  return {
    id: uid,
    name: user?.name || "Community Member",
    email: user?.email || "",
  };
}

router.get("/feedback-complaints", requireAuth, async (req, res) => {
  try {
    let items = await listDocuments(
      COLLECTIONS.feedbackComplaints,
      req.user.role === "member" ? { memberId: req.user.uid } : {},
      { sort: { createdAt: -1 } }
    );
    if (req.user.role === "member") {
      items = items.filter((item) => item.memberId === req.user.uid);
    }

    const typeFilter = (req.query.type || "").toString().trim().toLowerCase();
    const categoryFilter = (req.query.category || "").toString().trim().toLowerCase();
    const facilityFilter = (req.query.facilityId || "").toString().trim();
    const statusFilter = (req.query.status || "").toString().trim();

    if (typeFilter && typeFilter !== "all") {
      items = items.filter((i) => i.type === typeFilter);
    }
    if (categoryFilter && categoryFilter !== "all") {
      items = items.filter((i) => i.category === categoryFilter);
    }
    if (facilityFilter && facilityFilter !== "All") {
      items = items.filter((i) => String(i.facilityId) === String(facilityFilter));
    }
    if (statusFilter && statusFilter !== "All") {
      items = items.filter((i) => i.status === statusFilter);
    }

    return res.json({
      success: true,
      items,
      total: items.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load feedback and complaints.",
    });
  }
});

router.get("/feedback-complaints/:id", requireAuth, async (req, res) => {
  try {
    const item = await findDocumentById(COLLECTIONS.feedbackComplaints, req.params.id);
    if (!item) {
      return res.status(404).json({ success: false, message: "Submission not found." });
    }
    if (req.user.role === "member" && item.memberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to view this submission.",
      });
    }
    return res.json({ success: true, item });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load submission." });
  }
});

router.post("/feedback-complaints", requireAuth, async (req, res) => {
  try {
    if (req.user.role !== "member") {
      return res.status(403).json({
        success: false,
        message: "Only Community Members can submit facility feedback or complaints.",
      });
    }

    const { facilityId, type, category, title, description } = req.body || {};
    const normalizedType = (type || "").toString().trim().toLowerCase();
    const normalizedCategory = (category || "").toString().trim().toLowerCase();
    const trimmedTitle = typeof title === "string" ? title.trim() : "";
    const trimmedDesc = typeof description === "string" ? description.trim() : "";

    if (!FEEDBACK_TYPES.has(normalizedType)) {
      return res.status(400).json({
        success: false,
        message: "Submission type must be 'feedback' or 'complaint'.",
      });
    }
    if (!FEEDBACK_CATEGORIES.has(normalizedCategory)) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid feedback/complaint category.",
      });
    }
    if (!trimmedTitle || trimmedTitle.length > 140) {
      return res.status(400).json({
        success: false,
        message: "Title is required (up to 140 characters).",
      });
    }
    if (!trimmedDesc || trimmedDesc.length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Description is required (up to 1000 characters).",
      });
    }

    const facility = await findDocumentById(COLLECTIONS.facilities, String(facilityId));
    if (!facility) {
      return res.status(404).json({
        success: false,
        message: "Selected healthcare facility was not found.",
      });
    }

    const member = await getSafeUserInfo(req.user.uid);
    const nowIso = new Date().toISOString();

    const newItem = {
      id: `fc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId: req.user.uid,
      memberName: member.name,
      facilityId: String(facility.id),
      facilityName: facility.name,
      type: normalizedType,
      category: normalizedCategory,
      title: trimmedTitle,
      description: trimmedDesc,
      status: "Submitted",
      assignedWorkerId: null,
      resolutionNote: "",
      rejectionReason: "",
      responses: [],
      statusHistory: [
        {
          status: "Submitted",
          changedByRole: "member",
          note: "Initial submission",
          changedAt: nowIso,
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
      resolvedAt: null,
    };

    await insertDocument(COLLECTIONS.feedbackComplaints, newItem);

    await createNotificationRecord({
      title: normalizedType === "complaint" ? "New Facility Complaint" : "New Facility Feedback",
      message: `${facility.name}: ${normalizedCategory.replace("_", " ")} (${trimmedTitle}).`,
      targetRole: "worker",
      type: "feedback",
    });

    return res.status(201).json({
      success: true,
      message:
        normalizedType === "complaint"
          ? "Formal complaint submitted for review."
          : "Facility feedback submitted.",
      item: newItem,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to submit feedback or complaint.",
    });
  }
});

router.patch("/feedback-complaints/:id", requireAuth, async (req, res) => {
  try {
    const current = await findDocumentById(COLLECTIONS.feedbackComplaints, req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: "Submission not found." });
    }
    const { status, resolutionNote, rejectionReason } = req.body || {};
    const nowIso = new Date().toISOString();

    if (req.user.role === "member") {
      if (current.memberId !== req.user.uid) {
        return res.status(403).json({
          success: false,
          message: "Not authorized to modify another member's submission.",
        });
      }
      if (status !== "Closed" || current.status !== "Resolved") {
        return res.status(400).json({
          success: false,
          message: "Members can only close a Resolved submission.",
        });
      }

      const patch = {
        status: "Closed",
        updatedAt: nowIso,
        statusHistory: [
          ...(current.statusHistory || []),
          {
            status: "Closed",
            changedByRole: "member",
            note: "Closed by member",
            changedAt: nowIso,
          },
        ],
      };
      const updated = (await updateDocumentById(COLLECTIONS.feedbackComplaints, current.id, patch)) || {
        ...current,
        ...patch,
      };
      return res.json({
        success: true,
        message: "Submission closed.",
        item: updated,
      });
    }

    if (req.user.role !== "worker" && req.user.role !== "admin") {
      return res.status(403).json({ success: false, message: "Forbidden." });
    }

    const allowedNext = WORKER_TRANSITIONS[current.status];
    if (!allowedNext || !allowedNext.has(status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot transition submission from ${current.status} to ${status}.`,
      });
    }

    const trimmedResolution =
      typeof resolutionNote === "string" ? resolutionNote.trim().slice(0, 600) : "";
    const trimmedRejection =
      typeof rejectionReason === "string" ? rejectionReason.trim().slice(0, 600) : "";

    if (status === "Rejected" && !trimmedRejection) {
      return res.status(400).json({
        success: false,
        message: "A rejection reason is required when rejecting a submission.",
      });
    }
    if (status === "Resolved" && !trimmedResolution) {
      return res.status(400).json({
        success: false,
        message: "A resolution note is required when resolving a submission.",
      });
    }

    const patch = {
      status,
      assignedWorkerId: req.user.uid,
      resolutionNote: status === "Resolved" ? trimmedResolution : current.resolutionNote,
      rejectionReason: status === "Rejected" ? trimmedRejection : current.rejectionReason,
      resolvedAt: status === "Resolved" ? nowIso : current.resolvedAt,
      updatedAt: nowIso,
      statusHistory: [
        ...(current.statusHistory || []),
        {
          status,
          changedByRole: req.user.role,
          note: trimmedResolution || trimmedRejection || `Marked as ${status}`,
          changedAt: nowIso,
        },
      ],
    };

    const updatedItem = (await updateDocumentById(COLLECTIONS.feedbackComplaints, current.id, patch)) || {
      ...current,
      ...patch,
    };

    await createNotificationRecord({
      title: `Complaint/Feedback ${status}`,
      message: `Your submission for ${current.facilityName} is now ${status}.`,
      targetRole: "member",
      targetUserId: current.memberId,
      type: "feedback",
    });

    return res.json({
      success: true,
      message: `Submission marked as ${status}.`,
      item: updatedItem,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to update submission status.",
    });
  }
});

router.post("/feedback-complaints/:id/responses", requireAuth, async (req, res) => {
  try {
    const current = await findDocumentById(COLLECTIONS.feedbackComplaints, req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: "Submission not found." });
    }
    if (req.user.role !== "worker" && req.user.role !== "admin" && current.memberId !== req.user.uid) {
      return res.status(403).json({ success: false, message: "Not authorized." });
    }
    if (current.status === "Closed" || current.status === "Withdrawn") {
      return res.status(400).json({
        success: false,
        message: `Cannot add responses to a ${current.status} submission.`,
      });
    }

    const msg = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!msg || msg.length > 800) {
      return res.status(400).json({
        success: false,
        message: "Response message is required (up to 800 characters).",
      });
    }

    const actor = getSafeUserInfo(req.user.uid);
    const nowIso = new Date().toISOString();
    const nextStatus =
      req.user.role === "member" && current.status === "Awaiting Member Response"
        ? "Under Review"
        : current.status;

    const newResponse = {
      id: `resp-${Date.now()}`,
      authorRole: req.user.role,
      authorName: req.user.role === "worker" ? "Health Worker" : actor.name,
      message: msg,
      createdAt: nowIso,
    };

    const nextHistory = [...(current.statusHistory || [])];
    if (nextStatus !== current.status) {
      nextHistory.push({
        status: nextStatus,
        changedByRole: "member",
        note: "Member added follow-up response",
        changedAt: nowIso,
      });
    }

    const patch = {
      status: nextStatus,
      responses: [...(current.responses || []), newResponse],
      statusHistory: nextHistory,
      updatedAt: nowIso,
    };
    const updatedItem = (await updateDocumentById(COLLECTIONS.feedbackComplaints, current.id, patch)) || {
      ...current,
      ...patch,
    };

    if (req.user.role === "worker") {
      await createNotificationRecord({
        title: "New Response on Your Submission",
        message: `A health worker responded regarding ${current.facilityName}.`,
        targetRole: "member",
        targetUserId: current.memberId,
        type: "feedback",
      });
    } else {
      await createNotificationRecord({
        title: "Member Follow-Up Added",
        message: `Member added a follow-up for ${current.facilityName}.`,
        targetRole: "worker",
        type: "feedback",
      });
    }

    return res.status(201).json({
      success: true,
      message: "Response posted.",
      item: updatedItem,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to post response.",
    });
  }
});

router.post("/feedback-complaints/:id/withdraw", requireAuth, async (req, res) => {
  try {
    const current = await findDocumentById(COLLECTIONS.feedbackComplaints, req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: "Submission not found." });
    }
    if (current.memberId !== req.user.uid) {
      return res.status(403).json({ success: false, message: "Not authorized." });
    }
    if (!["Submitted", "Under Review", "Awaiting Member Response"].includes(current.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot withdraw a submission that is already ${current.status}.`,
      });
    }

    const nowIso = new Date().toISOString();
    const patch = {
      status: "Withdrawn",
      updatedAt: nowIso,
      statusHistory: [
        ...(current.statusHistory || []),
        {
          status: "Withdrawn",
          changedByRole: "member",
          note: "Withdrawn by member",
          changedAt: nowIso,
        },
      ],
    };
    const updatedItem = (await updateDocumentById(COLLECTIONS.feedbackComplaints, current.id, patch)) || {
      ...current,
      ...patch,
    };

    return res.json({
      success: true,
      message: "Submission withdrawn.",
      item: updatedItem,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to withdraw submission." });
  }
});

// ==========================================
// FEATURE 6: FAMILY HEALTH PROFILES
// ==========================================

const RELATIONSHIPS = new Set(["Parent", "Spouse", "Child", "Sibling", "Other"]);
const PROFILE_TYPES = new Set(["unlinked", "guardian_minor"]);
const SHARING_CATEGORIES = new Set(["health_records", "reports", "appointments"]);
const INVITATION_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getDaysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}

function getTodayDateOnly() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function validateOptionalDob(dob) {
  if (dob === undefined || dob === null || dob === "") {
    return { valid: true, value: "", message: "" };
  }
  if (typeof dob !== "string") {
    return { valid: false, value: "", message: "Date of birth must be a YYYY-MM-DD string." };
  }
  const trimmed = dob.trim();
  if (!trimmed) {
    return { valid: true, value: "", message: "" };
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return { valid: false, value: trimmed, message: "Date of birth must use YYYY-MM-DD format." };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900) {
    return { valid: false, value: trimmed, message: "Birth year must be 1900 or later." };
  }
  if (month < 1 || month > 12) {
    return { valid: false, value: trimmed, message: "Birth month must be between 01 and 12." };
  }
  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    return {
      valid: false,
      value: trimmed,
      message: "Date of birth is not a valid calendar date.",
    };
  }
  if (trimmed > getTodayDateOnly()) {
    return {
      valid: false,
      value: trimmed,
      message: "Date of birth cannot be in the future.",
    };
  }
  return { valid: true, value: trimmed, message: "" };
}

router.get("/family-profiles", requireAuth, async (req, res) => {
  try {
    const [profiles, permissions, invitations] = await Promise.all([
      listDocuments(COLLECTIONS.familyProfiles, { ownerMemberId: req.user.uid }, { sort: { createdAt: -1 } }),
      listDocuments(COLLECTIONS.familyPermissions, { ownerMemberId: req.user.uid }),
      listDocuments(COLLECTIONS.familyInvitations, { ownerMemberId: req.user.uid }),
    ]);

    const enriched = profiles.map((prof) => {
      const activePerm = permissions.find(
        (perm) => String(perm.profileId) === String(prof.id) && perm.status === "active"
      );
      const pendingInv = invitations.find(
        (inv) =>
          String(inv.profileId) === String(prof.id) &&
          inv.status === "pending" &&
          new Date(inv.expiresAt).getTime() > Date.now()
      );
      return {
        ...prof,
        sharingStatus: activePerm ? "active" : pendingInv ? "pending_invitation" : "unlinked",
        allowedCategories: activePerm ? activePerm.allowedCategories : [],
        permissionId: activePerm ? activePerm.id : null,
      };
    });

    return res.json({
      success: true,
      profiles: enriched,
      total: enriched.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load family health profiles.",
    });
  }
});

router.post("/family-profiles", requireAuth, async (req, res) => {
  try {
    if (req.user.role !== "member") {
      return res.status(403).json({
        success: false,
        message: "Only Community Members can manage family health profiles.",
      });
    }

    const {
      displayName,
      relationship,
      dateOfBirth = "",
      profileType = "unlinked",
      guardianConfirmed = false,
    } = req.body || {};

    const trimmedName = typeof displayName === "string" ? displayName.trim() : "";
    if (!trimmedName || trimmedName.length > 80) {
      return res.status(400).json({
        success: false,
        message: "Display name is required (up to 80 characters).",
      });
    }
    if (!RELATIONSHIPS.has(relationship)) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid relationship.",
      });
    }
    if (!PROFILE_TYPES.has(profileType)) {
      return res.status(400).json({
        success: false,
        message: "Profile type must be 'unlinked' or 'guardian_minor'.",
      });
    }
    if (profileType === "guardian_minor" && guardianConfirmed !== true) {
      return res.status(400).json({
        success: false,
        message: "Please confirm guardian authority to create a minor profile.",
      });
    }
    const dobCheck = validateOptionalDob(dateOfBirth);
    if (!dobCheck.valid) {
      return res.status(400).json({
        success: false,
        message: dobCheck.message,
      });
    }

    const nowIso = new Date().toISOString();
    const newProfile = {
      id: `fam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerMemberId: req.user.uid,
      displayName: trimmedName,
      relationship,
      dateOfBirth: dobCheck.value,
      profileType,
      guardianConfirmed: profileType === "guardian_minor",
      guardianDisclaimerAcceptedAt: profileType === "guardian_minor" ? nowIso : null,
      linkedUserId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await insertDocument(COLLECTIONS.familyProfiles, newProfile);

    return res.status(201).json({
      success: true,
      message: "Family profile created.",
      profile: newProfile,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to create family profile.",
    });
  }
});

router.patch("/family-profiles/:id", requireAuth, async (req, res) => {
  try {
    const current = await findDocumentById(COLLECTIONS.familyProfiles, req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: "Family profile not found." });
    }
    if (current.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to edit this family profile.",
      });
    }

    const { displayName, relationship, dateOfBirth } = req.body || {};
    const next = { ...current };

    if (displayName !== undefined) {
      const trimmed = typeof displayName === "string" ? displayName.trim() : "";
      if (!trimmed || trimmed.length > 80) {
        return res.status(400).json({
          success: false,
          message: "Display name is required (up to 80 characters).",
        });
      }
      next.displayName = trimmed;
    }
    if (relationship !== undefined) {
      if (!RELATIONSHIPS.has(relationship)) {
        return res.status(400).json({ success: false, message: "Invalid relationship." });
      }
      next.relationship = relationship;
    }
    if (dateOfBirth !== undefined) {
      const dobCheck = validateOptionalDob(dateOfBirth);
      if (!dobCheck.valid) {
        return res.status(400).json({ success: false, message: dobCheck.message });
      }
      next.dateOfBirth = dobCheck.value;
    }

    next.updatedAt = new Date().toISOString();
    const updatedProfile = (await updateDocumentById(COLLECTIONS.familyProfiles, current.id, next)) || next;

    return res.json({
      success: true,
      message: "Family profile updated.",
      profile: updatedProfile,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update family profile." });
  }
});

router.delete("/family-profiles/:id", requireAuth, async (req, res) => {
  try {
    const target = await findDocumentById(COLLECTIONS.familyProfiles, req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: "Family profile not found." });
    }
    if (target.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to remove this family profile.",
      });
    }

    await deleteDocumentById(COLLECTIONS.familyProfiles, target.id);

    // Revoke any active sharing permissions for the deleted profile
    const nowIso = new Date().toISOString();
    const permCol = await getCollection(COLLECTIONS.familyPermissions);
    await permCol.updateMany(
      { profileId: String(req.params.id), status: "active" },
      {
        $set: {
          status: "revoked",
          revokedAt: nowIso,
          revokedBy: req.user.uid,
          updatedAt: nowIso,
        },
      }
    );

    return res.json({
      success: true,
      message: "Family profile removed.",
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to remove family profile." });
  }
});

// ==========================================
// ADULT FAMILY INVITATIONS & CONSENT
// ==========================================

router.post("/family-profiles/:id/invitations", requireAuth, async (req, res) => {
  try {
    const profile = await findDocumentById(COLLECTIONS.familyProfiles, req.params.id);
    if (!profile) {
      return res.status(404).json({ success: false, message: "Family profile not found." });
    }
    if (profile.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to send invitations for this profile.",
      });
    }
    if (profile.profileType === "guardian_minor") {
      return res.status(400).json({
        success: false,
        message: "Guardian-managed minor profiles cannot send adult sharing invitations.",
      });
    }
    if (profile.profileType === "adult_linked" && profile.linkedUserId) {
      return res.status(409).json({
        success: false,
        message: "This family profile is already linked to a consenting adult account.",
      });
    }

    const invitedEmail =
      typeof req.body?.invitedEmail === "string" ? req.body.invitedEmail.trim().toLowerCase() : "";
    if (!invitedEmail) {
      return res.status(400).json({
        success: false,
        message: "Please enter the email address of an existing SwasthyaConnect member.",
      });
    }
    if (invitedEmail === (req.user.email || "").toLowerCase()) {
      return res.status(400).json({
        success: false,
        message: "You cannot invite your own account.",
      });
    }

    const targetUser = await findUserByEmail(invitedEmail);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "No existing SwasthyaConnect account found for that email address.",
      });
    }
    if (targetUser.id === req.user.uid) {
      return res.status(400).json({
        success: false,
        message: "You cannot invite your own account.",
      });
    }

    const invitations = await listDocuments(COLLECTIONS.familyInvitations, {
      profileId: String(profile.id),
      invitedUserId: targetUser.id,
      status: "pending",
    });
    const nowMs = Date.now();
    const existingPending = invitations.find(
      (inv) => new Date(inv.expiresAt).getTime() > nowMs
    );
    if (existingPending) {
      return res.status(409).json({
        success: false,
        message: "A pending invitation already exists for this member.",
      });
    }

    const ownerInfo = await getSafeUserInfo(req.user.uid);
    const rawToken = crypto.randomBytes(24).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + INVITATION_EXPIRY_MS).toISOString();

    const invitation = {
      id: `finv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      profileId: String(profile.id),
      profileName: profile.displayName,
      relationship: profile.relationship,
      ownerMemberId: req.user.uid,
      ownerName: ownerInfo.name,
      invitedUserId: targetUser.id,
      invitedEmail: targetUser.email,
      tokenHash,
      status: "pending",
      expiresAt,
      createdAt: nowIso,
      respondedAt: null,
    };

    await insertDocument(COLLECTIONS.familyInvitations, invitation);

    await createNotificationRecord({
      title: "Family Health Sharing Invitation",
      message: `${ownerInfo.name} invited you to link a family profile (${profile.relationship}). Review and choose permissions before accepting.`,
      targetRole: "member",
      targetUserId: targetUser.id,
      type: "family_sharing",
    });

    // Never expose tokenHash in API responses
    const { tokenHash: _omit, ...safeInvitation } = invitation;
    return res.status(201).json({
      success: true,
      message: "Family sharing invitation sent. Access remains disabled until explicitly accepted.",
      invitation: safeInvitation,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to send family sharing invitation.",
    });
  }
});

router.get("/family-invitations", requireAuth, async (req, res) => {
  try {
    const all = await listDocuments(
      COLLECTIONS.familyInvitations,
      { $or: [{ invitedUserId: req.user.uid }, { ownerMemberId: req.user.uid }] },
      { sort: { createdAt: -1 } }
    );
    const nowMs = Date.now();

    const incoming = [];
    const sent = [];

    for (const inv of all) {
      const { tokenHash: _omit, ...safeInv } = inv;
      const effectiveStatus =
        inv.status === "pending" && new Date(inv.expiresAt).getTime() <= nowMs
          ? "expired"
          : inv.status;
      const item = { ...safeInv, status: effectiveStatus };

      if (inv.invitedUserId === req.user.uid) {
        incoming.push(item);
      } else if (inv.ownerMemberId === req.user.uid) {
        sent.push(item);
      }
    }

    return res.json({
      success: true,
      incoming,
      sent,
      lastUpdated: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load family invitations.",
    });
  }
});

router.patch("/family-invitations/:id/respond", requireAuth, async (req, res) => {
  try {
    const inv = await findDocumentById(COLLECTIONS.familyInvitations, req.params.id);
    if (!inv) {
      return res.status(404).json({ success: false, message: "Invitation not found." });
    }

    if (inv.invitedUserId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Only the invited account owner can respond to this invitation.",
      });
    }
    if (inv.status !== "pending") {
      return res.status(409).json({
        success: false,
        message: `This invitation has already been ${inv.status}.`,
      });
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (new Date(inv.expiresAt).getTime() <= nowMs) {
      await updateDocumentById(COLLECTIONS.familyInvitations, inv.id, {
        status: "expired",
        respondedAt: nowIso,
      });
      return res.status(410).json({
        success: false,
        message: "This invitation has expired.",
      });
    }

    const { action, approvedCategories } = req.body || {};
    if (action !== "accept" && action !== "reject") {
      return res.status(400).json({
        success: false,
        message: "Action must be 'accept' or 'reject'.",
      });
    }

    if (action === "reject") {
      const updatedInv =
        (await updateDocumentById(COLLECTIONS.familyInvitations, inv.id, {
          status: "rejected",
          respondedAt: nowIso,
        })) || { ...inv, status: "rejected", respondedAt: nowIso };

      await createNotificationRecord({
        title: "Family Sharing Invitation Declined",
        message: `Your family sharing invitation for "${inv.profileName}" was declined.`,
        targetRole: "member",
        targetUserId: inv.ownerMemberId,
        type: "family_sharing",
      });

      const { tokenHash: _omit, ...safeInv } = updatedInv;
      return res.json({
        success: true,
        message: "Invitation rejected.",
        invitation: safeInv,
      });
    }

    // Explicit granular consent required on acceptance
    const validCategories = Array.isArray(approvedCategories)
      ? [...new Set(approvedCategories.filter((c) => SHARING_CATEGORIES.has(c)))]
      : [];
    if (validCategories.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please approve at least one information category to share.",
      });
    }

    const profile = await findDocumentById(COLLECTIONS.familyProfiles, String(inv.profileId));
    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "The associated family profile no longer exists.",
      });
    }

    const updatedInv =
      (await updateDocumentById(COLLECTIONS.familyInvitations, inv.id, {
        status: "accepted",
        respondedAt: nowIso,
      })) || { ...inv, status: "accepted", respondedAt: nowIso };

    await updateDocumentById(COLLECTIONS.familyProfiles, profile.id, {
      profileType: "adult_linked",
      linkedUserId: req.user.uid,
      updatedAt: nowIso,
    });

    const newPermission = {
      id: `fperm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      profileId: String(inv.profileId),
      ownerMemberId: inv.ownerMemberId,
      grantorUserId: req.user.uid,
      allowedCategories: validCategories,
      status: "active",
      auditTrail: [
        {
          action: "granted",
          actorUserId: req.user.uid,
          categories: validCategories,
          timestamp: nowIso,
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
      revokedAt: null,
      revokedBy: null,
    };
    await insertDocument(COLLECTIONS.familyPermissions, newPermission);

    await createNotificationRecord({
      title: "Family Sharing Consent Approved",
      message: `Your family profile "${inv.profileName}" now has approved sharing access.`,
      targetRole: "member",
      targetUserId: inv.ownerMemberId,
      type: "family_sharing",
    });

    const { tokenHash: _omit, ...safeInv } = updatedInv;
    return res.json({
      success: true,
      message: "Invitation accepted and sharing permissions saved.",
      invitation: safeInv,
      permission: newPermission,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to process family invitation response.",
    });
  }
});

// ==========================================
// SHARING PERMISSIONS & SHARED RECORDS
// ==========================================

router.get("/family-profiles/:id/sharing-permissions", requireAuth, async (req, res) => {
  try {
    const profile = await findDocumentById(COLLECTIONS.familyProfiles, req.params.id);
    if (!profile) {
      return res.status(404).json({ success: false, message: "Family profile not found." });
    }

    const permissions = await listDocuments(
      COLLECTIONS.familyPermissions,
      { profileId: String(profile.id) },
      { sort: { createdAt: -1 } }
    );
    const isOwner = profile.ownerMemberId === req.user.uid;
    const isGrantor = permissions.some((perm) => perm.grantorUserId === req.user.uid);
    if (!isOwner && !isGrantor) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to view sharing permissions for this profile.",
      });
    }

    return res.json({
      success: true,
      permissions,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load sharing permissions.",
    });
  }
});

router.patch("/family-profiles/:id/sharing-permissions", requireAuth, async (req, res) => {
  try {
    const permissions = await listDocuments(COLLECTIONS.familyPermissions, {
      profileId: String(req.params.id),
      status: "active",
      grantorUserId: req.user.uid,
    });
    const current = permissions[0];
    if (!current) {
      return res.status(403).json({
        success: false,
        message: "Only the consenting adult account can modify active sharing permissions.",
      });
    }

    const validCategories = Array.isArray(req.body?.allowedCategories)
      ? [...new Set(req.body.allowedCategories.filter((c) => SHARING_CATEGORIES.has(c)))]
      : [];
    if (validCategories.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Select at least one category or revoke consent instead.",
      });
    }

    const nowIso = new Date().toISOString();
    const patch = {
      allowedCategories: validCategories,
      updatedAt: nowIso,
      auditTrail: [
        ...(current.auditTrail || []),
        {
          action: "updated",
          actorUserId: req.user.uid,
          categories: validCategories,
          timestamp: nowIso,
        },
      ],
    };
    const updatedPerm = (await updateDocumentById(COLLECTIONS.familyPermissions, current.id, patch)) || {
      ...current,
      ...patch,
    };

    return res.json({
      success: true,
      message: "Sharing permissions updated.",
      permission: updatedPerm,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to update sharing permissions.",
    });
  }
});

router.delete(
  "/family-profiles/:id/sharing-permissions/:permissionId",
  requireAuth,
  async (req, res) => {
    try {
      const current = await findDocumentById(COLLECTIONS.familyPermissions, req.params.permissionId);
      if (!current || String(current.profileId) !== String(req.params.id)) {
        return res.status(404).json({ success: false, message: "Sharing permission not found." });
      }

      if (current.grantorUserId !== req.user.uid && current.ownerMemberId !== req.user.uid) {
        return res.status(403).json({
          success: false,
          message: "Not authorized to revoke this sharing permission.",
        });
      }

      const nowIso = new Date().toISOString();
      const permPatch = {
        status: "revoked",
        revokedAt: nowIso,
        revokedBy: req.user.uid,
        updatedAt: nowIso,
        auditTrail: [
          ...(current.auditTrail || []),
          {
            action: "revoked",
            actorUserId: req.user.uid,
            categories: [],
            timestamp: nowIso,
          },
        ],
      };
      const updatedPerm =
        (await updateDocumentById(COLLECTIONS.familyPermissions, current.id, permPatch)) || {
          ...current,
          ...permPatch,
        };

      // Immediately unlink the family profile
      await updateDocumentById(COLLECTIONS.familyProfiles, String(req.params.id), {
        profileType: "unlinked",
        linkedUserId: null,
        updatedAt: nowIso,
      });

      const notifyUserId =
        req.user.uid === current.grantorUserId ? current.ownerMemberId : current.grantorUserId;
      await createNotificationRecord({
        title: "Family Sharing Consent Revoked",
        message: "Sharing permissions for a linked family profile were revoked.",
        targetRole: "member",
        targetUserId: notifyUserId,
        type: "family_sharing",
      });

      return res.json({
        success: true,
        message: "Sharing consent revoked immediately.",
        permission: updatedPerm,
      });
    } catch {
      return res.status(500).json({
        success: false,
        message: "Unable to revoke sharing permission.",
      });
    }
  }
);

router.get("/family-profiles/:id/shared-health-records", requireAuth, async (req, res) => {
  try {
    const profile = await findDocumentById(COLLECTIONS.familyProfiles, req.params.id);
    if (!profile) {
      return res.status(404).json({ success: false, message: "Family profile not found." });
    }
    if (profile.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to access this family profile.",
      });
    }

    if (profile.profileType !== "adult_linked" || !profile.linkedUserId) {
      return res.status(403).json({
        success: false,
        message: "Active adult consent is required before viewing any shared health records.",
      });
    }

    const permissions = await listDocuments(COLLECTIONS.familyPermissions, {
      profileId: String(profile.id),
      grantorUserId: profile.linkedUserId,
      status: "active",
    });
    const activePerm = permissions[0];
    if (!activePerm) {
      return res.status(403).json({
        success: false,
        message: "Sharing consent is not active or has been revoked.",
      });
    }

    const allowed = new Set(activePerm.allowedCategories || []);
    const sharedData = {};

    if (allowed.has("health_records")) {
      sharedData.healthRecords = await listDocuments(
        COLLECTIONS.healthRecords,
        { userId: profile.linkedUserId },
        { sort: { createdAt: -1 } }
      );
    }
    if (allowed.has("reports")) {
      sharedData.reports = await listDocuments(
        COLLECTIONS.reports,
        { userId: profile.linkedUserId },
        { sort: { createdAt: -1 } }
      );
    }
    if (allowed.has("appointments")) {
      const appts = await listDocuments(
        COLLECTIONS.appointments,
        { memberId: profile.linkedUserId },
        { sort: { createdAt: -1 } }
      );
      sharedData.appointments = appts.map((a) => ({
        id: a.id,
        facilityName: a.facilityName,
        preferredDate: a.preferredDate,
        preferredTime: a.preferredTime,
        status: a.status,
      }));
    }

    return res.json({
      success: true,
      profileId: profile.id,
      allowedCategories: activePerm.allowedCategories,
      sharedData,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load shared family health records.",
    });
  }
});

export default router;
