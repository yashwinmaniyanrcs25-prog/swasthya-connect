import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PRIVATE_VAULT_DIR = process.env.VAULT_DIR?.trim()
  ? path.resolve(process.env.VAULT_DIR.trim())
  : process.env.DATA_DIR?.trim()
    ? path.join(path.resolve(process.env.DATA_DIR.trim()), "private", "medical-documents")
    : path.resolve(__dirname, "..", "private", "medical-documents");

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_DOCUMENTS_PER_MEMBER = 50;
export const MAX_MEMBER_QUOTA_BYTES = 100 * 1024 * 1024; // 100 MB

export const DOCUMENT_CATEGORIES = new Set([
  "Prescriptions",
  "Laboratory Reports",
  "Medical Scans and Imaging Reports",
  "Discharge Summaries",
  "Vaccination Records",
  "Consultation Records",
  "Other Medical Documents",
]);

export class VaultError extends Error {
  constructor(message, statusCode = 400, code = "VAULT_ERROR") {
    super(message);
    this.name = "VaultError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function ensurePrivateVaultDir() {
  if (!fs.existsSync(PRIVATE_VAULT_DIR)) {
    fs.mkdirSync(PRIVATE_VAULT_DIR, { recursive: true, mode: 0o700 });
  }
}

export function parseVaultKey(env = process.env) {
  const raw = (env.VAULT_ENCRYPTION_KEY || "").trim();
  if (!raw || raw.toLowerCase().includes("replace-with-")) {
    return null;
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }

  try {
    const b64 = Buffer.from(raw, "base64");
    if (b64.length === 32) {
      return b64;
    }
  } catch {
    // ignore
  }

  return null;
}

export function validateProductionVaultKey(env = process.env) {
  if ((env.NODE_ENV || "").trim().toLowerCase() !== "production") {
    return { valid: true };
  }
  const key = parseVaultKey(env);
  if (!key) {
    return {
      valid: false,
      reason:
        "VAULT_ENCRYPTION_KEY must be configured with 32 bytes (64 hex chars or 32-byte base64) in production.",
    };
  }
  return { valid: true };
}

export function requireVaultKey(env = process.env) {
  const key = parseVaultKey(env);
  if (!key) {
    throw new VaultError(
      "Medical Document Vault encryption key (VAULT_ENCRYPTION_KEY) is not configured on the server.",
      503,
      "VAULT_NOT_CONFIGURED"
    );
  }
  return key;
}

export function sanitizeFilename(name) {
  const base = path.basename(String(name || "document")).replace(/[^\w.\- ]+/g, "_").trim();
  return base.slice(0, 120) || "document";
}

/**
 * Validates file extension AND binary magic signature.
 * Never trusts browser-supplied Content-Type / MIME type.
 */
export function validateDocumentSignature(buffer, originalFilename) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new VaultError("Uploaded file is empty.", 400, "EMPTY_FILE");
  }
  if (buffer.length > MAX_DOCUMENT_BYTES) {
    throw new VaultError("File exceeds the 10 MB maximum size limit.", 413, "FILE_TOO_LARGE");
  }

  const ext = path.extname(String(originalFilename || "")).toLowerCase();

  const isPdfSig =
    buffer.length >= 5 &&
    buffer[0] === 0x25 && // %
    buffer[1] === 0x50 && // P
    buffer[2] === 0x44 && // D
    buffer[3] === 0x46 && // F
    buffer[4] === 0x2d; // -

  const isJpegSig =
    buffer.length >= 4 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;

  const isPngSig =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;

  if (ext === ".pdf" && isPdfSig) {
    return { mimeType: "application/pdf", extension: ".pdf" };
  }
  if ((ext === ".jpg" || ext === ".jpeg") && isJpegSig) {
    return { mimeType: "image/jpeg", extension: ext };
  }
  if (ext === ".png" && isPngSig) {
    return { mimeType: "image/png", extension: ".png" };
  }

  throw new VaultError(
    "Unsupported or invalid file. Only genuine PDF, JPEG, and PNG files are accepted.",
    400,
    "INVALID_FILE_SIGNATURE"
  );
}

/**
 * AES-256-GCM authenticated encryption with a unique 12-byte random IV per file.
 * Output format: [12-byte IV][16-byte AuthTag][ciphertext]
 */
export function encryptDocumentBuffer(plainBuffer, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]);
}

export function decryptDocumentBuffer(packedBuffer, key) {
  if (!Buffer.isBuffer(packedBuffer) || packedBuffer.length < 28) {
    throw new VaultError("Encrypted document payload is corrupted.", 500, "CORRUPT_CIPHERTEXT");
  }
  const iv = packedBuffer.subarray(0, 12);
  const authTag = packedBuffer.subarray(12, 28);
  const ciphertext = packedBuffer.subarray(28);

  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new VaultError(
      "Unable to authenticate or decrypt the requested document.",
      500,
      "DECRYPTION_FAILED"
    );
  }
}

export function resolveSafeStoragePath(storageId) {
  const safeId = path.basename(String(storageId || ""));
  if (!/^[0-9a-f]{48}\.enc$/.test(safeId)) {
    throw new VaultError("Invalid storage identifier.", 400, "INVALID_STORAGE_ID");
  }
  const resolved = path.resolve(PRIVATE_VAULT_DIR, safeId);
  if (!resolved.startsWith(PRIVATE_VAULT_DIR + path.sep)) {
    throw new VaultError("Invalid storage path.", 400, "PATH_TRAVERSAL_BLOCKED");
  }
  return resolved;
}

export function writeEncryptedDocumentFile(packedBuffer) {
  ensurePrivateVaultDir();
  const storageId = `${crypto.randomBytes(24).toString("hex")}.enc`;
  const targetPath = resolveSafeStoragePath(storageId);
  const tempPath = `${targetPath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tempPath, packedBuffer, { mode: 0o600 });
    fs.renameSync(tempPath, targetPath);
    return storageId;
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
    }
    throw err;
  }
}

export function deleteEncryptedDocumentFile(storageId) {
  try {
    const targetPath = resolveSafeStoragePath(storageId);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  } catch {
    // ignore missing/invalid cleanup
  }
}
