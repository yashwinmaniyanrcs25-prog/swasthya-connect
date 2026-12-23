import React, { useMemo, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  cancelCampaignRegistration,
  fetchWorkerCampaignRegistrations,
  registerForCampaign,
  updateWorkerCampaignAttendance,
} from "../services/dashboardApi";

const CAMPAIGN_CATEGORIES = [
  "All",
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
];

export default function CommunityAwarenessSection({
  role = "member",
  campaigns = [],
  myRegistrations = [],
  loading = false,
  error = "",
  onRefresh,
  onNotify,
}) {
  const { t } = useLanguage();
  const isWorker = role === "worker";

  const [categoryFilter, setCategoryFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [selectedCampaign, setSelectedCampaign] = useState(null);
  const [workerRegs, setWorkerRegs] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const loc = locationFilter.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (categoryFilter !== "All" && c.category !== categoryFilter) return false;
      if (loc && !(c.venue || "").toLowerCase().includes(loc) && !(c.address || "").toLowerCase().includes(loc)) {
        return false;
      }
      if (dateFilter && !(c.startDate <= dateFilter && c.endDate >= dateFilter)) return false;
      if (q) {
        const hay = `${c.title} ${c.description} ${c.category} ${c.venue}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [campaigns, categoryFilter, search, locationFilter, dateFilter]);

  const handleRegister = async (campaignId) => {
    setActionError("");
    setBusyId(campaignId);
    try {
      const res = await registerForCampaign(campaignId);
      onNotify?.(res.message || "Registered for awareness campaign.");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to register.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (campaignId) => {
    setActionError("");
    setBusyId(campaignId);
    try {
      const res = await cancelCampaignRegistration(campaignId);
      onNotify?.(res.message || "Registration cancelled.");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to cancel registration.");
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenWorkerParticipants = async (campaign) => {
    setActionError("");
    setSelectedCampaign(campaign);
    try {
      const res = await fetchWorkerCampaignRegistrations(campaign.id);
      setWorkerRegs(res.registrations || []);
    } catch (err) {
      setActionError(err.message || "Unable to load participants.");
      setWorkerRegs([]);
    }
  };

  const handleMarkAttendance = async (campaignId, regId, status) => {
    setBusyId(regId);
    try {
      await updateWorkerCampaignAttendance(campaignId, regId, status);
      const res = await fetchWorkerCampaignRegistrations(campaignId);
      setWorkerRegs(res.registrations || []);
      onNotify?.(`Attendance marked as ${status}.`);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="community-section-block feature-theme-sky">
      <div className="community-section-header">
        <div>
          <h3>{t("awareness.title")}</h3>
          <p className="community-section-subtitle">
            {isWorker
              ? "View published public-health awareness campaigns and manage attendance for campaigns assigned to you."
              : "Discover upcoming public-health awareness programmes, view event venues, and register to participate."}
          </p>
        </div>
        <span className="community-count-pill">{filtered.length} campaigns</span>
      </div>

      <div className="timeline-controls-grid">
        <input
          type="text"
          className="community-input"
          placeholder="Search campaigns..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <input
          type="text"
          className="community-input community-input-sm"
          placeholder="Filter by venue/address..."
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
        />
        <input
          type="date"
          className="community-input community-input-sm"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
        />
      </div>

      <div className="community-filter-pills" role="tablist" aria-label="Campaign categories">
        {CAMPAIGN_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`community-filter-pill ${categoryFilter === cat ? "active" : ""}`}
            onClick={() => setCategoryFilter(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">Loading awareness campaigns...</div>
      ) : filtered.length === 0 ? (
        <div className="community-empty-state">
          No published awareness campaigns match your filters right now.
        </div>
      ) : (
        <div className="community-cards-list">
          {filtered.map((camp) => {
            const isRegistered = Boolean(camp.myRegistration);
            const isOpen = camp.status === "Published" || camp.status === "Active";
            const isFull =
              typeof camp.availableSpots === "number" && camp.availableSpots <= 0;
            const hasCoords =
              camp.coordinates &&
              typeof camp.coordinates.lat === "number" &&
              typeof camp.coordinates.lng === "number";

            return (
              <div key={camp.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <span className="timeline-type-tag type-report">{camp.category}</span>
                    <h4 className="community-item-title">{camp.title}</h4>
                    <p className="community-item-meta">
                      {camp.startDate} to {camp.endDate} • <strong>{camp.venue}</strong>
                    </p>
                  </div>
                  <span className={`community-status-badge status-${(camp.status || "").toLowerCase()}`}>
                    {camp.status}
                  </span>
                </div>

                <p className="community-item-reason">{camp.description}</p>
                <p className="community-item-timestamp">
                  Address: {camp.address} • Organizer: {camp.organizer}
                </p>

                <div className="community-item-footer">
                  <span className="community-item-timestamp">
                    {typeof camp.capacity === "number"
                      ? `${camp.availableSpots ?? camp.capacity} of ${camp.capacity} spots left`
                      : `${camp.registeredCount || 0} registered`}
                  </span>

                  <div className="community-item-actions">
                    {hasCoords && (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${camp.coordinates.lat},${camp.coordinates.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="community-btn-ghost"
                      >
                        Directions ↗
                      </a>
                    )}

                    {!isWorker && isOpen && !isRegistered && (
                      <button
                        type="button"
                        className="community-btn-primary"
                        disabled={busyId === camp.id || isFull}
                        onClick={() => handleRegister(camp.id)}
                      >
                        {isFull ? "Full" : busyId === camp.id ? "Registering..." : "Register"}
                      </button>
                    )}

                    {!isWorker && isRegistered && (
                      <button
                        type="button"
                        className="community-btn-danger"
                        disabled={busyId === camp.id}
                        onClick={() => handleCancel(camp.id)}
                      >
                        Cancel Registration
                      </button>
                    )}

                    {isWorker && camp.isAuthorizedOrganizer && (
                      <button
                        type="button"
                        className="community-btn-secondary"
                        onClick={() => handleOpenWorkerParticipants(camp)}
                      >
                        Manage Attendance ({camp.registeredCount ?? 0})
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!isWorker && myRegistrations.length > 0 && (
        <div className="community-subsection">
          <h4 className="community-subheading">My Campaign Registrations</h4>
          <div className="community-cards-list">
            {myRegistrations.map((reg) => (
              <div key={reg.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{reg.campaignTitle}</h4>
                    <p className="community-item-meta">
                      {reg.startDate} • {reg.venue}
                    </p>
                  </div>
                  <span className={`community-status-badge status-${reg.status}`}>
                    {reg.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {isWorker && selectedCampaign && (
        <div className="timeline-details-box">
          <div className="community-item-top">
            <strong>Participants: {selectedCampaign.title}</strong>
            <button
              type="button"
              className="community-btn-ghost"
              onClick={() => setSelectedCampaign(null)}
            >
              Close
            </button>
          </div>
          {workerRegs.length === 0 ? (
            <p className="community-hint-text">No participants registered yet.</p>
          ) : (
            workerRegs.map((reg) => (
              <div key={reg.id} className="community-item-top">
                <span>
                  {reg.memberName} — <strong>{reg.status}</strong>
                </span>
                {reg.status !== "cancelled" && (
                  <button
                    type="button"
                    className="community-btn-primary"
                    disabled={busyId === reg.id}
                    onClick={() =>
                      handleMarkAttendance(
                        selectedCampaign.id,
                        reg.id,
                        reg.status === "attended" ? "registered" : "attended"
                      )
                    }
                  >
                    {reg.status === "attended" ? "Undo Attended" : "Mark Attended"}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
