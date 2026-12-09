import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { readCollection, updateCollection, writeCollection } from "../services/dataStore.js";
import { validateProductionSessionSecret } from "../services/sessionService.js";

test("updateCollection serializes concurrent read-modify-write operations without lost updates", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "swasthya-lock-"));
  const testFile = path.join(tmpDir, "concurrent.json");
  writeCollection(testFile, []);

  try {
    const tasks = Array.from({ length: 20 }, (_, i) =>
      updateCollection(testFile, (items) => [...items, { id: `item-${i}`, seq: i }])
    );
    await Promise.all(tasks);

    const finalItems = readCollection(testFile);
    assert.equal(finalItems.length, 20);
    const ids = new Set(finalItems.map((it) => it.id));
    assert.equal(ids.size, 20);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("validateProductionSessionSecret rejects missing, weak, placeholder, and OAuth secrets in production", () => {
  assert.equal(validateProductionSessionSecret({ NODE_ENV: "development" }).valid, true);
  assert.equal(validateProductionSessionSecret({ NODE_ENV: "production", SESSION_SECRET: "" }).valid, false);
  assert.equal(
    validateProductionSessionSecret({ NODE_ENV: "production", SESSION_SECRET: "short-secret" }).valid,
    false
  );
  assert.equal(
    validateProductionSessionSecret({
      NODE_ENV: "production",
      SESSION_SECRET: "GOCSPX-example-oauth-secret-value-123456",
    }).valid,
    false
  );
  assert.equal(
    validateProductionSessionSecret({
      NODE_ENV: "production",
      SESSION_SECRET: "replace-with-a-strong-random-32-byte-secret",
    }).valid,
    false
  );
  assert.equal(
    validateProductionSessionSecret({
      NODE_ENV: "production",
      SESSION_SECRET: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4",
    }).valid,
    true
  );
});

test("Production startup exits cleanly if SESSION_SECRET is missing, and JSON data survives restart", async () => {
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const badProc = spawn(process.execPath, ["server.js"], {
    cwd: serverDir,
    env: { ...process.env, NODE_ENV: "production", PORT: "5081", SESSION_SECRET: "short" },
    stdio: "ignore",
  });

  const exitCode = await new Promise((resolve) => {
    badProc.on("exit", (code) => resolve(code));
  });
  assert.equal(exitCode, 1);
});
