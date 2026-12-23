import React, { useMemo, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  createEmergencyContact,
  deleteEmergencyContact,
  updateEmergencyContact,
} from "../services/dashboardApi";
import { acquireBestPosition } from "../utils/gpsAccuracy";
import {
  buildEmergencyMapsUrl,
  buildEmergencyShareMessage,
  buildSmsHref,
  shareOrFallback,
} from "../utils/emergencyShare";
import NearbyFacilitiesSection from "./NearbyFacilitiesSection";

const RELATIONSHIP_OPTIONS = ["Parent", "Spouse", "Sibling", "Child", "Friend", "Doctor", "Other"];

export default function EmergencyAssistanceSection({
  role = "member",
  isSignedIn = false,
  contacts = [],
  loading = false,
  error = "",
  onRefresh,
  onNotify,
}) {
  const { t } = useLanguage();
  const isWorker = role === "worker";

  // Contact form state
  const [name, setName] = useState("");
  const [relationship, setRelationship] = useState("Parent");
  const [phone, setPhone] = useState("");
  const [isPrimary, setIsPrimary] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");

  // Explicit user-initiated location sharing state
  const [selectedContactId, setSelectedContactId] = useState("");
  const [sharingLocating, setSharingLocating] = useState(false);
  const [shareStatusMsg, setShareStatusMsg] = useState("");
  const [shareError, setShareError] = useState("");
  const [preparedShare, setPreparedShare] = useState(null); // { message, mapsUrl, smsHref, contactName }

  const activeContact = useMemo(() => {
    if (contacts.length === 0) return null;
    return contacts.find((c) => c.id === selectedContactId) || contacts[0];
  }, [contacts, selectedContactId]);

  const resetForm = () => {
    setName("");
    setRelationship("Parent");
    setPhone("");
    setIsPrimary(false);
    setEditingId(null);
    setFormError("");
  };

  const handleSaveContact = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");

    if (!name.trim()) {
      setFormError("Contact name is required.");
      return;
    }
    if (!phone.trim()) {
      setFormError("Phone number is required.");
      return;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        const res = await updateEmergencyContact(editingId, {
          name: name.trim(),
          relationship,
          phone: phone.trim(),
          isPrimary,
        });
        onNotify?.(res.message || "Emergency contact updated.", "success");
      } else {
        const res = await createEmergencyContact({
          name: name.trim(),
          relationship,
          phone: phone.trim(),
          isPrimary,
        });
        onNotify?.(res.message || "Trusted emergency contact added.", "success");
      }
      resetForm();
      await onRefresh?.();
    } catch (err) {
      setFormError(err.message || "Unable to save emergency contact.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteContact = async (id) => {
    if (busyId) return;
    setActionError("");
    setBusyId(id);
    try {
      const res = await deleteEmergencyContact(id);
      setConfirmDeleteId(null);
      onNotify?.(res.message || "Emergency contact removed.", "success");
      await onRefresh?.();
    } catch (err) {
      setActionError(err.message || "Unable to delete emergency contact.");
    } finally {
      setBusyId(null);
    }
  };

  const handlePrepareLocationShare = async () => {
    if (sharingLocating) return;
    setShareError("");
    setShareStatusMsg("");
    setPreparedShare(null);
    setSharingLocating(true);

    let mapsUrl = "";
    let locUnavailableReason = "";

    try {
      const pos = await acquireBestPosition({ maxWaitMs: 8000 });
      mapsUrl = buildEmergencyMapsUrl(pos.lat, pos.lng);
    } catch (err) {
      locUnavailableReason =
        err?.message || "Location permission denied or unavailable on this device.";
    } finally {
      setSharingLocating(false);
    }

    const msgText = buildEmergencyShareMessage({
      contactName: activeContact?.name || "",
      mapsUrl,
      timestamp: new Date().toLocaleString(),
    });
    const smsHref = activeContact ? buildSmsHref(activeContact.phone, msgText) : "";

    setPreparedShare({
      message: msgText,
      mapsUrl,
      smsHref,
      contactName: activeContact?.name || "",
    });

    if (locUnavailableReason) {
      setShareError(
        `${locUnavailableReason} You can still copy or send the emergency message without coordinates.`
      );
    }

    const shareOutcome = await shareOrFallback({
      title: "Emergency Assistance Request",
      text: msgText,
      url: mapsUrl,
    });

    if (shareOutcome.status === "shared_sheet_opened") {
      setShareStatusMsg("Device share sheet opened. Confirm sending in your messaging app.");
    } else if (shareOutcome.status === "copied") {
      setShareStatusMsg(
        "Emergency message copied to clipboard. Use the SMS composer or paste it to send."
      );
    } else {
      setShareStatusMsg(
        "Emergency message prepared below. Use Open SMS Composer or Copy Message to send."
      );
    }
  };

  const handleCopyPrepared = async () => {
    if (!preparedShare?.message) return;
    try {
      await navigator.clipboard.writeText(preparedShare.message);
      setShareStatusMsg("Emergency message copied to clipboard.");
    } catch {
      setShareStatusMsg("Unable to copy automatically. Please select and copy the message text.");
    }
  };

  return (
    <div className="community-section-block emergency-theme-block">
      {/* 1. PROMINENT EMERGENCY CALL */}
      <div className="emergency-hero-banner">
        <div>
          <span className="emergency-pill-tag">INDIA UNIFIED EMERGENCY RESPONSE</span>
          <h3>{t("emergency.title")}</h3>
          <p className="community-section-subtitle">
            For any life-threatening medical emergency (chest pain, severe breathing trouble,
            stroke signs, heavy bleeding, or unconsciousness), call emergency services immediately.
          </p>
        </div>
        <a href="tel:112" className="emergency-call-112-btn" aria-label="Call 112 Emergency Services">
          📞 CALL 112 NOW
        </a>
      </div>

      {/* 2. TRUSTED EMERGENCY CONTACTS (MEMBER ONLY) */}
      {!isWorker ? (
        <div className="emergency-grid-two">
          <div className="community-form-card">
            <div className="community-item-top">
              <h4 className="community-item-title">
                {editingId ? "Edit Trusted Contact" : "Trusted Emergency Contacts"}
              </h4>
              <span className="community-count-pill">{contacts.length}/5 saved</span>
            </div>

            <form onSubmit={handleSaveContact} className="emergency-contact-form">
              <label className="community-field">
                <span>Contact Name *</span>
                <input
                  type="text"
                  className="community-input"
                  maxLength={80}
                  placeholder="e.g. Karthik R"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={submitting}
                  required
                />
              </label>

              <div className="community-form-grid">
                <label className="community-field">
                  <span>Relationship *</span>
                  <select
                    className="community-input"
                    value={relationship}
                    onChange={(e) => setRelationship(e.target.value)}
                    disabled={submitting}
                  >
                    {RELATIONSHIP_OPTIONS.map((rel) => (
                      <option key={rel} value={rel}>
                        {rel}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="community-field">
                  <span>Phone Number *</span>
                  <input
                    type="tel"
                    className="community-input"
                    placeholder="+919876543210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={submitting}
                    required
                  />
                </label>
              </div>

              <label className="family-guardian-check">
                <input
                  type="checkbox"
                  checked={isPrimary}
                  onChange={(e) => setIsPrimary(e.target.checked)}
                  disabled={submitting}
                />
                <span>Mark as primary emergency contact</span>
              </label>

              {formError && <p className="community-error-text">{formError}</p>}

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
                <button
                  type="submit"
                  className="community-btn-primary"
                  disabled={submitting || (!editingId && contacts.length >= 5)}
                >
                  {submitting
                    ? "Saving..."
                    : editingId
                      ? "Save Contact"
                      : contacts.length >= 5
                        ? "Maximum 5 Contacts Reached"
                        : "Add Trusted Contact"}
                </button>
              </div>
            </form>

            {actionError && <p className="community-error-text">{actionError}</p>}
            {error && <p className="community-error-text">{error}</p>}

            {loading ? (
              <div className="community-empty-state">Loading trusted contacts...</div>
            ) : contacts.length === 0 ? (
              <div className="community-empty-state">
                No trusted emergency contacts saved yet. Add up to 5 contacts for quick calling and
                location sharing.
              </div>
            ) : (
              <div className="emergency-contacts-list">
                {contacts.map((c) => {
                  const isBusy = busyId === c.id;
                  return (
                    <div key={c.id} className="community-item-card">
                      <div className="community-item-top">
                        <div>
                          <h4 className="community-item-title">
                            {c.name} {c.isPrimary ? "★" : ""}
                          </h4>
                          <p className="community-item-meta">
                            {c.relationship} • <strong>{c.phone}</strong>
                          </p>
                        </div>
                        <a
                          href={`tel:${c.phone}`}
                          className="community-btn-primary emergency-call-link"
                        >
                          Call
                        </a>
                      </div>

                      <div className="community-item-actions">
                        <button
                          type="button"
                          className="community-btn-ghost"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingId(c.id);
                            setName(c.name);
                            setRelationship(c.relationship);
                            setPhone(c.phone);
                            setIsPrimary(Boolean(c.isPrimary));
                          }}
                        >
                          Edit
                        </button>
                        {confirmDeleteId === c.id ? (
                          <>
                            <button
                              type="button"
                              className="community-btn-danger"
                              disabled={isBusy}
                              onClick={() => handleDeleteContact(c.id)}
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              className="community-btn-ghost"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Keep
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="community-btn-danger"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(c.id)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. EXPLICIT USER-INITIATED LOCATION SHARING */}
          <div className="community-form-card">
            <h4 className="community-item-title">Share Location With a Trusted Contact</h4>
            <p className="community-section-subtitle">
              Your location is requested only when you click the button below and is never stored on
              our servers. You review and send the message yourself.
            </p>

            <label className="community-field">
              <span>Select Trusted Contact</span>
              <select
                className="community-input"
                value={activeContact?.id || ""}
                onChange={(e) => setSelectedContactId(e.target.value)}
                disabled={contacts.length === 0 || sharingLocating}
              >
                {contacts.length === 0 ? (
                  <option value="">Add a trusted contact first (optional)</option>
                ) : (
                  contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.relationship} — {c.phone})
                    </option>
                  ))
                )}
              </select>
            </label>

            <button
              type="button"
              className="emergency-share-btn"
              disabled={sharingLocating}
              onClick={handlePrepareLocationShare}
            >
              {sharingLocating ? "Getting Current Location..." : "📍 Share My Current Location"}
            </button>

            {shareError && <p className="community-error-text">{shareError}</p>}
            {shareStatusMsg && <p className="community-confirmed-chip">{shareStatusMsg}</p>}

            {preparedShare && (
              <div className="timeline-details-box">
                <strong>Prepared Emergency Message:</strong>
                <p>{preparedShare.message}</p>
                <div className="community-item-actions">
                  {preparedShare.smsHref && (
                    <a href={preparedShare.smsHref} className="community-btn-primary">
                      Open SMS Composer
                    </a>
                  )}
                  <button
                    type="button"
                    className="community-btn-secondary"
                    onClick={handleCopyPrepared}
                  >
                    Copy Message
                  </button>
                  {preparedShare.mapsUrl && (
                    <a
                      href={preparedShare.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="community-btn-ghost"
                    >
                      Open Map Link
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="reminder-safety-banner">
          <span>
            Privacy Notice: Members&apos; private emergency contacts and personal GPS coordinates are
            strictly owner-only and are never accessible from Health Worker accounts.
          </span>
        </div>
      )}

      {/* 4. NEARBY EMERGENCY HOSPITALS (REUSING EXISTING OSM DIRECTORY + LEAFLET) */}
      <div className="emergency-hospitals-wrapper">
        <div className="reminder-safety-banner">
          <span>
            Directory Note: Hospital results below come from the local OpenStreetMap directory.
            Listing in the directory does not verify 24/7 emergency-room availability or bed capacity.
          </span>
        </div>
        <NearbyFacilitiesSection isSignedIn={isSignedIn} />
      </div>

      {/* 5. EMERGENCY DISCLAIMER */}
      <div className="emergency-disclaimer-box">
        <strong>Important Emergency Information:</strong> Call <strong>112</strong> for emergency
        assistance in India. Do not delay emergency calls while using this application. Location
        sharing is optional and user-controlled. SwasthyaConnect does not dispatch ambulances or
        guarantee emergency response.
      </div>
    </div>
  );
}
