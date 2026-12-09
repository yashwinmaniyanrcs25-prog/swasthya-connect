import test from "node:test";
import assert from "node:assert/strict";
import { screenEmergency } from "../services/emergencyScreening.js";
import { generateHealthGuidance, AiServiceError } from "../services/groqService.js";

test("Emergency screening detects critical life-threatening symptoms", () => {
  const cases = [
    "I have severe chest pain radiating to my left arm",
    "My father cannot breathe and is gasping for air",
    "Sudden face drooping and slurred speech",
    "She collapsed and is unconscious",
    "Heavy bleeding that won't stop",
    "Child swallowed pesticide poisoning",
    "He is having seizures right now",
  ];

  for (const msg of cases) {
    const result = screenEmergency(msg);
    assert.equal(result.isEmergency, true, `Expected emergency for: ${msg}`);
    assert.equal(result.emergencyNumber, "112");
  }

  const nonEmergency = screenEmergency("I have a mild headache and fever for 2 days");
  assert.equal(nonEmergency.isEmergency, false);
});

test("generateHealthGuidance returns structured reply with mocked Groq client", async () => {
  const mockClient = {
    chat: {
      completions: {
        create: async ({ messages }) => {
          assert.equal(messages[0].role, "system");
          assert.equal(messages[1].role, "user");
          assert.equal(messages[1].content, "Headache for 3 days");
          assert.equal(messages[2].role, "assistant");
          assert.equal(messages[3].role, "user");
          assert.equal(messages[3].content, "Moderate");

          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: "You have had a moderate headache for three days.",
                    possible_explanations: ["Tension-type headache", "Dehydration or eye strain"],
                    warning_signs: ["Sudden severe thunderclap headache", "Fever with stiff neck"],
                    urgency: "prompt_care",
                    recommended_actions: ["Schedule a check-up with a doctor or local PHC."],
                    safe_precautions: ["Stay hydrated and rest in a quiet, dimly lit room."],
                    follow_up_question: "Are you also experiencing nausea, fever, or vision changes?",
                  }),
                },
              },
            ],
          };
        },
      },
    },
  };

  const reply = await generateHealthGuidance({
    message: "Moderate",
    history: [
      { role: "user", content: "Headache for 3 days" },
      { role: "assistant", content: "Is your headache mild, moderate or severe?" },
    ],
    groqClient: mockClient,
  });

  assert.equal(reply.urgency, "prompt_care");
  assert.ok(reply.summary.includes("moderate headache"));
  assert.equal(reply.possible_explanations.length, 2);
  assert.equal(reply.warning_signs.length, 2);
  assert.ok(reply.follow_up_question.length > 0);
});

test("generateHealthGuidance maps 401, 429, 404, and timeout errors cleanly", async () => {
  const makeFailingClient = (err) => ({
    chat: {
      completions: {
        create: async () => {
          throw err;
        },
      },
    },
  });

  await assert.rejects(
    () =>
      generateHealthGuidance({
        message: "Mild cough",
        groqClient: makeFailingClient({ status: 401 }),
      }),
    (err) => err instanceof AiServiceError && err.code === "INVALID_CREDENTIALS"
  );

  await assert.rejects(
    () =>
      generateHealthGuidance({
        message: "Mild cough",
        groqClient: makeFailingClient({ status: 429 }),
      }),
    (err) => err instanceof AiServiceError && err.code === "RATE_LIMITED" && err.statusCode === 429
  );

  await assert.rejects(
    () =>
      generateHealthGuidance({
        message: "Mild cough",
        groqClient: makeFailingClient({ status: 404 }),
      }),
    (err) => err instanceof AiServiceError && err.code === "MODEL_UNAVAILABLE"
  );

  await assert.rejects(
    () =>
      generateHealthGuidance({
        message: "Mild cough",
        groqClient: makeFailingClient({ name: "APIConnectionTimeoutError" }),
      }),
    (err) => err instanceof AiServiceError && err.code === "TIMEOUT" && err.statusCode === 504
  );
});

test("Ambiguous input 'python bite me' asks for clarification without medical assessment", async () => {
  assert.equal(screenEmergency("python bite me").isEmergency, false);

  let groqCalled = false;
  const mockClient = {
    chat: {
      completions: {
        create: async () => {
          groqCalled = true;
          return {};
        },
      },
    },
  };

  const reply = await generateHealthGuidance({
    message: "python bite me",
    history: [],
    groqClient: mockClient,
  });

  assert.equal(groqCalled, false);
  assert.equal(reply.response_type, "clarification");
  assert.equal(reply.urgency, "none");
  assert.deepEqual(reply.possible_explanations, []);
  assert.match(reply.follow_up_question, /snake|animal/i);
  assert.match(reply.follow_up_question, /python programming/i);
});

