import express from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { createAiRateLimiter } from "../middleware/rateLimit.js";
import {
  cancelPairingSession,
  createPairingSession,
  LocationBridgeError,
  markPhoneConnected,
  pollPairingStatus,
  submitPhoneLocation,
} from "../services/locationBridgeService.js";
import { NearbyFacilitiesError } from "../services/nearbyFacilitiesService.js";

const router = express.Router();
const bridgeRateLimiter = createAiRateLimiter({ windowMs: 60_000, maxRequests: 40 });

function handleBridgeError(res, error) {
  if (error instanceof LocationBridgeError || error instanceof NearbyFacilitiesError) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }
  return res.status(500).json({
    success: false,
    code: "BRIDGE_INTERNAL_ERROR",
    message: "Unable to process location pairing request.",
  });
}

router.post("/location-bridge/create", requireAuth, bridgeRateLimiter, (req, res) => {
  try {
    const created = createPairingSession(req.user.uid);
    return res.status(201).json({
      success: true,
      ...created,
    });
  } catch (error) {
    return handleBridgeError(res, error);
  }
});

router.get("/location-bridge/:token/status", requireAuth, (req, res) => {
  try {
    const status = pollPairingStatus(req.params.token, req.user.uid);
    return res.json({
      success: true,
      ...status,
    });
  } catch (error) {
    return handleBridgeError(res, error);
  }
});

router.post("/location-bridge/:token/connect", requireAuth, bridgeRateLimiter, (req, res) => {
  try {
    const result = markPhoneConnected(req.params.token, req.user.uid);
    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleBridgeError(res, error);
  }
});

router.post("/location-bridge/:token/submit", requireAuth, bridgeRateLimiter, (req, res) => {
  try {
    const result = submitPhoneLocation(req.params.token, req.user.uid, req.body || {});
    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleBridgeError(res, error);
  }
});

router.delete("/location-bridge/:token", requireAuth, (req, res) => {
  try {
    const result = cancelPairingSession(req.params.token, req.user.uid);
    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleBridgeError(res, error);
  }
});

export default router;
