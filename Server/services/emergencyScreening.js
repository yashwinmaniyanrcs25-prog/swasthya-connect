import { detectLanguageFromText } from "./languageDetection.js";

const EMERGENCY_RULES = [
  {
    category: "breathing_difficulty",
    titles: {
      english: "Severe Breathing Difficulty",
      tamil: "கடுமையான மூச்சுத் திணறல்",
      thanglish: "Romba Moochu Vida Kashtam (Breathing Emergency)",
    },
    patterns: [
      /\b(can'?t|cannot|unable to|hard to|struggling to|difficulty|trouble)\s+(breathe|breathing)\b/i,
      /\bsevere\s+(shortness of breath|breathlessness)\b/i,
      /\b(gasping for air|choking|suffocating|turning blue|lips.*blue)\b/i,
      // Tamil script
      /மூச்சு\s*(விட|விடுவதில்|விடுவது)\s*(முடியவில்லை|முடியல|சிரமம்|கஷ்டம்|தடை)|மூச்சுத்?\s*திணறல்|மூச்சு\s*முட்டுது/,
      // Thanglish (with transliteration variations)
      /\b(moochu|muchu|mooch)\s*(vida|vidurathu|viduvathu)?\s*(mudiyala|mudiyale|mudiyavillai|kashtama|kastama|varala|muttuthu|muttudhu)\b/i,
      /\b(moochu|muchu)\s*(thinaral|muttuthu|muttudhu|adaikuthu|adaikudhu)\b/i,
    ],
  },
  {
    category: "chest_pain",
    titles: {
      english: "Possible Cardiac Emergency (Chest Pain)",
      tamil: "நெஞ்சு வலி அவசர நிலை",
      thanglish: "Nenju Vali Avsara Nilai (Chest Pain Emergency)",
    },
    patterns: [
      /\b(severe|crushing|tight|squeezing|heavy)\s+chest\s+(pain|pressure|tightness|discomfort)\b/i,
      /\bchest\s+pain\b/i,
      /\bheart\s+attack\b/i,
      /\bpain\s+(radiating|spreading)\s+to\s+(left\s+arm|jaw|back)\b/i,
      // Tamil script
      /நெஞ்சு\s*(வலி|வலிக்குது|வலிக்கிறது|இறுக்கம்|அழுத்தம்)|மாரடைப்பு/,
      // Thanglish
      /\b(nenju|nenjula|marbu)\s*(romba|kadu|athigama)?\s*(vali|valikkuthu|valikuthu|valikkudhu|valikudhu|irukkam|azhutham)\b/i,
      /\bmaraidaippu|maradaippu\b/i,
    ],
  },
  {
    category: "stroke_symptoms",
    titles: {
      english: "Possible Stroke Symptoms",
      tamil: "பக்கவாத அறிகுறிகள் (அவசர நிலை)",
      thanglish: "Pakkavadham / Stroke Arikurigal (Emergency)",
    },
    patterns: [
      /\b(face\s+drooping|facial\s+droop|mouth\s+drooping)\b/i,
      /\b(arm\s+weakness|one\s+side\s+(weakness|numbness|paralysis))\b/i,
      /\b(slurred\s+speech|speech\s+difficulty|cannot\s+speak|unable\s+to\s+speak|sudden\s+confusion)\b/i,
      /\bstroke\b/i,
      // Tamil script
      /பேச்சு\s*(குழறுகிறது|குழறுது|வரவில்லை|வரல)|முகம்\s*(கோணல்|தொங்குகிறது)|கை\s*கால்\s*(மரத்து|செயலிழந்து)|பக்கவாதம்/,
      // Thanglish
      /\b(pechu|peechu)\s*(kulari|kularuthu|kularudhu|varala|mudiyala|kulara)\b/i,
      /\b(mugam|vaai)\s*(konal|thongi|orupakkam)\b/i,
      /\b(oru\s*pakkam|kai\s*kaal)\s*(marathu|seyal\s*izhandhu|weak|paduthu)\b/i,
    ],
  },
  {
    category: "unconsciousness",
    titles: {
      english: "Unconsciousness or Unresponsiveness",
      tamil: "மயக்கம் அல்லது சுயநினைவின்மை",
      thanglish: "Mayakkam / Unconscious Emergency",
    },
    patterns: [
      /\b(unconscious|unresponsive|not\s+waking\s+up|won'?t\s+wake\s+up|passed\s+out|collapsed)\b/i,
      // Tamil script
      /மயங்கி\s*(விழுந்துவிட்டேன்|விழுந்தார்|விழுந்து|போனார்)|சுயநினைவு\s*(இல்லை|இழந்து)|எழுந்திருக்கவில்லை/,
      // Thanglish
      /\b(mayangi|mayakkam\s*pottu)\s*(vizhundhuten|vilundhuten|vizhundhen|vilundhen|vizhundhachu|vilundhachu|poyitten|poyitaru)?\b/i,
      /\b(suya\s*ninaivu\s*illa|ezhundhirikkala|elundhirikala)\b/i,
    ],
  },
  {
    category: "severe_bleeding",
    titles: {
      english: "Severe Bleeding",
      tamil: "அதிக ரத்தப்போக்கு (அவசர நிலை)",
      thanglish: "Athiga Ratha Pokku (Severe Bleeding)",
    },
    patterns: [
      /\b(severe|heavy|uncontrolled|massive)\s+bleeding\b/i,
      /\b(won'?t\s+stop\s+bleeding|bleeding\s+heavily|vomiting\s+blood|coughing\s+up\s+blood)\b/i,
      // Tamil script
      /ரத்தம்\s*(நிற்காமல்|அதிகமாக|வழிகிறது|வருகிறது|வாந்தி)|ரத்தப்போக்கு/,
      // Thanglish
      /\b(ratham|raththam)\s*(nikkama|nikkala|athigama|romba|varudhu|varuthu|ozhugudhu|vanthi)\b/i,
    ],
  },
  {
    category: "poisoning",
    titles: {
      english: "Suspected Poisoning or Overdose",
      tamil: "விஷம் அல்லது அதிக மருந்து உட்கொண்ட நிலை",
      thanglish: "Visham / Overdose Emergency",
    },
    patterns: [
      /\b(poison|poisoning|overdose|overdosed)\b/i,
      /\b(swallowed|ingested|drank)\s+(bleach|acid|chemical|pesticide|cleaner|poison)\b/i,
      // Tamil script
      /விஷம்\s*(குடித்து|சாப்பிட்டு|உட்கொண்டு)|பூச்சிக்கொல்லி|அதிக\s*மாத்திரை/,
      // Thanglish
      /\b(visham|visam|poochikolli|acid)\s*(kudichiten|kudichutaru|saapten|saapitten|ulley)\b/i,
      /\b(athigama\s*maathirai|overdose\s*aagiduchu)\b/i,
    ],
  },
  {
    category: "seizures",
    titles: {
      english: "Seizures or Convulsions",
      tamil: "வலிப்பு (அவசர நிலை)",
      thanglish: "Valippu / Seizures Emergency",
    },
    patterns: [
      /\b(seizure|seizures|convulsion|convulsions|fitting|epileptic\s+fit)\b/i,
      // Tamil script
      /வலிப்பு\s*(வந்து|வருகிறது|வருது|அதிகமாக)?|காக்காய்\s*வலிப்பு/,
      // Thanglish
      /\b(valippu|kaakkai\s*valippu)\s*(varudhu|varuthu|vandhuduchu|vandhuchu|adikkuthu)?\b/i,
    ],
  },
];

const LOCALIZED_EMERGENCY_COPY = {
  english: {
    message:
      "Your message mentions symptoms that may require immediate emergency medical attention. Please do not wait for an online response.",
    actions: [
      "Call 112 (India Emergency Services) or your local emergency number immediately.",
      "Go to the nearest hospital emergency department right away, or ask someone nearby to assist you.",
      "Do not drive yourself if you feel dizzy, faint, or short of breath.",
    ],
    note:
      "Automated emergency screening is a safety aid and cannot replace clinical assessment. If you feel in danger even without matching a specific warning, seek urgent care immediately.",
  },
  tamil: {
    message:
      "நீங்கள் குறிப்பிட்ட அறிகுறிகளுக்கு உடனடி அவசர மருத்துவ உதவி தேவைப்படலாம். ஆன்லைன் பதிலுக்காக காத்திருக்க வேண்டாம்.",
    actions: [
      "உடனடியாக 112 (இந்தியா அவசர உதவி எண்) அல்லது அருகிலுள்ள அவசர மருத்துவ சேவையை அழைக்கவும்.",
      "அருகிலுள்ள மருத்துவமனை அவசர சிகிச்சைப் பிரிவுக்கு உடனே செல்லவும், அல்லது அருகில் உள்ளவர்களின் உதவியை நாடவும்.",
      "தலைசுற்றல், மயக்கம் அல்லது மூச்சுத் திணறல் இருந்தால் நீங்களே வாகனம் ஓட்ட வேண்டாம்.",
    ],
    note:
      "தானியங்கி அவசர சோதனை ஒரு பாதுகாப்பு உதவி மட்டுமே; மருத்துவரின் நேரடி பரிசோதனைக்கு மாற்றாகாது. ஆபத்தாக உணர்ந்தால் உடனே மருத்துவ உதவி பெறுங்கள்.",
  },
  thanglish: {
    message:
      "Neenga sonna symptoms-ku udane emergency medical help thevai padalam. Online reply-kaga wait pannadheenga.",
    actions: [
      "Udane 112 (India Emergency Services) call pannunga illa pakkathula irukura emergency number-ku call pannunga.",
      "Pakkathula irukura hospital emergency department-ku udane ponga, illa pakkathula irukavanga help kelunga.",
      "Thala suthal, mayakkam illa moochu vida kashtam irundha neengale drive pannadheenga.",
    ],
    note:
      "Automated emergency check oru safety help mattum dhaan; doctor check-up ku badhil illa. Danger ah feel pannina udane emergency care ponga.",
  },
};

/**
 * Deterministic multilingual emergency screening run before any external AI call.
 * Note: Absence of a keyword match does NOT prove a situation is safe.
 */
export function screenEmergency(message, detectedLanguage = null) {
  if (typeof message !== "string" || !message.trim()) {
    return { isEmergency: false };
  }

  const normalized = message.trim();
  const lang = detectedLanguage || detectLanguageFromText(normalized).language;
  const copy = LOCALIZED_EMERGENCY_COPY[lang] || LOCALIZED_EMERGENCY_COPY.english;

  for (const rule of EMERGENCY_RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(normalized)) {
        return {
          isEmergency: true,
          language: lang,
          category: rule.category,
          title: rule.titles[lang] || rule.titles.english,
          emergencyNumber: "112",
          message: copy.message,
          actions: copy.actions,
          note: copy.note,
        };
      }
    }
  }

  return { isEmergency: false };
}
