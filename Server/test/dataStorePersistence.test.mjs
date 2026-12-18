import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("DATA_DIR and VAULT_DIR configure persistent storage for all JSON collections and encrypted vault files", () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "swasthya-render-persist-"));
  const customVault = path.join(tempRoot, "custom-vault");

  try {
    // Seed an existing users.json in tempRoot to verify ensureDataFiles never overwrites existing data
    const preSeedUsers = [{ id: "existing-1", email: "keep@example.com", role: "member" }];
    fs.writeFileSync(path.join(tempRoot, "users.json"), JSON.stringify(preSeedUsers, null, 2));

    const script = `
      import assert from "node:assert/strict";
      import fs from "node:fs";
      import path from "node:path";
      import crypto from "node:crypto";
      import { DATA_FILES, STORAGE_ROOT, ensureDataFiles, readCollection, writeCollection } from "./Server/services/dataStore.js";
      import { PRIVATE_VAULT_DIR, encryptDocumentBuffer, decryptDocumentBuffer, resolveSafeStoragePath, writeEncryptedDocumentFile, deleteEncryptedDocumentFile } from "./Server/services/vaultCryptoService.js";

      assert.equal(STORAGE_ROOT, ${JSON.stringify(tempRoot)});
      assert.equal(PRIVATE_VAULT_DIR, ${JSON.stringify(customVault)});
      ensureDataFiles();

      for (const filePath of Object.values(DATA_FILES)) {
        assert.ok(filePath.startsWith(${JSON.stringify(tempRoot)}), filePath);
        assert.ok(fs.existsSync(filePath), "missing " + filePath);
      }

      const users = readCollection(DATA_FILES.users);
      assert.equal(users.length, 1);
      assert.equal(users[0].email, "keep@example.com");

      writeCollection(DATA_FILES.facilities, [{ id: "fac-1", name: "Persistent Clinic" }]);
      const facs = readCollection(DATA_FILES.facilities);
      assert.equal(facs[0].name, "Persistent Clinic");

      const key = crypto.randomBytes(32);
      const packed = encryptDocumentBuffer(Buffer.from("lab-report-pdf"), key);
      const storageId = writeEncryptedDocumentFile(packed);
      const targetPath = resolveSafeStoragePath(storageId);
      assert.ok(targetPath.startsWith(PRIVATE_VAULT_DIR));
      assert.ok(fs.existsSync(targetPath));
      const loaded = decryptDocumentBuffer(fs.readFileSync(targetPath), key);
      assert.equal(loaded.toString("utf8"), "lab-report-pdf");
      deleteEncryptedDocumentFile(storageId);
    `;

    const res = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATA_DIR: tempRoot,
        VAULT_DIR: customVault,
      },
      encoding: "utf8",
    });

    assert.equal(res.status, 0, res.stderr || res.stdout);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
