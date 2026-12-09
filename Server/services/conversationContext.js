import { detectConversationLanguage } from "./languageDetection.js";

const PROGRAMMING_TERMS =
  /\b(python|javascript|typescript|java|c\+\+|rust|golang|html|css|react|node\.?js|express|sql|database|compiler|syntax|traceback|stack\s*trace|exception|debug|debugging|algorithm|function|variable|coding|programming|software|code|api|json|git|github|npm)\b/i;

const CLEAR_MEDICAL_CONTEXT =
  /\b(snake|reptile|fang|venom|venomous|bleeding|blood|wound|swelling|swollen|pain|painful|fever|headache|cough|cold|rash|itch|nausea|vomit|dizzy|doctor|hospital|clinic|phc|symptom|injury|bite\s+mark|skin|leg|arm|hand|foot|finger|toe|kaichal|kaaychal|thala\s*vali|thalavali|vali|valikkuthu|moochu|nenju|vayiru|sali|irumal|ratham|paambu|pambu|kadi)\b|காய்ச்சல்|தலைவலி|இருமல்|சளி|வலி|பாம்பு|மருத்துவர்|மருத்துவமனை|ரத்தம்|மூச்சு|நெஞ்சு/i;

const AMBIGUOUS_PYTHON_BITE =
  /\bpython\b.*\b(bite|kadi|kadichiduchu|kadichiruchu)\b|\b(bite|kadi|kadichiduchu|kadichiruchu)\b.*\bpython\b/i;

const EXPLICIT_PROGRAMMING_CLARIFICATION =
  /\b(python\s+programming|programming|coding|software|code|not\s+a\s+snake|not\s+an\s+animal|pathi\s+kekkuren|pathi\s+ketkuren)\b|பற்றி\s*(கேட்கிறேன்|கேக்கிறேன்)/i;

