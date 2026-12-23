import React, { useMemo, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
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
  const { t } = useLanguage();
  const isManager = role === "worker" || role === "admin";
  const todayStr = useMemo(() => getTodayLocalDate(), []);

  const activeFacilities = useMemo(
    () =>
      facilities.filter(
        (f) => f.isActive !== false && String(f.status || "").toLowerCase() !== "inactive"
      ),
    [facilities]
  );

  const getStatusLabel = (st) => {
    switch (st) {
      case "All":
        return t("apptExtra.statusAll");
      case "Pending":
        return t("apptExtra.statusPending");
      case "Approved":
        return t("apptExtra.statusApproved");
      case "Rejected":
        return t("apptExtra.statusRejected");
      case "Completed":
        return t("apptExtra.statusCompleted");
      case "Cancelled":
        return t("apptExtra.statusCancelled");
      default:
        return st;
    }
  };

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
      if (isManager && dateFilter && appt.preferredDate !== dateFilter) return false;
      return true;
    });
  }, [appointments, statusFilter, dateFilter, isManager]);

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");

    if (!facilityId) {
      setFormError(t("apptExtra.errSelectFacility"));
      return;
    }
    if (!preferredDate || preferredDate < todayStr) {
      setFormError(t("apptExtra.errSelectDate"));
      return;
    }
    if (!reason.trim()) {
      setFormError(t("apptExtra.errReason"));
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
        data.message || "Appointment request submitted (Pending review).",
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
      setActionError(t("apptExtra.errRejectReason"));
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

  const facilityBanner = (() => {
    if (loading && facilities.length === 0) return t("apptExtra.facilityLoading");
    if (error && facilities.length === 0) return `${t("apptExtra.facilityError")} (${error})`;
    if (facilities.length === 0) return t("apptExtra.facilityEmpty");
    if (activeFacilities.length === 0) return t("apptExtra.facilityInactiveOnly");
    return "";
  })();

  const facilityPlaceholder = (() => {
    if (loading && facilities.length === 0) return t("apptExtra.loadingOption");
    if (error && facilities.length === 0) return t("apptExtra.errorOption");
    if (activeFacilities.length === 0) return t("apptExtra.noActiveOption");
    return t("apptExtra.selectFacility");
  })();

  return (
    <div className="community-section-block feature-theme-emerald">
      <div className="community-section-header">
        <div>
          <h3>{isManager ? t("hub.cards.workerAppointmentsTitle") : t("appointments.title")}</h3>
          <p className="community-section-subtitle">
            {isManager
              ? t("hub.cards.workerAppointmentsDesc")
              : t("appointments.subtitle")}
          </p>
        </div>
        <span className="community-count-pill">
          {filteredAppointments.length === 1
            ? t("apptExtra.requestCountSingle")
            : t("apptExtra.requestsCount", { count: filteredAppointments.length })}
        </span>
      </div>

      {!isManager && approvedUpcoming.length > 0 && (
        <div className="appt-approved-strip">
          <strong className="appt-approved-heading">{t("apptExtra.upcomingApproved")}</strong>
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

      {!isManager && (
        <form className="community-form-card" onSubmit={handleSubmitRequest}>
          {facilityBanner && (
            <div className="reminder-safety-banner">
              <span>{facilityBanner}</span>
            </div>
          )}
          <div className="community-form-grid">
            <label className="community-field">
              <span>{t("apptExtra.facilityLabel")}</span>
              <select
                className="community-input"
                value={facilityId}
                onChange={(e) => setFacilityId(e.target.value)}
                disabled={submitting || loading || activeFacilities.length === 0}
                required
              >
                <option value="">{facilityPlaceholder}</option>
                {activeFacilities.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    {fac.name} ({fac.type || "Facility"} — {fac.location || "Local"})
                  </option>
                ))}
              </select>
            </label>

            <label className="community-field">
              <span>{t("apptExtra.dateLabel")}</span>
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
              <span>{t("apptExtra.timeLabel")}</span>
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
            <span>{t("apptExtra.reasonLabel", { count: reason.length })}</span>
            <textarea
              className="community-input community-textarea"
              rows={2}
              maxLength={300}
              placeholder={t("apptExtra.reasonPlaceholder")}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
              required
            />
          </label>

          {formError && <p className="community-error-text">{formError}</p>}

          <div className="community-form-actions">
            <span className="community-hint-text">{t("apptExtra.pendingNote")}</span>
            <button
              type="submit"
              className="community-btn-primary"
              disabled={submitting || activeFacilities.length === 0}
            >
              {submitting ? t("apptExtra.submittingBtn") : t("apptExtra.submitBtn")}
            </button>
          </div>
        </form>
      )}

      <div className="community-filter-bar">
        <div className="community-filter-pills" role="tablist" aria-label={t("appointments.title")}>
          {STATUS_OPTIONS.map((st) => (
            <button
              key={st}
              type="button"
              role="tab"
              aria-selected={statusFilter === st}
              className={`community-filter-pill ${statusFilter === st ? "active" : ""}`}
              onClick={() => setStatusFilter(st)}
            >
              {getStatusLabel(st)}
            </button>
          ))}
        </div>

        {isManager && (
          <div className="community-date-filter">
            <input
              type="date"
              className="community-input community-input-sm"
              aria-label={t("apptExtra.dateLabel")}
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
            {dateFilter && (
              <button
                type="button"
                className="community-btn-ghost"
                onClick={() => setDateFilter("")}
              >
                {t("apptExtra.clearDate")}
              </button>
            )}
          </div>
        )}
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">{t("apptExtra.loadingList")}</div>
      ) : filteredAppointments.length === 0 ? (
        <div className="community-empty-state">
          {appointments.length === 0
            ? isManager
              ? t("apptExtra.emptyWorker")
              : t("apptExtra.emptyMember")
            : t("apptExtra.emptyFilter")}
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
                      <strong>{appt.preferredDate}</strong> •{" "}
                      <strong>{appt.preferredTime}</strong>
                    </p>
                  </div>
                  <span className={`community-status-badge status-${statusClass}`}>
                    {getStatusLabel(appt.status)}
                  </span>
                </div>

                {isManager && (
                  <p className="community-item-member">
                    {t("apptExtra.memberLabel")} <strong>{appt.memberName || "Community Member"}</strong>
                    {appt.memberEmail ? ` (${appt.memberEmail})` : ""}
                  </p>
                )}

                <p className="community-item-reason">
                  {t("apptExtra.reasonPrefix")} {appt.reason}
                </p>

                {appt.status === "Rejected" && appt.rejectionReason && (
                  <p className="community-rejection-note">
                    {t("apptExtra.rejectionPrefix")} {appt.rejectionReason}
                  </p>
                )}

                <div className="community-item-footer">
                  <span className="community-item-timestamp">
                    {t("apptExtra.requestedOn", {
                      date: appt.createdAt ? new Date(appt.createdAt).toLocaleDateString() : "",
                    })}
                  </span>

                  <div className="community-item-actions">
                    {!isManager && appt.status === "Pending" && (
                      confirmCancelId === appt.id ? (
                        <>
                          <button
                            type="button"
                            className="community-btn-danger"
                            disabled={isBusy}
                            onClick={() => handleCancelPending(appt.id)}
                          >
                            {isBusy ? t("apptExtra.cancelling") : t("apptExtra.confirmCancel")}
                          </button>
                          <button
                            type="button"
                            className="community-btn-ghost"
                            disabled={isBusy}
                            onClick={() => setConfirmCancelId(null)}
                          >
                            {t("apptExtra.keep")}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="community-btn-secondary"
                          disabled={isBusy}
                          onClick={() => setConfirmCancelId(appt.id)}
                        >
                          {t("apptExtra.cancelRequest")}
                        </button>
                      )
                    )}

                    {isManager && appt.status === "Pending" && (
                      <>
                        <button
                          type="button"
                          className="community-btn-primary"
                          disabled={isBusy}
                          onClick={() => handleWorkerStatusChange(appt.id, "Approved")}
                        >
                          {isBusy ? t("apptExtra.updating") : t("apptExtra.approve")}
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
                          {t("apptExtra.reject")}
                        </button>
                      </>
                    )}

                    {isManager && appt.status === "Approved" && (
                      <button
                        type="button"
                        className="community-btn-primary"
                        disabled={isBusy}
                        onClick={() => handleWorkerStatusChange(appt.id, "Completed")}
                      >
                        {isBusy ? t("apptExtra.updating") : t("apptExtra.markCompleted")}
                      </button>
                    )}
                  </div>
                </div>

                {isManager && rejectingId === appt.id && (
                  <div className="community-reject-box">
                    <input
                      type="text"
                      className="community-input"
                      placeholder={t("apptExtra.rejectPlaceholder")}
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
