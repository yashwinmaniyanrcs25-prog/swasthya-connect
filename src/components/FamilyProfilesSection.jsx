import React, { useMemo, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  createFamilyProfile,
  deleteFamilyProfile,
  fetchFamilySharingPermissions,
  fetchSharedFamilyHealthRecords,
  respondToFamilyInvitation,
  revokeFamilySharingPermission,
  sendFamilyInvitation,
  updateFamilyProfile,
} from "../services/dashboardApi";
import { formatDobDisplay, getTodayDateString, validateDob } from "../utils/dobUtils";

const RELATIONSHIPS = ["Parent", "Spouse", "Child", "Sibling", "Other"];
const SHARING_CATEGORIES = [
  { id: "health_records", label: "Personal Health Records" },
  { id: "reports", label: "Submitted Health Reports" },
  { id: "appointments", label: "Appointment Summaries" },
];

export default function FamilyProfilesSection({
  profiles = [],
  invitations = { incoming: [], sent: [] },
  loading = false,
  error = "",
  onRefresh,
  onNotify,
}) {
  const { t } = useLanguage();
  const todayStr = useMemo(() => getTodayDateString(), []);

  // Profile create/edit form
  const [displayName, setDisplayName] = useState("");
  const [relationship, setRelationship] = useState("Parent");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [profileType, setProfileType] = useState("unlinked");
  const [guardianConfirmed, setGuardianConfirmed] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  // Invitation & permission interactive state
  const [inviteTargetId, setInviteTargetId] = useState(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [acceptingInvId, setAcceptingInvId] = useState(null);
  const [approvedCats, setApprovedCats] = useState(["health_records"]);
  const [sharedRecordsView, setSharedRecordsView] = useState(null);
  const [permissionsModal, setPermissionsModal] = useState(null); // { profileId, permissions }
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");

  const resetForm = () => {
    setDisplayName("");
    setRelationship("Parent");
    setDateOfBirth("");
    setProfileType("unlinked");
    setGuardianConfirmed(false);
    setEditingId(null);
    setFormError("");
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");

    if (!displayName.trim()) {
      setFormError("Display name is required.");
      return;
    }
    if (!editingId && profileType === "guardian_minor" && !guardianConfirmed) {
      setFormError("Please confirm guardian authority for a minor profile.");
      return;
    }

    const dobCheck = validateDob(dateOfBirth);
    if (!dobCheck.valid) {
      setFormError(dobCheck.error);
      return;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        const res = await updateFamilyProfile(editingId, {
          displayName: displayName.trim(),
          relationship,
          dateOfBirth,
        });
        onNotify?.(res.message || "Family profile updated.", "success");
      } else {
        const res = await createFamilyProfile({
          displayName: displayName.trim(),
          relationship,
          dateOfBirth,
          profileType,
          guardianConfirmed,
        });
        onNotify?.(res.message || "Family profile created.", "success");
      }
      resetForm();
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to save family profile.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendInvitation = async (profileId) => {
    if (busyId || !inviteEmail.trim()) return;
    setActionError("");
    setBusyId(profileId);
    try {
      const res = await sendFamilyInvitation(profileId, inviteEmail.trim());
      setInviteTargetId(null);
      setInviteEmail("");
      onNotify?.(res.message || "Invitation sent.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to send invitation.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRespondInvitation = async (invId, action) => {
    if (busyId) return;
    setActionError("");
    if (action === "accept" && approvedCats.length === 0) {
      setActionError("Select at least one category to share before accepting.");
      return;
    }
    setBusyId(invId);
    try {
      const res = await respondToFamilyInvitation(invId, {
        action,
        approvedCategories: action === "accept" ? approvedCats : [],
      });
      setAcceptingInvId(null);
      onNotify?.(res.message || `Invitation ${action}ed.`, "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to respond to invitation.");
    } finally {
      setBusyId(null);
    }
  };

  const handleViewSharedRecords = async (profileId) => {
    if (busyId) return;
    setActionError("");
    setBusyId(profileId);
    try {
      const res = await fetchSharedFamilyHealthRecords(profileId);
      setSharedRecordsView({
        profileId,
        allowedCategories: res.allowedCategories || [],
        sharedData: res.sharedData || {},
      });
    } catch (err) {
      setActionError(err.message || "Unable to load shared health records.");
      setSharedRecordsView(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenPermissions = async (profileId) => {
    if (busyId) return;
    setActionError("");
    setBusyId(profileId);
    try {
      const res = await fetchFamilySharingPermissions(profileId);
      setPermissionsModal({ profileId, permissions: res.permissions || [] });
    } catch (err) {
      setActionError(err.message || "Unable to load permissions.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokePermission = async (profileId, permissionId) => {
    if (busyId) return;
    setActionError("");
    setBusyId(permissionId);
    try {
      const res = await revokeFamilySharingPermission(profileId, permissionId);
      setPermissionsModal(null);
      setSharedRecordsView(null);
      onNotify?.(res.message || "Sharing consent revoked.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to revoke permission.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProfile = async (profileId) => {
    if (busyId) return;
    setActionError("");
    setBusyId(profileId);
    try {
      const res = await deleteFamilyProfile(profileId);
      setConfirmDeleteId(null);
      onNotify?.(res.message || "Family profile removed.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to remove family profile.");
    } finally {
      setBusyId(null);
    }
  };

  const toggleCategory = (catId) => {
    setApprovedCats((prev) =>
      prev.includes(catId) ? prev.filter((c) => c !== catId) : [...prev, catId]
    );
  };

  const incomingInvitations = invitations?.incoming || [];
  const pendingIncoming = incomingInvitations.filter((i) => i.status === "pending");

  return (
    <div className="community-section-block feature-theme-indigo">
      <div className="community-section-header">
        <div>
          <h3>{t("family.title")}</h3>
          <p className="community-section-subtitle">
            Manage family profiles securely. Adult records are never shared without explicit
            account-owner invitation consent.
          </p>
        </div>
        <div className="reminder-header-badges">
          <span className="community-count-pill">{profiles.length} profiles</span>
          {pendingIncoming.length > 0 && (
            <span className="reminder-overdue-pill">
              {pendingIncoming.length} pending invite{pendingIncoming.length > 1 ? "s" : ""}
            </span>
          )}
        </div>
      </div>

      <form className="community-form-card" onSubmit={handleSaveProfile}>
        <div className="community-form-grid">
          <label className="community-field">
            <span>Display Name *</span>
            <input
              type="text"
              className="community-input"
              maxLength={80}
              placeholder="e.g. Meena Devi"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={submitting}
              required
            />
          </label>

          <label className="community-field">
            <span>Relationship *</span>
            <select
              className="community-input"
              value={relationship}
              onChange={(e) => setRelationship(e.target.value)}
              disabled={submitting}
            >
              {RELATIONSHIPS.map((rel) => (
                <option key={rel} value={rel}>
                  {rel}
                </option>
              ))}
            </select>
          </label>

          <label className="community-field">
            <span>Date of Birth (optional)</span>
            <input
              type="date"
              className="community-input"
              min="1900-01-01"
              max={todayStr}
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              disabled={submitting}
            />
          </label>

          {!editingId && (
            <label className="community-field">
              <span>Profile Type</span>
              <select
                className="community-input"
                value={profileType}
                onChange={(e) => setProfileType(e.target.value)}
                disabled={submitting}
              >
                <option value="unlinked">Unlinked Adult / General Profile</option>
                <option value="guardian_minor">Guardian-Managed Minor Profile</option>
              </select>
            </label>
          )}
        </div>

        {!editingId && profileType === "guardian_minor" && (
          <label className="family-guardian-check">
            <input
              type="checkbox"
              checked={guardianConfirmed}
              onChange={(e) => setGuardianConfirmed(e.target.checked)}
              disabled={submitting}
            />
            <span>
              I confirm I am the parent or legal guardian managing this minor profile. (Self-declared
              guardian label; legal guardianship is not externally verified.)
            </span>
          </label>
        )}

        {formError && <p className="community-error-text">{formError}</p>}

        <div className="community-form-actions">
          <span className="community-hint-text">
            Adding a profile by name does not grant access to any other user&apos;s medical records.
          </span>
          <div className="community-item-actions">
            {editingId && (
              <button
                type="button"
                className="community-btn-ghost"
                disabled={submitting}
                onClick={resetForm}
              >
                Cancel Edit
              </button>
            )}
            <button type="submit" className="community-btn-primary" disabled={submitting}>
              {submitting ? "Saving..." : editingId ? "Save Changes" : "Add Family Profile"}
            </button>
          </div>
        </div>
      </form>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {incomingInvitations.length > 0 && (
        <div className="community-subsection">
          <h4 className="community-subheading">Family Invitations Received</h4>
          <div className="community-cards-list">
            {incomingInvitations.map((inv) => {
              const isBusy = busyId === inv.id;
              return (
                <div key={inv.id} className="community-item-card">
                  <div className="community-item-top">
                    <div>
                      <h4 className="community-item-title">
                        Invitation from {inv.ownerName}
                      </h4>
                      <p className="community-item-meta">
                        Profile: {inv.profileName} ({inv.relationship})
                      </p>
                    </div>
                    <span className={`community-status-badge status-${inv.status}`}>
                      {inv.status}
                    </span>
                  </div>

                  {inv.status === "pending" && acceptingInvId === inv.id && (
                    <div className="timeline-details-box">
                      <strong>Choose categories to share:</strong>
                      {SHARING_CATEGORIES.map((cat) => (
                        <label key={cat.id} className="family-guardian-check">
                          <input
                            type="checkbox"
                            checked={approvedCats.includes(cat.id)}
                            onChange={() => toggleCategory(cat.id)}
                          />
                          <span>{cat.label}</span>
                        </label>
                      ))}
                      <div className="community-item-actions">
                        <button
                          type="button"
                          className="community-btn-primary"
                          disabled={isBusy}
                          onClick={() => handleRespondInvitation(inv.id, "accept")}
                        >
                          Confirm &amp; Share
                        </button>
                        <button
                          type="button"
                          className="community-btn-ghost"
                          disabled={isBusy}
                          onClick={() => setAcceptingInvId(null)}
                        >
                          Back
                        </button>
                      </div>
                    </div>
                  )}

                  {inv.status === "pending" && acceptingInvId !== inv.id && (
                    <div className="community-item-footer">
                      <span className="community-item-timestamp">
                        Expires {new Date(inv.expiresAt).toLocaleDateString()}
                      </span>
                      <div className="community-item-actions">
                        <button
                          type="button"
                          className="community-btn-primary"
                          disabled={isBusy}
                          onClick={() => {
                            setAcceptingInvId(inv.id);
                            setApprovedCats(["health_records"]);
                          }}
                        >
                          Review &amp; Accept
                        </button>
                        <button
                          type="button"
                          className="community-btn-danger"
                          disabled={isBusy}
                          onClick={() => handleRespondInvitation(inv.id, "reject")}
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="community-subsection">
        <h4 className="community-subheading">My Family Profiles</h4>
        {loading ? (
          <div className="community-empty-state">Loading family health profiles...</div>
        ) : profiles.length === 0 ? (
          <div className="community-empty-state">
            No family profiles added yet.
          </div>
        ) : (
          <div className="community-cards-list">
            {profiles.map((prof) => {
              const isBusy = busyId === prof.id;
              const isLinked = prof.profileType === "adult_linked" && prof.sharingStatus === "active";
              const isMinor = prof.profileType === "guardian_minor";

              return (
                <div key={prof.id} className="community-item-card">
                  <div className="community-item-top">
                    <div>
                      <span
                        className={`timeline-type-tag ${
                          isLinked
                            ? "type-appointment"
                            : isMinor
                              ? "type-camp_attendance"
                              : "type-health_record"
                        }`}
                      >
                        {isLinked
                          ? "Consented Linked Adult"
                          : isMinor
                            ? "Guardian-Managed Minor"
                            : "Unlinked Profile"}
                      </span>
                      <h4 className="community-item-title">{prof.displayName}</h4>
                      <p className="community-item-meta">
                        {prof.relationship}
                        {prof.dateOfBirth ? (
                          validateDob(prof.dateOfBirth).valid ? (
                            ` • DOB: ${formatDobDisplay(prof.dateOfBirth)}`
                          ) : (
                            <span className="dob-needs-correction">
                              {" "}
                              • Date of birth needs correction
                            </span>
                          )
                        ) : (
                          ""
                        )}
                      </p>
                    </div>
                    <span
                      className={`community-status-badge ${
                        isLinked ? "status-approved" : "status-cancelled"
                      }`}
                    >
                      {isLinked
                        ? "Sharing Active"
                        : prof.sharingStatus === "pending_invitation"
                          ? "Invite Pending"
                          : "No Shared Data"}
                    </span>
                  </div>

                  {isLinked && (prof.allowedCategories || []).length > 0 && (
                    <p className="community-item-reason">
                      Approved categories:{" "}
                      {prof.allowedCategories.map((c) => c.replace("_", " ")).join(", ")}
                    </p>
                  )}

                  {inviteTargetId === prof.id && (
                    <div className="community-reject-box">
                      <input
                        type="email"
                        className="community-input"
                        placeholder="Enter existing member email to invite..."
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        disabled={isBusy}
                      />
                      <div className="community-item-actions">
                        <button
                          type="button"
                          className="community-btn-primary"
                          disabled={isBusy || !inviteEmail.trim()}
                          onClick={() => handleSendInvitation(prof.id)}
                        >
                          {isBusy ? "Sending..." : "Send Invitation"}
                        </button>
                        <button
                          type="button"
                          className="community-btn-ghost"
                          disabled={isBusy}
                          onClick={() => {
                            setInviteTargetId(null);
                            setInviteEmail("");
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="community-item-footer">
                    <span className="community-item-timestamp">
                      {isMinor ? "Self-declared guardian" : prof.sharingStatus.replace("_", " ")}
                    </span>

                    <div className="community-item-actions">
                      {!isMinor && !isLinked && (
                        <button
                          type="button"
                          className="community-btn-secondary"
                          disabled={isBusy}
                          onClick={() => {
                            setInviteTargetId(prof.id);
                            setInviteEmail("");
                          }}
                        >
                          Invite Adult
                        </button>
                      )}

                      {isLinked && (
                        <>
                          <button
                            type="button"
                            className="community-btn-primary"
                            disabled={isBusy}
                            onClick={() => handleViewSharedRecords(prof.id)}
                          >
                            View Shared Data
                          </button>
                          <button
                            type="button"
                            className="community-btn-secondary"
                            disabled={isBusy}
                            onClick={() => handleOpenPermissions(prof.id)}
                          >
                            Permissions
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        className="community-btn-ghost"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingId(prof.id);
                          setDisplayName(prof.displayName);
                          setRelationship(prof.relationship);
                          setDateOfBirth(
                            prof.dateOfBirth && validateDob(prof.dateOfBirth).valid
                              ? prof.dateOfBirth
                              : ""
                          );
                          setFormError(
                            prof.dateOfBirth && !validateDob(prof.dateOfBirth).valid
                              ? "Stored date of birth is invalid. Please enter the correct date or leave it blank."
                              : ""
                          );
                        }}
                      >
                        Edit
                      </button>

                      {confirmDeleteId === prof.id ? (
                        <>
                          <button
                            type="button"
                            className="community-btn-danger"
                            disabled={isBusy}
                            onClick={() => handleDeleteProfile(prof.id)}
                          >
                            Confirm Remove
                          </button>
                          <button
                            type="button"
                            className="community-btn-ghost"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Keep
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="community-btn-danger"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(prof.id)}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {permissionsModal && (
        <div className="timeline-details-box">
          <div className="community-item-top">
            <strong>Sharing Permissions &amp; Audit History</strong>
            <button
              type="button"
              className="community-btn-ghost"
              onClick={() => setPermissionsModal(null)}
            >
              Close
            </button>
          </div>
          {permissionsModal.permissions.map((perm) => (
            <div key={perm.id} className="fc-history-list">
              <p>
                Status: <strong>{perm.status}</strong> • Categories:{" "}
                {(perm.allowedCategories || []).join(", ") || "None"}
              </p>
              {perm.status === "active" && (
                <button
                  type="button"
                  className="community-btn-danger"
                  onClick={() => handleRevokePermission(permissionsModal.profileId, perm.id)}
                >
                  Revoke Sharing Access
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {sharedRecordsView && (
        <div className="timeline-details-box">
          <div className="community-item-top">
            <strong>
              Consented Shared Health Data (
              {sharedRecordsView.allowedCategories.map((c) => c.replace("_", " ")).join(", ")})
            </strong>
            <button
              type="button"
              className="community-btn-ghost"
              onClick={() => setSharedRecordsView(null)}
            >
              Close
            </button>
          </div>
          {sharedRecordsView.sharedData.healthRecords && (
            <p>
              <strong>Health Records:</strong>{" "}
              {sharedRecordsView.sharedData.healthRecords.length} record(s)
            </p>
          )}
          {sharedRecordsView.sharedData.reports && (
            <p>
              <strong>Reports:</strong> {sharedRecordsView.sharedData.reports.length} report(s)
            </p>
          )}
          {sharedRecordsView.sharedData.appointments && (
            <p>
              <strong>Appointments:</strong>{" "}
              {sharedRecordsView.sharedData.appointments.length} appointment(s)
            </p>
          )}
        </div>
      )}
    </div>
  );
}
