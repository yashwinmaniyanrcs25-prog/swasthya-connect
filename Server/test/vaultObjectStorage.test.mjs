import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  decryptDocumentBuffer,
  encryptDocumentBuffer,
} from "../services/vaultCryptoService.js";
import {
  deleteEncryptedObject,
  getEncryptedObject,
  isObjectStorageConfigured,
  putEncryptedObject,
  resolveVaultStorageProvider,
  validateVaultStorageConfig,
} from "../services/vaultObjectStorage.js";

test("validateVaultStorageConfig defaults to MongoDB GridFS in production with zero S3/R2 dependency", () => {
  const defaultProd = validateVaultStorageConfig({ NODE_ENV: "production" });
  assert.equal(defaultProd.valid, true);
  assert.equal(defaultProd.mode, "gridfs");
  assert.equal(resolveVaultStorageProvider({ NODE_ENV: "production" }), "gridfs");

  const explicitGridfs = validateVaultStorageConfig({
    NODE_ENV: "production",
    VAULT_STORAGE_PROVIDER: "gridfs",
  });
  assert.equal(explicitGridfs.valid, true);
  assert.equal(explicitGridfs.mode, "gridfs");

  const localProdNoDir = validateVaultStorageConfig({
    NODE_ENV: "production",
    VAULT_STORAGE_PROVIDER: "local",
  });
  assert.equal(localProdNoDir.valid, false);

  const localProdWithDir = validateVaultStorageConfig({
    NODE_ENV: "production",
    VAULT_STORAGE_PROVIDER: "local",
    VAULT_DIR: "/var/data/vault",
  });
  assert.equal(localProdWithDir.valid, true);
  assert.equal(localProdWithDir.mode, "local");
});

test("GridFS vault storage encrypts before upload, chunks multi-chunk buffers, decrypts, and deletes cleanly", async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  try {
    const key = crypto.randomBytes(32);
    // > 255 KB to exercise multi-chunk GridFS storage
    const plaintext = Buffer.concat([
      Buffer.from("%PDF-1.4\nEncrypted GridFS Multi-Chunk Test\n"),
      crypto.randomBytes(300 * 1024),
    ]);
    const packed = encryptDocumentBuffer(plaintext, key);

    const { storageId, provider } = await putEncryptedObject(packed, { NODE_ENV: "test" });
    assert.equal(provider, "gridfs");
    assert.ok(typeof storageId === "string" && storageId.length === 24);

    const downloaded = await getEncryptedObject(storageId, provider, { NODE_ENV: "test" });
    assert.ok(Buffer.isBuffer(downloaded));
    const decrypted = decryptDocumentBuffer(downloaded, key);
    assert.deepEqual(decrypted, plaintext);

    // Tampered ciphertext must fail AES-256-GCM authentication tag verification
    const tampered = Buffer.from(downloaded);
    tampered[tampered.length - 1] ^= 0xff;
    assert.throws(() => decryptDocumentBuffer(tampered, key));

    await deleteEncryptedObject(storageId, provider, { NODE_ENV: "test" });
    const afterDelete = await getEncryptedObject(storageId, provider, { NODE_ENV: "test" });
    assert.equal(afterDelete, null);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
  }
});

test("Optional S3 provider abstraction signs private requests and preserves AES-256-GCM ciphertext", async () => {
  const env = {
    VAULT_STORAGE_PROVIDER: "s3",
    OBJECT_STORAGE_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
    OBJECT_STORAGE_BUCKET: "swasthya-vault-private",
    OBJECT_STORAGE_ACCESS_KEY_ID: "AKIA_TEST",
    OBJECT_STORAGE_SECRET_ACCESS_KEY: "SECRET_TEST",
  };
  assert.equal(isObjectStorageConfigured(env), true);

  const key = crypto.randomBytes(32);
  const plaintext = Buffer.from("%PDF-1.4\nPrivate Medical Record Sample\n");
  const packed = encryptDocumentBuffer(plaintext, key);

  const storedObjects = new Map();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, opts) => {
      assert.ok(String(opts.headers.Authorization || "").startsWith("AWS4-HMAC-SHA256 "));
      if (opts.method === "PUT") {
        const buf = Buffer.from(opts.body);
        assert.equal(buf.includes(Buffer.from("Private Medical Record Sample")), false);
        storedObjects.set(url, buf);
        return { ok: true, status: 200 };
      }
      if (opts.method === "GET") {
        const buf = storedObjects.get(url);
        if (!buf) return { ok: false, status: 404 };
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        };
      }
      if (opts.method === "DELETE") {
        storedObjects.delete(url);
        return { ok: true, status: 204 };
      }
      return { ok: false, status: 405 };
    };

    const { storageId, provider } = await putEncryptedObject(packed, env);
    assert.equal(provider, "s3");

    const downloaded = await getEncryptedObject(storageId, provider, env);
    const decrypted = decryptDocumentBuffer(downloaded, key);
    assert.deepEqual(decrypted, plaintext);

    await deleteEncryptedObject(storageId, provider, env);
    assert.equal(await getEncryptedObject(storageId, provider, env), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
