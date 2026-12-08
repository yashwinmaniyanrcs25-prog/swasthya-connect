import Groq from "groq-sdk";

const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const REQUEST_TIMEOUT_MS = 25000;

const SYSTEM_PROMPT = `You are Swasthya AI Guide, a cautious, empathetic, conversational healthcare information assistant for SwasthyaConnect.

Your role:
- Understand symptoms described in everyday language.
- Be conversational and supportive. Acknowledge what the user shared empathetically.
- When the user has not yet shared enough context (for example: duration, severity, measured temperature, or associated symptoms), ask ONE clear, relevant follow-up question before drawing conclusions.
- Never repeat a question the user has already answered in the conversation history.
- Use conversation history to build on previous answers and give increasingly helpful, tailored general guidance.
- Explain possible causes cautiously using non-diagnostic language ("may be associated with", "common possibilities include").
- Highlight important warning signs that should prompt urgent medical care.
- Suggest appropriate healthcare services (such as a Primary Health Centre, clinic, or doctor consultation).
- Provide safe, general self-care precautions (hydration, rest, monitoring temperature, etc.).

Strict safety boundaries — you MUST NEVER:
- Diagnose diseases definitively.
- Prescribe medications, antibiotics, or specific drug dosages.
- Recommend stopping or changing prescribed medication.
- Claim that the user is definitely safe or that symptoms are harmless.
- Replace professional medical consultation.
- Invent medical test results or clinical findings.

Output format:
Respond ONLY with a valid JSON object matching this exact structure:
{
  "summary": "Brief empathetic acknowledgment and summary of what the user shared so far (1-2 sentences).",
  "possible_explanations": ["Cautious general possibilities, or empty array if more info is needed first"],
  "warning_signs": ["Important red-flag symptoms that mean seeking prompt/urgent medical care"],
  "urgency": "routine" | "prompt_care" | "urgent",
  "recommended_actions": ["Appropriate next steps, such as consulting a doctor or visiting a PHC"],
  "safe_precautions": ["Safe general comfort/hygiene/hydration precautions without prescribing drugs"],
  "follow_up_question": "One concise, relevant question to understand the situation better, or empty string if no further question is needed",
  "disclaimer": "This guidance is for general health information only and is not a medical diagnosis."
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

function normalizeReply(raw) {
  const validUrgencies = new Set(["routine", "prompt_care", "urgent"]);
  const urgency = validUrgencies.has(raw?.urgency) ? raw.urgency : "routine";

  return {
    summary:
      typeof raw?.summary === "string" && raw.summary.trim()
        ? raw.summary.trim()
        : "Thank you for sharing what you are experiencing. Here is some general health guidance to help you decide on next steps.",
    possible_explanations: normalizeStringArray(raw?.possible_explanations),
    warning_signs: normalizeStringArray(raw?.warning_signs),
    urgency,
    recommended_actions: normalizeStringArray(raw?.recommended_actions),
    safe_precautions: normalizeStringArray(raw?.safe_precautions),
    follow_up_question:
      typeof raw?.follow_up_question === "string" ? raw.follow_up_question.trim() : "",
    disclaimer:
      typeof raw?.disclaimer === "string" && raw.disclaimer.trim()
        ? raw.disclaimer.trim()
        : "This guidance is for general health information only and is not a medical diagnosis.",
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

export async function generateHealthGuidance({ message, history = [], groqClient = null }) {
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

  const formattedHistory = history.map((turn) => ({
    role: turn.role,
    content: turn.content,
  }));

  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...formattedHistory,
    { role: "user", content: message },
  ];

  try {
    const completion = await client.chat.completions.create({
      model: config.model,
      messages,
      temperature: 0.3,
      max_tokens: 650,
      response_format: { type: "json_object" },
    });

    const content = completion?.choices?.[0]?.message?.content;
    if (!content) {
      throw new AiServiceError(
        "Swasthya AI received an empty response. Please try again.",
        502,
        "EMPTY_RESPONSE"
      );
    }

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = {
        summary: content.slice(0, 800),
        possible_explanations: [],
        warning_signs: [
          "Seek prompt medical care if symptoms worsen, persist, or you feel unwell.",
        ],
        urgency: "routine",
        recommended_actions: ["Consult a qualified healthcare professional for personalised advice."],
        safe_precautions: [],
        follow_up_question: "",
      };
    }

    return normalizeReply(parsed);
  } catch (error) {
    if (error instanceof AiServiceError) {
      throw error;
    }

    const status = error?.status || error?.statusCode;

    if (status === 401 || status === 403) {
      throw new AiServiceError(
        "Swasthya AI authentication failed. Please check the server GROQ_API_KEY configuration.",
        503,
        "INVALID_CREDENTIALS"
      );
    }

    if (status === 429) {
      throw new AiServiceError(
        "Swasthya AI is currently experiencing high demand (rate limit reached). Please wait a moment and try again.",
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
        "The AI service took too long to respond. Please try again.",
        504,
        "TIMEOUT"
      );
    }

    throw new AiServiceError(
      "Unable to reach the Swasthya AI service right now. Please try again shortly.",
      502,
      "UPSTREAM_ERROR"
    );
  }
}
