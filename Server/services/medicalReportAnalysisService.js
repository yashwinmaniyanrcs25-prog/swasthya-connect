import zlib from "node:zlib";
import Groq from "groq-sdk";

const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const REQUEST_TIMEOUT_MS = 30000;
const MAX_EXTRACTED_CHARS = 12000;
const MIN_READABLE_CHARS = 25;

export class ReportAnalysisError extends Error {
  constructor(message, { statusCode = 500, code = "ANALYSIS_FAILED" } = {}) {
    super(message);
    this.name = "ReportAnalysisError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Decode PDF literal string escapes such as \(, \), \n, \r, \t.
 */
function decodePdfString(raw) {
  return raw
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, " ")
    .replace(/\\t/g, " ")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\")
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

/**
 * Extract readable text tokens from a decompressed PDF content stream.
 */
function extractTextFromPdfStream(streamText) {
  const chunks = [];
  // Match BT ... ET text blocks
  const btBlocks = streamText.match(/BT[\s\S]*?ET/g) || [streamText];

  for (const block of btBlocks) {
    // Match TJ arrays: [(Hello) -20 (World)] TJ
    const tjArrayMatches = block.match(/\[([\s\S]*?)\]\s*TJ/g) || [];
    for (const arr of tjArrayMatches) {
      const inner = arr.match(/\((?:\\.|[^\\)])*\)/g) || [];
      const line = inner.map((s) => decodePdfString(s.slice(1, -1))).join("");
      if (line.trim()) chunks.push(line);
    }

    // Match Tj strings: (Hello World) Tj
    const tjMatches = block.match(/\((?:\\.|[^\\)])*\)\s*Tj/g) || [];
    for (const m of tjMatches) {
      const str = m.replace(/\)\s*Tj$/, "").slice(1);
      const decoded = decodePdfString(str);
      if (decoded.trim()) chunks.push(decoded);
    }
  }

  return chunks.join("\n");
}

/**
 * Zero-dependency PDF text extraction supporting uncompressed and FlateDecode streams.
 * Detects scanned/image-only PDFs where no embedded text layer is present.
 */
export function extractTextFromPdfBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return "";
  }

  const rawLatin1 = buffer.toString("latin1");
  const extractedParts = [];

  // Iterate PDF stream ... endstream blocks
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamRegex.exec(rawLatin1)) !== null) {
    const streamSlice = match[1];
    const headerStart = Math.max(0, match.index - 220);
    const dictHeader = rawLatin1.slice(headerStart, match.index);
    const streamBuf = Buffer.from(streamSlice, "latin1");

    let decodedText = "";
    if (/\/FlateDecode/i.test(dictHeader)) {
      try {
        decodedText = zlib.inflateSync(streamBuf).toString("latin1");
      } catch {
        try {
          decodedText = zlib.inflateRawSync(streamBuf).toString("latin1");
        } catch {
          continue;
        }
      }
    } else if (/BT[\s\S]*?ET/.test(streamSlice) || /\)\s*Tj/.test(streamSlice)) {
      decodedText = streamSlice;
    }

    if (decodedText && (/BT[\s\S]*?ET/.test(decodedText) || /\)\s*TJ|\)\s*Tj/i.test(decodedText))) {
      const text = extractTextFromPdfStream(decodedText);
      if (text.trim()) {
        extractedParts.push(text);
      }
    }
  }

  // Fallback for very simple uncompressed PDFs without FlateDecode
  if (extractedParts.length === 0 && /\((?:\\.|[^\\)]){4,}\)\s*Tj/.test(rawLatin1)) {
    const fallback = extractTextFromPdfStream(rawLatin1);
    if (fallback.trim()) extractedParts.push(fallback);
  }

  const combined = extractedParts
    .join("\n")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u0B80-\u0BFF]/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return combined.slice(0, MAX_EXTRACTED_CHARS);
}

/**
 * Extract readable text from a decrypted medical document buffer.
 * Throws a clean, actionable ReportAnalysisError if the document is scanned/unreadable.
 */
