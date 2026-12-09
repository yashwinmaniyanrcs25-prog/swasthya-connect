import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DIRECTORY_PATH = path.resolve(
  __dirname,
  "..",
  "data",
  "osm-healthcare-directory.json"
);

const DEFAULT_NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const HTTP_TIMEOUT_MS = 15000;
const NOMINATIM_MIN_INTERVAL_MS = 1000;
const GEOCODE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_GEOCODE_CACHE = 200;
const MAX_SEARCH_RESULTS = 40;
const USER_AGENT =
  "SwasthyaConnect/1.0 (https://github.com/yashwinmaniyanrcs25-prog/swasthya-connect)";

export const ALLOWED_RADII = new Set([2000, 5000, 10000, 25000]);

export const OSM_CATEGORIES = new Set(["hospitals", "clinics", "pharmacies", "diagnostics"]);

let lastNominatimRequestAt = 0;
const geocodeCache = new Map();
let cachedDirectory = null;
let cachedDirectoryPath = "";

export function resetNearbyCachesForTests() {
  lastNominatimRequestAt = 0;
  geocodeCache.clear();
  cachedDirectory = null;
  cachedDirectoryPath = "";
}

export class NearbyFacilitiesError extends Error {
  constructor(message, statusCode = 500, code = "NEARBY_ERROR") {
    super(message);
    this.name = "NearbyFacilitiesError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function getDirectoryPath() {
  return (process.env.OSM_HEALTHCARE_FILE || DEFAULT_DIRECTORY_PATH).trim();
}

export function getNominatimUrl() {
  return (process.env.NOMINATIM_API_URL || DEFAULT_NOMINATIM_URL).trim();
}

export function loadLocalDirectory({ directoryPath = getDirectoryPath(), forceReload = false } = {}) {
  if (!forceReload && cachedDirectory && cachedDirectoryPath === directoryPath) {
    return cachedDirectory;
  }

  if (!fs.existsSync(directoryPath)) {
    throw new NearbyFacilitiesError(
      "Local OpenStreetMap healthcare directory is unavailable. Run npm run update:osm-healthcare on the server.",
      503,
      "DATASET_UNAVAILABLE"
    );
  }

  let parsed;
  try {
    const raw = fs.readFileSync(directoryPath, "utf-8");
    parsed = JSON.parse(raw);
  } catch {
    throw new NearbyFacilitiesError(
      "Local OpenStreetMap healthcare directory could not be read.",
      503,
      "DATASET_CORRUPT"
    );
  }

  if (!parsed || !Array.isArray(parsed.facilities)) {
    throw new NearbyFacilitiesError(
      "Local OpenStreetMap healthcare directory has an invalid format.",
      503,
      "DATASET_CORRUPT"
    );
  }

  cachedDirectory = parsed;
  cachedDirectoryPath = directoryPath;
  return parsed;
}

export function getDirectoryStatus({ directoryPath = getDirectoryPath() } = {}) {
  try {
    const dir = loadLocalDirectory({ directoryPath });
    return {
      configured: true,
      provider: "Local OpenStreetMap Healthcare Directory (Geofabrik Southern Zone)",
      snapshotDate: dir.metadata?.snapshotDate || null,
      lastModified: dir.metadata?.lastModified || null,
      totalCount: dir.metadata?.totalCount ?? dir.facilities.length,
      categoryCounts: dir.metadata?.categoryCounts || null,
      license: dir.metadata?.license || "ODbL (© OpenStreetMap contributors)",
    };
  } catch (err) {
    return {
      configured: false,
      provider: "Local OpenStreetMap Healthcare Directory",
      snapshotDate: null,
      totalCount: 0,
      categoryCounts: null,
      error: err.message,
      license: "ODbL (© OpenStreetMap contributors)",
    };
  }
}

export function validateCoordinates(latRaw, lngRaw) {
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (
    latRaw === undefined ||
    lngRaw === undefined ||
    latRaw === "" ||
    lngRaw === "" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    throw new NearbyFacilitiesError(
      "Valid latitude (-90 to 90) and longitude (-180 to 180) are required.",
      400,
      "INVALID_COORDINATES"
    );
  }
  return { lat, lng };
}

export function validateRadius(radiusRaw) {
  if (radiusRaw === undefined || radiusRaw === "") {
    return 5000;
  }
  const radius = Number(radiusRaw);
  if (!ALLOWED_RADII.has(radius)) {
    throw new NearbyFacilitiesError(
      "Unsupported search radius. Allowed values: 2000, 5000, 10000, 25000 metres.",
      400,
      "INVALID_RADIUS"
    );
  }
  return radius;
}

export function validateCategory(typeRaw) {
  const normalized = (typeRaw || "hospitals").toString().trim().toLowerCase();
  if (!OSM_CATEGORIES.has(normalized)) {
    throw new NearbyFacilitiesError(
      "Unsupported healthcare category. Allowed: hospitals, clinics, pharmacies, diagnostics.",
      400,
      "INVALID_CATEGORY"
    );
  }
  return normalized;
}

export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export async function geocodeLocation(
  locationQuery,
  { nominatimUrl = getNominatimUrl(), fetchFn = fetch } = {}
) {
  const trimmed = (locationQuery || "").toString().trim();
  if (trimmed.length < 2 || trimmed.length > 120) {
    throw new NearbyFacilitiesError(
      "Please enter a valid city, locality, or PIN code (2–120 characters).",
      400,
      "INVALID_LOCATION_QUERY"
    );
  }

  const cacheKey = trimmed.toLowerCase();
  const cached = geocodeCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < GEOCODE_CACHE_TTL_MS) {
    return cached.value;
  }

