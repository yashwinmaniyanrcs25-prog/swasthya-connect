import test from "node:test";
import assert from "node:assert/strict";
import {
  clearOfflineArticles,
  isSafeOfflineShellPath,
  listOfflineArticles,
  removeOfflineArticle,
  saveArticleOffline,
} from "./offlineEducationStore.js";

test("isSafeOfflineShellPath allows static shell assets and rejects all private/API routes", () => {
  assert.equal(isSafeOfflineShellPath("/"), true);
  assert.equal(isSafeOfflineShellPath("/index.html"), true);
  assert.equal(isSafeOfflineShellPath("/manifest.webmanifest"), true);
  assert.equal(isSafeOfflineShellPath("/assets/index-123.js"), true);

  assert.equal(isSafeOfflineShellPath("/api/documents"), false);
  assert.equal(isSafeOfflineShellPath("/api/documents/doc-1/download"), false);
  assert.equal(isSafeOfflineShellPath("/api/emergency-contacts"), false);
  assert.equal(isSafeOfflineShellPath("/api/health-timeline"), false);
  assert.equal(isSafeOfflineShellPath("/auth/google"), false);
  assert.equal(isSafeOfflineShellPath("/ai/chat"), false);
  assert.equal(isSafeOfflineShellPath("/login"), false);
});

test("offlineEducationStore saves, lists, removes, and clears bilingual published articles", async () => {
  await clearOfflineArticles();

  await assert.rejects(() =>
    saveArticleOffline({ id: "draft-1", status: "draft", translations: {} })
  );

  await saveArticleOffline({
    id: "edu-test-1",
    category: "General Health",
    sourceOrganization: "WHO",
    lastReviewed: "2026-12-01",
    status: "published",
    translations: {
      en: { available: true, reviewed: true, title: "English Title" },
      ta: { available: true, reviewed: true, title: "தமிழ் தலைப்பு" },
    },
  });

  const saved = await listOfflineArticles();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].translations.ta.title, "தமிழ் தலைப்பு");

  await removeOfflineArticle("edu-test-1");
  assert.equal((await listOfflineArticles()).length, 0);
});
