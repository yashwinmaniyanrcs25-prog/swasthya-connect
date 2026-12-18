import crypto from "crypto";
import fs from "fs";
import { Readable } from "stream";
import { GridFSBucket, ObjectId } from "mongodb";
import { getMongoDatabase } from "./mongoDatabase.js";
import {
  deleteEncryptedDocumentFile,
  resolveSafeStoragePath,
  VaultError,
  writeEncryptedDocumentFile,
} from "./vaultCryptoService.js";

const GRIDFS_BUCKET_NAME = "medical_vault";
const MEMORY_CHUNK_SIZE = 255 * 1024;

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key, data, encoding) {
  const mac = crypto.createHmac("sha256", key).update(data);
  return encoding ? mac.digest(encoding) : mac.digest();
}

export function getObjectStorageConfig(env = process.env) {
  const rawEndpoint = (env.VAULT_S3_ENDPOINT || env.OBJECT_STORAGE_ENDPOINT || "")
    .trim()
    .replace(/\/+$/, "");
  const accountId = (env.OBJECT_STORAGE_ACCOUNT_ID || "").trim();
  const endpoint =
    rawEndpoint || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");
  const bucket = (env.VAULT_S3_BUCKET || env.OBJECT_STORAGE_BUCKET || "").trim();
  const accessKeyId = (
    env.VAULT_S3_ACCESS_KEY_ID ||
    env.OBJECT_STORAGE_ACCESS_KEY_ID ||
    ""
  ).trim();
  const secretAccessKey = (
    env.VAULT_S3_SECRET_ACCESS_KEY ||
    env.OBJECT_STORAGE_SECRET_ACCESS_KEY ||
    ""
  ).trim();
  const region = (env.VAULT_S3_REGION || env.OBJECT_STORAGE_REGION || "auto").trim() || "auto";
  const prefix = (env.VAULT_S3_PREFIX || "medical-documents")
    .trim()
    .replace(/^\/+|\/+$/g, "");

  return { endpoint, bucket, accessKeyId, secretAccessKey, region, prefix };
}

export function isObjectStorageConfigured(env = process.env) {
  const cfg = getObjectStorageConfig(env);
  return Boolean(cfg.endpoint && cfg.bucket && cfg.accessKeyId && cfg.secretAccessKey);
}

export function resolveVaultStorageProvider(env = process.env) {
  const explicit = (env.VAULT_STORAGE_PROVIDER || "").trim().toLowerCase();
  if (explicit === "gridfs" || explicit === "s3" || explicit === "local") {
    return explicit;
  }
  if (isObjectStorageConfigured(env)) {
    return "s3";
  }
  // Default to MongoDB GridFS in production and whenever MongoDB is used,
  // avoiding ephemeral local filesystem storage.
  return "gridfs";
}

export function validateVaultStorageConfig(env = process.env) {
  const provider = resolveVaultStorageProvider(env);
  const hasS3 = isObjectStorageConfigured(env);

  if (provider === "s3" && !hasS3) {
    return {
      valid: false,
      reason:
        "VAULT_STORAGE_PROVIDER=s3 requires VAULT_S3_ENDPOINT, VAULT_S3_BUCKET, VAULT_S3_ACCESS_KEY_ID, and VAULT_S3_SECRET_ACCESS_KEY.",
    };
  }

  if ((env.NODE_ENV || "").trim().toLowerCase() === "production") {
    if (provider === "local") {
      if (!(env.VAULT_DIR || env.DATA_DIR || "").trim()) {
        return {
          valid: false,
          reason:
            "VAULT_STORAGE_PROVIDER=local in production requires VAULT_DIR or DATA_DIR pointing to a persistent volume.",
        };
      }
    }
  }

  return { valid: true, mode: provider };
}

function buildObjectKey(storageId, prefix) {
  const safeId = String(storageId || "").replace(/[^a-zA-Z0-9._-]/g, "");
  if (!safeId) {
    throw new VaultError("Invalid storage identifier.", 400, "INVALID_STORAGE_ID");
  }
  return prefix ? `${prefix}/${safeId}` : safeId;
}

