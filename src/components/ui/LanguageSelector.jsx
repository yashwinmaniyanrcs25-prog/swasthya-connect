import { useLanguage, SUPPORTED_LANGUAGES } from "../../i18n/LanguageContext.jsx";
import "./LanguageSelector.css";

export default function LanguageSelector({ compact = false, className = "" }) {
  const { language, setLanguage, t } = useLanguage();

  return (
    <div
      className={`sc-lang-selector ${compact ? "sc-lang-selector--compact" : ""} ${className}`.trim()}
      role="group"
      aria-label={t("nav.languageSelector")}
    >
      <svg
        className="sc-lang-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
      <div className="sc-lang-options">
        {SUPPORTED_LANGUAGES.map((opt) => {
          const active = language === opt.code;
          return (
            <button
              key={opt.code}
              type="button"
              className={`sc-lang-btn ${active ? "active" : ""}`}
              onClick={() => setLanguage(opt.code)}
              aria-pressed={active}
              aria-label={
                opt.code === "ta"
                  ? t("nav.switchToTamil")
                  : t("nav.switchToEnglish")
              }
              title={opt.nativeLabel}
            >
              {compact ? opt.shortLabel : opt.nativeLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
}