export function extractMedicalReportText(buffer, mimeType, preferredLanguage = "en") {
  const isTa = preferredLanguage === "ta" || preferredLanguage === "tamil";

  if (mimeType === "application/pdf") {
    const text = extractTextFromPdfBuffer(buffer);
    if (text.replace(/\s+/g, "").length < MIN_READABLE_CHARS) {
      throw new ReportAnalysisError(
        isTa
          ? "இந்த PDF கோப்பில் படிக்கக்கூடிய உரை இல்லை (இது ஸ்கேன் செய்யப்பட்ட படமாக இருக்கலாம்). தயவுசெய்து தெளிவான டிஜிட்டல் PDF ஆய்வக அறிக்கையைப் பதிவேற்றவும்."
          : "No readable text layer was found in this PDF (it may be a scanned image). Please upload a text-based digital PDF lab report for AI analysis.",
        { statusCode: 422, code: "SCANNED_OR_UNREADABLE_PDF" }
      );
    }
    return { text, extractionMethod: "pdf-text" };
  }

  if (mimeType === "image/jpeg" || mimeType === "image/png") {
    throw new ReportAnalysisError(
      isTa
        ? "படம்/ஸ்கேன் செய்யப்பட்ட அறிக்கைகளுக்கான OCR சேவை தற்போது இயக்கப்படவில்லை. துல்லியமான பகுப்பாய்விற்கு தயவுசெய்து டிஜிட்டல் PDF ஆய்வக அறிக்கையைப் பதிவேற்றவும்."
        : "Optical character recognition (OCR) for image/scanned reports is not configured on this server. To avoid guessing laboratory values, please upload a text-based digital PDF report.",
      { statusCode: 422, code: "OCR_NOT_CONFIGURED" }
    );
  }

  throw new ReportAnalysisError(
    isTa
      ? "இந்தக் கோப்பு வகை AI அறிக்கை பகுப்பாய்விற்கு ஆதரிக்கப்படவில்லை."
      : "This file type is not supported for AI medical report analysis.",
    { statusCode: 400, code: "UNSUPPORTED_FILE_TYPE" }
  );
}

const REPORT_ANALYSIS_SYSTEM_PROMPT = `You are SwasthyaConnect Medical Report Explainer, a cautious, accurate healthcare information assistant.

CRITICAL MEDICAL SAFETY RULES:
1. You provide INFORMATIONAL EXPLANATIONS ONLY — never a medical diagnosis.
2. NEVER prescribe medications, dosages, supplements, or treatment plans.
3. NEVER advise starting, stopping, or changing prescribed medications.
4. NEVER invent, guess, or fabricate laboratory values, test names, units, or reference ranges.
5. ONLY mark a value as "low", "high", or "abnormal" if the original report explicitly supplies a reference range OR clearly marks the result as abnormal/flagged. Otherwise use "not_specified".
6. Clearly distinguish REPORTED FACTS (copied accurately from the report) from AI INTERPRETATIONS (general plain-language context).
7. Always recommend consulting a qualified healthcare professional to interpret the results in clinical context.
8. If values appear critically abnormal (e.g., extreme glucose, severe anemia, critical potassium/troponin) or explicitly marked critical by the lab, set urgency to "urgent" and clearly advise prompt/emergency medical attention.
9. Respond in the requested language:
   - If target language is "tamil": write ALL human-readable text in clear, simple, natural Tamil (தமிழ் script). Keep JSON keys and enum values in English.
   - If target language is "english": write ALL human-readable text in clear, supportive English.

OUTPUT FORMAT:
Respond ONLY with a valid JSON object matching this exact schema:
{
  "report_type": "e.g., Complete Blood Count (CBC) / Lipid Profile / Thyroid / Diabetes / General Lab Report",
  "summary": "Plain-language 2-4 sentence summary of what this report covers and key observations.",
  "findings": [
    {
      "test_name": "Exact test name from report",
      "reported_value": "Exact reported value from report",
      "unit": "Unit if provided in report, else empty string",
      "reference_range": "Reference range ONLY if explicitly provided in report, else empty string",
      "status": "normal" | "low" | "high" | "abnormal" | "not_specified",
      "note": "Brief factual note if flagged in the report"
    }
  ],
  "abnormal_findings": [
    {
      "test_name": "Test name flagged outside supplied reference range",
      "reported_value": "Reported value",
      "reference_range": "Supplied reference range",
      "significance": "Cautious plain-language explanation of what this can commonly relate to",
      "limitations": "Why a single lab value alone cannot confirm a diagnosis"
    }
  ],
  "term_explanations": [
    {
      "term": "Medical term present in report",
      "explanation": "Simple plain-language explanation"
    }
  ],
  "doctor_questions": ["Helpful, specific question the patient can ask their doctor"],
  "urgency": "routine" | "prompt_care" | "urgent",
  "urgency_reason": "Brief reason supporting the suggested review urgency",
  "limitations": "Limitations of automated text-based report explanation",
  "disclaimer": "Informational, non-diagnostic disclaimer advising consultation with a qualified healthcare professional"
}`;

