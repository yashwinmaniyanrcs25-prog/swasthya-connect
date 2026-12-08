const EMERGENCY_RULES = [
  {
    category: "breathing_difficulty",
    title: "Severe Breathing Difficulty",
    patterns: [
      /\b(can'?t|cannot|unable to|hard to|struggling to|difficulty|trouble)\s+(breathe|breathing)\b/i,
      /\bsevere\s+(shortness of breath|breathlessness)\b/i,
      /\b(gasping for air|choking|suffocating|turning blue|lips.*blue)\b/i,
    ],
  },
  {
    category: "chest_pain",
    title: "Possible Cardiac Emergency (Chest Pain)",
    patterns: [
      /\b(severe|crushing|tight|squeezing|heavy)\s+chest\s+(pain|pressure|tightness|discomfort)\b/i,
      /\bchest\s+pain\b/i,
      /\bheart\s+attack\b/i,
      /\bpain\s+(radiating|spreading)\s+to\s+(left\s+arm|jaw|back)\b/i,
    ],
  },
  {
    category: "stroke_symptoms",
    title: "Possible Stroke Symptoms",
    patterns: [
      /\b(face\s+drooping|facial\s+droop|mouth\s+drooping)\b/i,
      /\b(arm\s+weakness|one\s+side\s+(weakness|numbness|paralysis))\b/i,
      /\b(slurred\s+speech|speech\s+difficulty|cannot\s+speak|unable\s+to\s+speak|sudden\s+confusion)\b/i,
      /\bstroke\b/i,
    ],
  },
  {
    category: "unconsciousness",
    title: "Unconsciousness or Unresponsiveness",
    patterns: [
      /\b(unconscious|unresponsive|not\s+waking\s+up|won'?t\s+wake\s+up|passed\s+out|collapsed)\b/i,
    ],
  },
  {
    category: "severe_bleeding",
    title: "Severe Bleeding",
    patterns: [
      /\b(severe|heavy|uncontrolled|massive)\s+bleeding\b/i,
      /\b(won'?t\s+stop\s+bleeding|bleeding\s+heavily|vomiting\s+blood|coughing\s+up\s+blood)\b/i,
    ],
  },
  {
    category: "poisoning",
    title: "Suspected Poisoning or Overdose",
    patterns: [
      /\b(poison|poisoning|overdose|overdosed)\b/i,
      /\b(swallowed|ingested|drank)\s+(bleach|acid|chemical|pesticide|cleaner|poison)\b/i,
    ],
  },
  {
    category: "seizures",
    title: "Seizures or Convulsions",
    patterns: [
      /\b(seizure|seizures|convulsion|convulsions|fitting|epileptic\s+fit)\b/i,
    ],
  },
];

/**
 * Deterministic emergency screening run before any external AI call.
 * Note: Absence of a keyword match does NOT prove a situation is safe.
 */
export function screenEmergency(message) {
  if (typeof message !== "string" || !message.trim()) {
    return { isEmergency: false };
  }

  const normalized = message.trim();

  for (const rule of EMERGENCY_RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(normalized)) {
        return {
          isEmergency: true,
          category: rule.category,
          title: rule.title,
          emergencyNumber: "112",
          message:
            "Your message mentions symptoms that may require immediate emergency medical attention. Please do not wait for an online response.",
          actions: [
            "Call 112 (India Emergency Services) or your local emergency number immediately.",
            "Go to the nearest hospital emergency department right away, or ask someone nearby to assist you.",
            "Do not drive yourself if you feel dizzy, faint, or short of breath.",
          ],
          note: "Automated emergency screening is a safety aid and cannot replace clinical assessment. If you feel in danger even without matching a specific warning, seek urgent care immediately.",
        };
      }
    }
  }

  return { isEmergency: false };
}
