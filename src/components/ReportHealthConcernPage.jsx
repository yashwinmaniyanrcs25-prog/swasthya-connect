import { useState } from "react";
import { createReport } from "../services/dashboardApi";
import LocationPickerScreen from "./LocationPickerScreen";
import TactileButton from "./ui/TactileButton";
import LanguageSelector from "./ui/LanguageSelector";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import { BellIcon, BrandMarkIcon, PhoneIcon, PinIcon, ReportIcon } from "./ui/MonoIcons";
import "./ReportHealthConcernPage.css";

const CONCERN_CATEGORIES = [
  { value: "concern", label: "General Health Concern" },
  { value: "symptom_alert", label: "Symptom / Illness Alert" },
  { value: "water_sanitation", label: "Water & Sanitation" },
  { value: "vector_control", label: "Mosquito / Vector Control" },
  { value: "clinic_access", label: "Clinic / Service Access" },
  { value: "maternal_child", label: "Maternal & Child Health" },
  { value: "medication_shortage", label: "Medicine Availability" },
];

export default function ReportHealthConcernPage({
  userProfile,
  unreadCount = 0,
  onBackToDashboard,
  onSignIn,
  onSubmitted,
  authNavActions,
}) {
  const { t } = useLanguage();
  const [view, setView] = useState("form"); // "form" | "map"
  const [category, setCategory] = useState("concern");
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [selectedCoords, setSelectedCoords] = useState(null);
  const [description, setDescription] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedConcern, setSubmittedConcern] = useState(null);

  const validate = () => {
    const errors = {};
    if (!category) {
      errors.category = t("concerns.validationCategory");
    }
    if (!title.trim()) {
      errors.title = t("concerns.validationTitle");
    } else if (title.trim().length > 140) {
      errors.title = t("concerns.validationTitle");
    }
    if (!location.trim()) {
      errors.location = t("concerns.validationLocation");
    } else if (location.trim().length > 120) {
      errors.location = t("concerns.validationLocation");
    }
    if (!description.trim()) {
      errors.description = t("concerns.validationDescription");
    } else if (description.trim().length > 1000) {
      errors.description = t("concerns.validationDescription");
    }
    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError("");

    if (!userProfile) {
      setSubmitError("Please sign in to submit a health concern.");
      return;
    }

    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    try {
      setSubmitting(true);
      const res = await createReport({
        category,
        title: title.trim(),
        location: location.trim(),
        description: description.trim(),
      });
      setSubmittedConcern(
        res.report || {
          category,
          title: title.trim(),
          location: location.trim(),
          description: description.trim(),
          status: "Pending",
        }
      );
      setCategory("concern");
      setTitle("");
      setLocation("");
      setSelectedCoords(null);
      setDescription("");
      setFieldErrors({});
      if (typeof onSubmitted === "function") {
        await onSubmitted(res);
      }
    } catch (err) {
      setSubmitError(
        err?.message || "Unable to submit your health concern right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const categoryLabel = (val) => {
    const map = {
      concern: t("concerns.categories.other"),
      symptom_alert: t("concerns.categories.infectious"),
      water_sanitation: t("concerns.categories.waterSanitation"),
      vector_control: t("concerns.categories.vectorBorne"),
      clinic_access: t("concerns.categories.clinicAccess"),
      maternal_child: t("concerns.categories.maternalChild"),
      medication_shortage: t("concerns.categories.clinicAccess"),
    };
    return map[val] || CONCERN_CATEGORIES.find((c) => c.value === val)?.label || val;
  };

  return (
    <div className="rhc-page">
      <nav className="navbar">
        <div className="brand">
          <div className="brand-icon">
            <BrandMarkIcon size={18} />
          </div>
          <div>
            <strong>Swasthya</strong>
            <span>Connect</span>
          </div>
        </div>

        <div className="nav-right">
          <LanguageSelector compact />
          <button
            type="button"
            className="notification-btn"
            aria-label={t("nav.notifications")}
            title={
              userProfile
                ? t("notifications.unreadCount", { count: unreadCount })
                : t("auth.signInSubtitle")
            }
          >
            <BellIcon />
          </button>
          {authNavActions}
        </div>
      </nav>

      <main className={`rhc-container ${view === "map" ? "rhc-container--wide" : ""}`}>
        {view === "map" ? (
          <LocationPickerScreen
            initialCoords={selectedCoords}
            initialLabel={location}
            onConfirm={({ lat, lng, label }) => {
              setSelectedCoords({ lat, lng });
              setLocation(label);
              setFieldErrors((prev) => ({ ...prev, location: "" }));
              setView("form");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            onCancel={() => {
              setView("form");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        ) : (
          <>
            <header className="rhc-header">
              <button
                type="button"
                className="back-dashboard"
                onClick={onBackToDashboard}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 12H5M12 19l-7-7 7-7" />
                </svg>
                <span>{t("common.backToDashboard")}</span>
              </button>

              <span className="section-label">{t("nav.concerns")}</span>

              <h1>{t("concerns.pageTitle")}</h1>

              <p>
                {t("concerns.pageSubtitle")}
              </p>
            </header>

            <div className="rhc-emergency-banner" role="note">
              <div className="rhc-emergency-copy">
                <strong>{t("common.emergencyShort")}</strong>
                <span>{t("common.emergency112")}</span>
              </div>
              <a className="rhc-emergency-call" href="tel:112">
                <PhoneIcon size={15} />
                <span>{t("emergency.call112")}</span>
              </a>
            </div>

            {!userProfile ? (
              <section className="rhc-confirmation-card" aria-label={t("nav.signIn")}>
                <h2>{t("auth.signInTitle")}</h2>
                <p>{t("auth.signInSubtitle")}</p>
                <div className="rhc-submit-actions">
                  <TactileButton variant="primary" size="md" onClick={onSignIn}>
                    {t("nav.signIn")} →
                  </TactileButton>
                  <TactileButton variant="secondary" size="md" onClick={onBackToDashboard}>
                    {t("common.backToDashboard")}
                  </TactileButton>
                </div>
              </section>
            ) : submittedConcern ? (
              <section className="rhc-confirmation-card" role="status">
                <div className="rhc-confirmation-title">
                  <ReportIcon size={22} />
                  <h2>{t("concerns.successTitle")}</h2>
                </div>
                <p>{t("concerns.successMessage")}</p>

                <div className="rhc-summary-grid">
                  <div>
                    <strong>{t("concerns.titleLabel")}</strong>
                    <span>{submittedConcern.title}</span>
                  </div>
                  <div>
                    <strong>{t("common.category")}</strong>
                    <span>{categoryLabel(submittedConcern.category)}</span>
                  </div>
                  <div>
                    <strong>{t("common.location")}</strong>
                    <span>{submittedConcern.location}</span>
                  </div>
                  <div>
                    <strong>{t("common.status")}</strong>
                    <span>{submittedConcern.status || t("common.pending")}</span>
                  </div>
                  {submittedConcern.id && (
                    <div>
                      <strong>Reference ID</strong>
                      <span>{submittedConcern.id}</span>
                    </div>
                  )}
                </div>

                <div className="rhc-submit-actions">
                  <TactileButton variant="primary" size="lg" onClick={onBackToDashboard}>
                    Back to Dashboard →
                  </TactileButton>
                  <TactileButton
                    variant="secondary"
                    size="lg"
                    onClick={() => setSubmittedConcern(null)}
                  >
                    Report Another Concern
                  </TactileButton>
                </div>
              </section>
            ) : (
              <form className="rhc-form" onSubmit={handleSubmit} noValidate>
                {submitError && (
                  <div className="rhc-alert-banner" role="alert">
                    {submitError}
                  </div>
                )}

                {/* SECTION 01: Concern Information */}
                <section className="rhc-section-card" aria-labelledby="rhc-sec-1">
                  <div className="rhc-section-head">
                    <span className="rhc-section-num" aria-hidden="true">01</span>
                    <div>
                      <h2 id="rhc-sec-1">{t("concerns.section1Title")}</h2>
                      <p>{t("concerns.categoryHelper")}</p>
                    </div>
                  </div>

                  <div className="rhc-field-group">
                    <div className="rhc-field">
                      <label className="rhc-label" htmlFor="concern-category">
                        {t("concerns.categoryLabel")} <span className="rhc-required">({t("common.required")})</span>
                      </label>
                      <p className="rhc-helper">
                        {t("concerns.categoryHelper")}
                      </p>
                      <div className="rhc-select-wrap">
                        <select
                          id="concern-category"
                          className={`rhc-select ${fieldErrors.category ? "has-error" : ""}`}
                          value={category}
                          disabled={submitting}
                          onChange={(e) => {
                            setCategory(e.target.value);
                            if (fieldErrors.category) {
                              setFieldErrors((prev) => ({ ...prev, category: "" }));
                            }
                          }}
                          required
                        >
                          {CONCERN_CATEGORIES.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {categoryLabel(opt.value)}
                            </option>
                          ))}
                        </select>
                        <span className="rhc-select-chevron" aria-hidden="true">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M6 9l6 6 6-6" />
                          </svg>
                        </span>
                      </div>
                      {fieldErrors.category && (
                        <span className="rhc-error-text" role="alert">
                          {fieldErrors.category}
                        </span>
                      )}
                    </div>

                    <div className="rhc-field">
                      <label className="rhc-label" htmlFor="concern-title">
                        {t("concerns.titleLabel")} <span className="rhc-required">({t("common.required")})</span>
                      </label>
                      <p className="rhc-helper">
                        {t("concerns.titleHelper")}
                      </p>
                      <input
                        id="concern-title"
                        type="text"
                        className={`rhc-input ${fieldErrors.title ? "has-error" : ""}`}
                        maxLength={140}
                        disabled={submitting}
                        value={title}
                        onChange={(e) => {
                          setTitle(e.target.value);
                          if (fieldErrors.title) {
                            setFieldErrors((prev) => ({ ...prev, title: "" }));
                          }
                        }}
                        placeholder={t("concerns.titlePlaceholder")}
                        required
                      />
                      <div className="rhc-field-footer">
                        {fieldErrors.title ? (
                          <span className="rhc-error-text" role="alert">
                            {fieldErrors.title}
                          </span>
                        ) : (
                          <span />
                        )}
                        <span className="rhc-char-count">{title.length}/140</span>
                      </div>
                    </div>
                  </div>
                </section>

                {/* SECTION 02: Location Details */}
                <section className="rhc-section-card" aria-labelledby="rhc-sec-2">
                  <div className="rhc-section-head">
                    <span className="rhc-section-num" aria-hidden="true">02</span>
                    <div>
                      <h2 id="rhc-sec-2">{t("concerns.section2Title")}</h2>
                      <p>{t("concerns.locationHelper")}</p>
                    </div>
                  </div>

                  <div className="rhc-field-group">
                    <div className="rhc-field">
                      <label className="rhc-label" htmlFor="concern-location">
                        {t("concerns.locationLabel")} <span className="rhc-required">({t("common.required")})</span>
                      </label>
                      <p className="rhc-helper">
                        {t("concerns.locationHelper")}
                      </p>
                      <input
                        id="concern-location"
                        type="text"
                        className={`rhc-input ${fieldErrors.location ? "has-error" : ""}`}
                        maxLength={120}
                        disabled={submitting}
                        value={location}
                        onChange={(e) => {
                          setLocation(e.target.value);
                          if (fieldErrors.location) {
                            setFieldErrors((prev) => ({ ...prev, location: "" }));
                          }
                        }}
                        placeholder={t("concerns.locationPlaceholder")}
                        required
                      />
                      <div className="rhc-field-footer">
                        {fieldErrors.location ? (
                          <span className="rhc-error-text" role="alert">
                            {fieldErrors.location}
                          </span>
                        ) : selectedCoords ? (
                          <span className="rhc-helper">
                            Pinned at {selectedCoords.lat.toFixed(5)}, {selectedCoords.lng.toFixed(5)}
                          </span>
                        ) : (
                          <span />
                        )}
                        <span className="rhc-char-count">{location.length}/120</span>
                      </div>
                    </div>

                    <div className="rhc-location-map-row">
                      <div className="rhc-location-map-copy">
                        <strong>Prefer to pick a spot visually?</strong>
                        <span>Opens a dedicated OpenStreetMap screen to pin the location.</span>
                      </div>
                      <TactileButton
                        type="button"
                        variant="secondary"
                        size="md"
                        disabled={submitting}
                        onClick={() => {
                          setView("map");
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        <PinIcon size={15} />
                        <span>{t("concerns.chooseOnMap")}</span>
                      </TactileButton>
                    </div>
                  </div>
                </section>

                {/* SECTION 03: Describe Your Concern */}
                <section className="rhc-section-card" aria-labelledby="rhc-sec-3">
                  <div className="rhc-section-head">
                    <span className="rhc-section-num" aria-hidden="true">03</span>
                    <div>
                      <h2 id="rhc-sec-3">{t("concerns.section3Title")}</h2>
                      <p>{t("concerns.descriptionHelper")}</p>
                    </div>
                  </div>

                  <div className="rhc-field">
                    <label className="rhc-label" htmlFor="concern-description">
                      {t("concerns.descriptionLabel")} <span className="rhc-required">({t("common.required")})</span>
                    </label>
                    <p className="rhc-helper">
                      {t("concerns.descriptionHelper")}
                    </p>
                    <textarea
                      id="concern-description"
                      className={`rhc-textarea ${fieldErrors.description ? "has-error" : ""}`}
                      maxLength={1000}
                      disabled={submitting}
                      value={description}
                      onChange={(e) => {
                        setDescription(e.target.value);
                        if (fieldErrors.description) {
                          setFieldErrors((prev) => ({ ...prev, description: "" }));
                        }
                      }}
                      placeholder={t("concerns.descriptionPlaceholder")}
                      required
                    />
                    <div className="rhc-field-footer">
                      {fieldErrors.description ? (
                        <span className="rhc-error-text" role="alert">
                          {fieldErrors.description}
                        </span>
                      ) : (
                        <span />
                      )}
                      <span className="rhc-char-count">{description.length}/1000</span>
                    </div>
                  </div>
                </section>

                {/* Separate Submit Card */}
                <div className="rhc-submit-card">
                  <p className="rhc-submit-note">
                    Your concern will be saved securely and reviewed by an authorized
                    SwasthyaConnect healthcare worker.
                  </p>
                  <div className="rhc-submit-actions">
                    <TactileButton
                      type="submit"
                      variant="primary"
                      size="lg"
                      loading={submitting}
                      disabled={submitting}
                    >
                      {submitting ? t("concerns.submittingButton") : `${t("concerns.submitButton")} →`}
                    </TactileButton>
                    <TactileButton
                      type="button"
                      variant="secondary"
                      size="lg"
                      disabled={submitting}
                      onClick={onBackToDashboard}
                    >
                      {t("common.cancel")}
                    </TactileButton>
                  </div>
                </div>
              </form>
            )}
          </>
        )}
      </main>
    </div>
  );
}
