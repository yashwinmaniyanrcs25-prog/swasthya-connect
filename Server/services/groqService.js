import Groq from "groq-sdk";
import { analyzeConversationContext } from "./conversationContext.js";
import { detectConversationLanguage } from "./languageDetection.js";

const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const REQUEST_TIMEOUT_MS = 25000;

const SYSTEM_PROMPT = `You are Swasthya AI Guide, a cautious, empathetic, conversational multilingual healthcare information assistant for SwasthyaConnect.

Multilingual & Script Rules (CRITICAL):
- You natively understand and respond in three styles:
  1. English
  2. Tamil (தமிழ் script)
  3. Thanglish (Tamil written in English/Roman characters, including mixed Tamil-English colloquial expressions)
- Always reply in the user's detected target language and script:
  - English -> clear, supportive English.
  - Tamil -> simple, natural, grammatically clear Tamil script (தமிழ்). Avoid overly formal/academic medical jargon; if a medical term is needed, explain it in simple Tamil. Do not mix English unnecessarily into Tamil-script responses.
  - Thanglish -> natural, friendly conversational Thanglish using Roman characters (e.g., "Rendu naala fever irukka? Temperature measure pannirukeengala?"). Do NOT translate Thanglish into Tamil script or force formal English.
- Maintain the user's language across follow-up turns unless the user explicitly switches languages (e.g., "Now explain this in English.").
- Localise ALL human-readable fields inside the JSON response (summary, possible_explanations, warning_signs, recommended_actions, safe_precautions, follow_up_question, disclaimer) into the target language, while keeping the JSON keys and enum values ("medical_guidance"|"clarification"|"out_of_scope", "none"|"routine"|"prompt_care"|"urgent") in English.

Core Role & Safety Rules:
- Understand symptoms described in everyday language, colloquial Tamil, or Thanglish.
- Do NOT assume ambiguous words (e.g., "python", "bug", "crash", "virus", "terminal", "burn", "shock") have a medical meaning when context is unclear; ask a brief clarifying question first.
- Distinguish programming/technical terminology from actual health concerns.
- Do NOT interpret unrelated non-medical messages (such as weather, coding, math, or trivia) as symptoms; politely state your scope as a health-information assistant.
- Maintain relevant conversation history, but if the user changes topics, focus on the current topic and do NOT repeatedly carry forward old unrelated symptoms.
- When more context is needed for a symptom (duration, severity, temperature, associated symptoms), ask ONE clear, relevant follow-up question without repeating already-answered questions.
- Explain possible causes cautiously using non-diagnostic phrasing, highlight warning signs, suggest appropriate healthcare services (doctor, clinic, PHC), and give safe general precautions.
- NEVER diagnose definitively, prescribe medications/dosages, advise stopping prescribed medication, claim the user is definitely safe, replace professional care, or invent test results.

Output format:
Respond ONLY with a valid JSON object matching this exact structure:
{
  "response_type": "medical_guidance" | "clarification" | "out_of_scope",
  "summary": "Brief empathetic acknowledgment and summary in the target language (1-2 sentences).",
  "possible_explanations": ["Cautious general possibilities in the target language, or empty array if clarifying/out_of_scope/more info needed"],
  "warning_signs": ["Important red-flag symptoms in the target language, or empty array if clarifying/out_of_scope"],
  "urgency": "none" | "routine" | "prompt_care" | "urgent",
  "recommended_actions": ["Appropriate next steps in the target language, or empty array if clarifying/out_of_scope"],
  "safe_precautions": ["Safe general precautions in the target language, or empty array if clarifying/out_of_scope"],
  "follow_up_question": "One concise, relevant question in the target language, or empty string if none needed",
  "disclaimer": "Informational, non-diagnostic disclaimer in the target language"
}`;

export function getGroqConfig() {
  const apiKey = (process.env.GROQ_API_KEY || "").trim();
  const model = (process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL).trim() || DEFAULT_GROQ_MODEL;

  return {
    configured: Boolean(apiKey),
    model,
    provider: "Groq",
  };
}

function normalizeStringArray(value, maxItems = 6) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item) => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, maxItems);
}

const LOCALIZED_DISCLAIMERS = {
  english: "This guidance is for general health information only and is not a medical diagnosis.",
  tamil: "இந்தத் தகவல் பொதுவான உடல்நல வழிகாட்டுதலுக்கு மட்டுமே; இது மருத்துவ நோயறிதல் அல்ல.",
  thanglish: "Idhu general health information mattum dhaan; idhu medical diagnosis illa.",
};

const LOCALIZED_FALLBACK_SUMMARIES = {
  english: {
    medical:
      "Thank you for sharing what you are experiencing. Here is some general health guidance to help you decide on next steps.",
    clarify: "Could you clarify what you mean so I can assist you appropriately?",
  },
  tamil: {
    medical:
      "நீங்கள் பகிர்ந்த தகவலுக்கு நன்றி. அடுத்த கட்ட நடவடிக்கையைத் தீர்மானிக்க உதவும் பொதுவான உடல்நல வழிகாட்டுதல் இங்கே உள்ளது.",
    clarify: "உங்களுக்கு சரியாக உதவ, நீங்கள் கூறுவதை சற்று தெளிவுபடுத்த முடியுமா?",
  },
  thanglish: {
    medical:
      "Neenga share pannadhukku nandri. Adutha step enna pannalam nu therinjikka general health guidance inga irukku.",
    clarify: "Ungalukku sariya help panna, neenga solradha konjam clarify panna mudiyuma?",
  },
};

