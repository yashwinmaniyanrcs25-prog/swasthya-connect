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
