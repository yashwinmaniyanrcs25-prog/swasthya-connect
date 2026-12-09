import React, { useMemo, useState } from "react";
import {
  cancelAppointment,
  createAppointment,
  updateAppointmentStatus,
} from "../services/dashboardApi";

const TIME_SLOTS = [
  "09:00 AM - 10:00 AM",
  "10:00 AM - 11:00 AM",
  "11:00 AM - 12:00 PM",
  "02:00 PM - 03:00 PM",
  "03:00 PM - 04:00 PM",
  "04:00 PM - 05:00 PM",
];

const STATUS_OPTIONS = ["All", "Pending", "Approved", "Rejected", "Completed", "Cancelled"];

function getTodayLocalDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function AppointmentsSection({
  role = "member",
  facilities = [],
  appointments = [],
  loading = false,
  error = "",
  onRefresh,
  onNotify,
}) {
  const isWorker = role === "worker";
  const todayStr = useMemo(() => getTodayLocalDate(), []);

  // Member request form state
  const [facilityId, setFacilityId] = useState("");
  const [preferredDate, setPreferredDate] = useState(todayStr);
  const [preferredTime, setPreferredTime] = useState(TIME_SLOTS[0]);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  // Shared list / filter / action state
  const [statusFilter, setStatusFilter] = useState("All");
  const [dateFilter, setDateFilter] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [actionError, setActionError] = useState("");

  const filteredAppointments = useMemo(() => {
    return appointments.filter((appt) => {
      if (statusFilter !== "All" && appt.status !== statusFilter) return false;
      if (isWorker && dateFilter && appt.preferredDate !== dateFilter) return false;
      return true;
    });
  }, [appointments, statusFilter, dateFilter, isWorker]);

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");

    if (!facilityId) {
      setFormError("Please select a healthcare facility.");
      return;
    }
    if (!preferredDate) {
      setFormError("Please select a preferred appointment date.");
      return;
    }
    if (!reason.trim()) {
      setFormError("Please enter a short reason for your appointment request.");
      return;
    }

    setSubmitting(true);
    try {
      const data = await createAppointment({
        facilityId,
        preferredDate,
        preferredTime,
        reason: reason.trim(),
      });
      setReason("");
      setFacilityId("");
      onNotify?.(
        data.message || "Appointment request submitted (Pending worker review).",
        "success"
      );
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to submit appointment request.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPending = async (id) => {
    if (busyId) return;
    setActionError("");
    setBusyId(id);
    try {
      const data = await cancelAppointment(id);
      setConfirmCancelId(null);
      onNotify?.(data.message || "Appointment request cancelled.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to cancel appointment request.");
    } finally {
      setBusyId(null);
    }
  };

  const handleWorkerStatusChange = async (id, status, reasonText = "") => {
    if (busyId) return;
    setActionError("");
    if (status === "Rejected" && !reasonText.trim()) {
      setActionError("Please enter a rejection reason before rejecting.");
      return;
    }
    setBusyId(id);
    try {
      const data = await updateAppointmentStatus(id, {
        status,
        rejectionReason: reasonText.trim(),
      });
      setRejectingId(null);
      setRejectionReason("");
      onNotify?.(data.message || `Appointment marked as ${status}.`, "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to update appointment status.");
    } finally {
      setBusyId(null);
    }
  };

  const approvedUpcoming = useMemo(() => {
    return appointments.filter(
      (a) => a.status === "Approved" && (!a.preferredDate || a.preferredDate >= todayStr)
    );
  }, [appointments, todayStr]);

  return (
    <div className="community-section-block feature-theme-emerald">
      <div className="community-section-header">
        <div>
          <h3>{isWorker ? "Appointment Management" : "Appointments"}</h3>
          <p className="community-section-subtitle">
            {isWorker
              ? "Review community appointment requests, approve or reject slots, and mark completed visits."
              : "Request an appointment at a listed facility. Requests remain Pending until reviewed by a health worker."}
          </p>
        </div>
        <span className="community-count-pill">
          {filteredAppointments.length} {filteredAppointments.length === 1 ? "request" : "requests"}
        </span>
      </div>

      {!isWorker && approvedUpcoming.length > 0 && (
        <div className="appt-approved-strip">
          <strong className="appt-approved-heading">Upcoming Approved Appointments</strong>
          <div className="appt-approved-grid">
            {approvedUpcoming.map((appt) => (
              <div key={appt.id} className="appt-approved-pill-card">
                <span className="appt-cal-date">{appt.preferredDate}</span>
                <div>
                  <strong>{appt.facilityName}</strong>
                  <small>{appt.preferredTime}</small>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!isWorker && (
        <form className="community-form-card" onSubmit={handleSubmitRequest}>
          {facilities.length === 0 && (
            <div className="reminder-safety-banner">
              <span>
                No managed healthcare facilities are currently available. An authorized Health
                Worker must add a facility before appointments or complaints can be submitted.
              </span>
            </div>
          )}
          <div className="community-form-grid">
            <label className="community-field">
              <span>Healthcare Facility *</span>
              <select
                className="community-input"
                value={facilityId}
                onChange={(e) => setFacilityId(e.target.value)}
                disabled={submitting || facilities.length === 0}
                required
              >
                <option value="">
                  {facilities.length === 0
                    ? "No facilities available yet"
                    : "Select a healthcare facility"}
                </option>
                {facilities.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    {fac.name} ({fac.type || "Facility"} — {fac.location || "Local"})
                  </option>
                ))}
              </select>
            </label>

            <label className="community-field">
              <span>Preferred Date *</span>
              <input
                type="date"
                className="community-input"
                value={preferredDate}
                min={todayStr}
                onChange={(e) => setPreferredDate(e.target.value)}
                disabled={submitting}
                required
              />
            </label>

            <label className="community-field">
              <span>Preferred Time Slot *</span>
              <select
                className="community-input"
                value={preferredTime}
                onChange={(e) => setPreferredTime(e.target.value)}
                disabled={submitting}
              >
                {TIME_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="community-field">
            <span>Reason for Appointment ({reason.length}/300) *</span>
            <textarea
              className="community-input community-textarea"
              rows={2}
              maxLength={300}
              placeholder="Briefly describe your checkup or consultation need..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
              required
            />
          </label>

          {formError && <p className="community-error-text">{formError}</p>}

          <div className="community-form-actions">
            <span className="community-hint-text">
              Note: Submitting sends a Pending request and is not a confirmed hospital booking.
            </span>
            <button
              type="submit"
              className="community-btn-primary"
              disabled={submitting || facilities.length === 0}
            >
              {submitting ? "Submitting Request..." : "Submit Appointment Request"}
            </button>
          </div>
        </form>
      )}

      <div className="community-filter-bar">
        <div className="community-filter-pills" role="tablist" aria-label="Filter appointments by status">
          {STATUS_OPTIONS.map((st) => (
            <button
              key={st}
              type="button"
              className={`community-filter-pill ${statusFilter === st ? "active" : ""}`}
              onClick={() => setStatusFilter(st)}
            >
              {st}
            </button>
          ))}
        </div>

        {isWorker && (
          <div className="community-date-filter">
            <input
              type="date"
              className="community-input community-input-sm"
              aria-label="Filter by preferred date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
            {dateFilter && (
              <button
                type="button"
                className="community-btn-ghost"
                onClick={() => setDateFilter("")}
              >
                Clear Date
              </button>
            )}
          </div>
        )}
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">Loading appointment requests...</div>
      ) : filteredAppointments.length === 0 ? (
        <div className="community-empty-state">
          {appointments.length === 0
            ? isWorker
              ? "No appointment requests have been submitted yet."
              : "You have not submitted any appointment requests yet."
            : "No appointment requests match the selected filters."}
        </div>
      ) : (
        <div className="community-cards-list">
          {filteredAppointments.map((appt) => {
            const statusClass = (appt.status || "Pending").toLowerCase();
            const isBusy = busyId === appt.id;
            return (
              <div key={appt.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{appt.facilityName || "Healthcare Facility"}</h4>
                    <p className="community-item-meta">
                      {appt.facilityLocation ? `${appt.facilityLocation} • ` : ""}
                      <strong>{appt.preferredDate}</strong> at{" "}
                      <strong>{appt.preferredTime}</strong>
                    </p>
                  </div>
                  <span className={`community-status-badge status-${statusClass}`}>
                    {appt.status}
                  </span>
                </div>

                {isWorker && (
                  <p className="community-item-member">
                    Member: <strong>{appt.memberName || "Community Member"}</strong>
                    {appt.memberEmail ? ` (${appt.memberEmail})` : ""}
                  </p>
                )}

                <p className="community-item-reason">Reason: {appt.reason}</p>

                {appt.status === "Rejected" && appt.rejectionReason && (
                  <p className="community-rejection-note">
                    Rejection reason: {appt.rejectionReason}
                  </p>
                )}

                <div className="community-item-footer">
                  <span className="community-item-timestamp">
                    Requested {appt.createdAt ? new Date(appt.createdAt).toLocaleDateString() : ""}
                  </span>

                  <div className="community-item-actions">
                    {!isWorker && appt.status === "Pending" && (
                      confirmCancelId === appt.id ? (
                        <>
                          <button
                            type="button"
                            className="community-btn-danger"
                            disabled={isBusy}
                            onClick={() => handleCancelPending(appt.id)}
                          >
                            {isBusy ? "Cancelling..." : "Confirm Cancel"}
                          </button>
                          <button
                            type="button"
                            className="community-btn-ghost"
                            disabled={isBusy}
                            onClick={() => setConfirmCancelId(null)}
                          >
                            Keep
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="community-btn-secondary"
                          disabled={isBusy}
                          onClick={() => setConfirmCancelId(appt.id)}
                        >
                          Cancel Request
                        </button>
                      )
                    )}

                    {isWorker && appt.status === "Pending" && (
                      <>
                        <button
                          type="button"
                          className="community-btn-primary"
                          disabled={isBusy}
                          onClick={() => handleWorkerStatusChange(appt.id, "Approved")}
                        >
                          {isBusy ? "Updating..." : "Approve"}
                        </button>
                        <button
                          type="button"
                          className="community-btn-danger"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectingId(appt.id);
                            setRejectionReason("");
                            setActionError("");
                          }}
                        >
                          Reject
                        </button>
                      </>
                    )}

                    {isWorker && appt.status === "Approved" && (
                      <button
                        type="button"
                        className="community-btn-primary"
                        disabled={isBusy}
                        onClick={() => handleWorkerStatusChange(appt.id, "Completed")}
                      >
                        {isBusy ? "Updating..." : "Mark Completed"}
                      </button>
                    )}
                  </div>
                </div>

                {isWorker && rejectingId === appt.id && (
                  <div className="community-reject-box">
                    <input
                      type="text"
                      className="community-input"
                      placeholder="Enter reason for rejection..."
                      maxLength={300}
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      disabled={isBusy}
                    />
                    <div className="community-item-actions">
                      <button
                        type="button"
                        className="community-btn-danger"
                        disabled={isBusy || !rejectionReason.trim()}
                        onClick={() =>
                          handleWorkerStatusChange(appt.id, "Rejected", rejectionReason)
                        }
                      >
                        {isBusy ? "Rejecting..." : "Confirm Rejection"}
                      </button>
                      <button
                        type="button"
                        className="community-btn-ghost"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectingId(null);
                          setRejectionReason("");
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
