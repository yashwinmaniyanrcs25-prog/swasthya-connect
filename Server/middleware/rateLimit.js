const ipBuckets = new Map();

/**
 * Simple in-memory IP rate limiter for AI endpoints.
 */
export function createAiRateLimiter({
  windowMs = Number(process.env.AI_RATE_LIMIT_WINDOW_MS) || 60_000,
  maxRequests = Number(process.env.AI_RATE_LIMIT_MAX) || 20,
} = {}) {
  return function aiRateLimiter(req, res, next) {
    const now = Date.now();
    const clientIp =
      (req.headers["x-forwarded-for"] || "").toString().split(",")[0].trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      "unknown";

    const entry = ipBuckets.get(clientIp);

    if (!entry || now - entry.windowStart >= windowMs) {
      ipBuckets.set(clientIp, { windowStart: now, count: 1 });
      return next();
    }

    if (entry.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        success: false,
        code: "RATE_LIMITED",
        message: `Too many requests. Please wait ${retryAfterSec} seconds before sending another message.`,
      });
    }

    entry.count += 1;
    return next();
  };
}
