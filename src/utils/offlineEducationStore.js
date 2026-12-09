const DB_NAME = "swasthya-offline-edu";
const DB_VERSION = 1;
const STORE_NAME = "articles";

const memoryFallback = new Map();

function hasIndexedDb() {
  return typeof indexedDB !== "undefined";
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Verifies a URL is strictly a safe static shell asset, never a private API or document URL.
 */
export function isSafeOfflineShellPath(pathname) {
  const p = String(pathname || "");
  if (
    p.startsWith("/api/") ||
    p.startsWith("/auth/") ||
    p.startsWith("/ai/") ||
    p === "/login" ||
    p === "/register"
  ) {
    return false;
  }
  return p === "/" || p === "/index.html" || p === "/manifest.webmanifest" || p === "/favicon.svg" || p.startsWith("/assets/");
}

/**
 * Saves a published public-health educational article (EN + TA) to IndexedDB.
 * Refuses unpublished articles or objects containing private user fields.
 */
export async function saveArticleOffline(article) {
  if (!article || !article.id) {
    throw new Error("Invalid educational article.");
  }
  if (article.status && article.status !== "published") {
    throw new Error("Only published educational articles can be saved offline.");
  }

  const record = {
    id: article.id,
    category: article.category,
    featured: Boolean(article.featured),
    sourceOrganization: article.sourceOrganization,
    referenceLinks: Array.isArray(article.referenceLinks) ? article.referenceLinks : [],
    lastReviewed: article.lastReviewed,
    translations: article.translations,
    savedAt: new Date().toISOString(),
  };

  if (!hasIndexedDb()) {
    memoryFallback.set(record.id, record);
    return record;
  }

  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function listOfflineArticles() {
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.values());
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error);
  });
}

export async function removeOfflineArticle(id) {
  if (!hasIndexedDb()) {
    memoryFallback.delete(id);
    return;
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearOfflineArticles() {
  if (!hasIndexedDb()) {
    memoryFallback.clear();
    return;
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
