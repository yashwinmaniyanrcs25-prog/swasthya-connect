import React, { useMemo, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  addFeedbackComplaintResponse,
  createFeedbackComplaint,
  updateFeedbackComplaintStatus,
  withdrawFeedbackComplaint,
} from "../services/dashboardApi";

const CATEGORIES = [
  { id: "staff_behaviour", label: "Staff behaviour" },
  { id: "cleanliness", label: "Facility cleanliness" },
  { id: "waiting_time", label: "Waiting time" },
  { id: "service_quality", label: "Service quality" },
  { id: "infrastructure", label: "Equipment or infrastructure" },
  { id: "appointment", label: "Appointment-related issue" },
  { id: "other", label: "Other" },
];

const STATUS_OPTIONS = [
  "All",
  "Submitted",
  "Under Review",
  "Awaiting Member Response",
  "Resolved",
  "Rejected",
  "Closed",
  "Withdrawn",
];

function getStatusBadgeClass(status) {
  const s = (status || "").toLowerCase();
  if (s === "resolved" || s === "closed") return "status-completed";
  if (s === "rejected") return "status-rejected";
  if (s === "withdrawn") return "status-cancelled";
  if (s === "awaiting member response") return "status-pending";
  return "status-registered";
}

function getStatusLabel(status, t) {
  switch (status) {
    case "All":
      return t("common.all") || "All";
    case "Submitted":
      return t("feedback.statusSubmitted") || "Submitted";
    case "Under Review":
      return t("feedback.statusUnderReview") || "Under Review";
    case "Awaiting Member Response":
      return t("feedback.statusAwaiting") || "Awaiting Response";
    case "Resolved":
      return t("feedback.statusResolved") || "Resolved";
    case "Rejected":
      return t("feedback.statusRejected") || "Rejected";
    case "Closed":
      return t("feedback.statusClosed") || "Closed";
    case "Withdrawn":
      return t("feedback.statusWithdrawn") || "Withdrawn";
    default:
      return status;
  }
}

