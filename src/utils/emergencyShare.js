export function buildEmergencyMapsUrl(lat, lng) {
  if (typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)) {
    return "";
  }
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function buildEmergencyShareMessage({
  contactName = "",
  mapsUrl = "",
  timestamp = new Date().toLocaleString(),
} = {}) {
  const greeting = contactName ? `Emergency assistance request for ${contactName}: ` : "Emergency assistance request: ";
  const locationPart = mapsUrl
    ? `My current location: ${mapsUrl}`
    : "Location could not be determined automatically.";
  return `${greeting}I need urgent help. ${locationPart} (Time: ${timestamp})`;
}

export function buildSmsHref(phone, message) {
  const cleanPhone = String(phone || "").replace(/[^\d+]/g, "");
  if (!cleanPhone) return "";
  return `sms:${cleanPhone}?body=${encodeURIComponent(message || "")}`;
}

export async function shareOrFallback({
  title = "Emergency Assistance",
  text = "",
  url = "",
  navigatorObj = typeof navigator !== "undefined" ? navigator : null,
} = {}) {
  if (navigatorObj && typeof navigatorObj.share === "function") {
    try {
      await navigatorObj.share({ title, text, ...(url ? { url } : {}) });
      return { method: "web_share", status: "shared_sheet_opened" };
    } catch (err) {
      if (err?.name === "AbortError") {
        return { method: "web_share", status: "cancelled" };
      }
    }
  }

  if (navigatorObj?.clipboard && typeof navigatorObj.clipboard.writeText === "function") {
    try {
      await navigatorObj.clipboard.writeText(text);
      return { method: "clipboard", status: "copied" };
    } catch {
      // fall through
    }
  }

  return { method: "manual", status: "ready" };
}