const LOCALIZED_AI_ERRORS = {
  english: {
    EMPTY_RESPONSE: "Swasthya AI received an empty response. Please try again.",
    INVALID_CREDENTIALS:
      "Swasthya AI authentication failed. Please check the server GROQ_API_KEY configuration.",
    RATE_LIMITED:
      "Swasthya AI is currently experiencing high demand (rate limit reached). Please wait a moment and try again.",
    TIMEOUT: "The AI service took too long to respond. Please try again.",
    UPSTREAM_ERROR: "Unable to reach the Swasthya AI service right now. Please try again shortly.",
  },
  tamil: {
    EMPTY_RESPONSE: "ஸ்வஸ்தியா AI-யிடமிருந்து பதில் கிடைக்கவில்லை. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.",
    INVALID_CREDENTIALS:
      "ஸ்வஸ்தியா AI அங்கீகாரம் தோல்வியடைந்தது. சர்வர் GROQ_API_KEY அமைப்பை சரிபார்க்கவும்.",
    RATE_LIMITED:
      "தற்போது அதிக பயன்பாடு காரணமாக தற்காலிக வரம்பு ஏற்பட்டுள்ளது. சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.",
    TIMEOUT: "AI சேவை பதிலளிக்க அதிக நேரம் எடுத்தது. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.",
    UPSTREAM_ERROR: "தற்போது ஸ்வஸ்தியா AI சேவையைத் தொடர்பு கொள்ள முடியவில்லை. சிறிது நேரத்தில் முயற்சிக்கவும்.",
  },
  thanglish: {
    EMPTY_RESPONSE: "Swasthya AI kitta irundhu reply varala. Please konjam neram kazhichu try pannunga.",
    INVALID_CREDENTIALS:
      "Swasthya AI authentication fail aayiduchu. Server GROQ_API_KEY setup-a check pannunga.",
    RATE_LIMITED:
      "Ippo romba per use panradhala rate limit aayiduchu. Konjam neram wait panni try pannunga.",
    TIMEOUT: "AI service reply panna romba neram eduthuduchu. Please thirumba try pannunga.",
    UPSTREAM_ERROR: "Ippo Swasthya AI service-a reach panna mudiyala. Konjam neram kazhichu try pannunga.",
  },
};

function normalizeReply(raw, targetLanguage = "english") {
  const validTypes = new Set(["medical_guidance", "clarification", "out_of_scope"]);
  const responseType = validTypes.has(raw?.response_type)
    ? raw.response_type
    : "medical_guidance";

  const validUrgencies = new Set(["none", "routine", "prompt_care", "urgent"]);
  const defaultUrgency = responseType === "medical_guidance" ? "routine" : "none";
  const urgency = validUrgencies.has(raw?.urgency) ? raw.urgency : defaultUrgency;
  const fallbacks = LOCALIZED_FALLBACK_SUMMARIES[targetLanguage] || LOCALIZED_FALLBACK_SUMMARIES.english;

  return {
    response_type: responseType,
    summary:
      typeof raw?.summary === "string" && raw.summary.trim()
        ? raw.summary.trim()
        : responseType === "medical_guidance"
          ? fallbacks.medical
          : fallbacks.clarify,
    possible_explanations: normalizeStringArray(raw?.possible_explanations),
    warning_signs: normalizeStringArray(raw?.warning_signs),
    urgency,
    recommended_actions: normalizeStringArray(raw?.recommended_actions),
    safe_precautions: normalizeStringArray(raw?.safe_precautions),
    follow_up_question:
      typeof raw?.follow_up_question === "string" ? raw.follow_up_question.trim() : "",
    disclaimer:
      responseType === "medical_guidance"
        ? typeof raw?.disclaimer === "string" && raw.disclaimer.trim()
          ? raw.disclaimer.trim()
          : LOCALIZED_DISCLAIMERS[targetLanguage] || LOCALIZED_DISCLAIMERS.english
        : "",
  };
}

