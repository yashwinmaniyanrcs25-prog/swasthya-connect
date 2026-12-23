import React, { useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import { createCamp, deleteCamp, updateCamp } from "../services/dashboardApi";

const EMPTY_CAMP = {
  title: "",
  facilityId: "",
  organizer: "",
  location: "",
  date: "",
  time: "",
  endTime: "",
  services: "",
  contactInfo: "",
  capacity: "",
  description: "",
  status: "upcoming",
};

export default function HealthCampManagementPanel({
  camps = [],
  facilities = [],
  loading = false,
  error = "",
  defaultShowForm = false,
  onRefresh,
  onNotify,
}) {
  const { t } = useLanguage();
  const [showForm, setShowForm] = useState(defaultShowForm);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_CAMP);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const resetForm = () => {
    setForm(EMPTY_CAMP);
    setEditingId(null);
    setFormError("");
  };

  const openEdit = (camp) => {
    setEditingId(camp.id);
    setForm({
      title: camp.title || "",
      facilityId: camp.facilityId || "",
      organizer: camp.organizer || "",
      location: camp.location || "",
      date: camp.date || "",
      time: camp.time || "",
      endTime: camp.endTime || "",
      services: camp.services || "",
      contactInfo: camp.contactInfo || "",
      capacity: camp.capacity ? String(camp.capacity) : "",
      description: camp.description || "",
      status: (camp.status || "upcoming").toLowerCase(),
    });
    setFormError("");
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");
    if (!form.title.trim() || !form.location.trim() || !form.date.trim() || !form.time.trim()) {
      setFormError(t("campMgmt.errRequired"));
      return;
    }

    const payload = {
      title: form.title.trim(),
      facilityId: form.facilityId || null,
      organizer: form.organizer.trim(),
      location: form.location.trim(),
      date: form.date.trim(),
      time: form.time.trim(),
      endTime: form.endTime.trim(),
      services: form.services.trim(),
      contactInfo: form.contactInfo.trim(),
      capacity: form.capacity ? Number(form.capacity) : null,
      description: form.description.trim(),
      status: form.status,
    };

    setSubmitting(true);
    try {
      const res = editingId ? await updateCamp(editingId, payload) : await createCamp(payload);
      onNotify?.(res.message || "Saved.", "success");
      resetForm();
      setShowForm(false);
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to save health camp.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    setActionError("");
    setBusyId(id);
    try {
      const res = await updateCamp(id, { status });
      setConfirmCancelId(null);
      onNotify?.(res.message || "Updated.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to update health camp.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id) => {
    setActionError("");
    setBusyId(id);
    try {
      const res = await deleteCamp(id);
      setConfirmDeleteId(null);
      onNotify?.(res.message || "Deleted.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to delete health camp.");
    } finally {
      setBusyId(null);
    }
  };

  const getCampStatusLabel = (st) => {
    const low = String(st || "upcoming").toLowerCase();
    if (low === "active") return t("campMgmt.statusActive");
    if (low === "completed") return t("campMgmt.statusCompleted");
    if (low === "cancelled") return t("campMgmt.statusCancelled");
    return t("campMgmt.statusUpcoming");
  };

  return (
    <div className="community-subsection">
      <div className="community-section-header">
        <div>
          <h3>{t("campMgmt.title")}</h3>
          <p className="community-section-subtitle">{t("campMgmt.subtitle")}</p>
        </div>
        <button
          type="button"
          className="community-btn-primary"
          onClick={() => {
            if (showForm && !editingId) {
              setShowForm(false);
            } else {
              resetForm();
              setShowForm(true);
            }
          }}
        >
          {showForm && !editingId ? t("campMgmt.cancel") : t("campMgmt.addBtn")}
        </button>
      </div>

      {showForm && (
        <form className="community-form-card" onSubmit={handleSubmit}>
          <h4 className="community-item-title">
            {editingId ? t("campMgmt.editTitle") : t("campMgmt.addTitle")}
          </h4>
          <fieldset className="form-group-section">
            <legend className="form-group-heading">{t("simpleUi.campSecBasic")}</legend>
            <div className="community-form-grid">
              <label className="community-field">
                <span>{t("campMgmt.campTitle")} *</span>
                <input
                  className="community-input"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  disabled={submitting}
                  required
                />
              </label>
              <label className="community-field">
                <span>{t("campMgmt.facility")}</span>
                <select
                  className="community-input"
                  value={form.facilityId}
                  onChange={(e) => setForm({ ...form, facilityId: e.target.value })}
                  disabled={submitting}
                >
                  <option value="">{t("campMgmt.selectFacility")}</option>
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.type})
                    </option>
                  ))}
                </select>
              </label>
              <label className="community-field">
                <span>{t("campMgmt.organizer")}</span>
                <input
                  className="community-input"
                  value={form.organizer}
                  onChange={(e) => setForm({ ...form, organizer: e.target.value })}
                  disabled={submitting}
                />
              </label>
              <label className="community-field">
                <span>{t("campMgmt.status")}</span>
                <select
                  className="community-input"
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  disabled={submitting}
                >
                  <option value="upcoming">{t("campMgmt.statusUpcoming")}</option>
                  <option value="active">{t("campMgmt.statusActive")}</option>
                  <option value="completed">{t("campMgmt.statusCompleted")}</option>
                  <option value="cancelled">{t("campMgmt.statusCancelled")}</option>
                </select>
              </label>
            </div>
          </fieldset>

          <fieldset className="form-group-section">
            <legend className="form-group-heading">{t("simpleUi.campSecSchedule")}</legend>
            <div className="community-form-grid">
              <label className="community-field">
                <span>{t("campMgmt.location")} *</span>
                <input
                  className="community-input"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  disabled={submitting}
                  required
                />
              </label>
              <label className="community-field">
                <span>{t("campMgmt.date")} *</span>
                <input
                  type="date"
                  className="community-input"
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                  disabled={submitting}
                  required
                />
              </label>
              <label className="community-field">
                <span>{t("campMgmt.startTime")} *</span>
                <input
                  className="community-input"
                  placeholder="09:00 AM"
                  value={form.time}
                  onChange={(e) => setForm({ ...form, time: e.target.value })}
                  disabled={submitting}
                  required
                />
              </label>
              <label className="community-field">
                <span>{t("campMgmt.endTime")}</span>
                <input
                  className="community-input"
                  placeholder="02:00 PM"
                  value={form.endTime}
                  onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                  disabled={submitting}
                />
              </label>
              <label className="community-field">
                <span>{t("campMgmt.capacity")}</span>
                <input
                  type="number"
                  min="1"
                  className="community-input"
                  value={form.capacity}
                  onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                  disabled={submitting}
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="form-group-section">
            <legend className="form-group-heading">{t("simpleUi.campSecInfo")}</legend>
            <div className="community-form-grid">
              <label className="community-field">
                <span>{t("campMgmt.services")}</span>
                <input
                  className="community-input"
                  value={form.services}
                  onChange={(e) => setForm({ ...form, services: e.target.value })}
                  disabled={submitting}
                />
              </label>
              <label className="community-field">
                <span>{t("campMgmt.contactInfo")}</span>
                <input
                  className="community-input"
                  value={form.contactInfo}
                  onChange={(e) => setForm({ ...form, contactInfo: e.target.value })}
                  disabled={submitting}
                />
              </label>
            </div>
            <label className="community-field">
              <span>{t("campMgmt.description")}</span>
              <textarea
                className="community-input community-textarea"
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                disabled={submitting}
              />
            </label>
          </fieldset>
          {formError && <p className="community-error-text">{formError}</p>}
          <div className="community-form-actions">
            <button
              type="button"
              className="community-btn-ghost"
              onClick={() => {
                resetForm();
                setShowForm(false);
              }}
            >
              {t("campMgmt.cancel")}
            </button>
            <button type="submit" className="community-btn-primary" disabled={submitting}>
              {submitting
                ? t("campMgmt.saving")
                : editingId
                  ? t("campMgmt.updateBtn")
                  : t("campMgmt.saveBtn")}
            </button>
          </div>
        </form>
      )}

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">{t("campMgmt.loading")}</div>
      ) : camps.length === 0 ? (
        <div className="community-empty-state">{t("campMgmt.empty")}</div>
      ) : (
        <div className="community-cards-list">
          {camps.map((c) => {
            const isBusy = busyId === c.id;
            const lowStatus = String(c.status || "upcoming").toLowerCase();
            return (
              <div key={c.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{c.title}</h4>
                    <p className="community-item-meta">
                      {c.location} • {c.date} • {c.time}
                      {c.endTime ? ` - ${c.endTime}` : ""}
                    </p>
                  </div>
                  <span
                    className={`community-status-badge ${
                      lowStatus === "cancelled"
                        ? "status-rejected"
                        : lowStatus === "completed"
                          ? "status-completed"
                          : "status-registered"
                    }`}
                  >
                    {getCampStatusLabel(lowStatus)}
                  </span>
                </div>
                {c.description && <p className="community-item-reason">{c.description}</p>}
                <p className="community-item-meta">
                  {t("campMgmt.registeredCount", { count: c.registeredCount ?? 0 })}
                  {typeof c.availableSpots === "number"
                    ? ` • ${t("campMgmt.spotsLeft", { count: c.availableSpots })}`
                    : ""}
                  {c.contactInfo ? ` • ${c.contactInfo}` : ""}
                </p>
                <div className="community-item-actions">
                  <button
                    type="button"
                    className="community-btn-secondary"
                    disabled={isBusy}
                    onClick={() => openEdit(c)}
                  >
                    {t("campMgmt.edit")}
                  </button>
                  {lowStatus === "upcoming" && (
                    <button
                      type="button"
                      className="community-btn-primary"
                      disabled={isBusy}
                      onClick={() => handleStatusChange(c.id, "active")}
                    >
                      {t("campMgmt.markActive")}
                    </button>
                  )}
                  {(lowStatus === "upcoming" || lowStatus === "active") && (
                    <button
                      type="button"
                      className="community-btn-ghost"
                      disabled={isBusy}
                      onClick={() => handleStatusChange(c.id, "completed")}
                    >
                      {t("campMgmt.markCompleted")}
                    </button>
                  )}
                  {lowStatus !== "cancelled" && lowStatus !== "completed" && (
                    confirmCancelId === c.id ? (
                      <>
                        <button
                          type="button"
                          className="community-btn-danger"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(c.id, "cancelled")}
                        >
                          {t("campMgmt.confirmCancel")}
                        </button>
                        <button
                          type="button"
                          className="community-btn-ghost"
                          onClick={() => setConfirmCancelId(null)}
                        >
                          {t("campMgmt.keep")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="community-btn-danger"
                        disabled={isBusy}
                        onClick={() => setConfirmCancelId(c.id)}
                      >
                        {t("campMgmt.cancelCamp")}
                      </button>
                    )
                  )}
                  {confirmDeleteId === c.id ? (
                    <>
                      <button
                        type="button"
                        className="community-btn-danger"
                        disabled={isBusy}
                        onClick={() => handleDelete(c.id)}
                      >
                        {t("campMgmt.confirmDelete")}
                      </button>
                      <button
                        type="button"
                        className="community-btn-ghost"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        {t("campMgmt.keep")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="community-btn-ghost"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(c.id)}
                    >
                      {t("campMgmt.delete")}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