function normalizeFinding(item) {
  if (!item || typeof item !== "object") return null;
  const testName = String(item.test_name || "").trim();
  const reportedValue = String(item.reported_value || "").trim();
  if (!testName || !reportedValue) return null;
  const allowedStatus = new Set(["normal", "low", "high", "abnormal", "not_specified"]);
  const status = allowedStatus.has(item.status) ? item.status : "not_specified";
  return {
    test_name: testName.slice(0, 120),
    reported_value: reportedValue.slice(0, 80),
    unit: String(item.unit || "").trim().slice(0, 40),
    reference_range: String(item.reference_range || "").trim().slice(0, 80),
    status,
    note: String(item.note || "").trim().slice(0, 240),
  };
}

export function normalizeAnalysisResult(raw, language = "en") {
  const isTa = language === "ta" || language === "tamil";
  const parsed = raw && typeof raw === "object" ? raw : {};

  const allowedUrgency = new Set(["routine", "prompt_care", "urgent"]);
  const urgency = allowedUrgency.has(parsed.urgency) ? parsed.urgency : "routine";

  const findings = Array.isArray(parsed.findings)
    ? parsed.findings.map(normalizeFinding).filter(Boolean).slice(0, 40)
    : [];

  const abnormal_findings = Array.isArray(parsed.abnormal_findings)
    ? parsed.abnormal_findings
        .filter((x) => x && typeof x === "object" && String(x.test_name || "").trim())
        .map((x) => ({
          test_name: String(x.test_name || "").trim().slice(0, 120),
          reported_value: String(x.reported_value || "").trim().slice(0, 80),
          reference_range: String(x.reference_range || "").trim().slice(0, 80),
          significance: String(x.significance || "").trim().slice(0, 400),
          limitations: String(x.limitations || "").trim().slice(0, 300),
        }))
        .slice(0, 20)
    : [];

  const term_explanations = Array.isArray(parsed.term_explanations)
    ? parsed.term_explanations
        .filter((x) => x && typeof x === "object" && String(x.term || "").trim())
        .map((x) => ({
          term: String(x.term || "").trim().slice(0, 80),
          explanation: String(x.explanation || "").trim().slice(0, 350),
        }))
        .slice(0, 15)
    : [];

  const doctor_questions = Array.isArray(parsed.doctor_questions)
    ? parsed.doctor_questions
        .filter((q) => typeof q === "string" && q.trim())
        .map((q) => q.trim().slice(0, 240))
        .slice(0, 8)
    : [];

  const fallbackDisclaimer = isTa
    ? "இந்த AI பகுப்பாய்வு பொதுவான தகவல் நோக்கத்திற்காக மட்டுமே; இது மருத்துவ நோயறிதல், மருந்துப் பரிந்துரை அல்லது சிகிச்சைத் திட்டம் அல்ல. துல்லியமான விளக்கத்திற்குத் தகுதிவாய்ந்த மருத்துவரை அணுகவும்."
    : "This AI analysis is for informational purposes only and is not a medical diagnosis, prescription, or treatment plan. Please consult a qualified healthcare professional to interpret your results.";

  const fallbackLimitations = isTa
    ? "தானியங்கி உரைப் பகுப்பாய்வு உங்கள் மருத்துவ வரலாறு, அறிகுறிகள் அல்லது உடல் பரிசோதனை விவரங்களைக் கருத்தில் கொள்ள முடியாது."
    : "Automated text analysis cannot account for your full medical history, current symptoms, medications, or physical examination.";

  return {
    report_type:
      String(parsed.report_type || "").trim().slice(0, 120) ||
      (isTa ? "மருத்துவ ஆய்வக அறிக்கை" : "Laboratory Report"),
    summary: String(parsed.summary || "").trim().slice(0, 800),
    findings,
    abnormal_findings,
    term_explanations,
    doctor_questions,
    urgency,
    urgency_reason: String(parsed.urgency_reason || "").trim().slice(0, 350),
    limitations: String(parsed.limitations || "").trim().slice(0, 400) || fallbackLimitations,
    disclaimer: String(parsed.disclaimer || "").trim().slice(0, 400) || fallbackDisclaimer,
    language: isTa ? "ta" : "en",
  };
}