test("Programming clarification 'I mean Python programming, not a snake.' is handled as out_of_scope", async () => {
  const reply = await generateHealthGuidance({
    message: "I mean Python programming, not a snake.",
    history: [
      { role: "user", content: "python bite me" },
      {
        role: "assistant",
        responseType: "clarification",
        content: "Could you clarify: snake/animal or Python programming?",
      },
    ],
  });

  assert.equal(reply.response_type, "out_of_scope");
  assert.equal(reply.urgency, "none");
  assert.deepEqual(reply.possible_explanations, []);
  assert.match(reply.summary, /programming/i);
});

test("Unrelated query 'What is the weather?' is not treated as a symptom and does not carry forward fever", async () => {
  const reply = await generateHealthGuidance({
    message: "What is the weather?",
    history: [
      { role: "user", content: "I have a fever." },
      {
        role: "assistant",
        responseType: "medical_guidance",
        content: "Sorry to hear you have a fever. How high is your temperature?",
      },
    ],
  });

  assert.equal(reply.response_type, "out_of_scope");
  assert.equal(reply.urgency, "none");
  assert.doesNotMatch(reply.summary, /fever/i);
  assert.match(reply.summary, /weather|non-health/i);
});

test("Topic change to 'I have a fever.' drops prior programming turns and supports fresh conversation reset", async () => {
  let capturedMessages = null;
  const mockClient = {
    chat: {
      completions: {
        create: async ({ messages }) => {
          capturedMessages = messages;
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    response_type: "medical_guidance",
                    summary: "You mentioned having a fever.",
                    possible_explanations: ["Viral or bacterial infection"],
                    warning_signs: ["Very high fever, confusion, or stiff neck"],
                    urgency: "routine",
                    recommended_actions: ["Monitor your temperature and consult a doctor if it persists."],
                    safe_precautions: ["Stay hydrated and rest."],
                    follow_up_question: "How long have you had the fever, and have you measured your temperature?",
                  }),
                },
              },
            ],
          };
        },
      },
    },
  };

  const reply = await generateHealthGuidance({
    message: "I have a fever.",
    history: [
      { role: "user", content: "python bite me" },
      {
        role: "assistant",
        responseType: "clarification",
        content: "Could you clarify: snake or Python programming?",
      },
      { role: "user", content: "I mean Python programming, not a snake." },
      {
        role: "assistant",
        responseType: "out_of_scope",
        content: "That sounds like a programming topic.",
      },
    ],
    groqClient: mockClient,
  });

  assert.equal(reply.response_type, "medical_guidance");
  assert.equal(reply.urgency, "routine");
  // System prompt + current user message only (no polluted programming turns)
  assert.equal(capturedMessages.length, 2);
  assert.equal(capturedMessages[1].content, "I have a fever.");

  // Conversation reset (empty history)
  const resetReply = await generateHealthGuidance({
    message: "I have a fever.",
    history: [],
    groqClient: mockClient,
  });
  assert.equal(capturedMessages.length, 2);
  assert.equal(resetReply.response_type, "medical_guidance");
});

import { detectLanguageFromText, detectConversationLanguage } from "../services/languageDetection.js";

test("Language detection identifies English, Tamil, Thanglish, Mixed, and Language Switching", () => {
  assert.equal(detectLanguageFromText("I have a headache.").language, "english");
  assert.equal(detectLanguageFromText("எனக்கு தலைவலி இருக்கிறது.").language, "tamil");
  assert.equal(detectLanguageFromText("Enakku thala vali irukku.").language, "thanglish");

  const mixed = detectLanguageFromText("Enakku fever and body pain irukku.");
  assert.equal(mixed.language, "thanglish");
  assert.equal(mixed.mixed, true);

  // Short follow-up preserves previous Thanglish language
  const followUp = detectConversationLanguage("Moderate", [
    { role: "user", language: "thanglish", content: "Enakku thala vali irukku." },
  ]);
  assert.equal(followUp.language, "thanglish");

  // Explicit language switch overrides history
  const switched = detectConversationLanguage("Now explain that in English.", [
    { role: "user", language: "thanglish", content: "Enakku fever irukku." },
  ]);
  assert.equal(switched.language, "english");
  assert.equal(switched.explicitSwitch, true);
});

