import React, { useCallback, useEffect, useState } from "react";
import TactileButton from "./ui/TactileButton";
import {
  createAdminCampaign,
  createAdminEducation,
  fetchAdminAuditLogs,
  fetchAdminCampaigns,
  fetchAdminEducation,
  fetchAdminFacilities,
  fetchAdminOverview,
  fetchAdminUsers,
  reviewAdminWorker,
  updateAdminCampaign,
  updateAdminEducation,
  updateAdminUserStatus,
  verifyAdminFacility,
} from "../services/dashboardApi";

const ADMIN_TABS = [
  { id: "overview", label: "Overview" },
  { id: "users", label: "User Management" },
  { id: "workers", label: "Worker Approvals" },
  { id: "facilities", label: "Facility Verification" },
  { id: "education", label: "Education Content" },
  { id: "campaigns", label: "Community Campaigns" },
  { id: "audit", label: "Audit Logs" },
];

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

function BreakdownBars({ title, data = {} }) {
  const entries = Object.entries(data);
  const max = entries.reduce((acc, [, v]) => Math.max(acc, v), 0) || 1;
  return (
    <div className="community-form-card">
      <h4 className="community-item-title">{title}</h4>
      {entries.length === 0 ? (
        <p className="community-hint-text">No records available yet.</p>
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

export default function AdminDashboardSection({ onNotify }) {
  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("all");
  const [facilities, setFacilities] = useState([]);
  const [articles, setArticles] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  const [rejectTarget, setRejectTarget] = useState(null); // { type: 'worker' | 'facility', id }
  const [rejectReason, setRejectReason] = useState("");

  // New Article Form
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

  // New Campaign Form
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
      const [ov, us, fac, edu, camp, logs] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminUsers(),
        fetchAdminFacilities(),
        fetchAdminEducation(),
        fetchAdminCampaigns(),
        fetchAdminAuditLogs(),
      ]);
      setOverview(ov);
      setUsers(us.users || []);
      setFacilities(fac.facilities || []);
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

  const handleToggleUserStatus = async (user) => {
    const nextStatus = user.accountStatus === "deactivated" ? "active" : "deactivated";
    setBusyId(user.id);
    try {
      const res = await updateAdminUserStatus(user.id, nextStatus);
      onNotify?.(res.message);
      await loadAdminData();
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
      await loadAdminData();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleFacilityDecision = async (id, payload) => {
    setBusyId(id);
    try {
      const res = await verifyAdminFacility(id, payload);
      setRejectTarget(null);
      setRejectReason("");
      onNotify?.(res.message);
      await loadAdminData();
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
      await loadAdminData();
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
      await loadAdminData();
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
      await loadAdminData();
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
      await loadAdminData();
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

  return (
    <div className="community-section-block admin-shell-block">
      <div className="community-section-header">
        <div>
          <span className="sc-kicker">ADMINISTRATOR PORTAL</span>
          <h3 className="sc-display-title admin-main-title">SwasthyaConnect Admin Dashboard</h3>
          <p className="community-section-subtitle">
            Platform governance, worker &amp; facility verification, health education publishing,
            awareness campaigns, and audit logs.
          </p>
        </div>
        <TactileButton variant="secondary" size="sm" onClick={loadAdminData}>
          Refresh Data
        </TactileButton>
      </div>

      <div className="community-filter-pills" role="tablist" aria-label="Admin sections">
        {ADMIN_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`community-filter-pill ${activeTab === t.id ? "active" : ""}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">Loading administrator console...</div>
      ) : activeTab === "overview" ? (
        <div className="admin-overview-wrap">
          <div className="admin-metrics-grid">
            <div className="community-mini-stat"><span>Members</span><strong>{metrics.totalMembers ?? 0}</strong></div>
            <div className="community-mini-stat"><span>Active Workers</span><strong>{metrics.activeWorkers ?? 0}</strong></div>
            <div className="community-mini-stat"><span>Pending Workers</span><strong>{metrics.pendingWorkers ?? 0}</strong></div>
            <div className="community-mini-stat"><span>Managed Facilities</span><strong>{metrics.totalFacilities ?? 0}</strong></div>
            <div className="community-mini-stat"><span>Verified Facilities</span><strong>{metrics.verifiedFacilities ?? 0}</strong></div>
            <div className="community-mini-stat"><span>Pending Appointments</span><strong>{metrics.pendingAppointments ?? 0}</strong></div>
            <div className="community-mini-stat"><span>Unresolved Complaints</span><strong>{metrics.unresolvedComplaints ?? 0}</strong></div>
            <div className="community-mini-stat"><span>Published Articles</span><strong>{metrics.publishedEducationArticles ?? 0}</strong></div>
            <div className="community-mini-stat"><span>Published Campaigns</span><strong>{metrics.publishedCampaigns ?? 0}</strong></div>
            <div className="community-mini-stat"><span>Campaign Sign-ups</span><strong>{metrics.totalCampaignRegistrations ?? 0}</strong></div>
          </div>

          <div className="emergency-grid-two">
            <BreakdownBars
              title="Healthcare Facilities by Type"
              data={overview?.breakdowns?.facilityByType}
            />
            <BreakdownBars
              title="Appointments by Status"
              data={overview?.breakdowns?.appointmentsByStatus}
            />
          </div>
        </div>
      ) : activeTab === "users" ? (
        <div className="community-subsection">
          <div className="community-filter-bar">
            <input
              type="text"
              className="community-input"
              placeholder="Search users by name or email..."
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
            />
            <select
              className="community-input community-input-sm"
              value={userRoleFilter}
              onChange={(e) => setUserRoleFilter(e.target.value)}
            >
              <option value="all">All Roles</option>
              <option value="member">Members</option>
              <option value="worker">Workers</option>
              <option value="admin">Admins</option>
            </select>
          </div>
          <div className="community-cards-list">
            {filteredUsers.map((u) => (
              <div key={u.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{u.name || u.email}</h4>
                    <p className="community-item-meta">
                      {u.email} • Role: <strong>{u.role}</strong>
                    </p>
                  </div>
                  <span
                    className={`community-status-badge ${
                      u.accountStatus === "deactivated" ? "status-rejected" : "status-completed"
                    }`}
                  >
                    {u.accountStatus}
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
                      {u.accountStatus === "deactivated" ? "Activate Account" : "Deactivate"}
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
            <div className="community-empty-state">No Health Worker accounts found.</div>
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
                  <p className="community-rejection-note">Reason: {w.rejectionReason}</p>
                )}
                <div className="community-item-actions">
                  <button
                    type="button"
                    className="community-btn-primary"
                    disabled={busyId === w.id}
                    onClick={() => handleWorkerDecision(w.id, "approved")}
                  >
                    Approve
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
                    Reject
                  </button>
                </div>
                {rejectTarget?.type === "worker" && rejectTarget.id === w.id && (
                  <div className="community-reject-box">
                    <input
                      type="text"
                      className="community-input"
                      placeholder="Mandatory rejection reason..."
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                    />
                    <button
                      type="button"
                      className="community-btn-danger"
                      disabled={!rejectReason.trim()}
                      onClick={() => handleWorkerDecision(w.id, "rejected", rejectReason)}
                    >
                      Confirm Rejection
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : activeTab === "facilities" ? (
        <div className="community-cards-list">
          {facilities.length === 0 ? (
            <div className="community-empty-state">No managed facilities created yet.</div>
          ) : (
            facilities.map((f) => (
              <div key={f.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{f.name}</h4>
                    <p className="community-item-meta">
                      {f.type} • {f.location} • {f.phone}
                    </p>
                  </div>
                  <span
                    className={`community-status-badge status-${f.verificationStatus || "pending"}`}
                  >
                    {f.verificationStatus || "pending"}
                  </span>
                </div>
                <div className="community-item-actions">
                  <button
                    type="button"
                    className="community-btn-primary"
                    disabled={busyId === f.id}
                    onClick={() =>
                      handleFacilityDecision(f.id, { verificationStatus: "verified", isActive: true })
                    }
                  >
                    Verify
                  </button>
                  <button
                    type="button"
                    className="community-btn-danger"
                    disabled={busyId === f.id}
                    onClick={() => {
                      setRejectTarget({ type: "facility", id: f.id });
                      setRejectReason("");
                    }}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    className="community-btn-ghost"
                    disabled={busyId === f.id}
                    onClick={() =>
                      handleFacilityDecision(f.id, { isActive: f.isActive === false })
                    }
                  >
                    {f.isActive === false ? "Reactivate" : "Deactivate"}
                  </button>
                </div>
                {rejectTarget?.type === "facility" && rejectTarget.id === f.id && (
                  <div className="community-reject-box">
                    <input
                      type="text"
                      className="community-input"
                      placeholder="Mandatory facility rejection reason..."
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                    />
                    <button
                      type="button"
                      className="community-btn-danger"
                      disabled={!rejectReason.trim()}
                      onClick={() =>
                        handleFacilityDecision(f.id, {
                          verificationStatus: "rejected",
                          rejectionReason: rejectReason,
                        })
                      }
                    >
                      Confirm Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : activeTab === "education" ? (
        <div className="community-subsection">
          <form className="community-form-card" onSubmit={handleCreateArticle}>
            <h4 className="community-item-title">Create Educational Article</h4>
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
              Save Article
            </button>
          </form>

          <div className="community-cards-list">
            {articles.map((art) => (
              <div key={art.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{art.translations?.en?.title}</h4>
                    <p className="community-item-meta">
                      {art.category} • Reviewed {art.lastReviewed}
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
                      Publish
                    </button>
                  )}
                  {art.status === "published" && (
                    <button
                      type="button"
                      className="community-btn-secondary"
                      onClick={() => handleArticleStatus(art.id, "draft")}
                    >
                      Unpublish
                    </button>
                  )}
                  {art.status !== "archived" && (
                    <button
                      type="button"
                      className="community-btn-ghost"
                      onClick={() => handleArticleStatus(art.id, "archived")}
                    >
                      Archive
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
            <h4 className="community-item-title">Create Community Awareness Campaign</h4>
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
              Create &amp; Publish Campaign
            </button>
          </form>

          <div className="community-cards-list">
            {campaigns.map((c) => (
              <div key={c.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <h4 className="community-item-title">{c.title}</h4>
                    <p className="community-item-meta">
                      {c.category} • {c.startDate} to {c.endDate} • {c.venue}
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
                      Set Active
                    </button>
                  )}
                  {c.status !== "Completed" && c.status !== "Cancelled" && (
                    <button
                      type="button"
                      className="community-btn-secondary"
                      onClick={() => handleCampaignStatus(c.id, "Completed")}
                    >
                      Complete
                    </button>
                  )}
                  {c.status !== "Cancelled" && (
                    <button
                      type="button"
                      className="community-btn-danger"
                      onClick={() => handleCampaignStatus(c.id, "Cancelled")}
                    >
                      Cancel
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
            <div className="community-empty-state">No administrative actions recorded yet.</div>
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
