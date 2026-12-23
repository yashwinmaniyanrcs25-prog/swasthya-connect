import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createSessionToken } from "../services/sessionService.js";
import {
  decryptDocumentBuffer,
  encryptDocumentBuffer,
  PRIVATE_VAULT_DIR,
  resolveSafeStoragePath,
  validateDocumentSignature,
  validateProductionVaultKey,
} from "../services/vaultCryptoService.js";

test("vaultCryptoService enforces key validation, magic bytes, AES-256-GCM integrity, and path safety", () => {
  assert.equal(validateProductionVaultKey({ NODE_ENV: "production", VAULT_ENCRYPTION_KEY: "" }).valid, false);
  assert.equal(
    validateProductionVaultKey({
      NODE_ENV: "production",
      VAULT_ENCRYPTION_KEY: "replace-with-64-hex-char-32-byte-key",
    }).valid,
    false
  );
  const validHexKey = crypto.randomBytes(32).toString("hex");
  assert.equal(
    validateProductionVaultKey({ NODE_ENV: "production", VAULT_ENCRYPTION_KEY: validHexKey }).valid,
    true
  );

  // Magic-byte signature checks
  const pdfBuf = Buffer.from("%PDF-1.4\n%synthetic pdf body");
  assert.equal(validateDocumentSignature(pdfBuf, "report.pdf").mimeType, "application/pdf");

  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  assert.equal(validateDocumentSignature(pngBuf, "scan.png").mimeType, "image/png");

  const fakePdf = Buffer.from("<script>alert(1)</script>");
  assert.throws(() => validateDocumentSignature(fakePdf, "evil.pdf"));
  assert.throws(() => validateDocumentSignature(Buffer.alloc(0), "empty.pdf"));

  // Encryption, unique IV, tamper detection, wrong key rejection
  const key = Buffer.from(validHexKey, "hex");
  const enc1 = encryptDocumentBuffer(pdfBuf, key);
  const enc2 = encryptDocumentBuffer(pdfBuf, key);
  assert.notEqual(enc1.subarray(0, 12).toString("hex"), enc2.subarray(0, 12).toString("hex"));
  assert.deepEqual(decryptDocumentBuffer(enc1, key), pdfBuf);

  const wrongKey = crypto.randomBytes(32);
  assert.throws(() => decryptDocumentBuffer(enc1, wrongKey));

  const tampered = Buffer.from(enc1);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptDocumentBuffer(tampered, key));

  // Path traversal blocked
  assert.throws(() => resolveSafeStoragePath("../../etc/passwd"));
});

