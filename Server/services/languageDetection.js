const TAMIL_SCRIPT_REGEX = /[\u0B80-\u0BFF]/g;

const EXPLICIT_ENGLISH_REQUEST =
  /\b(explain|reply|respond|answer|write|say|speak|translate)\s+(this|that|it|everything|all)?\s*(in|to)\s+english\b|\bin\s+english\s*(please|pls)?\s*[.!?]*$/i;

const EXPLICIT_TAMIL_REQUEST =
  /\b(explain|reply|respond|answer|write|say|speak)\s+(this|that|it|everything|all)?\s*(in|to)\s+tamil\b|தமிழில்\s*(சொல்லு|சொல்லுங்கள்|பதில்|விளக்கு)/i;

const EXPLICIT_THANGLISH_REQUEST =
  /\b(explain|reply|respond|answer|write|say|speak)\s+(this|that|it|everything|all)?\s*(in|to)\s+thanglish\b|\bthanglish\s*(la|le)\s*(sollu|sollunga|pesunga)/i;

const THANGLISH_WORDS = new Set([
  "enakku", "enaku", "en", "enna", "ennaku", "ungalukku", "ungaluku", "unakku", "unaku",
  "naan", "nan", "naanga", "namma", "avanga", "avar", "avan", "aval",
  "irukku", "iruku", "irukka", "irukkaa", "irukke", "irukinga", "irukeenga", "irundhuchu", "irundhadhu",
  "illa", "illai", "illaya", "illaye",
  "rendu", "moonu", "naalu", "anju", "oru", "evlo", "evalo", "eppo", "epdi", "eppadi", "enga", "yen",
  "naala", "naal", "naalaga", "naalaiku", "innaiku", "inniku", "nethu", "munnadi",
  "thala", "thalai", "thalaivali", "thalavali", "vali", "valikuthu", "valikkuthu", "valikudhu", "valikkudhu",
  "kaichal", "kaaychal", "katchal", "kaychal", "sali", "irumal", "vayiru", "vayithu", "neruppu",
  "moochu", "muchu", "vida", "vidala", "mudiyala", "mudiyale", "mudiyavillai", "kashtama", "kastama",
  "nenju", "ratham", "raththam", "nikkama", "nikkala", "varudhu", "varuthu", "poguthu", "pogudhu",
  "mayangi", "mayakkam", "vizhundhuten", "vilundhuten", "vizhundhen", "vilundhen",
  "pechu", "kulari", "kularuthu", "kularudhu",
  "romba", "konjam", "adhigam", "adhigama", "kammi", "seri", "aama", "aamaa", "puriyudhu", "puriyala",
  "theriyala", "theriyum", "therinjika", "kekkuren", "ketkuren", "sollu", "sollunga", "paaru", "paarunga",
  "pannunga", "pannirukken", "pannirukeengala", "aachu", "aagudhu", "aagudha", "aagum",
  "pathi", "kooda", "mattum", "matum", "illaati", "illana", "appo", "apram", "appuram",
  "nalla", "nalladhu", "ketta", "sariyana", "thanni", "saapadu", "saapda", "thoongala",
  "kudikala", "kudicha", "vomit", "vanthi", "vaanthi", "kalutha", "kalthu", "kaal", "kai", "kannu",
  "paambu", "pambu", "kadichiduchu", "kadichiruchu", "kadi",
]);

const THANGLISH_PHRASE_PATTERNS = [
  /\b(light|mild|severe|heavy|romba|konjam)\s+ah\b/i,
  /\b[a-z]+(kkuthu|kudhu|uthu|udhu|unga|eenga|ten|chen|laam)\b/i,
  /\b(thala\s+vali|moochu\s+vida|nenju\s+vali|vayiru\s+vali|pechu\s+kulari|ratham\s+varudhu)\b/i,
];

export const LANGUAGE_LABELS = {
  english: "English",
  tamil: "தமிழ்",
  thanglish: "Thanglish",
};

export function detectLanguageFromText(text) {
  const trimmed = (text || "").trim();
  if (!trimmed) {
    return { language: "english", label: LANGUAGE_LABELS.english, explicitSwitch: false, mixed: false };
  }

  // 1. Explicit language switch requests
  if (EXPLICIT_ENGLISH_REQUEST.test(trimmed)) {
    return { language: "english", label: LANGUAGE_LABELS.english, explicitSwitch: true, mixed: false };
  }
  if (EXPLICIT_THANGLISH_REQUEST.test(trimmed)) {
    return { language: "thanglish", label: LANGUAGE_LABELS.thanglish, explicitSwitch: true, mixed: false };
  }
  if (EXPLICIT_TAMIL_REQUEST.test(trimmed)) {
    return { language: "tamil", label: LANGUAGE_LABELS.tamil, explicitSwitch: true, mixed: false };
  }

  // 2. Tamil Unicode script
  const tamilMatches = trimmed.match(TAMIL_SCRIPT_REGEX) || [];
  if (tamilMatches.length >= 2) {
    const latinWords = trimmed.match(/[a-zA-Z]{2,}/g) || [];
    return {
      language: "tamil",
      label: LANGUAGE_LABELS.tamil,
      explicitSwitch: false,
      mixed: latinWords.length > 0,
    };
  }

  // 3. Thanglish (Tamil written in Roman characters)
  const words = trimmed
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  let thanglishHits = 0;
  let englishOnlyHits = 0;

  for (const word of words) {
    if (THANGLISH_WORDS.has(word)) {
      thanglishHits += 1;
    } else if (word.length >= 2) {
      englishOnlyHits += 1;
    }
  }

  const phraseHits = THANGLISH_PHRASE_PATTERNS.filter((pattern) => pattern.test(trimmed)).length;

  if (thanglishHits >= 1 || phraseHits >= 1) {
    return {
      language: "thanglish",
      label: LANGUAGE_LABELS.thanglish,
      explicitSwitch: false,
      mixed: englishOnlyHits > 0,
    };
  }

  return {
    language: "english",
    label: LANGUAGE_LABELS.english,
    explicitSwitch: false,
    mixed: false,
  };
}

/**
 * Detects the active language for the current turn, preserving the user's
 * conversation language on short/ambiguous follow-ups (e.g. "Moderate", "2 days", "Yes").
 */
export function detectConversationLanguage(message, history = []) {
  const current = detectLanguageFromText(message);
  if (current.explicitSwitch || current.language !== "english") {
    return current;
  }

  const words = (message || "").trim().split(/\s+/).filter(Boolean);
  const isShortFollowUp = words.length <= 3;

  if (isShortFollowUp && Array.isArray(history) && history.length > 0) {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const turn = history[i];
      if (!turn) continue;
      if (turn.language && LANGUAGE_LABELS[turn.language]) {
        return {
          language: turn.language,
          label: LANGUAGE_LABELS[turn.language],
          explicitSwitch: false,
          mixed: current.mixed,
        };
      }
      if (typeof turn.content === "string") {
        const inferred = detectLanguageFromText(turn.content);
        if (inferred.language !== "english") {
          return inferred;
        }
      }
    }
  }

  return current;
}
