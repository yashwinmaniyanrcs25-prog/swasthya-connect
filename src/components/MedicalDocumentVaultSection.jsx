import React, { useMemo, useRef, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  analyzeMedicalDocument,
  deleteMedicalDocument,
  downloadMedicalDocument,
  fetchMedicalDocumentAnalysis,
  updateMedicalDocument,
  uploadMedicalDocument,
} from "../services/dashboardApi";

const DOCUMENT_CATEGORIES = [
  "Prescriptions",
  "Laboratory Reports",
  "Medical Scans and Imaging Reports",
  "Discharge Summaries",
  "Vaccination Records",
  "Consultation Records",
  "Other Medical Documents",
];

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default function MedicalDocumentVaultSection({
  documents = [],
  usage = { count: 0, maxCount: 50, totalBytes: 0, maxBytes: 100 * 1024 * 1024 },
  loading = false,
  error = "",
  isOnline = true,
  onRefresh,
  onNotify,
}) {
  const { language, t } = useLanguage();
  const fileInputRef = useRef(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [displayName, setDisplayName] = useState("");
  const [category, setCategory] = useState(DOCUMENT_CATEGORIES[0]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [formError, setFormError] = useState("");

  const [categoryFilter, setCategoryFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState("newest");
  const [editingDocId, setEditingDocId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editCategory, setEditCategory] = useState(DOCUMENT_CATEGORIES[0]);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");

  // AI Report Analysis state
  const [consentTargetDoc, setConsentTargetDoc] = useState(null);
  const [analysisConsentChecked, setAnalysisConsentChecked] = useState(false);
  const [analyzingDocId, setAnalyzingDocId] = useState(null);
  const [analysisError, setAnalysisError] = useState("");
  const [activeAnalysis, setActiveAnalysis] = useState(null);
  const [activeAnalysisDoc, setActiveAnalysisDoc] = useState(null);
  const [activeAnalyzedAt, setActiveAnalyzedAt] = useState(null);
  const [loadingAnalysisId, setLoadingAnalysisId] = useState(null);

  const openConsentForAnalysis = (doc) => {
    setAnalysisError("");
    setAnalysisConsentChecked(false);
    setConsentTargetDoc(doc);
  };

  const handleRunAnalysis = async () => {
    if (!consentTargetDoc || !analysisConsentChecked) return;
    const targetDoc = consentTargetDoc;
    try {
      setAnalyzingDocId(targetDoc.id);
      setAnalysisError("");
      const res = await analyzeMedicalDocument(targetDoc.id, {
        consent: true,
        preferredLanguage: language,
      });
      setConsentTargetDoc(null);
      setAnalysisConsentChecked(false);
      setActiveAnalysisDoc(res.document || targetDoc);
      setActiveAnalysis(res.analysis);
      setActiveAnalyzedAt(res.analyzedAt || new Date().toISOString());
      if (typeof onRefresh === "function") {
        await onRefresh();
      }
      if (typeof onNotify === "function") {
        onNotify(t("reportAnalysis.panelTitle"));
      }
    } catch (err) {
      setAnalysisError(err?.message || t("common.errorGeneric"));
    } finally {
      setAnalyzingDocId(null);
    }
  };

  const handleViewSavedAnalysis = async (doc) => {
    try {
      setLoadingAnalysisId(doc.id);
      setAnalysisError("");
      const res = await fetchMedicalDocumentAnalysis(doc.id);
      setActiveAnalysisDoc(res.document || doc);
      setActiveAnalysis(res.analysis);
      setActiveAnalyzedAt(res.analyzedAt || doc.analyzedAt || null);
    } catch (err) {
      setAnalysisError(err?.message || t("common.errorGeneric"));
    } finally {
      setLoadingAnalysisId(null);
    }
  };

  const getStatusLabel = (status) => {
    const map = {
      normal: t("reportAnalysis.statusNormal"),
      low: t("reportAnalysis.statusLow"),
      high: t("reportAnalysis.statusHigh"),
      abnormal: t("reportAnalysis.statusAbnormal"),
      not_specified: t("reportAnalysis.statusNotSpecified"),
    };
    return map[status] || t("reportAnalysis.statusNotSpecified");
  };

  const getUrgencyLabel = (urgency) => {
    if (urgency === "urgent") return t("reportAnalysis.urgencyUrgent");
    if (urgency === "prompt_care") return t("reportAnalysis.urgencyPrompt");
    return t("reportAnalysis.urgencyRoutine");
  };

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = documents.filter((d) => {
      if (categoryFilter !== "All" && d.category !== categoryFilter) return false;
      if (q) {
        const hay = `${d.displayName} ${d.originalFilename} ${d.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const tA = new Date(a.uploadedAt).getTime();
      const tB = new Date(b.uploadedAt).getTime();
      return sortOrder === "oldest" ? tA - tB : tB - tA;
    });
    return list;
  }, [documents, categoryFilter, search, sortOrder]);

  const handleFileChange = (e) => {
    setFormError("");
    const file = e.target.files?.[0] || null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size === 0) {
      setFormError("Selected file is empty.");
      setSelectedFile(null);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFormError("File exceeds the 10 MB maximum size limit.");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    if (!displayName.trim()) {
      setDisplayName(file.name.replace(/\.[^.]+$/, ""));
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (uploading) return;
    setFormError("");

    if (!isOnline) {
      setFormError("Internet connectivity is required to upload encrypted documents.");
      return;
    }
    if (!selectedFile) {
      setFormError("Please choose a PDF, JPEG, or PNG file.");
      return;
    }
    if (!displayName.trim()) {
      setFormError("Please enter a display name for this document.");
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    try {
      const res = await uploadMedicalDocument({
        file: selectedFile,
        displayName: displayName.trim(),
        category,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setSelectedFile(null);
      setDisplayName("");
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onNotify?.(res.message || "Document encrypted and saved.");
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to upload document.");
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc) => {
    if (!isOnline) {
      setActionError("Internet connectivity is required to decrypt and download vault documents.");
      return;
    }
    setActionError("");
    setBusyId(doc.id);
    try {
      await downloadMedicalDocument(doc.id, doc.originalFilename || doc.displayName);
    } catch (err) {
      setActionError(err.message || "Unable to download document.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveEdit = async (id) => {
    if (!isOnline) {
      setActionError("Internet connectivity is required to update document metadata.");
      return;
    }
    setActionError("");
    setBusyId(id);
    try {
      const res = await updateMedicalDocument(id, {
        displayName: editName.trim(),
        category: editCategory,
      });
      setEditingDocId(null);
      onNotify?.(res.message || "Document metadata updated.");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to update metadata.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id) => {
    if (!isOnline) {
      setActionError("Internet connectivity is required to delete vault documents.");
      return;
    }
    setActionError("");
    setBusyId(id);
    try {
      const res = await deleteMedicalDocument(id);
      setConfirmDeleteId(null);
      onNotify?.(res.message || "Document deleted.");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to delete document.");
    } finally {
      setBusyId(null);
    }
  };

  const quotaPercent = Math.min(
    100,
    Math.round(((usage.totalBytes || 0) / (usage.maxBytes || 1)) * 100)
  );

  return (
    <div className="community-section-block feature-theme-indigo">
      <div className="community-section-header">
        <div>
          <h3>{t("vault.title")}</h3>
          <p className="community-section-subtitle">
            {t("vault.subtitle")}
          </p>
        </div>
        <div className="vault-usage-box">
          <span>
            {usage.count ?? 0} / {usage.maxCount ?? 50} docs • {formatBytes(usage.totalBytes)} /{" "}
            {formatBytes(usage.maxBytes)}
          </span>
          <div className="admin-bar-track">
            <div className="admin-bar-fill" style={{ width: `${quotaPercent}%` }} />
          </div>
        </div>
      </div>

      <div className="reminder-safety-banner">
        <span>{t("vault.privateNotice")}</span>
      </div>

      {!isOnline && (
        <div className="community-rejection-note">
          {t("common.offline")}
        </div>
      )}

      <form className="community-form-card" onSubmit={handleUpload}>
        <h4 className="community-item-title">{t("vault.uploadTitle")}</h4>
        <div className="community-form-grid">
          <label className="community-field">
            <span>{t("vault.chooseFile")} *</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              className="community-input"
              onChange={handleFileChange}
              disabled={uploading || !isOnline}
            />
          </label>

          <label className="community-field">
            <span>{t("vault.displayNameLabel")} *</span>
            <input
              type="text"
              className="community-input"
              maxLength={120}
              placeholder={t("vault.displayNamePlaceholder")}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={uploading || !isOnline}
              required
            />
          </label>

          <label className="community-field">
            <span>{t("vault.categoryLabel")} *</span>
            <select
              className="community-input"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              disabled={uploading || !isOnline}
            >
              {DOCUMENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>

        {uploading && (
          <div className="vault-progress-wrap">
            <span>Encrypting &amp; uploading... {uploadProgress}%</span>
            <div className="admin-bar-track">
              <div className="admin-bar-fill" style={{ width: `${uploadProgress}%` }} />
            </div>
          </div>
        )}

        {formError && <p className="community-error-text">{formError}</p>}

        <div className="community-form-actions">
          <span className="community-hint-text">
            {t("vault.encryptedBadge")}
          </span>
          <button
            type="submit"
            className="community-btn-primary"
            disabled={uploading || !isOnline}
          >
            {uploading ? `${t("vault.uploading")} (${uploadProgress}%)` : t("vault.uploadButton")}
          </button>
        </div>
      </form>

      <div className="community-filter-bar">
        <div className="community-filter-controls">
          <input
            type="text"
            className="community-input community-input-sm"
            placeholder={t("vault.searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="community-input community-input-sm"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="All">{t("common.all")}</option>
            {DOCUMENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            className="community-input community-input-sm"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
          >
            <option value="newest">{t("vault.sortNewest")}</option>
            <option value="oldest">{t("vault.sortOldest")}</option>
          </select>
        </div>
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">{t("common.loading")}</div>
      ) : filteredDocs.length === 0 ? (
        <div className="community-empty-state">
          {documents.length === 0
            ? t("vault.emptySubtitle")
            : t("common.noData")}
        </div>
      ) : (
        <div className="community-cards-list">
          {filteredDocs.map((doc) => {
            const isBusy = busyId === doc.id;
            const isEditing = editingDocId === doc.id;
            return (
              <div key={doc.id} className="community-item-card">
                <div className="community-item-top">
                  <div>
                    <span className="timeline-type-tag type-camp_attendance">{doc.category}</span>
                    <h4 className="community-item-title">{doc.displayName}</h4>
                    <p className="community-item-meta">
                      {doc.originalFilename} • {formatBytes(doc.fileSize)} •{" "}
                      {doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleDateString() : ""}
                    </p>
                  </div>
                </div>

                {isEditing && (
                  <div className="community-reject-box">
                    <input
                      type="text"
                      className="community-input"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                    <select
                      className="community-input"
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value)}
                    >
                      {DOCUMENT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <div className="community-item-actions">
                      <button
                        type="button"
                        className="community-btn-primary"
                        disabled={isBusy || !editName.trim()}
                        onClick={() => handleSaveEdit(doc.id)}
                      >
                        {t("common.saveChanges")}
                      </button>
                      <button
                        type="button"
                        className="community-btn-ghost"
                        onClick={() => setEditingDocId(null)}
                      >
                        {t("common.cancel")}
                      </button>
                    </div>
                  </div>
                )}

                <div className="community-item-footer">
                  <span className="community-item-timestamp">{doc.mimeType}</span>
                  <div className="community-item-actions">
                    <button
                      type="button"
                      className="community-btn-secondary vault-ai-btn"
                      disabled={isBusy || !isOnline || analyzingDocId === doc.id}
                      onClick={() => openConsentForAnalysis(doc)}
                    >
                      {analyzingDocId === doc.id
                        ? t("reportAnalysis.analyzingBtn")
                        : doc.hasAnalysis
                          ? t("reportAnalysis.reanalyzeBtn")
                          : t("reportAnalysis.analyzeBtn")}
                    </button>
                    {doc.hasAnalysis && (
                      <button
                        type="button"
                        className="community-btn-ghost"
                        disabled={isBusy || loadingAnalysisId === doc.id}
                        onClick={() => handleViewSavedAnalysis(doc)}
                      >
                        {loadingAnalysisId === doc.id
                          ? t("common.loading")
                          : t("reportAnalysis.viewSavedBtn")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="community-btn-primary"
                      disabled={isBusy || !isOnline}
                      onClick={() => handleDownload(doc)}
                    >
                      {isBusy ? t("common.loading") : t("vault.download")}
                    </button>
                    <button
                      type="button"
                      className="community-btn-ghost"
                      disabled={isBusy || !isOnline}
                      onClick={() => {
                        setEditingDocId(doc.id);
                        setEditName(doc.displayName);
                        setEditCategory(doc.category);
                      }}
                    >
                      Edit
                    </button>
                    {confirmDeleteId === doc.id ? (
                      <>
                        <button
                          type="button"
                          className="community-btn-danger"
                          disabled={isBusy || !isOnline}
                          onClick={() => handleDelete(doc.id)}
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          className="community-btn-ghost"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="community-btn-danger"
                        disabled={isBusy || !isOnline}
                        onClick={() => setConfirmDeleteId(doc.id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {analysisError && !consentTargetDoc && (
        <div className="community-rejection-note" role="alert" style={{ marginTop: "16px" }}>
          {analysisError}
        </div>
      )}

      {/* EXPLICIT CONSENT MODAL FOR AI REPORT ANALYSIS */}
      {consentTargetDoc && (
        <div className="vault-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="vault-consent-title">
          <div className="vault-modal-card">
            <h4 id="vault-consent-title">{t("reportAnalysis.consentTitle")}</h4>
            <p className="vault-modal-subtitle">
              {t("reportAnalysis.consentSubtitle")}
            </p>
            <p className="vault-modal-doc-name">{consentTargetDoc.displayName}</p>
            <ul className="vault-consent-points">
              <li>{t("reportAnalysis.consentPoint1")}</li>
              <li>{t("reportAnalysis.consentPoint2")}</li>
              <li>{t("reportAnalysis.consentPoint3")}</li>
              <li>{t("reportAnalysis.consentPoint4")}</li>
            </ul>

            <label className="vault-consent-checkbox">
              <input
                type="checkbox"
                checked={analysisConsentChecked}
                disabled={Boolean(analyzingDocId)}
                onChange={(e) => setAnalysisConsentChecked(e.target.checked)}
              />
              <span>{t("reportAnalysis.consentCheckbox")}</span>
            </label>

            {analyzingDocId && (
              <p className="vault-processing-hint">{t("reportAnalysis.processingHint")}</p>
            )}
            {analysisError && (
              <p className="community-error-text" role="alert">{analysisError}</p>
            )}

            <div className="vault-modal-actions">
              <button
                type="button"
                className="community-btn-primary"
                disabled={!analysisConsentChecked || Boolean(analyzingDocId)}
                onClick={handleRunAnalysis}
              >
                {analyzingDocId
                  ? t("reportAnalysis.analyzingBtn")
                  : t("reportAnalysis.startAnalysisBtn")}
              </button>
              <button
                type="button"
                className="community-btn-ghost"
                disabled={Boolean(analyzingDocId)}
                onClick={() => {
                  setConsentTargetDoc(null);
                  setAnalysisError("");
                }}
              >
                {t("common.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STRUCTURED AI REPORT ANALYSIS PANEL */}
      {activeAnalysis && (
        <section className="vault-analysis-panel" aria-label={t("reportAnalysis.panelTitle")}>
          <div className="vault-analysis-header">
            <div>
              <span className="section-label">{activeAnalysis.report_type}</span>
              <h4>{t("reportAnalysis.panelTitle")}</h4>
              <p className="vault-analysis-meta">
                {activeAnalysisDoc?.displayName}
                {activeAnalyzedAt
                  ? ` • ${t("reportAnalysis.savedAt", { date: new Date(activeAnalyzedAt).toLocaleString() })}`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              className="community-btn-ghost"
              onClick={() => {
                setActiveAnalysis(null);
                setActiveAnalysisDoc(null);
              }}
            >
              {t("reportAnalysis.closePanel")}
            </button>
          </div>

          <div className={`vault-urgency-banner urgency-${activeAnalysis.urgency || "routine"}`}>
            <strong>
              {t("reportAnalysis.urgencyLabel")}: {getUrgencyLabel(activeAnalysis.urgency)}
            </strong>
            {activeAnalysis.urgency_reason && <p>{activeAnalysis.urgency_reason}</p>}
            {activeAnalysis.urgency === "urgent" && (
              <p className="vault-urgent-alert">{t("reportAnalysis.urgentAlert")}</p>
            )}
          </div>

          <div className="vault-analysis-block">
            <h5>{t("reportAnalysis.summaryHeading")}</h5>
            <p>{activeAnalysis.summary}</p>
          </div>

          <div className="vault-analysis-block">
            <h5>{t("reportAnalysis.extractedHeading")}</h5>
            <p className="vault-block-note">{t("reportAnalysis.extractedNote")}</p>
            {(activeAnalysis.findings || []).length === 0 ? (
              <p className="vault-block-note">{t("reportAnalysis.noFindings")}</p>
            ) : (
              <div className="vault-findings-table-wrap">
                <table className="vault-findings-table">
                  <thead>
                    <tr>
                      <th>{t("reportAnalysis.colTest")}</th>
                      <th>{t("reportAnalysis.colValue")}</th>
                      <th>{t("reportAnalysis.colRange")}</th>
                      <th>{t("reportAnalysis.colStatus")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeAnalysis.findings.map((f, idx) => (
                      <tr key={`${f.test_name}-${idx}`}>
                        <td>{f.test_name}</td>
                        <td>
                          <strong>{f.reported_value}</strong> {f.unit || ""}
                        </td>
                        <td>{f.reference_range || "—"}</td>
                        <td>
                          <span className={`vault-status-chip status-${f.status}`}>
                            {getStatusLabel(f.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {(activeAnalysis.abnormal_findings || []).length > 0 && (
            <div className="vault-analysis-block">
              <h5>{t("reportAnalysis.abnormalHeading")}</h5>
              <div className="vault-abnormal-list">
                {activeAnalysis.abnormal_findings.map((af, idx) => (
                  <div key={`${af.test_name}-${idx}`} className="vault-abnormal-card">
                    <strong>
                      {af.test_name}: {af.reported_value}
                      {af.reference_range ? ` (${af.reference_range})` : ""}
                    </strong>
                    {af.significance && (
                      <p>
                        <em>{t("reportAnalysis.significanceLabel")}:</em> {af.significance}
                      </p>
                    )}
                    {af.limitations && (
                      <p>
                        <em>{t("reportAnalysis.limitationsLabel")}:</em> {af.limitations}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {(activeAnalysis.term_explanations || []).length > 0 && (
            <div className="vault-analysis-block">
              <h5>{t("reportAnalysis.termsHeading")}</h5>
              <ul className="vault-terms-list">
                {activeAnalysis.term_explanations.map((te, idx) => (
                  <li key={`${te.term}-${idx}`}>
                    <strong>{te.term}:</strong> {te.explanation}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(activeAnalysis.doctor_questions || []).length > 0 && (
            <div className="vault-analysis-block">
              <h5>{t("reportAnalysis.questionsHeading")}</h5>
              <ul className="vault-questions-list">
                {activeAnalysis.doctor_questions.map((q, idx) => (
                  <li key={idx}>{q}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="vault-analysis-safety">
            <strong>{t("reportAnalysis.disclaimerHeading")}</strong>
            <p>{activeAnalysis.disclaimer}</p>
            {activeAnalysis.limitations && (
              <p>
                <em>{t("reportAnalysis.limitationsHeading")}:</em> {activeAnalysis.limitations}
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