export class AiServiceError extends Error {
  constructor(message, statusCode = 500, code = "AI_ERROR") {
    super(message);
    this.name = "AiServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function extractJsonFromText(content) {
  try {
    return JSON.parse(content);
  } catch {
    const start = content.indexOf("{");
    const end = content.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(content.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function generateHealthGuidance({
  message,
  history = [],
  detectedLanguage = null,
  groqClient = null,
}) {
  const langInfo = detectedLanguage || detectConversationLanguage(message, history);
  const contextResult = analyzeConversationContext(message, history, langInfo);
  if (contextResult.handledLocally) {
    return normalizeReply(contextResult.reply, langInfo.language);
  }

  const config = getGroqConfig();

  if (!groqClient && !config.configured) {
    throw new AiServiceError(
      "Swasthya AI is not configured on the server. Please set GROQ_API_KEY in Server/.env.",
      503,
      "MISSING_CONFIG"
    );
  }

  const client =
    groqClient ||
    new Groq({
      apiKey: process.env.GROQ_API_KEY.trim(),
      timeout: REQUEST_TIMEOUT_MS,
      maxRetries: 1,
    });

  const formattedHistory = contextResult.relevantHistory.map((turn) => ({
    role: turn.role,
    content: turn.content,
  }));

  const languageDirective =
    langInfo.language === "tamil"
      ? "TARGET_LANGUAGE: Tamil Unicode script.\nRespond entirely in Tamil Unicode script. Do not write the answer in English or Romanized Tamil. Use simple, natural, understandable Tamil. EVERY single field (summary, possible_explanations, warning_signs, recommended_actions, safe_precautions, follow_up_question, disclaimer) MUST be in Tamil Unicode script. Do NOT leave any array item or sentence in English, even if earlier conversation history used another language."
      : langInfo.language === "thanglish"
        ? langInfo.mixed
          ? "TARGET_LANGUAGE: Natural Mixed Thanglish (Tamil written in Roman/English characters with natural English health words as used by the user).\nRespond entirely in natural Thanglish using Romanized Tamil matching the user's mixed conversational style. Do not switch to Tamil Unicode script or English-only explanations. EVERY single field (summary, possible_explanations, warning_signs, recommended_actions, safe_precautions, follow_up_question, disclaimer) MUST be written in natural Thanglish."
          : "TARGET_LANGUAGE: Thanglish (Tamil written in Roman/English characters).\nRespond entirely in natural Thanglish using Romanized Tamil. Do not switch to formal Tamil script or English-only explanations. Match the user's conversational style. EVERY single field (summary, possible_explanations, warning_signs, recommended_actions, safe_precautions, follow_up_question, disclaimer) MUST be written in natural Thanglish."
        : "TARGET_LANGUAGE: English.\nRespond entirely in clear, natural English. EVERY single field (summary, possible_explanations, warning_signs, recommended_actions, safe_precautions, follow_up_question, disclaimer) MUST be written in English, even if earlier conversation history used Tamil or Thanglish.";

  const messages = [
    { role: "system", content: `${SYSTEM_PROMPT}\n\n${languageDirective}` },
    ...formattedHistory,
    { role: "user", content: message },
  ];

  const errCopy = LOCALIZED_AI_ERRORS[langInfo.language] || LOCALIZED_AI_ERRORS.english;

  try {
    let completion;
    try {
      completion = await client.chat.completions.create({
        model: config.model,
        messages,
        temperature: 0.3,
        max_tokens: 1400,
        response_format: { type: "json_object" },
      });
    } catch (firstErr) {
      const firstStatus = firstErr?.status || firstErr?.statusCode;
      const errCode = firstErr?.error?.error?.code || firstErr?.error?.code || "";
      if (firstStatus === 400 && (errCode === "json_validate_failed" || /json/i.test(firstErr?.message || ""))) {
        completion = await client.chat.completions.create({
          model: config.model,
          messages,
          temperature: 0.3,
          max_tokens: 1400,
        });
      } else {
        throw firstErr;
      }
    }

    const content = completion?.choices?.[0]?.message?.content;
    if (!content) {
      throw new AiServiceError(
        errCopy.EMPTY_RESPONSE,
        502,
        "EMPTY_RESPONSE"
      );
    }

    const parsed = extractJsonFromText(content) || {
      summary: content.slice(0, 800),
      possible_explanations: [],
      warning_signs: [],
      urgency: "routine",
      recommended_actions: [],
      safe_precautions: [],
      follow_up_question: "",
    };

    return normalizeReply(parsed, langInfo.language);
  } catch (error) {
    if (error instanceof AiServiceError) {
      throw error;
    }

    const status = error?.status || error?.statusCode;

    if (status === 401 || status === 403) {
      throw new AiServiceError(
        errCopy.INVALID_CREDENTIALS,
        503,
        "INVALID_CREDENTIALS"
      );
    }

    if (status === 429) {
      throw new AiServiceError(
        errCopy.RATE_LIMITED,
        429,
        "RATE_LIMITED"
      );
    }

    if (status === 404 || status === 400) {
      throw new AiServiceError(
        `The configured AI model (${config.model}) is currently unavailable. Please verify GROQ_MODEL on the server.`,
        503,
        "MODEL_UNAVAILABLE"
      );
    }

    if (
      error?.name === "APIConnectionTimeoutError" ||
      error?.code === "ETIMEDOUT" ||
      error?.code === "ECONNABORTED"
    ) {
      throw new AiServiceError(
        errCopy.TIMEOUT,
        504,
        "TIMEOUT"
      );
    }

    throw new AiServiceError(
      errCopy.UPSTREAM_ERROR,
      502,
      "UPSTREAM_ERROR"
    );
  }
}
