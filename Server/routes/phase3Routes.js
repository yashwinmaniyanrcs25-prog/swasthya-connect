import crypto from "crypto";
import express from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  createNotification,
  DATA_FILES,
  readCollection,
  writeCollection,
} from "../services/dataStore.js";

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

function getSafeUserInfo(uid) {
  const users = readCollection(DATA_FILES.users);
  const user = users.find((u) => u.id === uid);
  return {
    id: uid,
    name: user?.name || "Community Member",
    email: user?.email || "",
  };
}

router.get("/feedback-complaints", requireAuth, (req, res) => {
  try {
    let items = readCollection(DATA_FILES.feedbackComplaints);
    if (req.user.role !== "worker") {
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

router.get("/feedback-complaints/:id", requireAuth, (req, res) => {
  try {
    const items = readCollection(DATA_FILES.feedbackComplaints);
    const item = items.find((i) => String(i.id) === String(req.params.id));
    if (!item) {
      return res.status(404).json({ success: false, message: "Submission not found." });
    }
    if (req.user.role !== "worker" && item.memberId !== req.user.uid) {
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

router.post("/feedback-complaints", requireAuth, (req, res) => {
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

    const facilities = readCollection(DATA_FILES.facilities);
    const facility = facilities.find((f) => String(f.id) === String(facilityId));
    if (!facility) {
      return res.status(404).json({
        success: false,
        message: "Selected healthcare facility was not found.",
      });
    }

    const member = getSafeUserInfo(req.user.uid);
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

    const items = readCollection(DATA_FILES.feedbackComplaints);
    items.unshift(newItem);
    writeCollection(DATA_FILES.feedbackComplaints, items);

    createNotification({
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

router.patch("/feedback-complaints/:id", requireAuth, (req, res) => {
  try {
    const items = readCollection(DATA_FILES.feedbackComplaints);
    const idx = items.findIndex((i) => String(i.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Submission not found." });
    }

    const current = items[idx];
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

      items[idx] = {
        ...current,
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
      writeCollection(DATA_FILES.feedbackComplaints, items);
      return res.json({
        success: true,
        message: "Submission closed.",
        item: items[idx],
      });
    }

    if (req.user.role !== "worker") {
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

    items[idx] = {
      ...current,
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
          changedByRole: "worker",
          note: trimmedResolution || trimmedRejection || `Marked as ${status}`,
          changedAt: nowIso,
        },
      ],
    };

    writeCollection(DATA_FILES.feedbackComplaints, items);

    createNotification({
      title: `Complaint/Feedback ${status}`,
      message: `Your submission for ${current.facilityName} is now ${status}.`,
      targetRole: "member",
      targetUserId: current.memberId,
      type: "feedback",
    });

    return res.json({
      success: true,
      message: `Submission marked as ${status}.`,
      item: items[idx],
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to update submission status.",
    });
  }
});

router.post("/feedback-complaints/:id/responses", requireAuth, (req, res) => {
  try {
    const items = readCollection(DATA_FILES.feedbackComplaints);
    const idx = items.findIndex((i) => String(i.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Submission not found." });
    }

    const current = items[idx];
    if (req.user.role !== "worker" && current.memberId !== req.user.uid) {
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

    items[idx] = {
      ...current,
      status: nextStatus,
      responses: [...(current.responses || []), newResponse],
      statusHistory: nextHistory,
      updatedAt: nowIso,
    };
    writeCollection(DATA_FILES.feedbackComplaints, items);

    if (req.user.role === "worker") {
      createNotification({
        title: "New Response on Your Submission",
        message: `A health worker responded regarding ${current.facilityName}.`,
        targetRole: "member",
        targetUserId: current.memberId,
        type: "feedback",
      });
    } else {
      createNotification({
        title: "Member Follow-Up Added",
        message: `Member added a follow-up for ${current.facilityName}.`,
        targetRole: "worker",
        type: "feedback",
      });
    }

    return res.status(201).json({
      success: true,
      message: "Response posted.",
      item: items[idx],
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to post response.",
    });
  }
});

router.post("/feedback-complaints/:id/withdraw", requireAuth, (req, res) => {
  try {
    const items = readCollection(DATA_FILES.feedbackComplaints);
    const idx = items.findIndex((i) => String(i.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Submission not found." });
    }
    const current = items[idx];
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
    items[idx] = {
      ...current,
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
    writeCollection(DATA_FILES.feedbackComplaints, items);

    return res.json({
      success: true,
      message: "Submission withdrawn.",
      item: items[idx],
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

router.get("/family-profiles", requireAuth, (req, res) => {
  try {
    const profiles = readCollection(DATA_FILES.familyProfiles).filter(
      (p) => p.ownerMemberId === req.user.uid
    );
    const permissions = readCollection(DATA_FILES.familyPermissions);
    const invitations = readCollection(DATA_FILES.familyInvitations);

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

router.post("/family-profiles", requireAuth, (req, res) => {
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

    const profiles = readCollection(DATA_FILES.familyProfiles);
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

    profiles.unshift(newProfile);
    writeCollection(DATA_FILES.familyProfiles, profiles);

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

router.patch("/family-profiles/:id", requireAuth, (req, res) => {
  try {
    const profiles = readCollection(DATA_FILES.familyProfiles);
    const idx = profiles.findIndex((p) => String(p.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Family profile not found." });
    }
    const current = profiles[idx];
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
    profiles[idx] = next;
    writeCollection(DATA_FILES.familyProfiles, profiles);

    return res.json({
      success: true,
      message: "Family profile updated.",
      profile: next,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update family profile." });
  }
});

router.delete("/family-profiles/:id", requireAuth, (req, res) => {
  try {
    const profiles = readCollection(DATA_FILES.familyProfiles);
    const target = profiles.find((p) => String(p.id) === String(req.params.id));
    if (!target) {
      return res.status(404).json({ success: false, message: "Family profile not found." });
    }
    if (target.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to remove this family profile.",
      });
    }

    const nextProfiles = profiles.filter((p) => String(p.id) !== String(req.params.id));
    writeCollection(DATA_FILES.familyProfiles, nextProfiles);

    // Revoke any active sharing permissions for the deleted profile
    const nowIso = new Date().toISOString();
    const permissions = readCollection(DATA_FILES.familyPermissions).map((perm) =>
      String(perm.profileId) === String(req.params.id) && perm.status === "active"
        ? {
            ...perm,
            status: "revoked",
            revokedAt: nowIso,
            revokedBy: req.user.uid,
            updatedAt: nowIso,
          }
        : perm
    );
    writeCollection(DATA_FILES.familyPermissions, permissions);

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

router.post("/family-profiles/:id/invitations", requireAuth, (req, res) => {
  try {
    const profiles = readCollection(DATA_FILES.familyProfiles);
    const profile = profiles.find((p) => String(p.id) === String(req.params.id));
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

    const users = readCollection(DATA_FILES.users);
    const targetUser = users.find((u) => (u.email || "").toLowerCase() === invitedEmail);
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

    const invitations = readCollection(DATA_FILES.familyInvitations);
    const nowMs = Date.now();
    const existingPending = invitations.find(
      (inv) =>
        String(inv.profileId) === String(profile.id) &&
        inv.invitedUserId === targetUser.id &&
        inv.status === "pending" &&
        new Date(inv.expiresAt).getTime() > nowMs
    );
    if (existingPending) {
      return res.status(409).json({
        success: false,
        message: "A pending invitation already exists for this member.",
      });
    }

    const ownerInfo = getSafeUserInfo(req.user.uid);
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

    invitations.unshift(invitation);
    writeCollection(DATA_FILES.familyInvitations, invitations);

    createNotification({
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

router.get("/family-invitations", requireAuth, (req, res) => {
  try {
    const all = readCollection(DATA_FILES.familyInvitations);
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

router.patch("/family-invitations/:id/respond", requireAuth, (req, res) => {
  try {
    const invitations = readCollection(DATA_FILES.familyInvitations);
    const idx = invitations.findIndex((inv) => String(inv.id) === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: "Invitation not found." });
    }

    const inv = invitations[idx];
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
      invitations[idx] = { ...inv, status: "expired", respondedAt: nowIso };
      writeCollection(DATA_FILES.familyInvitations, invitations);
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
      invitations[idx] = { ...inv, status: "rejected", respondedAt: nowIso };
      writeCollection(DATA_FILES.familyInvitations, invitations);

      createNotification({
        title: "Family Sharing Invitation Declined",
        message: `Your family sharing invitation for "${inv.profileName}" was declined.`,
        targetRole: "member",
        targetUserId: inv.ownerMemberId,
        type: "family_sharing",
      });

      const { tokenHash: _omit, ...safeInv } = invitations[idx];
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

    const profiles = readCollection(DATA_FILES.familyProfiles);
    const profIdx = profiles.findIndex((p) => String(p.id) === String(inv.profileId));
    if (profIdx === -1) {
      return res.status(404).json({
        success: false,
        message: "The associated family profile no longer exists.",
      });
    }

    invitations[idx] = { ...inv, status: "accepted", respondedAt: nowIso };
    writeCollection(DATA_FILES.familyInvitations, invitations);

    profiles[profIdx] = {
      ...profiles[profIdx],
      profileType: "adult_linked",
      linkedUserId: req.user.uid,
      updatedAt: nowIso,
    };
    writeCollection(DATA_FILES.familyProfiles, profiles);

    const permissions = readCollection(DATA_FILES.familyPermissions);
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
    permissions.unshift(newPermission);
    writeCollection(DATA_FILES.familyPermissions, permissions);

    createNotification({
      title: "Family Sharing Consent Approved",
      message: `Your family profile "${inv.profileName}" now has approved sharing access.`,
      targetRole: "member",
      targetUserId: inv.ownerMemberId,
      type: "family_sharing",
    });

    const { tokenHash: _omit, ...safeInv } = invitations[idx];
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

router.get("/family-profiles/:id/sharing-permissions", requireAuth, (req, res) => {
  try {
    const profiles = readCollection(DATA_FILES.familyProfiles);
    const profile = profiles.find((p) => String(p.id) === String(req.params.id));
    if (!profile) {
      return res.status(404).json({ success: false, message: "Family profile not found." });
    }

    const permissions = readCollection(DATA_FILES.familyPermissions).filter(
      (perm) => String(perm.profileId) === String(profile.id)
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

router.patch("/family-profiles/:id/sharing-permissions", requireAuth, (req, res) => {
  try {
    const permissions = readCollection(DATA_FILES.familyPermissions);
    const idx = permissions.findIndex(
      (perm) =>
        String(perm.profileId) === String(req.params.id) &&
        perm.status === "active" &&
        perm.grantorUserId === req.user.uid
    );
    if (idx === -1) {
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
    const current = permissions[idx];
    permissions[idx] = {
      ...current,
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
    writeCollection(DATA_FILES.familyPermissions, permissions);

    return res.json({
      success: true,
      message: "Sharing permissions updated.",
      permission: permissions[idx],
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
  (req, res) => {
    try {
      const permissions = readCollection(DATA_FILES.familyPermissions);
      const idx = permissions.findIndex(
        (perm) =>
          String(perm.id) === String(req.params.permissionId) &&
          String(perm.profileId) === String(req.params.id)
      );
      if (idx === -1) {
        return res.status(404).json({ success: false, message: "Sharing permission not found." });
      }

      const current = permissions[idx];
      if (current.grantorUserId !== req.user.uid && current.ownerMemberId !== req.user.uid) {
        return res.status(403).json({
          success: false,
          message: "Not authorized to revoke this sharing permission.",
        });
      }

      const nowIso = new Date().toISOString();
      permissions[idx] = {
        ...current,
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
      writeCollection(DATA_FILES.familyPermissions, permissions);

      // Immediately unlink the family profile
      const profiles = readCollection(DATA_FILES.familyProfiles);
      const profIdx = profiles.findIndex((p) => String(p.id) === String(req.params.id));
      if (profIdx !== -1) {
        profiles[profIdx] = {
          ...profiles[profIdx],
          profileType: "unlinked",
          linkedUserId: null,
          updatedAt: nowIso,
        };
        writeCollection(DATA_FILES.familyProfiles, profiles);
      }

      const notifyUserId =
        req.user.uid === current.grantorUserId ? current.ownerMemberId : current.grantorUserId;
      createNotification({
        title: "Family Sharing Consent Revoked",
        message: "Sharing permissions for a linked family profile were revoked.",
        targetRole: "member",
        targetUserId: notifyUserId,
        type: "family_sharing",
      });

      return res.json({
        success: true,
        message: "Sharing consent revoked immediately.",
        permission: permissions[idx],
      });
    } catch {
      return res.status(500).json({
        success: false,
        message: "Unable to revoke sharing permission.",
      });
    }
  }
);

router.get("/family-profiles/:id/shared-health-records", requireAuth, (req, res) => {
  try {
    const profiles = readCollection(DATA_FILES.familyProfiles);
    const profile = profiles.find((p) => String(p.id) === String(req.params.id));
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

    const permissions = readCollection(DATA_FILES.familyPermissions);
    const activePerm = permissions.find(
      (perm) =>
        String(perm.profileId) === String(profile.id) &&
        perm.grantorUserId === profile.linkedUserId &&
        perm.status === "active"
    );
    if (!activePerm) {
      return res.status(403).json({
        success: false,
        message: "Sharing consent is not active or has been revoked.",
      });
    }

    const allowed = new Set(activePerm.allowedCategories || []);
    const sharedData = {};

    if (allowed.has("health_records")) {
      sharedData.healthRecords = readCollection(DATA_FILES.healthRecords).filter(
        (hr) => hr.userId === profile.linkedUserId
      );
    }
    if (allowed.has("reports")) {
      sharedData.reports = readCollection(DATA_FILES.reports).filter(
        (r) => r.userId === profile.linkedUserId
      );
    }
    if (allowed.has("appointments")) {
      sharedData.appointments = readCollection(DATA_FILES.appointments)
        .filter((a) => a.memberId === profile.linkedUserId)
        .map((a) => ({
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
