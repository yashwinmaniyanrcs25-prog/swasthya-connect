import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import en from "./translations/en.js";
import ta from "./translations/ta.js";

const STORAGE_KEY = "swasthya_language";
const DICTIONARIES = { en, ta };

export const SUPPORTED_LANGUAGES = [
  { code: "en", label: "English", nativeLabel: "English", shortLabel: "EN" },
  { code: "ta", label: "Tamil", nativeLabel: "தமிழ்", shortLabel: "தமிழ்" },
];

function getInitialLanguage() {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "ta") return saved;
  } catch {
    // Ignore storage access errors (private mode, sandboxed iframe, etc.)
  }
  return "en";
}

function getNestedValue(obj, key) {
  if (!obj || typeof key !== "string") return undefined;
  const parts = key.split(".");
  let current = obj;
  for (let i = 0; i < parts.length; i += 1) {
    if (current === null || current === undefined || typeof current !== "object") {
      return undefined;
    }
    current = current[parts[i]];
  }
  return current;
}

function interpolate(template, vars) {
  if (typeof template !== "string" || !vars) return template;
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, token) => {
    const val = vars[token];
    return val === undefined || val === null ? "" : String(val);
  });
}

export function translateKey(language, key, vars) {
  const dict = DICTIONARIES[language] || DICTIONARIES.en;
  let value = getNestedValue(dict, key);
  if (value === undefined && language !== "en") {
    if (typeof import.meta !== "undefined" && import.meta.env?.DEV) {
      console.warn(`[i18n] Missing "${language}" translation for key: ${key}`);
    }
    value = getNestedValue(DICTIONARIES.en, key);
  }
  if (value === undefined) {
    if (typeof import.meta !== "undefined" && import.meta.env?.DEV && vars?.defaultValue === undefined) {
      console.warn(`[i18n] Unknown translation key: ${key}`);
    }
    return vars?.defaultValue !== undefined ? interpolate(vars.defaultValue, vars) : key;
  }
  return typeof value === "string" ? interpolate(value, vars) : value;
}

const LanguageContext = createContext({
  language: "en",
  isTamil: false,
  setLanguage: () => {},
  toggleLanguage: () => {},
  t: (key, vars) => translateKey("en", key, vars),
});

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(getInitialLanguage);

  const setLanguage = useCallback((nextLang) => {
    const normalized = nextLang === "ta" ? "ta" : "en";
    setLanguageState(normalized);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, normalized);
      } catch {
        // Ignore storage write errors
      }
    }
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguageState((prev) => {
      const next = prev === "ta" ? "en" : "ta";
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // Ignore storage write errors
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = language;
      document.documentElement.setAttribute("data-lang", language);
    }
  }, [language]);

  const t = useCallback((key, vars) => translateKey(language, key, vars), [language]);

  const value = useMemo(
    () => ({
      language,
      isTamil: language === "ta",
      setLanguage,
      toggleLanguage,
      t,
    }),
    [language, setLanguage, toggleLanguage, t]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}