test("Multilingual emergency screening detects Tamil and Thanglish emergencies", () => {
  const tamilEmergency = screenEmergency("என்னால் மூச்சு விட முடியவில்லை.");
  assert.equal(tamilEmergency.isEmergency, true);
  assert.equal(tamilEmergency.language, "tamil");
  assert.equal(tamilEmergency.emergencyNumber, "112");
  assert.match(tamilEmergency.message, /112|உடனடி|அவசர/);

  const thanglishEmergency = screenEmergency("Enakku moochu vida mudiyala.");
  assert.equal(thanglishEmergency.isEmergency, true);
  assert.equal(thanglishEmergency.language, "thanglish");
  assert.equal(thanglishEmergency.emergencyNumber, "112");
  assert.match(thanglishEmergency.message, /udane|emergency/i);

  const thanglishChest = screenEmergency("Enakku nenju romba valikkuthu.");
  assert.equal(thanglishChest.isEmergency, true);
  assert.equal(thanglishChest.category, "chest_pain");

  const thanglishBleeding = screenEmergency("Ratham nikkama varudhu.");
  assert.equal(thanglishBleeding.isEmergency, true);
  assert.equal(thanglishBleeding.category, "severe_bleeding");
});

test("Multilingual Groq prompt passes target language directive and preserves 9-field schema", async () => {
  let capturedSystemPrompt = "";
  const mockClient = {
    chat: {
      completions: {
        create: async ({ messages }) => {
          capturedSystemPrompt = messages[0].content;
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    response_type: "medical_guidance",
                    summary: "Ungalukku rendu naala thala vali irukku nu puriyudhu.",
                    possible_explanations: ["Tension headache", "Dehydration"],
                    warning_signs: ["Romba severe headache illa vision problem"],
                    urgency: "routine",
                    recommended_actions: ["Doctor illa PHC la check pannunga."],
                    safe_precautions: ["Nalla thanni kudichitu rest edunga."],
                    follow_up_question: "Thala vali mild ah irukka illa romba adhigama irukka?",
                    disclaimer: "Idhu general health information mattum dhaan; medical diagnosis illa.",
                  }),
                },
              },
            ],
          };
        },
      },
    },
  };

  const reply = await generateHealthGuidance({
    message: "Enakku thala vali irukku.",
    history: [],
    groqClient: mockClient,
  });

  assert.match(capturedSystemPrompt, /TARGET_LANGUAGE: Thanglish/);
  assert.equal(reply.response_type, "medical_guidance");
  assert.equal(reply.urgency, "routine");
  assert.ok(reply.summary.length > 0);
  assert.ok(reply.follow_up_question.length > 0);
  assert.ok(reply.disclaimer.length > 0);
});

function collectAllReplyTexts(reply) {
  return [
    reply.summary,
    ...(reply.possible_explanations || []),
    ...(reply.warning_signs || []),
    ...(reply.recommended_actions || []),
    ...(reply.safe_precautions || []),
    reply.follow_up_question,
    reply.disclaimer,
  ].filter((t) => typeof t === "string" && t.trim().length > 0);
}

