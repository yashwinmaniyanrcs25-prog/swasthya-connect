import React, { useCallback, useEffect, useState } from "react";
import TactileButton from "./ui/TactileButton";
import FacilityManagementPanel from "./FacilityManagementPanel.jsx";
import HealthCampManagementPanel from "./HealthCampManagementPanel.jsx";
import AppointmentsSection from "./AppointmentsSection.jsx";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  createAdminCampaign,
  createAdminEducation,
  fetchAdminAuditLogs,
  fetchAdminCampaigns,
  fetchAdminEducation,
  fetchAdminFacilities,
  fetchAdminOverview,
  fetchAdminUsers,
  fetchAppointments,
  fetchCamps,
  fetchReports,
  reviewAdminWorker,
  updateAdminCampaign,
  updateAdminEducation,
  updateAdminUserStatus,
  updateReportStatus,
} from "../services/dashboardApi";

const CAMPAIGN_CATEGORIES = [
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

function BreakdownBars({ title, data = {}, emptyLabel }) {
  const entries = Object.entries(data);
  const max = entries.reduce((acc, [, v]) => Math.max(acc, v), 0) || 1;
  return (
    <div className="community-form-card">
      <h4 className="community-item-title">{title}</h4>
      {entries.length === 0 ? (
        <p className="community-hint-text">{emptyLabel}</p>
      ) : (
        <div className="admin-bars-list">
          {entries.map(([label, count]) => (
            <div key={label} className="admin-bar-row">
              <div className="admin-bar-label">
                <span>{label}</span>
                <strong>{count}</strong>
              </div>
              <div className="admin-bar-track">
                <div
                  className="admin-bar-fill"
                  style={{ width: `${Math.round((count / max) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AdminDashboardSection({ onNotify, onGlobalRefresh }) {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("all");
  const [facilities, setFacilities] = useState([]);
  const [camps, setCamps] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [reports, setReports] = useState([]);
  const [articles, setArticles] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  const [eduForm, setEduForm] = useState({
    category: "General Health",
    sourceOrganization: "Ministry of Health and Family Welfare (MoHFW), India",
    refLabel: "MoHFW India",
    refUrl: "https://www.mohfw.gov.in/",
    titleEn: "",
    descEn: "",
    bodyEn: "",
    titleTa: "",
    bodyTa: "",
    status: "draft",
  });

  const [campForm, setCampForm] = useState({
    title: "",
    description: "",
    category: CAMPAIGN_CATEGORIES[0],
    objectives: "",
    startDate: "",
    endDate: "",
    venue: "",
    address: "",
    organizer: "SwasthyaConnect Community Health",
    capacity: "",
    status: "Published",
  });

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [ov, us, fac, cmp, apt, rep, edu, camp, logs] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminUsers(),
        fetchAdminFacilities(),
        fetchCamps(),
        fetchAppointments(),
        fetchReports(),
        fetchAdminEducation(),
        fetchAdminCampaigns(),
        fetchAdminAuditLogs(),
      ]);
      setOverview(ov);
      setUsers(us.users || []);
      setFacilities(fac.facilities || []);
      setCamps(cmp.camps || []);
      setAppointments(apt.appointments || []);
      setReports(rep.reports || []);
      setArticles(edu.articles || []);
      setCampaigns(camp.campaigns || []);
      setAuditLogs(logs.logs || []);
    } catch (err) {
      setError(err.message || "Unable to load administrator dashboard data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const refreshAll = async () => {
    await loadAdminData();
    await onGlobalRefresh?.();
  };

  const handleToggleUserStatus = async (user) => {
    const nextStatus = user.accountStatus === "deactivated" ? "active" : "deactivated";
    setBusyId(user.id);
    try {
      const res = await updateAdminUserStatus(user.id, nextStatus);
      onNotify?.(res.message);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleWorkerDecision = async (id, approvalStatus, reason = "") => {
    setBusyId(id);
    try {
      const res = await reviewAdminWorker(id, { approvalStatus, rejectionReason: reason });
      setRejectTarget(null);
      setRejectReason("");
      onNotify?.(res.message);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleConcernStatus = async (id, status) => {
    setBusyId(id);
    try {
      const res = await updateReportStatus(id, { status });
      onNotify?.(res.message);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateArticle = async (e) => {
    e.preventDefault();
    setError("");
    setBusyId("new-edu");
    try {
      const res = await createAdminEducation({
        category: eduForm.category,
        sourceOrganization: eduForm.sourceOrganization,
        referenceLinks: [{ label: eduForm.refLabel, url: eduForm.refUrl }],
        status: eduForm.status,
        en: {
          title: eduForm.titleEn,
          shortDescription: eduForm.descEn,
          content: eduForm.bodyEn.split("\n").filter((l) => l.trim()),
          reviewed: eduForm.status === "published",
        },
        ta: eduForm.titleTa.trim()
          ? {
              title: eduForm.titleTa,
              content: eduForm.bodyTa.split("\n").filter((l) => l.trim()),
              reviewed: eduForm.status === "published",
            }
          : null,
      });
      onNotify?.(res.message);
      setEduForm({
        ...eduForm,
        titleEn: "",
        descEn: "",
        bodyEn: "",
        titleTa: "",
        bodyTa: "",
      });
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleArticleStatus = async (id, status) => {
    setBusyId(id);
    try {
      const res = await updateAdminEducation(id, { status });
      onNotify?.(res.message);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateCampaign = async (e) => {
    e.preventDefault();
    setError("");
    setBusyId("new-camp");
    try {
      const res = await createAdminCampaign({
        ...campForm,
        capacity: campForm.capacity ? Number(campForm.capacity) : null,
      });
      onNotify?.(res.message);
      setCampForm({
        ...campForm,
        title: "",
        description: "",
        objectives: "",
        venue: "",
        address: "",
        capacity: "",
      });
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleCampaignStatus = async (id, status) => {
    setBusyId(id);
    try {
      const res = await updateAdminCampaign(id, { status });
      onNotify?.(res.message);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const metrics = overview?.metrics || {};
  const workers = users.filter((u) => u.role === "worker");
  const filteredUsers = users.filter((u) => {
    if (userRoleFilter !== "all" && u.role !== userRoleFilter) return false;
    if (userSearch.trim()) {
      const q = userSearch.trim().toLowerCase();
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    }
    return true;
  });

  const tabLabels = {
    overview: t("admin.tabOverview"),
    users: t("admin.tabUsers"),
    workers: t("admin.tabApprovals"),
    facilities: t("admin.tabFacilities"),
    camps: t("adminExtra.tabCamps"),
    appointments: t("adminExtra.tabAppointments"),
    concerns: t("adminExtra.tabConcerns"),
    education: t("admin.tabEducation"),
    campaigns: t("admin.tabCampaigns"),
    audit: t("admin.tabAudit"),
  };

  return (
    <div className="community-section-block admin-shell-block">
      <div className="community-section-header">
        <div>
          <span className="sc-kicker">{t("adminExtra.portalLabel")}</span>
          <h3 className="sc-display-title admin-main-title">{t("adminExtra.dashboardTitle")}</h3>
          <p className="community-section-subtitle">{t("admin.subtitle")}</p>
        </div>
        <TactileButton variant="secondary" size="sm" onClick={refreshAll}>
          {t("common.refreshData")}
        </TactileButton>
      </div>

      <div className="admin-grouped-tabs" role="tablist" aria-label={t("admin.title")}>
        {[
          { group: t("simpleUi.adminGroupOverview"), tabs: ["overview"] },
          { group: t("simpleUi.adminGroupPeople"), tabs: ["users", "workers"] },
          { group: t("simpleUi.adminGroupServices"), tabs: ["facilities", "camps", "appointments", "concerns"] },
          { group: t("simpleUi.adminGroupContent"), tabs: ["education", "campaigns", "audit"] },
        ].map((grp) => (
          <div key={grp.group} className="admin-tab-group">
            <span className="admin-tab-group-label">{grp.group}</span>
            <div className="admin-tab-group-pills">
              {grp.tabs.map((tabId) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tabId}
                  className={`community-filter-pill ${activeTab === tabId ? "active" : ""}`}
                  onClick={() => setActiveTab(tabId)}
                >
                  {tabLabels[tabId]}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">{t("adminExtra.loading")}</div>
      ) : activeTab === "overview" ? (
        <div className="admin-overview-wrap">
          <div className="simple-quick-grid is-four">
            <button type="button" className="simple-quick-card is-primary" onClick={() => setActiveTab("facilities")}>
              <div className="simple-quick-card-head">
                <strong>{t("simpleUi.adminQaFacilities")}</strong>
                <span className="hub-badge">{metrics.activeFacilities ?? metrics.totalFacilities ?? 0}</span>
              </div>
              <p>{t("facMgmt.subtitle")}</p>
            </button>
            <button type="button" className="simple-quick-card" onClick={() => setActiveTab("camps")}>
              <div className="simple-quick-card-head">
                <strong>{t("simpleUi.adminQaCamps")}</strong>
                <span className="hub-badge">{metrics.totalCamps ?? 0}</span>
              </div>
              <p>{t("campMgmt.subtitle")}</p>
            </button>
            <button type="button" className="simple-quick-card" onClick={() => setActiveTab("appointments")}>
              <div className="simple-quick-card-head">
                <strong>{t("simpleUi.adminQaAppointments")}</strong>
                <span className={`hub-badge ${(metrics.pendingAppointments ?? 0) > 0 ? "tone-warn" : ""}`}>
                  {metrics.pendingAppointments ?? 0}
                </span>
              </div>
              <p>{t("appointments.subtitle")}</p>
            </button>
            <button type="button" className="simple-quick-card" onClick={() => setActiveTab("concerns")}>
              <div className="simple-quick-card-head">
                <strong>{t("simpleUi.adminQaConcerns")}</strong>
                <span className="hub-badge">{metrics.pendingHealthConcerns ?? 0}</span>
              </div>
              <p>{t("adminExtra.mPendingModeration")}: {metrics.pendingModeration ?? 0}</p>
            </button>
          </div>
          <div className="admin-metrics-grid">
            <div className="community-mini-stat"><span>{t("adminExtra.mMembers")}</span><strong>{metrics.totalMembers ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mWorkers")}</span><strong>{metrics.activeWorkers ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mPendingWorkers")}</span><strong>{metrics.pendingWorkers ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mActiveFacilities")}</span><strong>{metrics.activeFacilities ?? metrics.totalFacilities ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mVerifiedFacilities")}</span><strong>{metrics.verifiedFacilities ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mTotalCamps")}</span><strong>{metrics.totalCamps ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mPendingAppts")}</span><strong>{metrics.pendingAppointments ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mTotalConcerns")}</span><strong>{metrics.totalHealthConcerns ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mPendingModeration")}</span><strong>{metrics.pendingModeration ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mUnresolvedComplaints")}</span><strong>{metrics.unresolvedComplaints ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mPublishedArticles")}</span><strong>{metrics.publishedEducationArticles ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mPublishedCampaigns")}</span><strong>{metrics.publishedCampaigns ?? 0}</strong></div>
            <div className="community-mini-stat"><span>{t("adminExtra.mCampaignSignups")}</span><strong>{metrics.totalCampaignRegistrations ?? 0}</strong></div>
          </div>

          <div className="emergency-grid-two">
            <BreakdownBars
              title={t("adminExtra.chartFacilities")}
              data={overview?.breakdowns?.facilityByType}
              emptyLabel={t("adminExtra.noRecords")}
            />
            <BreakdownBars
              title={t("adminExtra.chartAppointments")}
              data={overview?.breakdowns?.appointmentsByStatus}
              emptyLabel={t("adminExtra.noRecords")}
            />
          </div>
        </div>
      ) : activeTab === "users" ? (
        <div className="community-subsection">
          <div className="community-filter-bar">
            <input
              type="text"
              className="community-input"
              placeholder={t("adminExtra.searchUsers")}
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
            />
            <select
              className="community-input community-input-sm"
              value={userRoleFilter}
              onChange={(e) => setUserRoleFilter(e.target.value)}
            >
              <option value="all">{t("adminExtra.allRoles")}</option>
              <option value="member">{t("adminExtra.roleMembers")}</option>
              <option value="worker">{t("adminExtra.roleWorkers")}</option>
              <option value="admin">{t("adminExtra.roleAdmins")}</option>
            </select>
          </div>
          <div className="community-cards-list">
            {filteredUsers.map((u) => (
              <div key={u.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{u.name || u.email}</h4>
                    <p className="community-item-meta">
                      {u.email} • {u.role}
                    </p>
                  </div>
                  <span
                    className={`community-status-badge ${
                      u.accountStatus === "deactivated" ? "status-rejected" : "status-completed"
                    }`}
                  >
                    {u.accountStatus === "deactivated"
                      ? t("adminExtra.deactivated")
                      : t("adminExtra.active")}
                  </span>
                </div>
                {u.role !== "admin" && (
                  <div className="community-item-actions">
                    <button
                      type="button"
                      className={
                        u.accountStatus === "deactivated"
                          ? "community-btn-primary"
                          : "community-btn-danger"
                      }
                      disabled={busyId === u.id}
                      onClick={() => handleToggleUserStatus(u)}
                    >
                      {u.accountStatus === "deactivated" ? t("admin.activate") : t("admin.suspend")}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : activeTab === "workers" ? (
        <div className="community-cards-list">
          {workers.length === 0 ? (
            <div className="community-empty-state">{t("adminExtra.noWorkers")}</div>
          ) : (
            workers.map((w) => (
              <div key={w.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{w.name || w.email}</h4>
                    <p className="community-item-meta">{w.email}</p>
                  </div>
                  <span className={`community-status-badge status-${w.approvalStatus || "approved"}`}>
                    {w.approvalStatus || "approved"}
                  </span>
                </div>
                {w.rejectionReason && (
                  <p className="community-rejection-note">{w.rejectionReason}</p>
                )}
                <div className="community-item-actions">
                  <button
                    type="button"
                    className="community-btn-primary"
                    disabled={busyId === w.id}
                    onClick={() => handleWorkerDecision(w.id, "approved")}
                  >
                    {t("admin.approve")}
                  </button>
                  <button
                    type="button"
                    className="community-btn-danger"
                    disabled={busyId === w.id}
                    onClick={() => {
                      setRejectTarget({ type: "worker", id: w.id });
                      setRejectReason("");
                    }}
                  >
                    {t("admin.reject")}
                  </button>
                </div>
                {rejectTarget?.type === "worker" && rejectTarget.id === w.id && (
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
                      disabled={!rejectReason.trim()}
                      onClick={() => handleWorkerDecision(w.id, "rejected", rejectReason)}
                    >
                      {t("adminExtra.confirmRejection")}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : activeTab === "facilities" ? (
        <FacilityManagementPanel
          role="admin"
          facilities={facilities}
          loading={loading}
          error={error}
          onRefresh={refreshAll}
          onNotify={onNotify}
        />
      ) : activeTab === "camps" ? (
        <HealthCampManagementPanel
          camps={camps}
          facilities={facilities}
          loading={loading}
          error={error}
          onRefresh={refreshAll}
          onNotify={onNotify}
        />
      ) : activeTab === "appointments" ? (
        <AppointmentsSection
          role="admin"
          facilities={facilities}
          appointments={appointments}
          loading={loading}
          error={error}
          onRefresh={refreshAll}
          onNotify={onNotify}
        />
      ) : activeTab === "concerns" ? (
        <div className="community-cards-list">
          {reports.length === 0 ? (
            <div className="community-empty-state">{t("adminExtra.noConcerns")}</div>
          ) : (
            reports.map((r) => (
              <div key={r.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{r.title}</h4>
                    <p className="community-item-meta">
                      {r.location} • {r.category || "concern"} • {r.memberName || ""}
                    </p>
                  </div>
                  <span
                    className={`community-status-badge status-${String(r.status || "Pending").toLowerCase().replace(/\s+/g, "-")}`}
                  >
                    {r.status || "Pending"}
                  </span>
                </div>
                {r.description && <p className="community-item-reason">{r.description}</p>}
                <div className="community-item-actions">
                  {r.status !== "Under Review" && r.status !== "Resolved" && (
                    <button
                      type="button"
                      className="community-btn-secondary"
                      disabled={busyId === r.id}
                      onClick={() => handleConcernStatus(r.id, "Under Review")}
                    >
                      {t("adminExtra.markUnderReview")}
                    </button>
                  )}
                  {r.status !== "Resolved" && (
                    <button
                      type="button"
                      className="community-btn-primary"
                      disabled={busyId === r.id}
                      onClick={() => handleConcernStatus(r.id, "Resolved")}
                    >
                      {t("adminExtra.markResolved")}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : activeTab === "education" ? (
        <div className="community-subsection">
          <form className="community-form-card" onSubmit={handleCreateArticle}>
            <h4 className="community-item-title">{t("adminExtra.createArticle")}</h4>
            <div className="community-form-grid">
              <input
                className="community-input"
                placeholder="Category (e.g. Nutrition)"
                value={eduForm.category}
                onChange={(e) => setEduForm({ ...eduForm, category: e.target.value })}
                required
              />
              <input
                className="community-input"
                placeholder="Source Organization *"
                value={eduForm.sourceOrganization}
                onChange={(e) => setEduForm({ ...eduForm, sourceOrganization: e.target.value })}
                required
              />
              <input
                className="community-input"
                placeholder="Reference Label *"
                value={eduForm.refLabel}
                onChange={(e) => setEduForm({ ...eduForm, refLabel: e.target.value })}
                required
              />
              <input
                className="community-input"
                placeholder="Reference URL (https://...) *"
                value={eduForm.refUrl}
                onChange={(e) => setEduForm({ ...eduForm, refUrl: e.target.value })}
                required
              />
              <input
                className="community-input"
                placeholder="English Title *"
                value={eduForm.titleEn}
                onChange={(e) => setEduForm({ ...eduForm, titleEn: e.target.value })}
                required
              />
              <select
                className="community-input"
                value={eduForm.status}
                onChange={(e) => setEduForm({ ...eduForm, status: e.target.value })}
              >
                <option value="draft">Draft</option>
                <option value="in_review">In Review</option>
                <option value="published">Published</option>
              </select>
            </div>
            <textarea
              className="community-input community-textarea"
              rows={2}
              placeholder="English Article Paragraphs (one per line) *"
              value={eduForm.bodyEn}
              onChange={(e) => setEduForm({ ...eduForm, bodyEn: e.target.value })}
              required
            />
            <div className="community-form-grid">
              <input
                className="community-input"
                placeholder="Tamil Title (optional)"
                value={eduForm.titleTa}
                onChange={(e) => setEduForm({ ...eduForm, titleTa: e.target.value })}
              />
              <input
                className="community-input"
                placeholder="Tamil Body Paragraph (optional)"
                value={eduForm.bodyTa}
                onChange={(e) => setEduForm({ ...eduForm, bodyTa: e.target.value })}
              />
            </div>
            <button type="submit" className="community-btn-primary" disabled={busyId === "new-edu"}>
              {t("adminExtra.saveArticle")}
            </button>
          </form>

          <div className="community-cards-list">
            {articles.map((art) => (
              <div key={art.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{art.translations?.en?.title}</h4>
                    <p className="community-item-meta">
                      {art.category} • {art.lastReviewed}
                    </p>
                  </div>
                  <span className={`community-status-badge status-${art.status || "published"}`}>
                    {art.status || "published"}
                  </span>
                </div>
                <div className="community-item-actions">
                  {art.status !== "published" && (
                    <button
                      type="button"
                      className="community-btn-primary"
                      onClick={() => handleArticleStatus(art.id, "published")}
                    >
                      {t("adminExtra.publish")}
                    </button>
                  )}
                  {art.status === "published" && (
                    <button
                      type="button"
                      className="community-btn-secondary"
                      onClick={() => handleArticleStatus(art.id, "draft")}
                    >
                      {t("adminExtra.unpublish")}
                    </button>
                  )}
                  {art.status !== "archived" && (
                    <button
                      type="button"
                      className="community-btn-ghost"
                      onClick={() => handleArticleStatus(art.id, "archived")}
                    >
                      {t("adminExtra.archive")}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : activeTab === "campaigns" ? (
        <div className="community-subsection">
          <form className="community-form-card" onSubmit={handleCreateCampaign}>
            <h4 className="community-item-title">{t("adminExtra.createCampaign")}</h4>
            <div className="community-form-grid">
              <input
                className="community-input"
                placeholder="Campaign Title *"
                value={campForm.title}
                onChange={(e) => setCampForm({ ...campForm, title: e.target.value })}
                required
              />
              <select
                className="community-input"
                value={campForm.category}
                onChange={(e) => setCampForm({ ...campForm, category: e.target.value })}
              >
                {CAMPAIGN_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                className="community-input"
                type="date"
                value={campForm.startDate}
                onChange={(e) => setCampForm({ ...campForm, startDate: e.target.value })}
                required
              />
              <input
                className="community-input"
                type="date"
                value={campForm.endDate}
                onChange={(e) => setCampForm({ ...campForm, endDate: e.target.value })}
                required
              />
              <input
                className="community-input"
                placeholder="Venue *"
                value={campForm.venue}
                onChange={(e) => setCampForm({ ...campForm, venue: e.target.value })}
                required
              />
              <input
                className="community-input"
                placeholder="Address *"
                value={campForm.address}
                onChange={(e) => setCampForm({ ...campForm, address: e.target.value })}
                required
              />
              <input
                className="community-input"
                placeholder="Organizer *"
                value={campForm.organizer}
                onChange={(e) => setCampForm({ ...campForm, organizer: e.target.value })}
                required
              />
              <input
                className="community-input"
                type="number"
                min="1"
                placeholder="Capacity (optional)"
                value={campForm.capacity}
                onChange={(e) => setCampForm({ ...campForm, capacity: e.target.value })}
              />
            </div>
            <textarea
              className="community-input community-textarea"
              rows={2}
              placeholder="Campaign Description *"
              value={campForm.description}
              onChange={(e) => setCampForm({ ...campForm, description: e.target.value })}
              required
            />
            <button type="submit" className="community-btn-primary" disabled={busyId === "new-camp"}>
              {t("adminExtra.publishCampaign")}
            </button>
          </form>

          <div className="community-cards-list">
            {campaigns.map((c) => (
              <div key={c.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{c.title}</h4>
                    <p className="community-item-meta">
                      {c.category} • {c.startDate} - {c.endDate} • {c.venue}
                    </p>
                  </div>
                  <span className={`community-status-badge status-${(c.status || "").toLowerCase()}`}>
                    {c.status}
                  </span>
                </div>
                <div className="community-item-actions">
                  {c.status !== "Active" && c.status !== "Cancelled" && (
                    <button
                      type="button"
                      className="community-btn-primary"
                      onClick={() => handleCampaignStatus(c.id, "Active")}
                    >
                      {t("adminExtra.setActive")}
                    </button>
                  )}
                  {c.status !== "Completed" && c.status !== "Cancelled" && (
                    <button
                      type="button"
                      className="community-btn-secondary"
                      onClick={() => handleCampaignStatus(c.id, "Completed")}
                    >
                      {t("adminExtra.complete")}
                    </button>
                  )}
                  {c.status !== "Cancelled" && (
                    <button
                      type="button"
                      className="community-btn-danger"
                      onClick={() => handleCampaignStatus(c.id, "Cancelled")}
                    >
                      {t("adminExtra.cancelBtn")}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="community-cards-list">
          {auditLogs.length === 0 ? (
            <div className="community-empty-state">{t("adminExtra.noAudit")}</div>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <span className="timeline-type-tag type-camp_attendance">{log.actionType}</span>
                    <p className="community-item-reason">{log.description}</p>
                  </div>
                  <span className="community-item-timestamp">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
