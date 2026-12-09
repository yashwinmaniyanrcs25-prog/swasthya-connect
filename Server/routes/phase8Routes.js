import express from "express";
import fs from "fs";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  DATA_FILES,
  readCollection,
  withCollectionLock,
  writeCollection,
} from "../services/dataStore.js";
import {
  decryptDocumentBuffer,
  deleteEncryptedDocumentFile,
  DOCUMENT_CATEGORIES,
  encryptDocumentBuffer,
  MAX_DOCUMENTS_PER_MEMBER,
  MAX_MEMBER_QUOTA_BYTES,
  requireVaultKey,
  resolveSafeStoragePath,
  sanitizeFilename,
  validateDocumentSignature,
  VaultError,
  writeEncryptedDocumentFile,
} from "../services/vaultCryptoService.js";

const router = express.Router();

function requireMemberOnly(req, res) {
  if (!req.user || req.user.role !== "member") {
    res.status(403).json({
      success: false,
      code: "FORBIDDEN",
      message: "Medical Document Vault is strictly private to Community Member accounts.",
    });
    return true;
  }
  return false;
}

function toSafeMetadata(doc) {
  return {
    id: doc.id,
    displayName: doc.displayName,
    originalFilename: doc.originalFilename,
    category: doc.category,
    mimeType: doc.mimeType,
    fileSize: doc.fileSize,
    uploadedAt: doc.uploadedAt,
    updatedAt: doc.updatedAt,
  };
}

function computeMemberUsage(allDocs, memberId) {
  const mine = allDocs.filter((d) => d.ownerMemberId === memberId);
  const totalBytes = mine.reduce((sum, d) => sum + (Number(d.fileSize) || 0), 0);
  return {
    count: mine.length,
    maxCount: MAX_DOCUMENTS_PER_MEMBER,
    totalBytes,
    maxBytes: MAX_MEMBER_QUOTA_BYTES,
  };
}

router.get("/documents", requireAuth, (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const allDocs = readCollection(DATA_FILES.medicalDocuments);
    const usage = computeMemberUsage(allDocs, req.user.uid);
    let mine = allDocs.filter((d) => d.ownerMemberId === req.user.uid);

    const category = (req.query.category || "All").toString().trim();
    const search = (req.query.search || "").toString().trim().toLowerCase();
    const sort = (req.query.sort || "newest").toString().trim().toLowerCase();

    if (category && category !== "All") {
      mine = mine.filter((d) => d.category === category);
    }
    if (search) {
      mine = mine.filter(
        (d) =>
          (d.displayName || "").toLowerCase().includes(search) ||
          (d.originalFilename || "").toLowerCase().includes(search) ||
          (d.category || "").toLowerCase().includes(search)
      );
    }

    mine.sort((a, b) => {
      const tA = new Date(a.uploadedAt).getTime();
      const tB = new Date(b.uploadedAt).getTime();
      return sort === "oldest" ? tA - tB : tB - tA;
    });

    return res.json({
      success: true,
      documents: mine.map(toSafeMetadata),
      usage,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load medical documents.",
    });
  }
});

router.get("/documents/usage", requireAuth, (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const allDocs = readCollection(DATA_FILES.medicalDocuments);
    return res.json({
      success: true,
      usage: computeMemberUsage(allDocs, req.user.uid),
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to check storage usage." });
  }
});

router.post(
  "/documents",
  requireAuth,
  express.raw({ type: "application/octet-stream", limit: "11mb" }),
  async (req, res) => {
    if (requireMemberOnly(req, res)) return;

    let writtenStorageId = null;
    try {
      const key = requireVaultKey(process.env);
      const buffer = req.body;
      const rawOrigName = req.headers["x-original-filename"]
        ? decodeURIComponent(String(req.headers["x-original-filename"]))
        : "document";
      const rawDisplayName = req.headers["x-display-name"]
        ? decodeURIComponent(String(req.headers["x-display-name"]))
        : rawOrigName;
      const category = String(req.headers["x-document-category"] || "Other Medical Documents").trim();

      if (!DOCUMENT_CATEGORIES.has(category)) {
        return res.status(400).json({
          success: false,
          message: "Please select a valid medical document category.",
        });
      }

      const displayName = rawDisplayName.trim().slice(0, 120);
      if (!displayName) {
        return res.status(400).json({
          success: false,
          message: "Document display name is required.",
        });
      }

      const safeOrigName = sanitizeFilename(rawOrigName);
      const sig = validateDocumentSignature(buffer, safeOrigName);
      const packed = encryptDocumentBuffer(buffer, key);
      writtenStorageId = writeEncryptedDocumentFile(packed);

      const result = await withCollectionLock(DATA_FILES.medicalDocuments, () => {
        const allDocs = readCollection(DATA_FILES.medicalDocuments);
        const usage = computeMemberUsage(allDocs, req.user.uid);
        if (usage.count >= MAX_DOCUMENTS_PER_MEMBER) {
          return {
            errorStatus: 409,
            errorMessage: `Document limit reached (${MAX_DOCUMENTS_PER_MEMBER} documents max).`,
          };
        }
        if (usage.totalBytes + buffer.length > MAX_MEMBER_QUOTA_BYTES) {
          return {
            errorStatus: 409,
            errorMessage: "Storage quota exceeded (100 MB maximum per member).",
          };
        }

        const nowIso = new Date().toISOString();
        const docRecord = {
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          ownerMemberId: req.user.uid,
          displayName,
          originalFilename: safeOrigName,
          category,
          mimeType: sig.mimeType,
          fileSize: buffer.length,
          storageId: writtenStorageId,
          uploadedAt: nowIso,
          updatedAt: nowIso,
        };

        allDocs.unshift(docRecord);
        writeCollection(DATA_FILES.medicalDocuments, allDocs);
        return {
          document: toSafeMetadata(docRecord),
          usage: computeMemberUsage(allDocs, req.user.uid),
        };
      });

      if (result.errorStatus) {
        deleteEncryptedDocumentFile(writtenStorageId);
        return res.status(result.errorStatus).json({
          success: false,
          message: result.errorMessage,
        });
      }

      return res.status(201).json({
        success: true,
        message: "Document encrypted and saved to your vault.",
        document: result.document,
        usage: result.usage,
      });
    } catch (err) {
      if (writtenStorageId) {
        deleteEncryptedDocumentFile(writtenStorageId);
      }
      if (err instanceof VaultError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          message: err.message,
        });
      }
      return res.status(500).json({
        success: false,
        message: "Unable to upload medical document.",
      });
    }
  }
);