async function signedS3Request({ method, storageId, body = Buffer.alloc(0), env = process.env }) {
  const cfg = getObjectStorageConfig(env);
  const keyPath = buildObjectKey(storageId, cfg.prefix);
  const baseUrl = new URL(cfg.endpoint);
  const objectUrl = new URL(`${baseUrl.origin}/${cfg.bucket}/${keyPath}`);

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);

  const canonicalHeaders =
    `host:${objectUrl.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";

  const canonicalRequest = [
    method,
    objectUrl.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, cfg.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = hmacSha256(kSigning, stringToSign, "hex");

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(objectUrl.toString(), {
    method,
    headers: {
      Host: objectUrl.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: authorization,
      ...(method === "PUT" ? { "Content-Type": "application/octet-stream" } : {}),
    },
    ...(method === "PUT" ? { body } : {}),
  });
}

async function putGridFsObject(packedBuffer, env = process.env) {
  const db = await getMongoDatabase(env);
  const storageId = new ObjectId().toHexString();

  if (db.__isMemoryMongo) {
    const filesCol = db.collection(`${GRIDFS_BUCKET_NAME}.files`);
    const chunksCol = db.collection(`${GRIDFS_BUCKET_NAME}.chunks`);
    await filesCol.insertOne({
      id: storageId,
      _id: storageId,
      filename: `${storageId}.enc`,
      length: packedBuffer.length,
      chunkSize: MEMORY_CHUNK_SIZE,
      uploadDate: new Date(),
    });
    for (let offset = 0, n = 0; offset < packedBuffer.length; offset += MEMORY_CHUNK_SIZE, n += 1) {
      const slice = packedBuffer.subarray(offset, offset + MEMORY_CHUNK_SIZE);
      await chunksCol.insertOne({
        files_id: storageId,
        n,
        dataBase64: slice.toString("base64"),
      });
    }
    return { storageId, provider: "gridfs" };
  }

  const bucket = new GridFSBucket(db, { bucketName: GRIDFS_BUCKET_NAME });
  const objectId = new ObjectId(storageId);
  await new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStreamWithId(objectId, `${storageId}.enc`, {
      contentType: "application/octet-stream",
    });
    uploadStream.once("error", reject);
    uploadStream.once("finish", resolve);
    Readable.from(packedBuffer).pipe(uploadStream);
  });

  return { storageId, provider: "gridfs" };
}

async function getGridFsObject(storageId, env = process.env) {
  if (!storageId) return null;
  const db = await getMongoDatabase(env);

  if (db.__isMemoryMongo) {
    const filesCol = db.collection(`${GRIDFS_BUCKET_NAME}.files`);
    const chunksCol = db.collection(`${GRIDFS_BUCKET_NAME}.chunks`);
    const fileDoc = await filesCol.findOne({ _id: String(storageId) });
    if (!fileDoc) return null;
    const chunks = await chunksCol
      .find({ files_id: String(storageId) })
      .sort({ n: 1 })
      .toArray();
    return Buffer.concat(chunks.map((c) => Buffer.from(c.dataBase64, "base64")));
  }

  let objectId;
  try {
    objectId = new ObjectId(String(storageId));
  } catch {
    return null;
  }

  const bucket = new GridFSBucket(db, { bucketName: GRIDFS_BUCKET_NAME });
  const files = await bucket.find({ _id: objectId }).limit(1).toArray();
  if (!files.length) return null;

  return new Promise((resolve, reject) => {
    const chunks = [];
    const downloadStream = bucket.openDownloadStream(objectId);
    downloadStream.on("data", (chunk) => chunks.push(chunk));
    downloadStream.once("error", (err) => {
      if (err?.code === "ENOENT") {
        resolve(null);
      } else {
        reject(err);
      }
    });
    downloadStream.once("end", () => resolve(Buffer.concat(chunks)));
  });
}

async function deleteGridFsObject(storageId, env = process.env) {
  if (!storageId) return;
  const db = await getMongoDatabase(env);

  if (db.__isMemoryMongo) {
    const filesCol = db.collection(`${GRIDFS_BUCKET_NAME}.files`);
    const chunksCol = db.collection(`${GRIDFS_BUCKET_NAME}.chunks`);
    await filesCol.deleteOne({ _id: String(storageId) });
    await chunksCol.deleteMany({ files_id: String(storageId) });
    return;
  }

  let objectId;
  try {
    objectId = new ObjectId(String(storageId));
  } catch {
    return;
  }

  const bucket = new GridFSBucket(db, { bucketName: GRIDFS_BUCKET_NAME });
  try {
    await bucket.delete(objectId);
  } catch (err) {
    if (!String(err?.message || "").includes("File not found")) {
      throw err;
    }
  }
}

export async function putEncryptedObject(packedBuffer, env = process.env) {
  const provider = resolveVaultStorageProvider(env);

  if (provider === "s3") {
    const storageId = `${crypto.randomUUID()}.enc`;
    const res = await signedS3Request({ method: "PUT", storageId, body: packedBuffer, env });
    if (!res.ok) {
      throw new VaultError(
        `Private object storage upload failed (${res.status}).`,
        502,
        "OBJECT_STORAGE_UPLOAD_FAILED"
      );
    }
    return { storageId, provider: "s3" };
  }

  if (provider === "local") {
    const storageId = writeEncryptedDocumentFile(packedBuffer);
    return { storageId, provider: "local" };
  }

  return putGridFsObject(packedBuffer, env);
}

export async function getEncryptedObject(storageId, providerHint = "", env = process.env) {
  const provider = providerHint || resolveVaultStorageProvider(env);

  if (provider === "s3") {
    if (!isObjectStorageConfigured(env)) {
      throw new VaultError(
        "Private object storage credentials are not configured.",
        503,
        "OBJECT_STORAGE_NOT_CONFIGURED"
      );
    }
    const res = await signedS3Request({ method: "GET", storageId, env });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new VaultError(
        `Private object storage download failed (${res.status}).`,
        502,
        "OBJECT_STORAGE_DOWNLOAD_FAILED"
      );
    }
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  }

  if (provider === "local") {
    const filePath = resolveSafeStoragePath(storageId);
    if (!fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath);
  }

  return getGridFsObject(storageId, env);
}

export async function deleteEncryptedObject(storageId, providerHint = "", env = process.env) {
  if (!storageId) return;
  const provider = providerHint || resolveVaultStorageProvider(env);

  if (provider === "s3") {
    if (isObjectStorageConfigured(env)) {
      await signedS3Request({ method: "DELETE", storageId, env }).catch(() => {});
    }
    return;
  }

  if (provider === "local") {
    deleteEncryptedDocumentFile(storageId);
    return;
  }

  await deleteGridFsObject(storageId, env);
}
