import React, { useMemo, useState } from "react";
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

  return (
    <div className="community-section-block feature-theme-sky">
      <div className="community-section-header">
        <div>
          <h3>{isWorker ? "Health Camp Registrations" : "Health Camp Registration"}</h3>
          <p className="community-section-subtitle">
            {isWorker
              ? "Monitor camp sign-ups, track attendance, mark completed visits, and review cancellations."
              : "Browse upcoming community health camps, reserve your spot, and manage your registrations."}
          </p>
        </div>
        <span className="community-count-pill">
          {isWorker
            ? `${workerCounts.registered} active`
            : `${upcomingCamps.length} upcoming ${upcomingCamps.length === 1 ? "camp" : "camps"}`}
        </span>
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {!isWorker && (
        <div className="community-subsection">
          <h4 className="community-subheading">Upcoming Health Camps</h4>
          {upcomingCamps.length === 0 ? (
            <div className="community-empty-state">
              No upcoming health camps are currently scheduled.
            </div>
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
                          {camp.location} • <strong>{camp.date}</strong> at{" "}
                          <strong>{camp.time}</strong>
                        </p>
                      </div>
                      {existingReg && (
                        <span
                          className={`community-status-badge status-${existingReg.status.toLowerCase()}`}
                        >
                          {existingReg.status}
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
                            ? `Capacity full (${camp.capacity} max)`
                            : `${availableSpots} of ${camp.capacity} spots available`
                          : typeof camp.registeredCount === "number" && camp.registeredCount > 0
                            ? `${camp.registeredCount} registered`
                            : "Open registration"}
                      </span>

                      <div className="community-item-actions">
                        {existingReg ? (
                          <span className="community-confirmed-chip">
                            {existingReg.status === "Completed" ? "Attended" : "Spot Reserved"}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="community-btn-primary"
                            disabled={isBusy || isFull}
                            onClick={() => handleRegisterCamp(camp.id)}
                          >
                            {isBusy
                              ? "Registering..."
                              : isFull
                                ? "Camp Full"
                                : "Register for Camp"}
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
            <span>Total</span>
            <strong>{workerCounts.total}</strong>
          </div>
          <div className="community-mini-stat">
            <span>Registered</span>
            <strong>{workerCounts.registered}</strong>
          </div>
          <div className="community-mini-stat">
            <span>Completed</span>
            <strong>{workerCounts.completed}</strong>
          </div>
          <div className="community-mini-stat">
            <span>Cancelled</span>
            <strong>{workerCounts.cancelled}</strong>
          </div>
        </div>
      )}

      <div className="community-subsection">
        <div className="community-filter-bar">
          <h4 className="community-subheading">
            {isWorker ? "Member Registrations" : "My Camp Registrations"}
          </h4>

          <div className="community-filter-controls">
            {isWorker && (
              <select
                className="community-input community-input-sm"
                aria-label="Filter by camp"
                value={campFilter}
                onChange={(e) => setCampFilter(e.target.value)}
              >
                <option value="All">All Camps</option>
                {camps.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({c.date})
                  </option>
                ))}
              </select>
            )}

            <div className="community-filter-pills" role="tablist" aria-label="Filter registrations by status">
              {REG_STATUS_OPTIONS.map((st) => (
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
          </div>
        </div>

        {loading ? (
          <div className="community-empty-state">Loading camp registrations...</div>
        ) : filteredRegistrations.length === 0 ? (
          <div className="community-empty-state">
            {registrations.length === 0
              ? isWorker
                ? "No camp registrations found yet."
                : "You have not registered for any health camps yet."
              : "No camp registrations match the selected filter."}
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
                        {reg.campTime ? ` at ${reg.campTime}` : ""}
                      </p>
                    </div>
                    <span className={`community-status-badge status-${statusClass}`}>
                      {reg.status}
                    </span>
                  </div>

                  {isWorker && (
                    <p className="community-item-member">
                      Member: <strong>{reg.memberName || "Community Member"}</strong>
                      {reg.memberEmail ? ` (${reg.memberEmail})` : ""}
                    </p>
                  )}

                  <div className="community-item-footer">
                    <span className="community-item-timestamp">
                      Registered{" "}
                      {reg.registeredAt ? new Date(reg.registeredAt).toLocaleDateString() : ""}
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
                              {isBusy ? "Cancelling..." : "Confirm Cancel"}
                            </button>
                            <button
                              type="button"
                              className="community-btn-ghost"
                              disabled={isBusy}
                              onClick={() => setConfirmCancelId(null)}
                            >
                              Keep Spot
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="community-btn-secondary"
                            disabled={isBusy}
                            onClick={() => setConfirmCancelId(reg.id)}
                          >
                            Cancel Registration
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
                          {isBusy ? "Updating..." : "Mark Completed"}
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