/**
 * Analyze extracted medical report text using the configured Groq API key.
 * Never logs raw medical report text or API keys.
 */
export async function analyzeMedicalReportText({
  extractedText,
  documentCategory = "Laboratory Reports",
  preferredLanguage = "en",
  groqClientOverride = null,
}) {
  const isTa = preferredLanguage === "ta" || preferredLanguage === "tamil";
  const apiKey = (process.env.GROQ_API_KEY || "").trim();
  const model = (process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL).trim() || DEFAULT_GROQ_MODEL;

  if (!apiKey && !groqClientOverride) {
    throw new ReportAnalysisError(
      isTa
        ? "AI அறிக்கை பகுப்பாய்வு சேவை தற்போது கட்டமைக்கப்படவில்லை."
        : "AI report analysis service is not configured on this server.",
      { statusCode: 503, code: "AI_NOT_CONFIGURED" }
    );
  }

  const client = groqClientOverride || new Groq({ apiKey });
  const targetLangLabel = isTa ? "tamil" : "english";

  const userPrompt = [
    `Target Response Language: ${targetLangLabel}`,
    `Document Category: ${documentCategory}`,
    "--- BEGIN EXTRACTED REPORT TEXT ---",
    extractedText.slice(0, MAX_EXTRACTED_CHARS),
    "--- END EXTRACTED REPORT TEXT ---",
    "Return ONLY valid JSON following the exact schema.",
  ].join("\n");

  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(
      () =>
        reject(
          new ReportAnalysisError(
            isTa
              ? "AI பகுப்பாய்வு அதிக நேரம் எடுத்தது. மீண்டும் முயற்சிக்கவும்."
              : "AI analysis timed out. Please try again.",
            { statusCode: 504, code: "TIMEOUT" }
          )
        ),
      REQUEST_TIMEOUT_MS
    )
  );

  try {
    const completion = await Promise.race([
      client.chat.completions.create({
        model,
        temperature: 0.15,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: REPORT_ANALYSIS_SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
      }),
      timeoutPromise,
    ]);

    const rawContent = completion?.choices?.[0]?.message?.content || "";
    if (!rawContent.trim()) {
      throw new ReportAnalysisError(
        isTa
          ? "AI சேவையிடமிருந்து காலியான பதில் கிடைத்தது."
          : "AI service returned an empty response.",
        { statusCode: 502, code: "EMPTY_RESPONSE" }
      );
    }

    let parsed;
    try {
      parsed = JSON.parse(rawContent);
    } catch {
      const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new ReportAnalysisError(
          isTa
            ? "AI பதிலைப் படிக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்."
            : "Could not parse AI analysis response. Please try again.",
          { statusCode: 502, code: "INVALID_JSON" }
        );
      }
      parsed = JSON.parse(jsonMatch[0]);
    }

    return {
      analysis: normalizeAnalysisResult(parsed, isTa ? "ta" : "en"),
      model,
    };
  } catch (err) {
    if (err instanceof ReportAnalysisError) throw err;
    const status = Number(err?.status || err?.statusCode || 0);
    if (status === 401 || status === 403) {
      throw new ReportAnalysisError(
        isTa
          ? "AI சேவை அங்கீகாரம் தோல்வியடைந்தது."
          : "AI service authentication failed. Please check server GROQ_API_KEY.",
        { statusCode: 502, code: "INVALID_CREDENTIALS" }
      );
    }
    if (status === 429) {
      throw new ReportAnalysisError(
        isTa
          ? "AI சேவை அதிக பயன்பாட்டில் உள்ளது. சிறிது நேரம் கழித்து முயற்சிக்கவும்."
          : "AI service is currently rate limited. Please wait a moment and try again.",
        { statusCode: 429, code: "RATE_LIMITED" }
      );
    }
    throw new ReportAnalysisError(
      isTa
        ? "தற்போது AI அறிக்கை பகுப்பாய்வை இயக்க முடியவில்லை. சிறிது நேரம் கழித்து முயற்சிக்கவும்."
        : "Unable to analyze the medical report right now. Please try again shortly.",
      { statusCode: 502, code: "UPSTREAM_ERROR" }
    );
  }
}
