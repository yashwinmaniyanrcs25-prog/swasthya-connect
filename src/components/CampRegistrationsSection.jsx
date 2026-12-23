import React, { useMemo, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  cancelCampRegistration,
  createCampRegistration,
  updateCampRegistrationStatus,
} from "../services/dashboardApi";

const REG_STATUS_OPTIONS = ["All", "Registered", "Completed", "Cancelled"];

export default function CampRegistrationsSection({
  role = "member",
  camps = [],
  registrations = [],
  loading = false,
  error = "",
  onRefresh,
  onNotify,
}) {
  const { t } = useLanguage();
  const isWorker = role === "worker";

  const [campFilter, setCampFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [submittingCampId, setSubmittingCampId] = useState(null);
  const [busyRegId, setBusyRegId] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [actionError, setActionError] = useState("");

  const upcomingCamps = useMemo(() => {
    return camps.filter((c) => c.status !== "cancelled" && c.status !== "completed");
  }, [camps]);

  const activeCampRegMap = useMemo(() => {
    const map = new Map();
    for (const reg of registrations) {
      if (reg.status === "Registered" || reg.status === "Completed") {
        map.set(String(reg.campId), reg);
      }
    }
    return map;
  }, [registrations]);

  const filteredRegistrations = useMemo(() => {
    return registrations.filter((reg) => {
      if (isWorker && campFilter !== "All" && String(reg.campId) !== String(campFilter)) {
        return false;
      }
      if (statusFilter !== "All" && reg.status !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [registrations, isWorker, campFilter, statusFilter]);

  const workerCounts = useMemo(() => {
    return {
      total: registrations.length,
      registered: registrations.filter((r) => r.status === "Registered").length,
      completed: registrations.filter((r) => r.status === "Completed").length,
      cancelled: registrations.filter((r) => r.status === "Cancelled").length,
    };
  }, [registrations]);

  const handleRegisterCamp = async (campId) => {
    if (submittingCampId) return;
    setActionError("");
    setSubmittingCampId(campId);
    try {
      const data = await createCampRegistration({ campId });
      onNotify?.(data.message || "Successfully registered for health camp.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to register for this health camp.");
    } finally {
      setSubmittingCampId(null);
    }
  };

  const handleCancelRegistration = async (id) => {
    if (busyRegId) return;
    setActionError("");
    setBusyRegId(id);
    try {
      const data = await cancelCampRegistration(id);
      setConfirmCancelId(null);
      onNotify?.(data.message || "Camp registration cancelled.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to cancel camp registration.");
    } finally {
      setBusyRegId(null);
    }
  };

  const handleMarkAttendance = async (id, status) => {
    if (busyRegId) return;
    setActionError("");
    setBusyRegId(id);
    try {
      const data = await updateCampRegistrationStatus(id, status);
      onNotify?.(data.message || `Registration marked as ${status}.`, "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to update camp registration.");
    } finally {
      setBusyRegId(null);
    }
  };

  const getRegStatusLabel = (st) => {
    if (st === "All") return t("campRegExtra.statusAll");
    if (st === "Registered") return t("campRegExtra.registered");
    if (st === "Completed") return t("campRegExtra.completed");
    if (st === "Cancelled") return t("campRegExtra.cancelled");
    return st;
  };

  return (
    <div className="community-section-block feature-theme-sky">
      <div className="community-section-header">
        <div>
          <h3>{isWorker ? t("hub.cards.workerRegistrationsTitle") : t("hub.cards.campsTitle")}</h3>
          <p className="community-section-subtitle">
            {isWorker ? t("campRegExtra.workerSubtitle") : t("campRegExtra.memberSubtitle")}
          </p>
        </div>
        <span className="community-count-pill">
          {isWorker
            ? t("campRegExtra.activeCount", { count: workerCounts.registered })
            : t("campRegExtra.upcomingCount", { count: upcomingCamps.length })}
        </span>
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {!isWorker && (
        <div className="community-subsection">
          <h4 className="community-subheading">{t("campRegExtra.upcomingHeading")}</h4>
          {upcomingCamps.length === 0 ? (
            <div className="community-empty-state">{t("campRegExtra.emptyUpcoming")}</div>
          ) : (
            <div className="community-camps-grid">
              {upcomingCamps.map((camp) => {
                const existingReg = activeCampRegMap.get(String(camp.id));
                const hasCapacity = typeof camp.capacity === "number" && camp.capacity > 0;
                const availableSpots = hasCapacity
                  ? typeof camp.availableSpots === "number"
                    ? camp.availableSpots
                    : Math.max(0, camp.capacity - (camp.registeredCount || 0))
                  : null;
                const isFull = hasCapacity && availableSpots <= 0;
                const isBusy = submittingCampId === camp.id;

                return (
                  <div key={camp.id} className="community-item-card">
                    <div className="community-item-top">
                      <div>
                        <h4 className="community-item-title">{camp.title}</h4>
                        <p className="community-item-meta">
                          {camp.location} • <strong>{camp.date}</strong> •{" "}
                          <strong>{camp.time}</strong>
                        </p>
                      </div>
                      {existingReg && (
                        <span
                          className={`community-status-badge status-${existingReg.status.toLowerCase()}`}
                        >
                          {getRegStatusLabel(existingReg.status)}
                        </span>
                      )}
                    </div>

                    {camp.description && (
                      <p className="community-item-reason">{camp.description}</p>
                    )}

                    <div className="community-item-footer">
                      <span className="community-item-timestamp">
                        {hasCapacity
                          ? isFull
                            ? t("campRegExtra.capacityFull", { count: camp.capacity })
                            : t("campRegExtra.spotsAvailable", {
                                avail: availableSpots,
                                total: camp.capacity,
                              })
                          : typeof camp.registeredCount === "number" && camp.registeredCount > 0
                            ? t("campRegExtra.registeredCount", { count: camp.registeredCount })
                            : t("campRegExtra.openReg")}
                      </span>

                      <div className="community-item-actions">
                        {existingReg ? (
                          <span className="community-confirmed-chip">
                            {existingReg.status === "Completed"
                              ? t("campRegExtra.attended")
                              : t("campRegExtra.spotReserved")}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="community-btn-primary"
                            disabled={isBusy || isFull}
                            onClick={() => handleRegisterCamp(camp.id)}
                          >
                            {isBusy
                              ? t("campRegExtra.registering")
                              : isFull
                                ? t("campRegExtra.campFull")
                                : t("campRegExtra.registerBtn")}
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
      )}

      {isWorker && (
        <div className="community-worker-summary">
          <div className="community-mini-stat">
            <span>{t("campRegExtra.total")}</span>
            <strong>{workerCounts.total}</strong>
          </div>
          <div className="community-mini-stat">
            <span>{t("campRegExtra.registered")}</span>
            <strong>{workerCounts.registered}</strong>
          </div>
          <div className="community-mini-stat">
            <span>{t("campRegExtra.completed")}</span>
            <strong>{workerCounts.completed}</strong>
          </div>
          <div className="community-mini-stat">
            <span>{t("campRegExtra.cancelled")}</span>
            <strong>{workerCounts.cancelled}</strong>
          </div>
        </div>
      )}

      <div className="community-subsection">
        <div className="community-filter-bar">
          <h4 className="community-subheading">
            {isWorker ? t("campRegExtra.memberRegsHeading") : t("campRegExtra.myRegsHeading")}
          </h4>

          <div className="community-filter-controls">
            {isWorker && (
              <select
                className="community-input community-input-sm"
                aria-label={t("campRegExtra.allCamps")}
                value={campFilter}
                onChange={(e) => setCampFilter(e.target.value)}
              >
                <option value="All">{t("campRegExtra.allCamps")}</option>
                {camps.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({c.date})
                  </option>
                ))}
              </select>
            )}

            <div className="community-filter-pills" role="tablist" aria-label={t("campRegExtra.myRegsHeading")}>
              {REG_STATUS_OPTIONS.map((st) => (
                <button
                  key={st}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === st}
                  className={`community-filter-pill ${statusFilter === st ? "active" : ""}`}
                  onClick={() => setStatusFilter(st)}
                >
                  {getRegStatusLabel(st)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="community-empty-state">{t("campRegExtra.loadingRegs")}</div>
        ) : filteredRegistrations.length === 0 ? (
          <div className="community-empty-state">
            {registrations.length === 0
              ? isWorker
                ? t("campRegExtra.emptyWorker")
                : t("campRegExtra.emptyMember")
              : t("campRegExtra.emptyFilter")}
          </div>
        ) : (
          <div className="community-cards-list">
            {filteredRegistrations.map((reg) => {
              const statusClass = (reg.status || "Registered").toLowerCase();
              const isBusy = busyRegId === reg.id;
              return (
                <div key={reg.id} className="community-item-card">
                  <div className="community-item-top">
                    <div>
                      <h4 className="community-item-title">{reg.campTitle || "Health Camp"}</h4>
                      <p className="community-item-meta">
                        {reg.campLocation ? `${reg.campLocation} • ` : ""}
                        <strong>{reg.campDate}</strong>
                        {reg.campTime ? ` • ${reg.campTime}` : ""}
                      </p>
                    </div>
                    <span className={`community-status-badge status-${statusClass}`}>
                      {getRegStatusLabel(reg.status)}
                    </span>
                  </div>

                  {isWorker && (
                    <p className="community-item-member">
                      {t("campRegExtra.memberLabel")} <strong>{reg.memberName || "Community Member"}</strong>
                      {reg.memberEmail ? ` (${reg.memberEmail})` : ""}
                    </p>
                  )}

                  <div className="community-item-footer">
                    <span className="community-item-timestamp">
                      {t("campRegExtra.registeredOn", {
                        date: reg.registeredAt ? new Date(reg.registeredAt).toLocaleDateString() : "",
                      })}
                    </span>

                    <div className="community-item-actions">
                      {!isWorker && reg.status === "Registered" && (
                        confirmCancelId === reg.id ? (
                          <>
                            <button
                              type="button"
                              className="community-btn-danger"
                              disabled={isBusy}
                              onClick={() => handleCancelRegistration(reg.id)}
                            >
                              {isBusy ? t("campRegExtra.cancelling") : t("campRegExtra.confirmCancel")}
                            </button>
                            <button
                              type="button"
                              className="community-btn-ghost"
                              disabled={isBusy}
                              onClick={() => setConfirmCancelId(null)}
                            >
                              {t("campRegExtra.keepSpot")}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="community-btn-secondary"
                            disabled={isBusy}
                            onClick={() => setConfirmCancelId(reg.id)}
                          >
                            {t("campRegExtra.cancelReg")}
                          </button>
                        )
                      )}

                      {isWorker && reg.status === "Registered" && (
                        <button
                          type="button"
                          className="community-btn-primary"
                          disabled={isBusy}
                          onClick={() => handleMarkAttendance(reg.id, "Completed")}
                        >
                          {isBusy ? t("campRegExtra.updating") : t("campRegExtra.markCompleted")}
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
    </div>
  );
}
