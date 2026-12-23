import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { createSessionToken } from "../services/sessionService.js";
import {
  analyzeMedicalReportText,
  extractMedicalReportText,
  extractTextFromPdfBuffer,
  normalizeAnalysisResult,
  ReportAnalysisError,
} from "../services/medicalReportAnalysisService.js";

function buildSimplePdf(textLines, compressed = false) {
  const ops = [
    "BT",
    "/F1 12 Tf",
    "72 720 Td",
    ...textLines.map((line) => `(${line.replace(/[()\\]/g, "\\$&")}) Tj T*`),
    "ET",
  ].join("\n");

  const streamPayload = compressed ? zlib.deflateSync(Buffer.from(ops, "latin1")) : Buffer.from(ops, "latin1");
  const filterHeader = compressed ? "/Filter /FlateDecode " : "";
  return Buffer.concat([
    Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${streamPayload.length} ${filterHeader}>>\nstream\n`, "latin1"),
    streamPayload,
    Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
  ]);
}

test("extractTextFromPdfBuffer reads both uncompressed and FlateDecode PDF streams", () => {
  const plainPdf = buildSimplePdf(["Complete Blood Count Report", "Hemoglobin: 13.8 g/dL (Ref 13.0-17.0)"], false);
  const plainText = extractTextFromPdfBuffer(plainPdf);
  assert.ok(plainText.includes("Complete Blood Count Report"));
  assert.ok(plainText.includes("Hemoglobin: 13.8 g/dL"));

  const zipPdf = buildSimplePdf(["Lipid Profile Test", "Total Cholesterol: 210 mg/dL"], true);
  const zipText = extractTextFromPdfBuffer(zipPdf);
  assert.ok(zipText.includes("Lipid Profile Test"));
  assert.ok(zipText.includes("Total Cholesterol: 210 mg/dL"));
});

test("extractMedicalReportText rejects scanned PDFs and unconfigured image OCR honestly", () => {
  const emptyPdf = Buffer.from("%PDF-1.4\n%image-only scanned pdf\n%%EOF", "latin1");
  assert.throws(
    () => extractMedicalReportText(emptyPdf, "application/pdf", "en"),
    (err) => err instanceof ReportAnalysisError && err.code === "SCANNED_OR_UNREADABLE_PDF"
  );

  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.throws(
    () => extractMedicalReportText(fakePng, "image/png", "ta"),
    (err) => err instanceof ReportAnalysisError && err.code === "OCR_NOT_CONFIGURED"
  );
});

test("normalizeAnalysisResult enforces safe schema defaults and bilingual disclaimers", () => {
  const outEn = normalizeAnalysisResult(
    {
      report_type: "CBC",
      summary: "Synthetic test summary",
      urgency: "invalid_urgency",
      findings: [
        { test_name: "Hemoglobin", reported_value: "11.2", unit: "g/dL", reference_range: "12.0-16.0", status: "low" },
        { test_name: "", reported_value: "bad" },
      ],
    },
    "en"
  );
  assert.equal(outEn.urgency, "routine");
  assert.equal(outEn.findings.length, 1);
  assert.equal(outEn.findings[0].status, "low");
  assert.ok(outEn.disclaimer.toLowerCase().includes("not a medical diagnosis"));

  const outTa = normalizeAnalysisResult({ report_type: "CBC", summary: "சோதனை" }, "ta");
  assert.equal(outTa.language, "ta");
  assert.ok(/[\u0B80-\u0BFF]/.test(outTa.disclaimer));
});

test("analyzeMedicalReportText works with mocked Groq client and maps upstream errors", async () => {
  const mockClient = {
    chat: {
      completions: {
        async create() {
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    report_type: "Lipid Profile",
                    summary: "Cholesterol summary.",
                    findings: [
                      {
                        test_name: "LDL Cholesterol",
                        reported_value: "145",
                        unit: "mg/dL",
                        reference_range: "< 100",
                        status: "high",
                        note: "Above supplied range",
                      },
                    ],
                    abnormal_findings: [],
                    term_explanations: [{ term: "LDL", explanation: "Low-density lipoprotein." }],
                    doctor_questions: ["Should I repeat this test?"],
                    urgency: "routine",
                    urgency_reason: "Mild elevation for routine discussion.",
                  }),
                },
              },
            ],
          };
        },
      },
    },
  };

  const { analysis } = await analyzeMedicalReportText({
    extractedText: "LDL Cholesterol: 145 mg/dL (Ref < 100)",
    documentCategory: "Laboratory Reports",
    preferredLanguage: "en",
    groqClientOverride: mockClient,
  });
  assert.equal(analysis.report_type, "Lipid Profile");
  assert.equal(analysis.findings[0].status, "high");

  const rateLimitedClient = {
    chat: {
      completions: {
        async create() {
          const e = new Error("Rate limited");
          e.status = 429;
          throw e;
        },
      },
    },
  };
  await assert.rejects(
    () =>
      analyzeMedicalReportText({
        extractedText: "Sample text with enough length for test",
        groqClientOverride: rateLimitedClient,
      }),
    (err) => err instanceof ReportAnalysisError && err.code === "RATE_LIMITED"
  );
});

test("Community Analytics & Vault AI analysis endpoints enforce real data, consent, and role isolation", async () => {
  const testPort = 5089;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const testSecret = "report-analysis-test-secret-12345";
  const testVaultKey = crypto.randomBytes(32).toString("hex");
  process.env.SESSION_SECRET = testSecret;

  const serverProc = spawn(process.execPath, ["server.js"], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(testPort),
      SESSION_SECRET: testSecret,
      VAULT_ENCRYPTION_KEY: testVaultKey,
      MONGODB_TEST_SEED_USERS: JSON.stringify([
        { id: "m-ana-1", name: "Member 1", email: "m1@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        { id: "m-ana-2", name: "Member 2", email: "m2@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        { id: "w-ana-1", name: "Worker 1", email: "w1@bitsathy.ac.in", role: "worker", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
      ]),
    },
    stdio: "ignore",
  });

  for (let i = 0; i < 40; i += 1) {
    try {
      const probe = await fetch(`http://localhost:${testPort}/health`);
      if (probe.ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  const m1Token = createSessionToken({ id: "m-ana-1", email: "m1@gmail.com", role: "member" });
  const m2Token = createSessionToken({ id: "m-ana-2", email: "m2@gmail.com", role: "member" });
  const w1Token = createSessionToken({ id: "w-ana-1", email: "w1@bitsathy.ac.in", role: "worker" });

  try {
    // 1. Community analytics returns structured live aggregate object
    const anaRes = await fetch(`http://localhost:${testPort}/api/community/analytics`);
    assert.equal(anaRes.status, 200);
    const anaJson = await anaRes.json();
    assert.equal(anaJson.success, true);
    assert.equal(typeof anaJson.analytics.totals.totalConcerns, "number");
    assert.equal(typeof anaJson.analytics.totals.availableFacilities, "number");
    assert.ok(Array.isArray(anaJson.analytics.concernTrends));
    assert.ok(Array.isArray(anaJson.analytics.categoryBreakdown));

    // 2. Upload a synthetic scanned PDF for member 1
    const upRes = await fetch(`http://localhost:${testPort}/api/documents`, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        Authorization: `Bearer ${m1Token}`,
        "X-Original-Filename": "scan.pdf",
        "X-Display-Name": "Scanned Report",
        "X-Document-Category": "Laboratory Reports",
      },
      body: Buffer.from("%PDF-1.4\n%image only scan without text layer\n%%EOF"),
    });
    assert.equal(upRes.status, 201);
    const docId = (await upRes.json()).document.id;

    // 3. Authorization checks
    assert.equal(
      (await fetch(`http://localhost:${testPort}/api/documents/${docId}/analyze`, { method: "POST" })).status,
      401
    );
    assert.equal(
      (
        await fetch(`http://localhost:${testPort}/api/documents/${docId}/analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${w1Token}` },
          body: JSON.stringify({ consent: true }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`http://localhost:${testPort}/api/documents/${docId}/analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${m2Token}` },
          body: JSON.stringify({ consent: true }),
        })
      ).status,
      403
    );

    // 4. Consent is strictly required
    const noConsentRes = await fetch(`http://localhost:${testPort}/api/documents/${docId}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${m1Token}` },
      body: JSON.stringify({ consent: false }),
    });
    assert.equal(noConsentRes.status, 400);
    assert.equal((await noConsentRes.json()).code, "CONSENT_REQUIRED");

    // 5. Scanned PDF returns honest 422 instead of guessing values
    const scannedRes = await fetch(`http://localhost:${testPort}/api/documents/${docId}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${m1Token}` },
      body: JSON.stringify({ consent: true, preferredLanguage: "en" }),
    });
    assert.equal(scannedRes.status, 422);
    assert.equal((await scannedRes.json()).code, "SCANNED_OR_UNREADABLE_PDF");

    // 6. GET analysis returns 404 when no saved analysis exists
    const getRes = await fetch(`http://localhost:${testPort}/api/documents/${docId}/analysis`, {
      headers: { Authorization: `Bearer ${m1Token}` },
    });
    assert.equal(getRes.status, 404);
  } finally {
    serverProc.kill();
  }
});