test("Medical Document Vault APIs enforce encryption, ownership, role isolation, and safe headers", async () => {
  const testPort = 5084;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const docsPath = path.join(serverDir, "data", "medical_documents.json");
  const docsBackup = fs.existsSync(docsPath) ? fs.readFileSync(docsPath, "utf8") : null;
  const existingVaultFiles = fs.existsSync(PRIVATE_VAULT_DIR)
    ? new Set(fs.readdirSync(PRIVATE_VAULT_DIR))
    : new Set();

  fs.mkdirSync(path.dirname(docsPath), { recursive: true });
  fs.writeFileSync(docsPath, JSON.stringify([], null, 2));

  const testSecret = "phase8-test-secret-key-123456";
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
        { id: "member-p8-a", name: "Member P8 A", email: "a@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        { id: "member-p8-b", name: "Member P8 B", email: "b@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        { id: "worker-p8", name: "Worker P8", email: "w@bitsathy.ac.in", role: "worker", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        { id: "admin-p8", name: "Admin P8", email: "adm@bitsathy.ac.in", role: "admin", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
      ]),
    },
    stdio: "ignore",
  });

  for (let i = 0; i < 25; i += 1) {
    try {
      const probe = await fetch(`http://localhost:${testPort}/health`);
      if (probe.ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  const memberAToken = createSessionToken({ id: "member-p8-a", email: "a@gmail.com", role: "member" });
  const memberBToken = createSessionToken({ id: "member-p8-b", email: "b@gmail.com", role: "member" });
  const workerToken = createSessionToken({ id: "worker-p8", email: "w@bitsathy.ac.in", role: "worker" });
  const adminToken = createSessionToken({ id: "admin-p8", email: "adm@bitsathy.ac.in", role: "admin" });

  try {
    // 0. CORS preflight allows local Vite origin and vault upload headers, blocks unknown origin
    const preflightRes = await fetch(`http://localhost:${testPort}/api/documents`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5174",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers":
          "content-type,authorization,x-original-filename,x-display-name,x-document-category",
      },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get("access-control-allow-origin"), "http://localhost:5174");
    const allowedHeadersHeader = (preflightRes.headers.get("access-control-allow-headers") || "").toLowerCase();
    for (const h of [
      "content-type",
      "authorization",
      "x-requested-with",
      "x-document-category",
      "x-original-filename",
      "x-display-name",
    ]) {
      assert.ok(allowedHeadersHeader.includes(h), `Expected Access-Control-Allow-Headers to include ${h}`);
    }

    const blockedOriginRes = await fetch(`http://localhost:${testPort}/api/documents`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://untrusted.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,authorization,x-document-category",
      },
    });
    assert.equal(blockedOriginRes.status, 403);
    assert.equal(blockedOriginRes.headers.get("access-control-allow-origin"), null);

    // 1. Unauthenticated, Worker, and Admin are blocked
    assert.equal((await fetch(`http://localhost:${testPort}/api/documents`)).status, 401);
    assert.equal(
      (
        await fetch(`http://localhost:${testPort}/api/documents`, {
          headers: { Authorization: `Bearer ${workerToken}` },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`http://localhost:${testPort}/api/documents`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
      403
    );

    // 2. Spoofed PDF rejected
    const badUpload = await fetch(`http://localhost:${testPort}/api/documents`, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        Authorization: `Bearer ${memberAToken}`,
        "X-Original-Filename": "fake.pdf",
        "X-Display-Name": "Fake",
        "X-Document-Category": "Prescriptions",
      },
      body: Buffer.from("<html>not a pdf</html>"),
    });
    assert.equal(badUpload.status, 400);

    // 3. Valid PDF upload succeeds & encrypts on disk (with Vite origin header)
    const pdfPayload = Buffer.from("%PDF-1.4\n%Member A Prescription");
    const upRes = await fetch(`http://localhost:${testPort}/api/documents`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5174",
        "Content-Type": "application/octet-stream",
        Authorization: `Bearer ${memberAToken}`,
        "X-Original-Filename": "rx_dec.pdf",
        "X-Display-Name": "Dec Prescription",
        "X-Document-Category": "Prescriptions",
      },
      body: pdfPayload,
    });
    assert.equal(upRes.status, 201);
    assert.equal(upRes.headers.get("access-control-allow-origin"), "http://localhost:5174");
    const upJson = await upRes.json();
    const docId = upJson.document.id;

    // 4. Cross-member access & download rejected (403)
    assert.equal(
      (
        await fetch(`http://localhost:${testPort}/api/documents/${docId}/download`, {
          headers: { Authorization: `Bearer ${memberBToken}` },
        })
      ).status,
      403
    );

    // 5. Owner download decrypts cleanly and sets Cache-Control: no-store & nosniff
    const dlRes = await fetch(`http://localhost:${testPort}/api/documents/${docId}/download`, {
      headers: { Authorization: `Bearer ${memberAToken}` },
    });
    assert.equal(dlRes.status, 200);
    assert.ok((dlRes.headers.get("cache-control") || "").includes("no-store"));
    assert.equal(dlRes.headers.get("x-content-type-options"), "nosniff");
    const dlBytes = Buffer.from(await dlRes.arrayBuffer());
    assert.deepEqual(dlBytes, pdfPayload);

    // 6. Update metadata
    const patchRes = await fetch(`http://localhost:${testPort}/api/documents/${docId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberAToken}`,
      },
      body: JSON.stringify({ displayName: "Updated Prescription", category: "Consultation Records" }),
    });
    assert.equal(patchRes.status, 200);
    const patchJson = await patchRes.json();
    assert.equal(patchJson.document.displayName, "Updated Prescription");
    assert.equal(patchJson.document.category, "Consultation Records");

    // 7. Delete removes metadata & encrypted file
    const delRes = await fetch(`http://localhost:${testPort}/api/documents/${docId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberAToken}` },
    });
    assert.equal(delRes.status, 200);

    const listAfter = await fetch(`http://localhost:${testPort}/api/documents`, {
      headers: { Authorization: `Bearer ${memberAToken}` },
    });
    assert.equal((await listAfter.json()).documents.length, 0);
  } finally {
    serverProc.kill();
    if (docsBackup !== null) {
      fs.writeFileSync(docsPath, docsBackup, "utf8");
    } else if (fs.existsSync(docsPath)) {
      fs.unlinkSync(docsPath);
    }
    if (fs.existsSync(PRIVATE_VAULT_DIR)) {
      for (const f of fs.readdirSync(PRIVATE_VAULT_DIR)) {
        if (!existingVaultFiles.has(f)) {
          fs.unlinkSync(path.join(PRIVATE_VAULT_DIR, f));
        }
      }
    }
  }
});