export default function FeedbackComplaintsSection({
  role = "member",
  facilities = [],
  items = [],
  loading = false,
  error = "",
  onRefresh,
  onNotify,
}) {
  const { t } = useLanguage();
  const isWorker = role === "worker";

  // Member submission form
  const [facilityId, setFacilityId] = useState("");
  const [type, setType] = useState("feedback");
  const [category, setCategory] = useState("service_quality");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");

  // Filters & interactive panels
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [facilityFilter, setFacilityFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [expandedId, setExpandedId] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [workerNote, setWorkerNote] = useState("");
  const [pendingAction, setPendingAction] = useState(null); // { id, targetStatus }
  const [confirmWithdrawId, setConfirmWithdrawId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (isWorker && facilityFilter !== "All" && String(item.facilityId) !== String(facilityFilter)) {
        return false;
      }
      if (statusFilter !== "All" && item.status !== statusFilter) return false;
      return true;
    });
  }, [items, typeFilter, categoryFilter, facilityFilter, statusFilter, isWorker]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");

    if (!facilityId) {
      setFormError("Please select a healthcare facility.");
      return;
    }
    if (!title.trim()) {
      setFormError("Please enter a title.");
      return;
    }
    if (!description.trim()) {
      setFormError("Please enter a description.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createFeedbackComplaint({
        facilityId,
        type,
        category,
        title: title.trim(),
        description: description.trim(),
      });
      setTitle("");
      setDescription("");
      setFacilityId("");
      const successMsg = res.message || "Submission saved.";
      setFormSuccess(successMsg);
      onNotify?.(successMsg, "success");
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to submit.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResponse = async (id) => {
    if (busyId || !replyText.trim()) return;
    setActionError("");
    setBusyId(id);
    try {
      const res = await addFeedbackComplaintResponse(id, replyText.trim());
      setReplyText("");
      onNotify?.(res.message || "Response added.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to post response.");
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusUpdate = async (id, status, noteText = "") => {
    if (busyId) return;
    setActionError("");
    if (status === "Resolved" && !noteText.trim()) {
      setActionError("Please enter a resolution note before resolving.");
      return;
    }
    if (status === "Rejected" && !noteText.trim()) {
      setActionError("Please enter a rejection reason before rejecting.");
      return;
    }

    setBusyId(id);
    try {
      const payload = { status };
      if (status === "Resolved") payload.resolutionNote = noteText.trim();
      if (status === "Rejected") payload.rejectionReason = noteText.trim();
      const res = await updateFeedbackComplaintStatus(id, payload);
      setPendingAction(null);
      setWorkerNote("");
      onNotify?.(res.message || `Updated to ${status}.`, "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to update status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleWithdraw = async (id) => {
    if (busyId) return;
    setActionError("");
    setBusyId(id);
    try {
      const res = await withdrawFeedbackComplaint(id);
      setConfirmWithdrawId(null);
      onNotify?.(res.message || "Submission withdrawn.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to withdraw submission.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="community-section-block feature-theme-coral">
      <div className="community-section-header">
        <div>
          <h3>{isWorker ? t("hub.cards.workerComplaintsTitle") : t("feedback.title")}</h3>
          <p className="community-section-subtitle">
            {isWorker
              ? "Review facility feedback and formal complaints, respond to members, and record resolution history."
              : "Share general facility feedback or file a formal complaint and track its resolution progress."}
          </p>
        </div>
        <span className="community-count-pill">
          {filteredItems.length} {filteredItems.length === 1 ? "submission" : "submissions"}
        </span>
      </div>

      <div className={!isWorker ? "fc-split-layout" : "fc-full-layout"}>
        {!isWorker && (
          <div className="fc-form-column fc-column-card">
            <div className="fc-column-header">
              <span className="fc-column-icon" aria-hidden="true">✍️</span>
              <div>
                <h4>{t("feedback.formTitle")}</h4>
                <p>{t("feedbackExtra.formSubtitle")}</p>
              </div>
            </div>
            <div className="reminder-safety-banner">
              <span>{t("feedbackExtra.privacyNotice")}</span>
            </div>

          <form className="community-form-card" onSubmit={handleSubmit}>
            {(loading && facilities.length === 0) ? (
              <div className="reminder-safety-banner">
                <span>{t("apptExtra.facilityLoading")}</span>
              </div>
            ) : error && facilities.length === 0 ? (
              <div className="reminder-safety-banner">
                <span>{t("apptExtra.facilityError")} ({error})</span>
              </div>
            ) : facilities.length === 0 ? (
              <div className="reminder-safety-banner">
                <span>{t("apptExtra.facilityEmpty")}</span>
              </div>
            ) : null}
            <div className="community-form-grid">
              <label className="community-field">
                <span>{t("feedbackExtra.submissionTypeLabel")}</span>
                <select
                  className="community-input"
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  disabled={submitting}
                >
                  <option value="feedback">{t("feedbackExtra.typeFeedback")}</option>
                  <option value="complaint">{t("feedbackExtra.typeComplaint")}</option>
                </select>
              </label>

              <label className="community-field">
                <span>{t("apptExtra.facilityLabel")}</span>
                <select
                  className="community-input"
                  value={facilityId}
                  onChange={(e) => setFacilityId(e.target.value)}
                  disabled={submitting || facilities.length === 0}
                  required
                >
                  <option value="">
                    {facilities.length === 0 ? "No facilities available" : "Select a facility"}
                  </option>
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.location})
                    </option>
                  ))}
                </select>
              </label>

              <label className="community-field">
                <span>Category *</span>
                <select
                  className="community-input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  disabled={submitting}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="community-field">
                <span>Title ({title.length}/140) *</span>
                <input
                  type="text"
                  className="community-input"
                  maxLength={140}
                  placeholder="Short summary of your feedback or complaint"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={submitting}
                  required
                />
              </label>
            </div>

            <label className="community-field">
              <span>Description ({description.length}/1000) *</span>
              <textarea
                className="community-input community-textarea"
                rows={3}
                maxLength={1000}
                placeholder={t("feedbackExtra.descPlaceholder")}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={submitting}
                required
              />
            </label>

            {formError && <p className="community-error-text">{formError}</p>}
            {formSuccess && (
              <p className="fc-success-banner" role="status">
                ✓ {formSuccess}
              </p>
            )}

            <div className="community-form-actions">
              <span className="community-hint-text">
                {type === "complaint"
                  ? "Formal complaints enter Submitted status for health worker review."
                  : "General feedback helps facilities improve service quality."}
              </span>
              <button
                type="submit"
                className="community-btn-primary"
                disabled={submitting || facilities.length === 0}
              >
                {submitting
                  ? t("feedbackExtra.submittingBtn")
                  : type === "complaint"
                    ? t("feedbackExtra.submitComplaintBtn")
                    : t("feedbackExtra.submitFeedbackBtn")}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="fc-list-column fc-column-card">
      <div className="fc-column-header">
        <span className="fc-column-icon" aria-hidden="true">📋</span>
        <div>
          <h4>{isWorker ? t("feedback.workerListTitle") : t("feedback.listTitle")}</h4>
          <p>{filteredItems.length} {filteredItems.length === 1 ? "record" : "records"} shown</p>
        </div>
      </div>
      <div className="community-filter-bar">
        <div className="community-filter-controls">
          <select
            className="community-input community-input-sm"
            aria-label="Filter by type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="all">{t("feedbackExtra.allTypes")}</option>
            <option value="feedback">{t("feedbackExtra.feedbackOnly")}</option>
            <option value="complaint">{t("feedbackExtra.complaintsOnly")}</option>
          </select>

          <select
            className="community-input community-input-sm"
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          {isWorker && (
            <select
              className="community-input community-input-sm"
              aria-label="Filter by facility"
              value={facilityFilter}
              onChange={(e) => setFacilityFilter(e.target.value)}
            >
              <option value="All">All Facilities</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="community-filter-pills" role="tablist" aria-label="Filter by status">
          {STATUS_OPTIONS.map((st) => (
            <button
              key={st}
              type="button"
              role="tab"
              aria-selected={statusFilter === st}
              aria-pressed={statusFilter === st}
              data-status={st.toLowerCase().replace(/\s+/g, "-")}
              className={`community-filter-pill ${statusFilter === st ? "active" : ""}`}
              onClick={() => setStatusFilter(st)}
            >
              {getStatusLabel(st, t)}
            </button>
          ))}
        </div>
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">Loading feedback and complaints...</div>
      ) : filteredItems.length === 0 ? (
        <div className="community-empty-state">
          {items.length === 0
            ? isWorker
              ? "No feedback or complaints have been submitted yet."
              : "You have not submitted any feedback or complaints yet."
            : "No submissions match your selected filters."}
        </div>
      ) : (
        <div className="community-cards-list">
          {filteredItems.map((item) => {
            const isExpanded = expandedId === item.id;
            const isBusy = busyId === item.id;
            const canWithdraw =
              !isWorker &&
              ["Submitted", "Under Review", "Awaiting Member Response"].includes(item.status);
            const canReply = !["Closed", "Withdrawn"].includes(item.status);
            const catLabel =
              CATEGORIES.find((c) => c.id === item.category)?.label || item.category;

            return (
              <div key={item.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <span
                      className={`timeline-type-tag ${
                        item.type === "complaint" ? "type-report" : "type-health_record"
                      }`}
                    >
                      {item.type === "complaint" ? "Formal Complaint" : "Feedback"} • {catLabel}
                    </span>
                    <h4 className="community-item-title">{item.title}</h4>
                    <p className="community-item-meta">
                      {item.facilityName}
                      {isWorker && item.memberName ? ` • By ${item.memberName}` : ""}
                    </p>
                  </div>
                  <span
                    className={`community-status-badge ${getStatusBadgeClass(item.status)}`}
                    data-status={item.status.toLowerCase().replace(/\s+/g, "-")}
                  >
                    {getStatusLabel(item.status, t)}
                  </span>
                </div>

                <p className="community-item-reason">{item.description}</p>

                {item.resolutionNote && (
                  <div className="timeline-details-box">
                    <p>
                      <strong>Resolution Note:</strong> {item.resolutionNote}
                    </p>
                  </div>
                )}

                {item.rejectionReason && (
                  <p className="community-rejection-note">
                    Rejection reason: {item.rejectionReason}
                  </p>
                )}

                {isExpanded && (
                  <div className="timeline-details-box">
                    <strong>Responses & Status History</strong>
                    {(item.responses || []).length === 0 ? (
                      <p className="community-hint-text">No responses yet.</p>
                    ) : (
                      <div className="fc-chat-thread">
                        {(item.responses || []).map((resp) => (
                          <div
                            key={resp.id}
                            className={`fc-chat-bubble ${
                              resp.authorRole === "worker" ? "from-worker" : "from-member"
                            }`}
                          >
                            <div className="fc-chat-meta">
                              <strong>{resp.authorName}</strong>
                              <span>{new Date(resp.createdAt).toLocaleString()}</span>
                            </div>
                            <p>{resp.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    {(item.statusHistory || []).length > 0 && (
                      <div className="fc-history-list">
                        {(item.statusHistory || []).map((h, i) => (
                          <div key={i} className="community-hint-text">
                            • {h.status} — {h.note} ({new Date(h.changedAt).toLocaleString()})
                          </div>
                        ))}
                      </div>
                    )}

                    {canReply && (
                      <div className="fc-reply-box">
                        <input
                          type="text"
                          className="community-input"
                          maxLength={800}
                          placeholder={
                            isWorker
                              ? "Write a worker response..."
                              : "Add a follow-up response..."
                          }
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          disabled={isBusy}
                        />
                        <button
                          type="button"
                          className="community-btn-primary"
                          disabled={isBusy || !replyText.trim()}
                          onClick={() => handleSendResponse(item.id)}
                        >
                          {isBusy ? "Sending..." : "Send Response"}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {isWorker && pendingAction?.id === item.id && (
                  <div className="community-reject-box">
                    <input
                      type="text"
                      className="community-input"
                      maxLength={600}
                      placeholder={
                        pendingAction.targetStatus === "Resolved"
                          ? "Enter resolution note (required)..."
                          : "Enter rejection reason (required)..."
                      }
                      value={workerNote}
                      onChange={(e) => setWorkerNote(e.target.value)}
                      disabled={isBusy}
                    />
                    <div className="community-item-actions">
                      <button
                        type="button"
                        className={
                          pendingAction.targetStatus === "Resolved"
                            ? "community-btn-primary"
                            : "community-btn-danger"
                        }
                        disabled={isBusy || !workerNote.trim()}
                        onClick={() =>
                          handleStatusUpdate(item.id, pendingAction.targetStatus, workerNote)
                        }
                      >
                        Confirm {pendingAction.targetStatus}
                      </button>
                      <button
                        type="button"
                        className="community-btn-ghost"
                        disabled={isBusy}
                        onClick={() => {
                          setPendingAction(null);
                          setWorkerNote("");
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="community-item-footer">
                  <span className="community-item-timestamp">
                    Updated {item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() : ""}
                  </span>

                  <div className="community-item-actions">
                    <button
                      type="button"
                      className="community-btn-ghost"
                      onClick={() => {
                        setExpandedId(isExpanded ? null : item.id);
                        setReplyText("");
                      }}
                    >
                      {isExpanded ? "Hide Thread" : `Thread (${(item.responses || []).length})`}
                    </button>

                    {!isWorker && item.status === "Resolved" && (
                      <button
                        type="button"
                        className="community-btn-secondary"
                        disabled={isBusy}
                        onClick={() => handleStatusUpdate(item.id, "Closed")}
                      >
                        Close
                      </button>
                    )}

                    {canWithdraw &&
                      (confirmWithdrawId === item.id ? (
                        <>
                          <button
                            type="button"
                            className="community-btn-danger"
                            disabled={isBusy}
                            onClick={() => handleWithdraw(item.id)}
                          >
                            Confirm Withdraw
                          </button>
                          <button
                            type="button"
                            className="community-btn-ghost"
                            disabled={isBusy}
                            onClick={() => setConfirmWithdrawId(null)}
                          >
                            Keep
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="community-btn-danger"
                          disabled={isBusy}
                          onClick={() => setConfirmWithdrawId(item.id)}
                        >
                          Withdraw
                        </button>
                      ))}

                    {isWorker && item.status === "Submitted" && (
                      <button
                        type="button"
                        className="community-btn-secondary"
                        disabled={isBusy}
                        onClick={() => handleStatusUpdate(item.id, "Under Review")}
                      >
                        Under Review
                      </button>
                    )}

                    {isWorker &&
                      (item.status === "Submitted" || item.status === "Under Review") && (
                        <button
                          type="button"
                          className="community-btn-secondary"
                          disabled={isBusy}
                          onClick={() => handleStatusUpdate(item.id, "Awaiting Member Response")}
                        >
                          Request Info
                        </button>
                      )}

                    {isWorker &&
                      ["Submitted", "Under Review", "Awaiting Member Response"].includes(
                        item.status
                      ) && (
                        <>
                          <button
                            type="button"
                            className="community-btn-primary"
                            disabled={isBusy}
                            onClick={() => {
                              setPendingAction({ id: item.id, targetStatus: "Resolved" });
                              setWorkerNote("");
                            }}
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            className="community-btn-danger"
                            disabled={isBusy}
                            onClick={() => {
                              setPendingAction({ id: item.id, targetStatus: "Rejected" });
                              setWorkerNote("");
                            }}
                          >
                            Reject
                          </button>
                        </>
                      )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>
      </div>
    </div>
  );
}
