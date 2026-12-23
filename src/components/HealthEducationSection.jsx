import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  clearOfflineArticles,
  listOfflineArticles,
  removeOfflineArticle,
  saveArticleOffline,
} from "../utils/offlineEducationStore";

const CATEGORIES = [
  "All",
  "General Health",
  "Nutrition",
  "Hygiene and Sanitation",
  "Preventive Healthcare",
  "Maternal and Child Health",
  "Non-Communicable Diseases",
  "Mental Wellbeing",
  "First Aid and Emergency Awareness",
];

export default function HealthEducationSection({
  articles = [],
  loading = false,
  error = "",
  isOnline = true,
}) {
  const { language: globalLanguage, t } = useLanguage();
  const [language, setLanguage] = useState(globalLanguage === "ta" ? "ta" : "en"); // "en" | "ta"

  useEffect(() => {
    setLanguage(globalLanguage === "ta" ? "ta" : "en");
  }, [globalLanguage]);
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [selectedArticleId, setSelectedArticleId] = useState(null);
  const [offlineArticles, setOfflineArticles] = useState([]);
  const [showOfflineManager, setShowOfflineManager] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState("");

  const refreshOfflineList = useCallback(async () => {
    try {
      const saved = await listOfflineArticles();
      setOfflineArticles(saved);
    } catch {
      // ignore IndexedDB unavailable
    }
  }, []);

  useEffect(() => {
    refreshOfflineList();
  }, [refreshOfflineList]);

  const offlineMap = useMemo(
    () => new Map(offlineArticles.map((a) => [a.id, a])),
    [offlineArticles]
  );

  // When offline, show explicitly saved offline articles from IndexedDB
  const activeArticles = useMemo(() => {
    if (!isOnline && articles.length === 0) {
      return offlineArticles;
    }
    if (!isOnline) {
      return offlineArticles;
    }
    return articles;
  }, [isOnline, articles, offlineArticles]);

  const handleToggleOfflineSave = async (art) => {
    setOfflineNotice("");
    try {
      if (offlineMap.has(art.id)) {
        await removeOfflineArticle(art.id);
        setOfflineNotice("Removed offline copy.");
      } else {
        await saveArticleOffline(art);
        setOfflineNotice("Saved for offline reading (English & Tamil).");
      }
      await refreshOfflineList();
    } catch (err) {
      setOfflineNotice(err.message || "Unable to update offline storage.");
    }
  };

  const handleClearOffline = async () => {
    await clearOfflineArticles();
    await refreshOfflineList();
    setOfflineNotice("Cleared all saved offline educational articles.");
  };

  const selectedArticle = useMemo(() => {
    if (!selectedArticleId) return null;
    return (
      activeArticles.find((a) => a.id === selectedArticleId) ||
      offlineMap.get(selectedArticleId) ||
      null
    );
  }, [activeArticles, offlineMap, selectedArticleId]);

  const filteredArticles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeArticles.filter((art) => {
      if (category !== "All" && art.category !== category) return false;
      if (!q) return true;
      const en = art.translations?.en || {};
      const ta = art.translations?.ta || {};
      const haystack = [
        art.category,
        art.sourceOrganization,
        en.title,
        en.shortDescription,
        ta.title,
        ta.shortDescription,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [activeArticles, category, search]);

  const featuredArticles = useMemo(() => {
    return activeArticles.filter((a) => a.featured);
  }, [activeArticles]);

  const getLocalized = (art, lang) => {
    const t = art?.translations?.[lang];
    if (t && t.available && t.reviewed) {
      return { ...t, isFallback: false, unavailableNotice: "" };
    }
    const fallback = art?.translations?.en || {};
    return {
      ...fallback,
      isFallback: lang === "ta",
      unavailableNotice:
        lang === "ta"
          ? "Tamil translation for this article is currently awaiting review. Showing reviewed English content."
          : "",
    };
  };

  if (selectedArticle) {
    const loc = getLocalized(selectedArticle, language);
    return (
      <div className="community-section-block edu-theme-block">
        <div className="edu-reader-topbar">
          <button
            type="button"
            className="feature-back-btn"
            onClick={() => setSelectedArticleId(null)}
          >
            ← Back to Library
          </button>

          <div className="edu-lang-switch" role="group" aria-label="Select article language">
            <button
              type="button"
              className="community-btn-secondary"
              onClick={() => handleToggleOfflineSave(selectedArticle)}
            >
              {offlineMap.has(selectedArticle.id) ? "✓ Saved Offline (Remove)" : "Save for Offline"}
            </button>
            <button
              type="button"
              className={`community-filter-pill ${language === "en" ? "active" : ""}`}
              onClick={() => setLanguage("en")}
            >
              English
            </button>
            <button
              type="button"
              className={`community-filter-pill ${language === "ta" ? "active" : ""}`}
              onClick={() => setLanguage("ta")}
            >
              தமிழ் (Tamil)
            </button>
          </div>
        </div>

        <article className="edu-reader-article">
          <div className="edu-reader-meta">
            <span className="timeline-type-tag type-appointment">{selectedArticle.category}</span>
            <span>{loc.readingTimeMinutes || 3} min read</span>
            <span>Last reviewed: {selectedArticle.lastReviewed}</span>
          </div>

          <h2 className="edu-reader-title">{loc.title}</h2>
          <p className="edu-reader-desc">{loc.shortDescription}</p>

          {loc.unavailableNotice && (
            <div className="reminder-safety-banner">
              <span>{loc.unavailableNotice}</span>
            </div>
          )}

          <div className="edu-reader-body">
            {(loc.content || []).map((para, idx) => (
              <p key={idx}>{para}</p>
            ))}
          </div>

          {(loc.keyTakeaways || []).length > 0 && (
            <div className="edu-takeaways-box">
              <h3>{language === "ta" ? "முக்கிய குறிப்புகள்" : "Key Takeaways"}</h3>
              <ul>
                {loc.keyTakeaways.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="edu-sources-box">
            <strong>Source Organization:</strong> {selectedArticle.sourceOrganization}
            {(selectedArticle.referenceLinks || []).length > 0 && (
              <div className="edu-ref-links">
                {(selectedArticle.referenceLinks || []).map((ref, idx) => (
                  <a
                    key={idx}
                    href={ref.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="community-btn-secondary"
                  >
                    {ref.label} ↗
                  </a>
                ))}
              </div>
            )}
          </div>

          <p className="edu-medical-disclaimer">
            Educational public-health information only. Does not replace professional medical
            advice, diagnosis, or treatment.
          </p>
        </article>
      </div>
    );
  }

  return (
    <div className="community-section-block edu-theme-block">
      <div className="community-section-header">
        <div>
          <h3>{t("education.title")}</h3>
          <p className="community-section-subtitle">
            Curated public-health information in English and Tamil from official health
            organizations.
          </p>
        </div>

        <div className="edu-lang-switch" role="group" aria-label="Select library language">
          <button
            type="button"
            className="community-btn-secondary"
            onClick={() => setShowOfflineManager((v) => !v)}
          >
            Offline Library ({offlineArticles.length})
          </button>
          <button
            type="button"
            className={`community-filter-pill ${language === "en" ? "active" : ""}`}
            onClick={() => setLanguage("en")}
          >
            English
          </button>
          <button
            type="button"
            className={`community-filter-pill ${language === "ta" ? "active" : ""}`}
            onClick={() => setLanguage("ta")}
          >
            தமிழ் (Tamil)
          </button>
        </div>
      </div>

      {!isOnline && (
        <div className="community-rejection-note">
          Offline Mode Active: Showing only educational articles you explicitly saved for offline
          reading. Private medical records and live features require internet connectivity.
        </div>
      )}

      {offlineNotice && <p className="community-confirmed-chip">{offlineNotice}</p>}

      {showOfflineManager && (
        <div className="timeline-details-box">
          <div className="community-item-top">
            <strong>Offline Storage Management ({offlineArticles.length} saved)</strong>
            <div className="community-item-actions">
              {offlineArticles.length > 0 && (
                <button
                  type="button"
                  className="community-btn-danger"
                  onClick={handleClearOffline}
                >
                  Clear All Saved
                </button>
              )}
              <button
                type="button"
                className="community-btn-ghost"
                onClick={() => setShowOfflineManager(false)}
              >
                Close
              </button>
            </div>
          </div>
          {offlineArticles.length === 0 ? (
            <p className="community-hint-text">
              No articles saved for offline reading yet. Click &quot;Save Offline&quot; on any guide.
            </p>
          ) : (
            offlineArticles.map((oa) => (
              <div key={oa.id} className="community-item-top">
                <span>
                  {oa.translations?.[language]?.title || oa.translations?.en?.title} (Saved{" "}
                  {new Date(oa.savedAt).toLocaleDateString()})
                </span>
                <button
                  type="button"
                  className="community-btn-ghost"
                  onClick={() => handleToggleOfflineSave(oa)}
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
      )}

      <div className="reminder-safety-banner">
        <span>
          Educational Notice: Articles provide general public-health awareness and do not replace
          professional medical advice, diagnosis, or treatment.
        </span>
      </div>

      <div className="edu-search-row">
        <input
          type="text"
          className="community-input"
          placeholder={
            language === "ta"
              ? "தலைப்பு அல்லது வகையைத் தேடுங்கள்..."
              : "Search health topics, nutrition, hygiene, or first aid..."
          }
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="community-filter-pills" role="tablist" aria-label="Filter articles by category">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`community-filter-pill ${category === cat ? "active" : ""}`}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {error && <p className="community-error-text">{error}</p>}

      {loading ? (
        <div className="timeline-skeleton-list" aria-busy="true">
          <div className="timeline-skeleton-card" />
          <div className="timeline-skeleton-card" />
        </div>
      ) : (
        <>
          {category === "All" && !search.trim() && featuredArticles.length > 0 && (
            <div className="community-subsection">
              <h4 className="community-subheading">Featured Guides</h4>
              <div className="community-cards-list">
                {featuredArticles.map((art) => {
                  const loc = getLocalized(art, language);
                  return (
                    <div key={art.id} className="community-item-card edu-featured-card">
                      <div className="community-item-top">
                        <span className="timeline-type-tag type-appointment">{art.category}</span>
                        <span className="community-item-timestamp">
                          {loc.readingTimeMinutes || 3} min
                        </span>
                      </div>
                      <h4 className="community-item-title">{loc.title}</h4>
                      <p className="community-item-reason">{loc.shortDescription}</p>
                      <div className="community-item-footer">
                        <span className="community-item-timestamp">
                          {offlineMap.has(art.id) ? "✓ Available Offline" : art.sourceOrganization}
                        </span>
                        <div className="community-item-actions">
                          <button
                            type="button"
                            className="community-btn-ghost"
                            onClick={() => handleToggleOfflineSave(art)}
                          >
                            {offlineMap.has(art.id) ? "Remove Offline" : "Save Offline"}
                          </button>
                          <button
                            type="button"
                            className="community-btn-primary"
                            onClick={() => setSelectedArticleId(art.id)}
                          >
                            Read Guide →
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="community-subsection">
            <h4 className="community-subheading">
              {category === "All" ? "All Reviewed Articles" : category} ({filteredArticles.length})
            </h4>
            {filteredArticles.length === 0 ? (
              <div className="community-empty-state">
                No educational articles match your current search or category filter.
              </div>
            ) : (
              <div className="community-cards-list">
                {filteredArticles.map((art) => {
                  const loc = getLocalized(art, language);
                  return (
                    <div key={art.id} className="community-item-card">
                      <div className="community-item-top">
                        <span className="timeline-type-tag type-health_record">{art.category}</span>
                        <span className="community-item-timestamp">
                          Reviewed {art.lastReviewed}
                        </span>
                      </div>
                      <h4 className="community-item-title">{loc.title}</h4>
                      <p className="community-item-reason">{loc.shortDescription}</p>
                      <div className="community-item-footer">
                        <span className="community-item-timestamp">
                          {offlineMap.has(art.id)
                            ? "✓ Available Offline"
                            : `${loc.readingTimeMinutes || 3} min read`}
                        </span>
                        <div className="community-item-actions">
                          <button
                            type="button"
                            className="community-btn-ghost"
                            onClick={() => handleToggleOfflineSave(art)}
                          >
                            {offlineMap.has(art.id) ? "Remove Offline" : "Save Offline"}
                          </button>
                          <button
                            type="button"
                            className="community-btn-secondary"
                            onClick={() => setSelectedArticleId(art.id)}
                          >
                            Read Article →
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