router.get("/documents/:id", requireAuth, (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const allDocs = readCollection(DATA_FILES.medicalDocuments);
    const doc = allDocs.find((d) => String(d.id) === String(req.params.id));
    if (!doc) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    if (doc.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to access another member's document.",
      });
    }
    return res.json({ success: true, document: toSafeMetadata(doc) });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load document." });
  }
});

router.get("/documents/:id/download", requireAuth, (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const key = requireVaultKey(process.env);
    const allDocs = readCollection(DATA_FILES.medicalDocuments);
    const doc = allDocs.find((d) => String(d.id) === String(req.params.id));
    if (!doc) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    if (doc.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to download another member's document.",
      });
    }

    const filePath = resolveSafeStoragePath(doc.storageId);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        code: "STORAGE_FILE_MISSING",
        message: "The encrypted document file could not be located on storage.",
      });
    }

    const packed = fs.readFileSync(filePath);
    const plain = decryptDocumentBuffer(packed, key);
    const safeDownloadName = sanitizeFilename(doc.originalFilename || doc.displayName);

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", doc.mimeType || "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeDownloadName}"`
    );
    return res.send(plain);
  } catch (err) {
    if (err instanceof VaultError) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code,
        message: err.message,
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to decrypt or download document.",
    });
  }
});

router.patch("/documents/:id", requireAuth, async (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const { displayName, category } = req.body || {};

    const result = await withCollectionLock(DATA_FILES.medicalDocuments, () => {
      const allDocs = readCollection(DATA_FILES.medicalDocuments);
      const idx = allDocs.findIndex((d) => String(d.id) === String(req.params.id));
      if (idx === -1) return { errorStatus: 404, errorMessage: "Document not found." };

      const current = allDocs[idx];
      if (current.ownerMemberId !== req.user.uid) {
        return {
          errorStatus: 403,
          errorMessage: "Not authorized to edit another member's document.",
        };
      }

      const next = { ...current };
      if (displayName !== undefined) {
        const trimmed = typeof displayName === "string" ? displayName.trim().slice(0, 120) : "";
        if (!trimmed) {
          return { errorStatus: 400, errorMessage: "Display name cannot be empty." };
        }
        next.displayName = trimmed;
      }
      if (category !== undefined) {
        if (!DOCUMENT_CATEGORIES.has(category)) {
          return { errorStatus: 400, errorMessage: "Invalid document category." };
        }
        next.category = category;
      }

      next.updatedAt = new Date().toISOString();
      allDocs[idx] = next;
      writeCollection(DATA_FILES.medicalDocuments, allDocs);
      return { document: toSafeMetadata(next) };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({
        success: false,
        message: result.errorMessage,
      });
    }

    return res.json({
      success: true,
      message: "Document metadata updated.",
      document: result.document,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update document." });
  }
});

router.delete("/documents/:id", requireAuth, async (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const result = await withCollectionLock(DATA_FILES.medicalDocuments, () => {
      const allDocs = readCollection(DATA_FILES.medicalDocuments);
      const target = allDocs.find((d) => String(d.id) === String(req.params.id));
      if (!target) return { errorStatus: 404, errorMessage: "Document not found." };
      if (target.ownerMemberId !== req.user.uid) {
        return {
          errorStatus: 403,
          errorMessage: "Not authorized to delete another member's document.",
        };
      }

      const nextList = allDocs.filter((d) => String(d.id) !== String(req.params.id));
      writeCollection(DATA_FILES.medicalDocuments, nextList);
      return {
        deletedStorageId: target.storageId,
        usage: computeMemberUsage(nextList, req.user.uid),
      };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({
        success: false,
        message: result.errorMessage,
      });
    }

    deleteEncryptedDocumentFile(result.deletedStorageId);
    return res.json({
      success: true,
      message: "Document permanently deleted from your vault.",
      usage: result.usage,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to delete document." });
  }
});

export default router;
