const ENV_API_URL = (import.meta.env?.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

function resolveApiBaseUrl() {
  if (ENV_API_URL) {
    return ENV_API_URL;
  }

  if (typeof window !== "undefined") {
    const { hostname } = window.location;
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return "http://localhost:5000";
    }
  }

  return "";
}

export const API_BASE_URL = resolveApiBaseUrl();

export function apiUrl(path) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}
