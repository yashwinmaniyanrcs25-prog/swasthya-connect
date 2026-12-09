import express from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { createAiRateLimiter } from "../middleware/rateLimit.js";
import {
  geocodeLocation,
  getDirectoryStatus,
  NearbyFacilitiesError,
  searchNearbyPlaces,
  validateCategory,
  validateCoordinates,
  validateRadius,
} from "../services/nearbyFacilitiesService.js";

const router = express.Router();
const nearbyRateLimiter = createAiRateLimiter({ windowMs: 60_000, maxRequests: 30 });
const LOCK_TTL_MS = 20_000;
const inFlightSearches = new Map();

export function resetInFlightSearchesForTests() {
  inFlightSearches.clear();
}

export async function runCoalescedSearch(lockKey, taskFn) {
  const existing = inFlightSearches.get(lockKey);
  if (existing && Date.now() - existing.startedAt < LOCK_TTL_MS) {
    return existing.promise;
  }

  const entry = {
    startedAt: Date.now(),
    promise: null,
  };

  entry.promise = (async () => {
    try {
      return await taskFn();
    } finally {
      if (inFlightSearches.get(lockKey) === entry) {
        inFlightSearches.delete(lockKey);
      }
    }
  })();

  inFlightSearches.set(lockKey, entry);
  return entry.promise;
}

router.get("/nearby-facilities/status", (req, res) => {
  const status = getDirectoryStatus();
  return res.json({
    success: true,
    ...status,
  });
});

router.get("/nearby-facilities", requireAuth, nearbyRateLimiter, (req, res) => {
  try {
    const { lat, lng } = validateCoordinates(req.query.lat, req.query.lng);
    const radius = validateRadius(req.query.radius);
    const category = validateCategory(req.query.type);

    const { facilities, totalMatchesInRadius, snapshotDate } = searchNearbyPlaces({
      lat,
      lng,
      radius,
      category,
    });

    return res.json({
      success: true,
      source: "geolocation",
      radius,
      category,
      count: facilities.length,
      totalMatchesInRadius,
      snapshotDate,
      facilities,
      attribution: "© OpenStreetMap contributors (ODbL)",
    });
  } catch (error) {
    if (error instanceof NearbyFacilitiesError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    return res.status(500).json({
      success: false,
      code: "NEARBY_INTERNAL_ERROR",
      message: "Unable to search nearby healthcare facilities right now.",
    });
  }
});

router.get("/nearby-facilities/search", requireAuth, nearbyRateLimiter, async (req, res) => {
  try {
    const radius = validateRadius(req.query.radius);
    const category = validateCategory(req.query.type);
    const location = (req.query.location || "").toString().trim();

    const lockKey = `${req.user.uid}:manual:${location.toLowerCase()}:${category}:${radius}`;

    const result = await runCoalescedSearch(lockKey, async () => {
      const resolved = await geocodeLocation(location);
      const localResult = searchNearbyPlaces({
        lat: resolved.lat,
        lng: resolved.lng,
        radius,
        category,
      });
      return { resolved, ...localResult };
    });

    return res.json({
      success: true,
      source: "manual",
      resolvedLocation: result.resolved.formattedAddress,
      center: { lat: result.resolved.lat, lng: result.resolved.lng },
      radius,
      category,
      count: result.facilities.length,
      totalMatchesInRadius: result.totalMatchesInRadius,
      snapshotDate: result.snapshotDate,
      facilities: result.facilities,
      attribution: "© OpenStreetMap contributors (ODbL)",
    });
  } catch (error) {
    if (error instanceof NearbyFacilitiesError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    return res.status(500).json({
      success: false,
      code: "NEARBY_INTERNAL_ERROR",
      message: "Unable to search nearby healthcare facilities right now.",
    });
  }
});

export default router;