const UNRELATED_NON_MEDICAL_PATTERNS = [
  /^\s*(what('?s|\s+is)\s+the\s+weather|weather\s+(forecast|today|tomorrow)|how('?s|\s+is)\s+the\s+weather)\b/i,
  /^\s*(what\s+time\s+is\s+it|what('?s|\s+is)\s+the\s+time|what\s+is\s+today'?s\s+date)\b/i,
  /^\s*(tell\s+me\s+a\s+joke|who\s+won|cricket\s+score|football\s+score|stock\s+price|translate\s+this)\b/i,
  /\b(innaiku|inniku|today)\s+weather\s+(epdi|eppadi)\b/i,
  /வானிலை\s*(எப்படி|என்ன)/,
];

const LOCALIZED_CLARIFICATION = {
  english: {
    summary:
      "Your message could mean two very different things, so I want to check before giving any health guidance.",
    follow_up_question:
      "Could you clarify: were you bitten by a physical snake/animal, or are you referring to Python programming?",
  },
  tamil: {
    summary:
      "நீங்கள் குறிப்பிட்ட செய்தி இரண்டு வெவ்வேறு அர்த்தங்களைத் தரக்கூடியதாக உள்ளது. மருத்துவத் தகவல் தருவதற்கு முன் தெளிவுபடுத்த விரும்புகிறேன்.",
    follow_up_question:
      "தயவுசெய்து தெளிவுபடுத்துங்கள்: இது பாம்பு கடியைப் பற்றியதா, அல்லது Python programming பற்றியதா?",
  },
  thanglish: {
    summary:
      "Neenga sonna message-ku rendu different meaning irukku, adhanaala health guidance tharadhukku munnadi confirm panna virumburen.",
    follow_up_question:
      "Konjam clarify pannunga: ungalai unmaiyana paambu/animal kadichiducha, illa Python programming pathi solreengala?",
  },
};

const LOCALIZED_PROGRAMMING_OOS = {
  english: {
    summary:
      "Thanks for clarifying — that sounds like a programming or technical topic rather than a medical concern. I'm Swasthya AI, a health-information assistant, so I don't provide coding support.",
    follow_up_question:
      "If you have any health symptoms or medical questions, feel free to share them anytime.",
  },
  tamil: {
    summary:
      "தெளிவுபடுத்தியதற்கு நன்றி — இது மருத்துவப் பிரச்சினை அல்ல, கணினி நிரலாக்கம் (programming) தொடர்பான விஷயம். நான் ஸ்வஸ்தியா AI, உடல்நலம் குறித்த பொதுத் தகவல்களை மட்டுமே வழங்கும் உதவியாளர்.",
    follow_up_question:
      "உடல்நலம் அல்லது அறிகுறிகள் தொடர்பான கேள்விகள் இருந்தால் தயங்காமல் கேளுங்கள்.",
  },
  thanglish: {
    summary:
      "Clarify pannadhukku nandri — idhu medical problem illa, programming/coding pathiyadhu. Naan Swasthya AI, health information help mattum dhaan tharuven; coding support panna mudiyadhu.",
    follow_up_question:
      "Ungalukku edhavadhu health symptoms illa wellness questions irundha eppo venumnaalum kelunga.",
  },
};

const LOCALIZED_UNRELATED_OOS = {
  english: {
    summary:
      "I'm Swasthya AI, a health-information assistant, so I can't check live weather or answer non-health questions. I haven't treated this as a medical symptom.",
    follow_up_question:
      "Would you like help with any health symptoms or general wellness questions?",
  },
  tamil: {
    summary:
      "நான் ஸ்வஸ்தியா AI, உடல்நலத் தகவல்களை வழங்கும் உதவியாளர். வானிலை அல்லது உடல்நலம் சாராத கேள்விகளுக்கு என்னால் பதில் அளிக்க முடியாது; இதை மருத்துவ அறிகுறியாக எடுத்துக்கொள்ளவில்லை.",
    follow_up_question:
      "உங்களுக்கு உடல்நலம் தொடர்பான ஏதேனும் கேள்விகள் உள்ளதா?",
  },
  thanglish: {
    summary:
      "Naan Swasthya AI, health-information assistant mattum dhaan. Weather illa non-health questions-ku ennala answer panna mudiyadhu; idha medical symptom-ah eduthukkala.",
    follow_up_question:
      "Ungalukku edhavadhu health symptoms illa general health questions irukka?",
  },
};

/**
 * Classifies whether a message is ambiguous, clearly non-medical/programming,
 * or a health-related query, and filters conversation history so unrelated
 * topics are not carried forward.
 */
export function analyzeConversationContext(message, history = [], detectedLangInfo = null) {
  const text = (message || "").trim();
  const langInfo = detectedLangInfo || detectConversationLanguage(text, history);
  const lang = langInfo.language || "english";

  // 1. Ambiguous "python bite" without clear medical/animal context
  if (
    AMBIGUOUS_PYTHON_BITE.test(text) &&
    !EXPLICIT_PROGRAMMING_CLARIFICATION.test(text) &&
    !CLEAR_MEDICAL_CONTEXT.test(text)
  ) {
    const copy = LOCALIZED_CLARIFICATION[lang] || LOCALIZED_CLARIFICATION.english;
    return {
      handledLocally: true,
      responseType: "clarification",
      languageInfo: langInfo,
      reply: {
        response_type: "clarification",
        summary: copy.summary,
        possible_explanations: [],
        warning_signs: [],
        urgency: "none",
        recommended_actions: [],
        safe_precautions: [],
        follow_up_question: copy.follow_up_question,
        disclaimer: "",
      },
    };
  }

  // 2. Explicit programming clarification or pure programming question without medical context
  if (
    (EXPLICIT_PROGRAMMING_CLARIFICATION.test(text) || PROGRAMMING_TERMS.test(text)) &&
    !CLEAR_MEDICAL_CONTEXT.test(text.replace(/\bnot\s+a\s+snake\b/gi, ""))
  ) {
    const copy = LOCALIZED_PROGRAMMING_OOS[lang] || LOCALIZED_PROGRAMMING_OOS.english;
    return {
      handledLocally: true,
      responseType: "out_of_scope",
      languageInfo: langInfo,
      reply: {
        response_type: "out_of_scope",
        summary: copy.summary,
        possible_explanations: [],
        warning_signs: [],
        urgency: "none",
        recommended_actions: [],
        safe_precautions: [],
        follow_up_question: copy.follow_up_question,
        disclaimer: "",
      },
    };
  }

  // 3. Clearly unrelated non-medical queries (e.g., weather, time, sports)
  if (
    UNRELATED_NON_MEDICAL_PATTERNS.some((pattern) => pattern.test(text)) &&
    !CLEAR_MEDICAL_CONTEXT.test(text)
  ) {
    const copy = LOCALIZED_UNRELATED_OOS[lang] || LOCALIZED_UNRELATED_OOS.english;
    return {
      handledLocally: true,
      responseType: "out_of_scope",
      languageInfo: langInfo,
      reply: {
        response_type: "out_of_scope",
        summary: copy.summary,
        possible_explanations: [],
        warning_signs: [],
        urgency: "none",
        recommended_actions: [],
        safe_precautions: [],
        follow_up_question: copy.follow_up_question,
        disclaimer: "",
      },
    };
  }

  // 4. Filter out non-medical / clarification turns from history when starting or continuing a health topic
  const filteredHistory = filterRelevantHistory(history);

  return {
    handledLocally: false,
    responseType: "medical_guidance",
    languageInfo: langInfo,
    relevantHistory: filteredHistory,
  };
}

/**
 * Keeps only relevant health-related turns in history and drops
 * out-of-scope or programming turns so they don't pollute new health topics.
 */
export function filterRelevantHistory(history = []) {
  if (!Array.isArray(history)) {
    return [];
  }

  const relevant = [];
  for (const turn of history) {
    if (!turn || typeof turn.content !== "string") continue;
    const content = turn.content.trim();
    if (!content) continue;

    const isOutOfScopeTurn =
      turn.responseType === "out_of_scope" ||
      turn.responseType === "clarification" ||
      (PROGRAMMING_TERMS.test(content) && !CLEAR_MEDICAL_CONTEXT.test(content.replace(/\bnot\s+a\s+snake\b/gi, ""))) ||
      UNRELATED_NON_MEDICAL_PATTERNS.some((p) => p.test(content));

    if (isOutOfScopeTurn) {
      continue;
    }

    relevant.push({
      role: turn.role,
      content,
    });
  }

  return relevant;
}
