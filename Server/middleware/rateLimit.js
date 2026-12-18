import { COLLECTIONS, getCollection } from "../services/mongoRepository.js";

const fallbackBuckets = new Map();

/**
 * Shared MongoDB-backed IP rate limiter (with safe in-memory fallback if DB is unreachable).
 */
export function createAiRateLimiter({
  windowMs = Number(process.env.AI_RATE_LIMIT_WINDOW_MS) || 60_000,
  maxRequests = Number(process.env.AI_RATE_LIMIT_MAX) || 20,
  scope = "ai",
} = {}) {
  return async function aiRateLimiter(req, res, next) {
    const now = Date.now();
    const clientIp =
      (req.headers["x-forwarded-for"] || "").toString().split(",")[0].trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      "unknown";
    const key = `${scope}:${clientIp}`;

    try {
      const col = await getCollection(COLLECTIONS.aiRateLimits);
      const entry = await col.findOne({ key });

      if (!entry || now - entry.windowStart >= windowMs) {
        const expiresAt = new Date(now + windowMs);
        await col.updateOne(
          { key },
          { $set: { key, windowStart: now, count: 1, expiresAt } },
          { upsert: true }
        );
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

      await col.updateOne({ key }, { $inc: { count: 1 } });
      return next();
    } catch {
      const entry = fallbackBuckets.get(key);
      if (!entry || now - entry.windowStart >= windowMs) {
        fallbackBuckets.set(key, { windowStart: now, count: 1 });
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
    }
  };
}
