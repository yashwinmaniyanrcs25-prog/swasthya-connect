import React, { useMemo, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";

const TYPE_FILTERS = [
  { id: "all", label: "All Events" },
  { id: "health_record", label: "Health Records" },
  { id: "report", label: "Health Reports" },
  { id: "appointment", label: "Completed Appointments" },
  { id: "camp_attendance", label: "Camp Attendance" },
];

function formatLocalTimestamp(iso) {
  if (!iso) return "Date not recorded";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Date not recorded";
  return d.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getLocalDateKey(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function HealthTimelineSection({
  events = [],
  loading = false,
  error = "",
  onViewSource,
}) {
  const { t } = useLanguage();
  const [typeFilter, setTypeFilter] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [search, setSearch] = useState("");
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (typeFilter !== "all" && ev.eventType !== typeFilter) return false;

      if (startDate || endDate) {
        const key = getLocalDateKey(ev.recordedAt);
        if (!key) return false;
        if (startDate && key < startDate) return false;
        if (endDate && key > endDate) return false;
      }

      if (q) {
        const haystack = [
          ev.title,
          ev.facilityName,
          ev.eventLabel,
          ev.category,
          ev.details?.description,
          ev.details?.notes,
          ev.details?.reason,
          ev.details?.location,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [events, typeFilter, startDate, endDate, search]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="community-section-block feature-theme-violet">
      <div className="community-section-header">
        <div>
          <h3>{t("timeline.title")}</h3>
          <p className="community-section-subtitle">
            Your private chronological history of health records, reports, completed appointments,
            and recorded camp attendance.
          </p>
        </div>
        <span className="community-count-pill">
          {filteredEvents.length} {filteredEvents.length === 1 ? "event" : "events"}
        </span>
      </div>

      <div className="timeline-controls-grid">
        <input
          type="text"
          className="community-input"
          placeholder="Search by event title or facility..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="timeline-date-field">
          <span>From</span>
          <input
            type="date"
            className="community-input community-input-sm"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </label>
        <label className="timeline-date-field">
          <span>To</span>
          <input
            type="date"
            className="community-input community-input-sm"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </label>
        {(startDate || endDate || search) && (
          <button
            type="button"
            className="community-btn-ghost"
            onClick={() => {
              setStartDate("");
              setEndDate("");
              setSearch("");
            }}
          >
            Reset Filters
          </button>
        )}
      </div>

      <div className="community-filter-pills" role="tablist" aria-label="Filter timeline by event type">
        {TYPE_FILTERS.map((tf) => (
          <button
            key={tf.id}
            type="button"
            className={`community-filter-pill ${typeFilter === tf.id ? "active" : ""}`}
            onClick={() => setTypeFilter(tf.id)}
          >
            {tf.label}
          </button>
        ))}
      </div>

      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="timeline-skeleton-list" aria-busy="true">
          <div className="timeline-skeleton-card" />
          <div className="timeline-skeleton-card" />
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="community-empty-state">
          {events.length === 0
            ? "No personal healthcare history has been recorded yet."
            : "No timeline events match your selected filters."}
        </div>
      ) : (
        <div className="timeline-track">
          {filteredEvents.map((ev) => {
            const isExpanded = expandedIds.has(ev.id);
            const details = ev.details || {};
            const hasDetails = Object.keys(details).length > 0;

            return (
              <div key={ev.id} className="timeline-event-row">
                <div className={`timeline-dot type-${ev.eventType}`} aria-hidden="true" />
                <div className="community-item-card timeline-event-card">
                  <div className="community-item-top">
                    <div>
                      <span className={`timeline-type-tag type-${ev.eventType}`}>
                        {ev.eventLabel}
                      </span>
                      <h4 className="community-item-title">{ev.title}</h4>
                      <p className="community-item-meta">
                        {formatLocalTimestamp(ev.recordedAt)}
                        {ev.facilityName ? ` • ${ev.facilityName}` : ""}
                      </p>
                    </div>
                    {ev.status && (
                      <span
                        className={`community-status-badge status-${String(ev.status).toLowerCase()}`}
                      >
                        {ev.status}
                      </span>
                    )}
                  </div>

                  {hasDetails && isExpanded && (
                    <div className="timeline-details-box">
                      {details.value !== undefined && details.value !== "" && (
                        <p>
                          <strong>Recorded Value:</strong> {details.value}
                        </p>
                      )}
                      {details.notes && (
                        <p>
                          <strong>Notes:</strong> {details.notes}
                        </p>
                      )}
                      {details.description && (
                        <p>
                          <strong>Description:</strong> {details.description}
                        </p>
                      )}
                      {details.reason && (
                        <p>
                          <strong>Reason:</strong> {details.reason}
                        </p>
                      )}
                      {details.location && (
                        <p>
                          <strong>Location:</strong> {details.location}
                        </p>
                      )}
                      {details.preferredDate && (
                        <p>
                          <strong>Scheduled Slot:</strong> {details.preferredDate}
                          {details.preferredTime ? ` at ${details.preferredTime}` : ""}
                        </p>
                      )}
                      {details.campDate && (
                        <p>
                          <strong>Camp Schedule:</strong> {details.campDate}
                          {details.campTime ? ` at ${details.campTime}` : ""}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="community-item-footer">
                    <span className="community-item-timestamp">
                      Source: {ev.sourceCollection?.replace("_", " ")}
                    </span>
                    <div className="community-item-actions">
                      {hasDetails && (
                        <button
                          type="button"
                          className="community-btn-ghost"
                          onClick={() => toggleExpand(ev.id)}
                        >
                          {isExpanded ? "Hide Details" : "View Details"}
                        </button>
                      )}
                      {onViewSource && (
                        <button
                          type="button"
                          className="community-btn-secondary"
                          onClick={() => onViewSource(ev)}
                        >
                          Open Source
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