test("Field-level validation checks all fields for Tamil, Thanglish, and English", async () => {
  // 1. Tamil: every populated user-facing field must contain Tamil Unicode script
  const tamilClient = {
    chat: {
      completions: {
        create: async ({ messages }) => {
          assert.match(messages[0].content, /Respond entirely in Tamil Unicode script/);
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    response_type: "medical_guidance",
                    summary: "உங்களுக்கு இரண்டு நாட்களாக காய்ச்சலும் தலைவலியும் இருப்பதாகப் புரிகிறது.",
                    possible_explanations: ["சாதாரண வைரஸ் காய்ச்சல்", "நீர்ச்சத்து குறைபாடு"],
                    warning_signs: ["அதிக காய்ச்சல்", "கழுத்து விறைப்பு"],
                    urgency: "routine",
                    recommended_actions: ["அருகிலுள்ள மருத்துவரை அணுகவும்."],
                    safe_precautions: ["நிறைய தண்ணீர் குடிக்கவும்.", "ஓய்வு எடுக்கவும்."],
                    follow_up_question: "உங்கள் உடல் வெப்பநிலை எவ்வளவு உள்ளது?",
                    disclaimer: "இந்தத் தகவல் பொதுவான உடல்நல வழிகாட்டுதலுக்கு மட்டுமே.",
                  }),
                },
              },
            ],
          };
        },
      },
    },
  };

  const tamilReply = await generateHealthGuidance({
    message: "எனக்கு இரண்டு நாட்களாக காய்ச்சலும் தலைவலியும் இருக்கிறது.",
    history: [],
    groqClient: tamilClient,
  });

  const tamilTexts = collectAllReplyTexts(tamilReply);
  assert.ok(tamilTexts.length >= 6);
  for (const fieldText of tamilTexts) {
    assert.match(fieldText, /[\u0B80-\u0BFF]/, `Expected Tamil script in: ${fieldText}`);
  }

  // 2. Thanglish: no Tamil Unicode script in any field, and fields use Thanglish
  const thanglishClient = {
    chat: {
      completions: {
        create: async ({ messages }) => {
          assert.match(messages[0].content, /Respond entirely in natural Thanglish/);
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    response_type: "medical_guidance",
                    summary: "Ungalukku rendu naala fever and headache irukku nu puriyudhu.",
                    possible_explanations: ["Viral fever irukkalam", "Dehydration kaaranamaga irukkalam"],
                    warning_signs: ["Romba adhigamana fever irundha udane doctor paarunga"],
                    urgency: "routine",
                    recommended_actions: ["Doctor illa PHC la check pannunga."],
                    safe_precautions: ["Nalla thanni kudichitu rest edunga."],
                    follow_up_question: "Thermometer la temperature check pannirukeengala?",
                    disclaimer: "Idhu general health information mattum dhaan; medical diagnosis illa.",
                  }),
                },
              },
            ],
          };
        },
      },
    },
  };

  const thanglishReply = await generateHealthGuidance({
    message: "Enakku rendu naala fever and headache irukku.",
    history: [],
    groqClient: thanglishClient,
  });

  const thanglishTexts = collectAllReplyTexts(thanglishReply);
  assert.ok(thanglishTexts.length >= 6);
  for (const fieldText of thanglishTexts) {
    assert.doesNotMatch(fieldText, /[\u0B80-\u0BFF]/, `Unexpected Tamil script in Thanglish field: ${fieldText}`);
  }

  // 3. Language switch from Thanglish to English: all fields in English, no Tamil or Thanglish
  const switchClient = {
    chat: {
      completions: {
        create: async ({ messages }) => {
          assert.match(messages[0].content, /Respond entirely in clear, natural English/);
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    response_type: "medical_guidance",
                    summary: "Here is an explanation in English regarding the fever you mentioned.",
                    possible_explanations: ["Common viral infection"],
                    warning_signs: ["High fever lasting more than two days"],
                    urgency: "routine",
                    recommended_actions: ["Consult a doctor if symptoms persist."],
                    safe_precautions: ["Drink plenty of fluids and rest."],
                    follow_up_question: "How high is your temperature?",
                    disclaimer: "This guidance is for general health information only.",
                  }),
                },
              },
            ],
          };
        },
      },
    },
  };

  const englishReply = await generateHealthGuidance({
    message: "Now explain everything in English.",
    history: [{ role: "user", language: "thanglish", content: "Enakku fever irukku." }],
    groqClient: switchClient,
  });

  for (const fieldText of collectAllReplyTexts(englishReply)) {
    assert.doesNotMatch(fieldText, /[\u0B80-\u0BFF]/);
    assert.equal(detectLanguageFromText(fieldText).language, "english", `Expected English in: ${fieldText}`);
  }
});

import { spawn } from "node:child_process";

test("CORS allows http://localhost:5174 on /ai/status and /ai/chat preflight, rejects unapproved origins", async () => {
  const testPort = 5058;
  const serverProc = spawn(process.execPath, ["server.js"], {
    cwd: new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
    env: { ...process.env, PORT: String(testPort) },
    stdio: "ignore",
  });

  // Wait for server to listen
  for (let i = 0; i < 20; i += 1) {
    try {
      const probe = await fetch(`http://localhost:${testPort}/`);
      if (probe.ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  try {
    // 1. GET /ai/status from http://localhost:5174
    const statusRes = await fetch(`http://localhost:${testPort}/ai/status`, {
      headers: { Origin: "http://localhost:5174" },
    });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.headers.get("access-control-allow-origin"), "http://localhost:5174");

    // 2. OPTIONS /ai/chat preflight from http://localhost:5174
    const preflightRes = await fetch(`http://localhost:${testPort}/ai/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5174",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type",
      },
    });
    assert.ok(preflightRes.status === 204 || preflightRes.status === 200);
    assert.equal(preflightRes.headers.get("access-control-allow-origin"), "http://localhost:5174");

    // 3. Unapproved external origin rejected
    const blockedRes = await fetch(`http://localhost:${testPort}/ai/status`, {
      headers: { Origin: "https://unapproved-external.example.com" },
    });
    assert.equal(blockedRes.status, 403);
    assert.equal(blockedRes.headers.get("access-control-allow-origin"), null);
  } finally {
    serverProc.kill();
  }
});
