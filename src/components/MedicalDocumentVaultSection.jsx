import React, { useMemo, useRef, useState } from "react";
import {
  deleteMedicalDocument,
  downloadMedicalDocument,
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
          <h3>Medical Document Vault</h3>
          <p className="community-section-subtitle">
            Private encrypted storage for your prescriptions, lab reports, scans, and vaccination
            records (PDF, JPEG, PNG up to 10 MB each).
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
        <span>
          Privacy &amp; Offline Boundary: Vault documents are encrypted at rest (AES-256-GCM),
          restricted strictly to your account, never exposed to Workers, Admins, or Family Profiles,
          and never cached for offline access.
        </span>
      </div>

      {!isOnline && (
        <div className="community-rejection-note">
          You are currently offline. Internet connectivity is required to upload, download, edit, or
          delete Medical Document Vault files.
        </div>
      )}

      <form className="community-form-card" onSubmit={handleUpload}>
        <h4 className="community-item-title">Upload Document</h4>
        <div className="community-form-grid">
          <label className="community-field">
            <span>Select File (PDF, JPEG, PNG — max 10 MB) *</span>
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
            <span>Display Name *</span>
            <input
              type="text"
              className="community-input"
              maxLength={120}
              placeholder="e.g. Blood Test Report Dec 2026"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={uploading || !isOnline}
              required
            />
          </label>

          <label className="community-field">
            <span>Category *</span>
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
            File signatures are verified on the server before encryption.
          </span>
          <button
            type="submit"
            className="community-btn-primary"
            disabled={uploading || !isOnline}
          >
            {uploading ? `Uploading (${uploadProgress}%)...` : "Upload & Encrypt Document"}
          </button>
        </div>
      </form>

      <div className="community-filter-bar">
        <div className="community-filter-controls">
          <input
            type="text"
            className="community-input community-input-sm"
            placeholder="Search documents..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="community-input community-input-sm"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="All">All Categories</option>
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
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
          </select>
        </div>
      </div>

      {actionError && <p className="community-error-text">{actionError}</p>}
      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="community-empty-state">Loading medical documents...</div>
      ) : filteredDocs.length === 0 ? (
        <div className="community-empty-state">
          {documents.length === 0
            ? "Your Medical Document Vault is empty. Upload a PDF, JPEG, or PNG above."
            : "No documents match your search or category filter."}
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
                        Save Metadata
                      </button>
                      <button
                        type="button"
                        className="community-btn-ghost"
                        onClick={() => setEditingDocId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="community-item-footer">
                  <span className="community-item-timestamp">{doc.mimeType}</span>
                  <div className="community-item-actions">
                    <button
                      type="button"
                      className="community-btn-primary"
                      disabled={isBusy || !isOnline}
                      onClick={() => handleDownload(doc)}
                    >
                      {isBusy ? "Decrypting..." : "Download"}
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
    </div>
  );
}
