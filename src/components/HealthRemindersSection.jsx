import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  cancelReminder,
  createReminder,
  updateReminder,
} from "../services/dashboardApi";

const CATEGORY_OPTIONS = [
  { id: "medicine", label: "Medicine" },
  { id: "appointment", label: "Doctor appointment" },
  { id: "checkup", label: "Health checkup" },
  { id: "followup", label: "Follow-up visit" },
  { id: "custom", label: "Custom reminder" },
];

const RECURRENCE_OPTIONS = [
  { id: "none", label: "One-time" },
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
];

const STATUS_TABS = [
  { id: "upcoming", label: "Upcoming" },
  { id: "overdue", label: "Overdue" },
  { id: "completed", label: "Completed" },
  { id: "all", label: "All History" },
];

function getDefaultLocalDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getDefaultLocalTime() {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function toLocalDateInput(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return getDefaultLocalDate();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function toLocalTimeInput(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "09:00";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatLocalDue(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function HealthRemindersSection({
  reminders = [],
  counts = { upcoming: 0, overdue: 0, completed: 0, total: 0 },
  loading = false,
  error = "",
  onRefresh,
  onNotify,
}) {
  const { t } = useLanguage();
  const [type, setType] = useState("medicine");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [dueDate, setDueDate] = useState(() => getDefaultLocalDate());
  const [dueTime, setDueTime] = useState(() => getDefaultLocalTime());
  const [recurrence, setRecurrence] = useState("none");
  const [editingId, setEditingId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const [statusTab, setStatusTab] = useState("upcoming");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [busyId, setBusyId] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [actionError, setActionError] = useState("");

  const [browserPerm, setBrowserPerm] = useState(() =>
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
  const notifiedBrowserRef = useRef(new Set());

  // Optional browser notification only when user explicitly granted permission
  useEffect(() => {
    if (typeof Notification === "undefined" || browserPerm !== "granted") return;
    const nowMs = Date.now();
    for (const rem of reminders) {
      if (rem.status !== "scheduled") continue;
      const dueMs = new Date(rem.dueAt).getTime();
      if (Number.isNaN(dueMs) || dueMs > nowMs) continue;
      const key = `${rem.id}:${rem.dueAt}`;
      if (notifiedBrowserRef.current.has(key)) continue;
      notifiedBrowserRef.current.add(key);
      try {
        new Notification(`SwasthyaConnect Reminder: ${rem.title}`, {
          body: rem.notes || `Scheduled for ${formatLocalDue(rem.dueAt)}`,
        });
      } catch {
        // Ignore browser notification errors; in-app notifications remain active
      }
    }
  }, [reminders, browserPerm]);

  const handleRequestBrowserPermission = async () => {
    if (typeof Notification === "undefined") {
      setBrowserPerm("unsupported");
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setBrowserPerm(result);
    } catch {
      setBrowserPerm("denied");
    }
  };

  const resetForm = () => {
    setType("medicine");
    setTitle("");
    setNotes("");
    setDueDate(getDefaultLocalDate());
    setDueTime(getDefaultLocalTime());
    setRecurrence("none");
    setEditingId(null);
    setFormError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");

    if (!title.trim()) {
      setFormError("Please enter a reminder title.");
      return;
    }
    if (!dueDate || !dueTime) {
      setFormError("Please select both a date and time.");
      return;
    }

    const localDateTime = new Date(`${dueDate}T${dueTime}`);
    if (Number.isNaN(localDateTime.getTime())) {
      setFormError("Please enter a valid date and time.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        type,
        title: title.trim(),
        notes: notes.trim(),
        dueAt: localDateTime.toISOString(),
        recurrence,
      };
      if (editingId) {
        const res = await updateReminder(editingId, payload);
        onNotify?.(res.message || "Reminder updated.", "success");
      } else {
        const res = await createReminder(payload);
        onNotify?.(res.message || "Health reminder created.", "success");
      }
      resetForm();
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to save reminder.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (rem) => {
    setEditingId(rem.id);
    setType(rem.type || "custom");
    setTitle(rem.title || "");
    setNotes(rem.notes || "");
    setDueDate(toLocalDateInput(rem.dueAt));
    setDueTime(toLocalTimeInput(rem.dueAt));
    setRecurrence(rem.recurrence || "none");
    setFormError("");
  };

  const handleStatusUpdate = async (id, status) => {
    if (busyId) return;
    setActionError("");
    setBusyId(id);
    try {
      const res = await updateReminder(id, { status });
      onNotify?.(res.message || `Reminder marked as ${status}.`, "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to update reminder.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelReminder = async (id) => {
    if (busyId) return;
    setActionError("");
    setBusyId(id);
    try {
      const res = await cancelReminder(id);
      setConfirmCancelId(null);
      onNotify?.(res.message || "Reminder cancelled.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to cancel reminder.");
    } finally {
      setBusyId(null);
    }
  };

  const filteredReminders = useMemo(() => {
    const nowMs = Date.now();
    return reminders.filter((rem) => {
      if (categoryFilter !== "all" && rem.type !== categoryFilter) return false;
      const dueMs = new Date(rem.dueAt).getTime();

      if (statusTab === "upcoming") {
        return rem.status === "scheduled" && dueMs >= nowMs;
      }
      if (statusTab === "overdue") {
        return rem.status === "scheduled" && dueMs < nowMs;
      }
      if (statusTab === "completed") {
        return rem.status === "completed" || (rem.completedCount || 0) > 0;
      }
      return true;
    });
  }, [reminders, statusTab, categoryFilter]);

  return (
    <div className="community-section-block feature-theme-amber">
      <div className="community-section-header">
        <div>
          <h3>{t("reminders.title")}</h3>
          <p className="community-section-subtitle">
            {t("reminders.subtitle")}
          </p>
        </div>

        <div className="reminder-header-badges">
          <span className="community-count-pill">{t("hub.badges.upcoming", { count: counts.upcoming ?? 0 })}</span>
          {(counts.overdue ?? 0) > 0 && (
            <span className="reminder-overdue-pill">{t("hub.badges.overdue", { count: counts.overdue })}</span>
          )}
        </div>
      </div>

      <div className="reminder-safety-banner">
        <span>
          Note: Reminder titles, notes, and schedules are entered by you for personal organization
          only and are not medical prescriptions or clinical instructions.
        </span>
        <div className="reminder-browser-perm">
          {browserPerm === "granted" ? (
            <span className="community-confirmed-chip">Browser Alerts Enabled</span>
          ) : browserPerm === "unsupported" ? (
            <span className="community-hint-text">In-app notifications active</span>
          ) : browserPerm === "denied" ? (
            <span className="community-hint-text">
              Browser alerts blocked (in-app notifications remain active)
            </span>
          ) : (
            <button
              type="button"
              className="community-btn-secondary"
              onClick={handleRequestBrowserPermission}
            >
              Enable Browser Alerts
            </button>
          )}
        </div>
      </div>

      <form className="community-form-card" onSubmit={handleSubmit}>
        <div className="community-form-grid">
          <label className="community-field">
            <span>Category *</span>
            <select
              className="community-input"
              value={type}
              onChange={(e) => setType(e.target.value)}
              disabled={submitting}
            >
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>

          <label className="community-field">
            <span>Reminder Title *</span>
            <input
              type="text"
              className="community-input"
              maxLength={140}
              placeholder="e.g. Morning health check or clinic visit"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={submitting}
              required
            />
          </label>

          <label className="community-field">
            <span>Date *</span>
            <input
              type="date"
              className="community-input"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              disabled={submitting}
              required
            />
          </label>

          <label className="community-field">
            <span>Time *</span>
            <input
              type="time"
              className="community-input"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
              disabled={submitting}
              required
            />
          </label>

          <label className="community-field">
            <span>Recurrence</span>
            <select
              className="community-input"
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value)}
              disabled={submitting}
            >
              {RECURRENCE_OPTIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="community-field">
          <span>Optional Notes ({notes.length}/300)</span>
          <textarea
            className="community-input community-textarea"
            rows={2}
            maxLength={300}
            placeholder="Optional personal notes..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            disabled={submitting}
          />
        </label>

        {formError && <p className="community-error-text">{formError}</p>}

        <div className="community-form-actions">
          <span className="community-hint-text">
            Browser alerts appear while the app is open; due reminders always trigger in-app
            notifications.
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
              {submitting
                ? "Saving..."
                : editingId
                  ? "Save Reminder Changes"
                  : "Create Reminder"}
            </button>
          </div>
        </div>
      </form>

      <div className="community-filter-bar">
        <div className="community-filter-pills" role="tablist" aria-label="Filter reminders by status">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`community-filter-pill ${statusTab === tab.id ? "active" : ""}`}
              onClick={() => setStatusTab(tab.id)}
            >
              {tab.label}
              {tab.id === "upcoming" ? ` (${counts.upcoming ?? 0})` : ""}
              {tab.id === "overdue" ? ` (${counts.overdue ?? 0})` : ""}
              {tab.id === "completed" ? ` (${counts.completed ?? 0})` : ""}
            </button>
          ))}
        </div>

        <select
          className="community-input community-input-sm"
          aria-label="Filter reminders by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="all">All Categories</option>
          {CATEGORY_OPTIONS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="timeline-skeleton-list" aria-busy="true">
          <div className="timeline-skeleton-card" />
          <div className="timeline-skeleton-card" />
        </div>
      ) : filteredReminders.length === 0 ? (
        <div className="community-empty-state">
          {reminders.length === 0
            ? "No health reminders scheduled yet."
            : "No reminders match the selected tab or category."}
        </div>
      ) : (
        <div className="community-cards-list">
          {filteredReminders.map((rem) => {
            const isScheduled = rem.status === "scheduled";
            const isOverdue = isScheduled && new Date(rem.dueAt).getTime() < Date.now();
            const isBusy = busyId === rem.id;
            const catLabel =
              CATEGORY_OPTIONS.find((c) => c.id === rem.type)?.label || rem.type;
            const recLabel =
              RECURRENCE_OPTIONS.find((r) => r.id === rem.recurrence)?.label || "One-time";

            return (
              <div
                key={rem.id}
                className={`community-item-card ${isOverdue ? "reminder-card-overdue" : ""}`}
              >
                <div className="community-item-top">
                  <div>
                    <span className="timeline-type-tag type-health_record">
                      {catLabel} • {recLabel}
                    </span>
                    <h4 className="community-item-title">{rem.title}</h4>
                    <p className="community-item-meta">
                      Due: <strong>{formatLocalDue(rem.dueAt)}</strong>
                    </p>
                  </div>
                  <span
                    className={`community-status-badge status-${isOverdue ? "rejected" : rem.status}`}
                  >
                    {isOverdue ? "Overdue" : rem.status}
                  </span>
                </div>

                {rem.notes && <p className="community-item-reason">{rem.notes}</p>}

                {rem.lastCompletedAt && (
                  <p className="community-item-timestamp">
                    Last completed: {formatLocalDue(rem.lastCompletedAt)}
                    {rem.completedCount > 1 ? ` (${rem.completedCount}×)` : ""}
                  </p>
                )}

                <div className="community-item-footer">
                  <span className="community-item-timestamp">
                    {rem.lastNotifiedAt ? "Notified in-app" : "Scheduled"}
                  </span>

                  <div className="community-item-actions">
                    {isScheduled && (
                      <>
                        <button
                          type="button"
                          className="community-btn-primary"
                          disabled={isBusy}
                          onClick={() => handleStatusUpdate(rem.id, "completed")}
                        >
                          {isBusy ? "Updating..." : "Mark Completed"}
                        </button>
                        <button
                          type="button"
                          className="community-btn-secondary"
                          disabled={isBusy}
                          onClick={() => handleStartEdit(rem)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="community-btn-ghost"
                          disabled={isBusy}
                          onClick={() => handleStatusUpdate(rem.id, "dismissed")}
                        >
                          Dismiss
                        </button>
                        {confirmCancelId === rem.id ? (
                          <>
                            <button
                              type="button"
                              className="community-btn-danger"
                              disabled={isBusy}
                              onClick={() => handleCancelReminder(rem.id)}
                            >
                              Confirm Cancel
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
                            className="community-btn-danger"
                            disabled={isBusy}
                            onClick={() => setConfirmCancelId(rem.id)}
                          >
                            Cancel
                          </button>
                        )}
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
  );
}
