import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  DATA_FILES,
  readCollection,
  withCollectionLock,
  writeCollection,
} from "../services/dataStore.js";

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EDUCATION_FILE = path.resolve(__dirname, "..", "data", "health_education_articles.json");

const MAX_CONTACTS_PER_MEMBER = 5;

function normalizePhoneNumber(phone) {
  if (typeof phone !== "string") return "";
  const cleaned = phone.trim().replace(/[\s\-()]/g, "");
  if (!/^\+?\d{7,15}$/.test(cleaned)) return "";
  return cleaned;
}

function normalizePhoneDigits(phone) {
  return String(phone || "").replace(/\D/g, "").slice(-10);
}

function rejectWorkerFromPrivateContacts(req, res) {
  if (req.user.role === "worker") {
    res.status(403).json({
      success: false,
      message: "Health Workers cannot access members' private emergency contacts.",
    });
    return true;
  }
  return false;
}

// ==========================================
// EMERGENCY ASSISTANCE: TRUSTED CONTACTS
// ==========================================

router.get("/emergency-contacts", requireAuth, (req, res) => {
  if (rejectWorkerFromPrivateContacts(req, res)) return;
  try {
    const contacts = readCollection(DATA_FILES.emergencyContacts)
      .filter((c) => c.memberId === req.user.uid)
      .sort((a, b) => {
        if (Boolean(a.isPrimary) !== Boolean(b.isPrimary)) {
          return a.isPrimary ? -1 : 1;
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

    return res.json({
      success: true,
      contacts,
      total: contacts.length,
      maxAllowed: MAX_CONTACTS_PER_MEMBER,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load emergency contacts.",
    });
  }
});

router.post("/emergency-contacts", requireAuth, async (req, res) => {
  if (rejectWorkerFromPrivateContacts(req, res)) return;
  try {
    const { name, relationship, phone, isPrimary = false } = req.body || {};
    const trimmedName = typeof name === "string" ? name.trim() : "";
    const trimmedRel = typeof relationship === "string" ? relationship.trim() : "";
    const normalizedPhone = normalizePhoneNumber(phone);

    if (!trimmedName || trimmedName.length > 80) {
      return res.status(400).json({
        success: false,
        message: "Contact name is required (up to 80 characters).",
      });
    }
    if (!trimmedRel || trimmedRel.length > 40) {
      return res.status(400).json({
        success: false,
        message: "Relationship is required (up to 40 characters).",
      });
    }
    if (!normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid phone number (7 to 15 digits, optional leading +).",
      });
    }

    const result = await withCollectionLock(DATA_FILES.emergencyContacts, () => {
      const contacts = readCollection(DATA_FILES.emergencyContacts);
      const mine = contacts.filter((c) => c.memberId === req.user.uid);

      if (mine.length >= MAX_CONTACTS_PER_MEMBER) {
        return {
          errorStatus: 409,
          errorMessage: `You can save up to ${MAX_CONTACTS_PER_MEMBER} trusted emergency contacts.`,
        };
      }

      const incomingDigits = normalizePhoneDigits(normalizedPhone);
      const duplicate = mine.find(
        (c) => normalizePhoneDigits(c.phone) === incomingDigits
      );
      if (duplicate) {
        return {
          errorStatus: 409,
          errorMessage: "This phone number is already in your trusted emergency contacts.",
        };
      }

      const nowIso = new Date().toISOString();
      const makePrimary = Boolean(isPrimary);
      const updatedContacts = makePrimary
        ? contacts.map((c) =>
            c.memberId === req.user.uid ? { ...c, isPrimary: false } : c
          )
        : contacts;

      const newContact = {
        id: `ec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        memberId: req.user.uid,
        name: trimmedName,
        relationship: trimmedRel,
        phone: normalizedPhone,
        isPrimary: makePrimary,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      updatedContacts.unshift(newContact);
      writeCollection(DATA_FILES.emergencyContacts, updatedContacts);
      return { contact: newContact };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({
        success: false,
        message: result.errorMessage,
      });
    }

    return res.status(201).json({
      success: true,
      message: "Trusted emergency contact added.",
      contact: result.contact,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to save emergency contact.",
    });
  }
});

router.patch("/emergency-contacts/:id", requireAuth, async (req, res) => {
  if (rejectWorkerFromPrivateContacts(req, res)) return;
  try {
    const { name, relationship, phone, isPrimary } = req.body || {};

    const result = await withCollectionLock(DATA_FILES.emergencyContacts, () => {
      const contacts = readCollection(DATA_FILES.emergencyContacts);
      const idx = contacts.findIndex((c) => String(c.id) === String(req.params.id));
      if (idx === -1) {
        return { errorStatus: 404, errorMessage: "Emergency contact not found." };
      }

      const current = contacts[idx];
      if (current.memberId !== req.user.uid) {
        return {
          errorStatus: 403,
          errorMessage: "Not authorized to modify another member's emergency contact.",
        };
      }

      const next = { ...current };

      if (name !== undefined) {
        const trimmedName = typeof name === "string" ? name.trim() : "";
        if (!trimmedName || trimmedName.length > 80) {
          return {
            errorStatus: 400,
            errorMessage: "Contact name is required (up to 80 characters).",
          };
        }
        next.name = trimmedName;
      }

      if (relationship !== undefined) {
        const trimmedRel = typeof relationship === "string" ? relationship.trim() : "";
        if (!trimmedRel || trimmedRel.length > 40) {
          return {
            errorStatus: 400,
            errorMessage: "Relationship is required (up to 40 characters).",
          };
        }
        next.relationship = trimmedRel;
      }

      if (phone !== undefined) {
        const normalizedPhone = normalizePhoneNumber(phone);
        if (!normalizedPhone) {
          return {
            errorStatus: 400,
            errorMessage: "Please enter a valid phone number (7 to 15 digits).",
          };
        }
        const incomingDigits = normalizePhoneDigits(normalizedPhone);
        const dup = contacts.find(
          (c) =>
            c.memberId === req.user.uid &&
            String(c.id) !== String(current.id) &&
            normalizePhoneDigits(c.phone) === incomingDigits
        );
        if (dup) {
          return {
            errorStatus: 409,
            errorMessage: "Another trusted contact already uses this phone number.",
          };
        }
        next.phone = normalizedPhone;
      }

      if (isPrimary !== undefined) {
        next.isPrimary = Boolean(isPrimary);
      }

      next.updatedAt = new Date().toISOString();

      let nextList = contacts.map((c, i) => (i === idx ? next : c));
      if (next.isPrimary) {
        nextList = nextList.map((c) =>
          c.memberId === req.user.uid && String(c.id) !== String(next.id)
            ? { ...c, isPrimary: false }
            : c
        );
      }

      writeCollection(DATA_FILES.emergencyContacts, nextList);
      return { contact: next };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({
        success: false,
        message: result.errorMessage,
      });
    }

    return res.json({
      success: true,
      message: "Trusted emergency contact updated.",
      contact: result.contact,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to update emergency contact.",
    });
  }
});

router.delete("/emergency-contacts/:id", requireAuth, async (req, res) => {
  if (rejectWorkerFromPrivateContacts(req, res)) return;
  try {
    const result = await withCollectionLock(DATA_FILES.emergencyContacts, () => {
      const contacts = readCollection(DATA_FILES.emergencyContacts);
      const target = contacts.find((c) => String(c.id) === String(req.params.id));
      if (!target) {
        return { errorStatus: 404, errorMessage: "Emergency contact not found." };
      }
      if (target.memberId !== req.user.uid) {
        return {
          errorStatus: 403,
          errorMessage: "Not authorized to delete another member's emergency contact.",
        };
      }

      const nextList = contacts.filter((c) => String(c.id) !== String(req.params.id));
      writeCollection(DATA_FILES.emergencyContacts, nextList);
      return { deleted: true };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({
        success: false,
        message: result.errorMessage,
      });
    }

    return res.json({
      success: true,
      message: "Trusted emergency contact removed.",
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to remove emergency contact.",
    });
  }
});

// ==========================================
// HEALTH EDUCATION LIBRARY (CURATED READ-ONLY)
// ==========================================

function loadEducationArticles() {
  if (!fs.existsSync(EDUCATION_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(EDUCATION_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

router.get("/health-education", (req, res) => {
  try {
    const articles = loadEducationArticles();
    const category = (req.query.category || "All").toString().trim();
    const language = (req.query.language || "en").toString().trim().toLowerCase();
    const search = (req.query.search || "").toString().trim().toLowerCase();
    const featuredOnly = req.query.featured === "true";

    const filtered = articles.filter((art) => {
      const pubStatus = art.status || "published";
      if (pubStatus !== "published") return false;
      if (category && category !== "All" && art.category !== category) return false;
      if (featuredOnly && !art.featured) return false;

      if (search) {
        const en = art.translations?.en || {};
        const ta = art.translations?.ta || {};
        const haystack = [
          art.category,
          art.sourceOrganization,
          en.title,
          en.shortDescription,
          ta.title,
          ta.shortDescription,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }

      return true;
    });

    return res.json({
      success: true,
      language: language === "ta" ? "ta" : "en",
      articles: filtered,
      total: filtered.length,
      disclaimer:
        "Educational public-health information only. Does not replace professional medical advice, diagnosis, or treatment.",
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load Health Education Library.",
    });
  }
});

router.get("/health-education/:id", (req, res) => {
  try {
    const articles = loadEducationArticles();
    const article = articles.find((a) => String(a.id) === String(req.params.id));
    if (!article || (article.status && article.status !== "published")) {
      return res.status(404).json({
        success: false,
        message: "Educational article not found.",
      });
    }
    return res.json({
      success: true,
      article,
      disclaimer:
        "Educational public-health information only. Does not replace professional medical advice, diagnosis, or treatment.",
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load educational article.",
    });
  }
});

export default router;
