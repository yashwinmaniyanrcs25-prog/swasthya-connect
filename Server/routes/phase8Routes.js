import express from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  COLLECTIONS,
  deleteDocumentById,
  findDocumentById,
  insertDocument,
  listDocuments,
  updateDocumentById,
} from "../services/mongoRepository.js";
import {
  decryptDocumentBuffer,
  DOCUMENT_CATEGORIES,
  encryptDocumentBuffer,
  MAX_DOCUMENTS_PER_MEMBER,
  MAX_MEMBER_QUOTA_BYTES,
  requireVaultKey,
  sanitizeFilename,
  validateDocumentSignature,
  VaultError,
} from "../services/vaultCryptoService.js";
import {
  deleteEncryptedObject,
  getEncryptedObject,
  putEncryptedObject,
} from "../services/vaultObjectStorage.js";
import {
  analyzeMedicalReportText,
  extractMedicalReportText,
  ReportAnalysisError,
} from "../services/medicalReportAnalysisService.js";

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
    hasAnalysis: Boolean(doc.analysisEncrypted),
    analyzedAt: doc.analyzedAt || null,
    analysisLanguage: doc.analysisLanguage || null,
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

router.get("/documents", requireAuth, async (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    let mine = await listDocuments(COLLECTIONS.medicalDocuments, { ownerMemberId: req.user.uid });
    const usage = computeMemberUsage(mine, req.user.uid);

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

router.get("/documents/usage", requireAuth, async (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const mine = await listDocuments(COLLECTIONS.medicalDocuments, { ownerMemberId: req.user.uid });
    return res.json({
      success: true,
      usage: computeMemberUsage(mine, req.user.uid),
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
    let writtenStorageProvider = "";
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

      const existingMine = await listDocuments(COLLECTIONS.medicalDocuments, {
        ownerMemberId: req.user.uid,
      });
      const currentUsage = computeMemberUsage(existingMine, req.user.uid);
      if (currentUsage.count >= MAX_DOCUMENTS_PER_MEMBER) {
        return res.status(409).json({
          success: false,
          message: `Document limit reached (${MAX_DOCUMENTS_PER_MEMBER} documents max).`,
        });
      }
      if (currentUsage.totalBytes + buffer.length > MAX_MEMBER_QUOTA_BYTES) {
        return res.status(409).json({
          success: false,
          message: "Storage quota exceeded (100 MB maximum per member).",
        });
      }

      const packed = encryptDocumentBuffer(buffer, key);
      const stored = await putEncryptedObject(packed);
      writtenStorageId = stored.storageId;
      writtenStorageProvider = stored.provider;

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
        storageProvider: writtenStorageProvider,
        uploadedAt: nowIso,
        updatedAt: nowIso,
      };

      await insertDocument(COLLECTIONS.medicalDocuments, docRecord);
      const nextMine = [docRecord, ...existingMine];

      return res.status(201).json({
        success: true,
        message: "Document encrypted and saved to your vault.",
        document: toSafeMetadata(docRecord),
        usage: computeMemberUsage(nextMine, req.user.uid),
      });
    } catch (err) {
      if (writtenStorageId) {
        await deleteEncryptedObject(writtenStorageId, writtenStorageProvider);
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

router.get("/documents/:id", requireAuth, async (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const doc = await findDocumentById(COLLECTIONS.medicalDocuments, req.params.id);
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

router.get("/documents/:id/download", requireAuth, async (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const key = requireVaultKey(process.env);
    const doc = await findDocumentById(COLLECTIONS.medicalDocuments, req.params.id);
    if (!doc) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    if (doc.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to download another member's document.",
      });
    }

    const packed = await getEncryptedObject(doc.storageId, doc.storageProvider || "");
    if (!packed) {
      return res.status(404).json({
        success: false,
        code: "STORAGE_FILE_MISSING",
        message: "The encrypted document file could not be located on storage.",
      });
    }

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

    const current = await findDocumentById(COLLECTIONS.medicalDocuments, req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    if (current.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to edit another member's document.",
      });
    }

    const patch = {};
    if (displayName !== undefined) {
      const trimmed = typeof displayName === "string" ? displayName.trim().slice(0, 120) : "";
      if (!trimmed) {
        return res.status(400).json({ success: false, message: "Display name cannot be empty." });
      }
      patch.displayName = trimmed;
    }
    if (category !== undefined) {
      if (!DOCUMENT_CATEGORIES.has(category)) {
        return res.status(400).json({ success: false, message: "Invalid document category." });
      }
      patch.category = category;
    }

    patch.updatedAt = new Date().toISOString();
    const updatedDoc =
      (await updateDocumentById(COLLECTIONS.medicalDocuments, current.id, patch)) || {
        ...current,
        ...patch,
      };
    const result = { document: toSafeMetadata(updatedDoc) };

    return res.json({
      success: true,
      message: "Document metadata updated.",
      document: result.document,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to update document." });
  }
});

router.get("/documents/:id/analysis", requireAuth, async (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const key = requireVaultKey(process.env);
    const doc = await findDocumentById(COLLECTIONS.medicalDocuments, req.params.id);
    if (!doc) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    if (doc.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to access another member's document analysis.",
      });
    }
    if (!doc.analysisEncrypted) {
      return res.status(404).json({
        success: false,
        code: "ANALYSIS_NOT_FOUND",
        message: "No saved AI analysis exists for this document yet.",
      });
    }

    const encryptedBuf = Buffer.from(doc.analysisEncrypted, "base64");
    const decryptedJson = decryptDocumentBuffer(encryptedBuf, key).toString("utf8");
    const analysis = JSON.parse(decryptedJson);

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.json({
      success: true,
      analysis,
      analyzedAt: doc.analyzedAt || null,
      analysisModel: doc.analysisModel || null,
      document: toSafeMetadata(doc),
    });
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
      message: "Unable to decrypt saved document analysis.",
    });
  }
});

router.post("/documents/:id/analyze", requireAuth, async (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const { consent, preferredLanguage = "en" } = req.body || {};
    const lang = preferredLanguage === "ta" || preferredLanguage === "tamil" ? "ta" : "en";

    if (consent !== true) {
      return res.status(400).json({
        success: false,
        code: "CONSENT_REQUIRED",
        message:
          lang === "ta"
            ? "வெளிப்புற Groq AI சேவைக்கு அறிக்கை உரையை அனுப்ப வெளிப்படையான ஒப்புதல் தேவை."
            : "Explicit user consent is required before sending extracted report text to Groq AI.",
      });
    }

    const key = requireVaultKey(process.env);
    const doc = await findDocumentById(COLLECTIONS.medicalDocuments, req.params.id);
    if (!doc) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    if (doc.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to analyze another member's document.",
      });
    }

    const packed = await getEncryptedObject(doc.storageId, doc.storageProvider || "");
    if (!packed) {
      return res.status(404).json({
        success: false,
        code: "STORAGE_FILE_MISSING",
        message: "The encrypted document file could not be located on storage.",
      });
    }

    const plainBuffer = decryptDocumentBuffer(packed, key);
    const { text: extractedText, extractionMethod } = extractMedicalReportText(
      plainBuffer,
      doc.mimeType,
      lang
    );

    const { analysis, model } = await analyzeMedicalReportText({
      extractedText,
      documentCategory: doc.category,
      preferredLanguage: lang,
    });

    const analyzedAt = new Date().toISOString();
    const encryptedAnalysis = encryptDocumentBuffer(
      Buffer.from(JSON.stringify(analysis), "utf8"),
      key
    ).toString("base64");

    const updatedDoc =
      (await updateDocumentById(COLLECTIONS.medicalDocuments, doc.id, {
        analysisEncrypted: encryptedAnalysis,
        analyzedAt,
        analysisLanguage: lang,
        analysisModel: model,
        analysisExtractionMethod: extractionMethod,
        updatedAt: analyzedAt,
      })) || {
        ...doc,
        analysisEncrypted: encryptedAnalysis,
        analyzedAt,
        analysisLanguage: lang,
        analysisModel: model,
      };

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.json({
      success: true,
      analysis,
      analyzedAt,
      analysisModel: model,
      document: toSafeMetadata(updatedDoc),
    });
  } catch (err) {
    if (err instanceof ReportAnalysisError || err instanceof VaultError) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code,
        message: err.message,
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to analyze medical report.",
    });
  }
});

router.delete("/documents/:id", requireAuth, async (req, res) => {
  if (requireMemberOnly(req, res)) return;
  try {
    const target = await findDocumentById(COLLECTIONS.medicalDocuments, req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    if (target.ownerMemberId !== req.user.uid) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to delete another member's document.",
      });
    }

    await deleteDocumentById(COLLECTIONS.medicalDocuments, target.id);
    await deleteEncryptedObject(target.storageId, target.storageProvider || "");
    const remaining = await listDocuments(COLLECTIONS.medicalDocuments, {
      ownerMemberId: req.user.uid,
    });
    return res.json({
      success: true,
      message: "Document permanently deleted from your vault.",
      usage: computeMemberUsage(remaining, req.user.uid),
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to delete document." });
  }
});

export default router;