  // Respect Nominatim public usage policy: max 1 request per second
  const now = Date.now();
  const elapsed = now - lastNominatimRequestAt;
  if (lastNominatimRequestAt > 0 && elapsed < NOMINATIM_MIN_INTERVAL_MS) {
    await new Promise((resolve) => setTimeout(resolve, NOMINATIM_MIN_INTERVAL_MS - elapsed));
  }
  lastNominatimRequestAt = Date.now();

  const url = `${nominatimUrl}?q=${encodeURIComponent(trimmed)}&format=jsonv2&limit=1&addressdetails=1`;

  let response;
  try {
    response = await fetchFn(url, {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
  } catch {
    throw new NearbyFacilitiesError(
      "Unable to reach OpenStreetMap Nominatim geocoding service right now.",
      502,
      "NOMINATIM_NETWORK_ERROR"
    );
  }

  if (response.status === 429) {
    throw new NearbyFacilitiesError(
      "Geocoding service is temporarily busy. Please wait a moment and try again.",
      429,
      "NOMINATIM_RATE_LIMITED"
    );
  }

  if (!response.ok) {
    throw new NearbyFacilitiesError(
      "OpenStreetMap Nominatim service returned an error.",
      502,
      "NOMINATIM_HTTP_ERROR"
    );
  }

  const results = await response.json().catch(() => []);
  if (!Array.isArray(results) || results.length === 0) {
    throw new NearbyFacilitiesError(
      "Could not find that city, locality, or PIN code in OpenStreetMap. Please try a more specific location.",
      404,
      "LOCATION_NOT_FOUND"
    );
  }

  const top = results[0];
  const lat = Number(top.lat);
  const lng = Number(top.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new NearbyFacilitiesError(
      "Geocoding result did not include valid coordinates.",
      502,
      "NOMINATIM_INVALID_RESULT"
    );
  }

  const resolved = {
    lat,
    lng,
    formattedAddress: top.display_name || trimmed,
  };

  if (geocodeCache.size >= MAX_GEOCODE_CACHE) {
    const oldest = geocodeCache.keys().next().value;
    if (oldest) geocodeCache.delete(oldest);
  }
  geocodeCache.set(cacheKey, { createdAt: Date.now(), value: resolved });

  return resolved;
}

/**
 * Queries the local Geofabrik OSM healthcare directory using bounding-box
 * prefiltering and exact Haversine distance sorting. Zero runtime Overpass calls.
 */
export function searchNearbyPlaces({
  lat,
  lng,
  radius = 5000,
  category = "hospitals",
  directoryPath = getDirectoryPath(),
}) {
  const dir = loadLocalDirectory({ directoryPath });
  const radiusKm = radius / 1000;

  const latDelta = radiusKm / 111.32;
  const lngDelta = radiusKm / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  const minLat = lat - latDelta;
  const maxLat = lat + latDelta;
  const minLng = lng - lngDelta;
  const maxLng = lng + lngDelta;

  const matches = [];

  for (const f of dir.facilities) {
    if (f.cat !== category) continue;
    if (f.lat < minLat || f.lat > maxLat || f.lng < minLng || f.lng > maxLng) continue;

    const distanceKm = haversineDistanceKm(lat, lng, f.lat, f.lng);
    if (distanceKm > radiusKm) continue;

    matches.push({
      osmId: f.id,
      name: f.name || "Unnamed Healthcare Facility (OSM)",
      hasName: Boolean(f.name),
      category: f.cat,
      primaryType: f.type || f.cat,
      lat: f.lat,
      lng: f.lng,
      address: f.addr || null,
      phone: f.phone || null,
      website: f.web || null,
      osmUrl: `https://www.openstreetmap.org/${f.id}`,
      googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${f.lat},${f.lng}`,
      distanceKm,
      hasMissingDetails: !f.name || !f.addr || !f.phone,
    });
  }

  matches.sort((a, b) => a.distanceKm - b.distanceKm);

  return {
    facilities: matches.slice(0, MAX_SEARCH_RESULTS),
    totalMatchesInRadius: matches.length,
    snapshotDate: dir.metadata?.snapshotDate || null,
  };
}
