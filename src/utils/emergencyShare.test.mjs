import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEmergencyMapsUrl,
  buildEmergencyShareMessage,
  buildSmsHref,
  shareOrFallback,
} from "./emergencyShare.js";

test("buildEmergencyMapsUrl formats valid coordinates and rejects invalid inputs", () => {
  assert.equal(
    buildEmergencyMapsUrl(11.0168, 76.9558),
    "https://maps.google.com/?q=11.016800,76.955800"
  );
  assert.equal(buildEmergencyMapsUrl(NaN, 76.95), "");
});

test("buildEmergencyShareMessage and buildSmsHref handle GPS present and unavailable cases", () => {
  const withLoc = buildEmergencyShareMessage({
    contactName: "Karthik",
    mapsUrl: "https://maps.google.com/?q=11.016800,76.955800",
    timestamp: "12:00 PM",
  });
  assert.ok(withLoc.includes("Karthik"));
  assert.ok(withLoc.includes("https://maps.google.com/?q=11.016800,76.955800"));

  const withoutLoc = buildEmergencyShareMessage({
    contactName: "Karthik",
    mapsUrl: "",
    timestamp: "12:00 PM",
  });
  assert.ok(withoutLoc.includes("Location could not be determined"));

  const sms = buildSmsHref("+91 98765 43210", "Help needed");
  assert.equal(sms, "sms:+919876543210?body=Help%20needed");
});

test("shareOrFallback uses Web Share when available and falls back to clipboard or manual", async () => {
  const shared = await shareOrFallback({
    text: "Help",
    navigatorObj: { share: async () => {} },
  });
  assert.deepEqual(shared, { method: "web_share", status: "shared_sheet_opened" });

  let copiedText = "";
  const copied = await shareOrFallback({
    text: "Help via copy",
    navigatorObj: {
      clipboard: {
        writeText: async (t) => {
          copiedText = t;
        },
      },
    },
  });
  assert.deepEqual(copied, { method: "clipboard", status: "copied" });
  assert.equal(copiedText, "Help via copy");

  const manual = await shareOrFallback({ text: "Help", navigatorObj: {} });
  assert.deepEqual(manual, { method: "manual", status: "ready" });
});
