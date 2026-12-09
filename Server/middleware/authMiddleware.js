import { verifySessionToken } from "../services/sessionService.js";
import { DATA_FILES, readCollection } from "../services/dataStore.js";

function extractBearerToken(req) {
  const authHeader = (req.headers.authorization || "").toString();
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return "";
}

export function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({
      success: false,
      code: "UNAUTHORIZED",
      message: "Authentication required. Please sign in.",
    });
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    return res.status(401).json({
      success: false,
      code: "INVALID_SESSION",
      message: "Session expired or invalid. Please sign in again.",
    });
  }

  const users = readCollection(DATA_FILES.users);
  const storedUser = users.find((u) => u.id === payload.uid);
  if (storedUser) {
    if (storedUser.accountStatus === "deactivated") {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DEACTIVATED",
        message: "This account has been deactivated by an administrator.",
      });
    }
    if (
      storedUser.role === "worker" &&
      (storedUser.approvalStatus === "pending" || storedUser.approvalStatus === "rejected")
    ) {
      return res.status(403).json({
        success: false,
        code: "WORKER_NOT_APPROVED",
        message:
          storedUser.approvalStatus === "rejected"
            ? "Your Health Worker application was rejected."
            : "Your Health Worker account is pending administrator approval.",
      });
    }
  }

  req.user = payload;
  return next();
}

export function requireRole(...allowedRoles) {
  return function roleGuard(req, res, next) {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN",
        message: "You do not have permission to access this resource.",
      });
    }
    return next();
  };
}
