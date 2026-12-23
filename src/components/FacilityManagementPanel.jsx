import React, { useMemo, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  createFacility,
  deleteFacility,
  updateFacility,
  verifyAdminFacility,
} from "../services/dashboardApi";

const FACILITY_TYPES = [
  "PHC",
  "Hospital",
  "CHC",
  "Community Health Centre",
  "Clinic",
  "Pharmacy",
  "Diagnostic Centre",
  "Health Centre",
];

const EMPTY_FORM = {
  name: "",
  type: "PHC",
  address: "",
  district: "",
  locality: "",
  phone: "",
  email: "",
  latitude: "",
  longitude: "",
  services: "",
  hours: "",
  description: "",
  status: "Available",
};

export default function FacilityManagementPanel({
  role = "worker",
  facilities = [],
  loading = false,
  error = "",
  defaultShowForm = false,
  onRefresh,
  onNotify,
}) {
  const { t } = useLanguage();
  const isAdmin = role === "admin";
  const [showForm, setShowForm] = useState(defaultShowForm);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [expandedId, setExpandedId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [rejectId, setRejectId] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  const filtered = useMemo(() => {
    return facilities.filter((f) => {
      const active = f.isActive !== false && String(f.status || "").toLowerCase() !== "inactive";
      if (statusFilter === "active" && !active) return false;
      if (statusFilter === "inactive" && active) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          (f.name || "").toLowerCase().includes(q) ||
          (f.location || "").toLowerCase().includes(q) ||
          (f.address || "").toLowerCase().includes(q) ||
          (f.district || "").toLowerCase().includes(q) ||
          (f.locality || "").toLowerCase().includes(q) ||
          (f.services || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [facilities, search, statusFilter]);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFormError("");
  };

  const openEdit = (fac) => {
    setEditingId(fac.id);
    setForm({
      name: fac.name || "",
      type: fac.type || "PHC",
      address: fac.address || fac.location || "",
      district: fac.district || "",
      locality: fac.locality || "",
      phone: fac.phone || "",
      email: fac.email || "",
      latitude: fac.latitude !== undefined && fac.latitude !== null ? String(fac.latitude) : "",
      longitude: fac.longitude !== undefined && fac.longitude !== null ? String(fac.longitude) : "",
      services: fac.services || "",
      hours: fac.hours || "",
      description: fac.description || "",
      status: fac.status || (fac.isActive === false ? "Inactive" : "Available"),
    });
    setFormError("");
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");

    const resolvedLocation =
      form.address.trim() ||
      [form.locality.trim(), form.district.trim()].filter(Boolean).join(", ");

    if (!form.name.trim() || !resolvedLocation || !form.type.trim() || !form.phone.trim()) {
      setFormError(t("facMgmt.errRequired"));
      return;
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setFormError(t("facMgmt.errEmail"));
      return;
    }
    const hasLat = form.latitude.trim() !== "";
    const hasLng = form.longitude.trim() !== "";
    if (hasLat !== hasLng) {
      setFormError(t("facMgmt.errCoords"));
      return;
    }
    if (hasLat && hasLng) {
      const pLat = Number(form.latitude);
      const pLng = Number(form.longitude);
      if (
        !Number.isFinite(pLat) ||
        pLat < -90 ||
        pLat > 90 ||
        !Number.isFinite(pLng) ||
        pLng < -180 ||
        pLng > 180
      ) {
        setFormError(t("facMgmt.errCoords"));
        return;
      }
    }

    const payload = {
      name: form.name.trim(),
      type: form.type.trim(),
      location: resolvedLocation,
      address: form.address.trim() || resolvedLocation,
      district: form.district.trim(),
      locality: form.locality.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      ...(hasLat ? { latitude: Number(form.latitude), longitude: Number(form.longitude) } : {}),
      services: form.services.trim(),
      hours: form.hours.trim(),
      description: form.description.trim(),
      status: form.status,
      isActive: form.status !== "Inactive",
    };

    setSubmitting(true);
    try {
      const res = editingId
        ? await updateFacility(editingId, payload)
        : await createFacility(payload);
      onNotify?.(res.message || "Saved.", "success");
      resetForm();
      setShowForm(false);
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to save facility.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (fac) => {
    const currentlyActive =
      fac.isActive !== false && String(fac.status || "").toLowerCase() !== "inactive";
    setActionError("");
    setBusyId(fac.id);
    try {
      const res = await updateFacility(fac.id, {
        isActive: !currentlyActive,
        status: !currentlyActive ? "Available" : "Inactive",
      });
      onNotify?.(res.message || "Updated.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to update facility status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id) => {
    setActionError("");
    setBusyId(id);
    try {
      const res = await deleteFacility(id);
      setConfirmDeleteId(null);
      onNotify?.(res.message || "Deleted.", "success");
      await onRefresh?.();
    } catch (err) {
      setConfirmDeleteId(null);
      setActionError(err.message || "Unable to delete facility.");
    } finally {
      setBusyId(null);
    }
  };

  const handleVerify = async (id, payload) => {
    setActionError("");
    setBusyId(id);
    try {
      const res = await verifyAdminFacility(id, payload);
      setRejectId(null);
      setRejectReason("");
      onNotify?.(res.message || "Verification updated.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to verify facility.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="community-subsection">
      <div className="community-section-header">
        <div>
          <h3>{t("facMgmt.title")}</h3>
          <p className="community-section-subtitle">{t("facMgmt.subtitle")}</p>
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
          {showForm && !editingId ? t("facMgmt.cancel") : t("facMgmt.addBtn")}
        </button>
      </div>

      {showForm && (
        <form className="community-form-card" onSubmit={handleSubmit}>
          <h4 className="community-item-title">
            {editingId ? t("facMgmt.editTitle") : t("facMgmt.addTitle")}
          </h4>
          <fieldset className="form-group-section">
            <legend className="form-group-heading">{t("simpleUi.facSecBasic")}</legend>
            <div className="community-form-grid">
              <label className="community-field">
                <span>{t("facMgmt.name")} *</span>
                <input
                  className="community-input"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  disabled={submitting}
                  required
                />
              </label>
              <label className="community-field">
                <span>{t("facMgmt.type")} *</span>
                <select
                  className="community-input"
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value })}
                  disabled={submitting}
                >
                  {FACILITY_TYPES.map((ft) => (
                    <option key={ft} value={ft}>
                      {ft}
                    </option>
                  ))}
                </select>
              </label>
              <label className="community-field">
                <span>{t("facMgmt.status")}</span>
                <select
                  className="community-input"
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  disabled={submitting}
                >
                  <option value="Available">{t("facMgmt.statusAvailable")}</option>
                  <option value="Limited">{t("facMgmt.statusLimited")}</option>
                  <option value="Inactive">{t("facMgmt.statusInactive")}</option>
                </select>
              </label>
            </div>
          </fieldset>

          <fieldset className="form-group-section">
            <legend className="form-group-heading">{t("simpleUi.facSecLocation")}</legend>
            <div className="community-form-grid">
              <label className="community-field">
                <span>{t("facMgmt.address")} *</span>
                <input
                  className="community-input"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  disabled={submitting}
                  required
                />
              </label>
              <label className="community-field">
                <span>{t("facMgmt.district")}</span>
                <input
                  className="community-input"
                  value={form.district}
                  onChange={(e) => setForm({ ...form, district: e.target.value })}
                  disabled={submitting}
                />
              </label>
              <label className="community-field">
                <span>{t("facMgmt.locality")}</span>
                <input
                  className="community-input"
                  value={form.locality}
                  onChange={(e) => setForm({ ...form, locality: e.target.value })}
                  disabled={submitting}
                />
              </label>
              <label className="community-field">
                <span>{t("facMgmt.phone")} *</span>
                <input
                  className="community-input"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  disabled={submitting}
                  required
                />
              </label>
              <label className="community-field">
                <span>{t("facMgmt.email")}</span>
                <input
                  type="email"
                  className="community-input"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  disabled={submitting}
                />
              </label>
              <label className="community-field">
                <span>{t("facMgmt.latitude")}</span>
                <input
                  type="number"
                  step="any"
                  className="community-input"
                  value={form.latitude}
                  onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                  disabled={submitting}
                />
              </label>
              <label className="community-field">
                <span>{t("facMgmt.longitude")}</span>
                <input
                  type="number"
                  step="any"
                  className="community-input"
                  value={form.longitude}
                  onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                  disabled={submitting}
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="form-group-section">
            <legend className="form-group-heading">{t("simpleUi.facSecServices")}</legend>
            <div className="community-form-grid">
              <label className="community-field">
                <span>{t("facMgmt.services")}</span>
                <input
                  className="community-input"
                  value={form.services}
                  onChange={(e) => setForm({ ...form, services: e.target.value })}
                  disabled={submitting}
                />
              </label>
              <label className="community-field">
                <span>{t("facMgmt.hours")}</span>
                <input
                  className="community-input"
                  value={form.hours}
                  onChange={(e) => setForm({ ...form, hours: e.target.value })}
                  disabled={submitting}
                />
              </label>
            </div>
            <label className="community-field">
              <span>{t("facMgmt.description")}</span>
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
              {t("facMgmt.cancel")}
            </button>
            <button type="submit" className="community-btn-primary" disabled={submitting}>
              {submitting
                ? t("facMgmt.saving")
                : editingId
                  ? t("facMgmt.updateBtn")
                  : t("facMgmt.saveBtn")}
            </button>
          </div>
        </form>
      )}

      <div className="community-filter-bar">
        <input
          type="text"
          className="community-input"
          placeholder={t("facMgmt.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="community-filter-pills">
          {[
            { id: "all", label: t("facMgmt.filterAll") },
            { id: "active", label: t("facMgmt.filterActive") },
            { id: "inactive", label: t("facMgmt.filterInactive") },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`community-filter-pill ${statusFilter === opt.id ? "active" : ""}`}
              onClick={() => setStatusFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">{t("facMgmt.loading")}</div>
      ) : filtered.length === 0 ? (
        <div className="community-empty-state">
          {facilities.length === 0 ? t("facMgmt.empty") : t("facMgmt.noMatches")}
        </div>
      ) : (
        <div className="community-cards-list">
          {filtered.map((f) => {
            const active =
              f.isActive !== false && String(f.status || "").toLowerCase() !== "inactive";
            const isBusy = busyId === f.id;
            const isExpanded = expandedId === f.id;
            const vStatus = f.verificationStatus || "pending";
            return (
              <div key={f.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{f.name}</h4>
                    <p className="community-item-meta">
                      {f.type} • {f.address || f.location} • {f.phone}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <span
                      className={`community-status-badge ${
                        active ? "status-completed" : "status-rejected"
                      }`}
                    >
                      {active ? t("facMgmt.activeBadge") : t("facMgmt.inactiveBadge")}
                    </span>
                    <span className={`community-status-badge status-${vStatus}`}>
                      {vStatus === "verified"
                        ? t("facMgmt.verifiedBadge")
                        : vStatus === "rejected"
                          ? t("facMgmt.rejectedBadge")
                          : t("facMgmt.pendingBadge")}
                    </span>
                  </div>
                </div>

                {isExpanded && (
                  <div className="timeline-details-box">
                    {f.district && (
                      <p>
                        <strong>{t("facMgmt.district")}:</strong> {f.district}
                      </p>
                    )}
                    {f.locality && (
                      <p>
                        <strong>{t("facMgmt.locality")}:</strong> {f.locality}
                      </p>
                    )}
                    {f.email && (
                      <p>
                        <strong>{t("facMgmt.email")}:</strong> {f.email}
                      </p>
                    )}
                    {f.services && (
                      <p>
                        <strong>{t("facMgmt.services")}:</strong> {f.services}
                      </p>
                    )}
                    {f.hours && (
                      <p>
                        <strong>{t("facMgmt.hours")}:</strong> {f.hours}
                      </p>
                    )}
                    {f.latitude !== undefined && f.longitude !== undefined && (
                      <p>
                        <strong>{t("facMgmt.latitude")}/{t("facMgmt.longitude")}:</strong>{" "}
                        {f.latitude}, {f.longitude}
                      </p>
                    )}
                    {f.description && (
                      <p>
                        <strong>{t("facMgmt.description")}:</strong> {f.description}
                      </p>
                    )}
                  </div>
                )}

                <div className="community-item-actions">
                  <button
                    type="button"
                    className="community-btn-ghost"
                    onClick={() => setExpandedId(isExpanded ? null : f.id)}
                  >
                    {isExpanded ? t("facMgmt.hideDetails") : t("facMgmt.viewDetails")}
                  </button>
                  <button
                    type="button"
                    className="community-btn-secondary"
                    disabled={isBusy}
                    onClick={() => openEdit(f)}
                  >
                    {t("facMgmt.edit")}
                  </button>
                  <button
                    type="button"
                    className="community-btn-ghost"
                    disabled={isBusy}
                    onClick={() => handleToggleActive(f)}
                  >
                    {active ? t("facMgmt.deactivate") : t("facMgmt.activate")}
                  </button>
                  {isAdmin && vStatus !== "verified" && (
                    <button
                      type="button"
                      className="community-btn-primary"
                      disabled={isBusy}
                      onClick={() =>
                        handleVerify(f.id, { verificationStatus: "verified", isActive: true })
                      }
                    >
                      {t("facMgmt.verify")}
                    </button>
                  )}
                  {isAdmin && vStatus !== "rejected" && (
                    <button
                      type="button"
                      className="community-btn-danger"
                      disabled={isBusy}
                      onClick={() => {
                        setRejectId(f.id);
                        setRejectReason("");
                      }}
                    >
                      {t("facMgmt.reject")}
                    </button>
                  )}
                  {confirmDeleteId === f.id ? (
                    <>
                      <button
                        type="button"
                        className="community-btn-danger"
                        disabled={isBusy}
                        onClick={() => handleDelete(f.id)}
                      >
                        {t("facMgmt.confirmDelete")}
                      </button>
                      <button
                        type="button"
                        className="community-btn-ghost"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        {t("facMgmt.keep")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="community-btn-ghost"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(f.id)}
                    >
                      {t("facMgmt.delete")}
                    </button>
                  )}
                </div>

                {isAdmin && rejectId === f.id && (
                  <div className="community-reject-box">
                    <input
                      type="text"
                      className="community-input"
                      placeholder={t("facMgmt.rejectPlaceholder")}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                    />
                    <button
                      type="button"
                      className="community-btn-danger"
                      disabled={!rejectReason.trim() || isBusy}
                      onClick={() =>
                        handleVerify(f.id, {
                          verificationStatus: "rejected",
                          rejectionReason: rejectReason,
                        })
                      }
                    >
                      {t("facMgmt.confirmReject")}
                    </button>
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
