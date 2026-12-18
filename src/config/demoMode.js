const DEMO_STORAGE_KEY = "swasthya_demo_mode";
const DEMO_TOKEN_PREFIX = "demo-session:";

export const DEMO_CREDENTIALS = {
  member: {
    role: "member",
    label: "Community Member",
    name: "Ananya Krishnan (Demo)",
    email: "demo.member@swasthyaconnect.demo",
    password: "DemoMember@2026",
  },
  worker: {
    role: "worker",
    label: "Health Worker",
    name: "Dr. Karthik Sundaram (Demo)",
    email: "demo.worker@bitsathy.ac.in",
    password: "DemoWorker@2026",
  },
  admin: {
    role: "admin",
    label: "Administrator",
    name: "Meera Natarajan (Demo)",
    email: "demo.admin@swasthyaconnect.demo",
    password: "DemoAdmin@2026",
  },
};

export function isDemoModeEnabled() {
  const envFlag = (import.meta.env?.VITE_DEMO_MODE || "").trim().toLowerCase();
  if (envFlag === "true") return true;
  if (envFlag === "false") return false;

  if (typeof sessionStorage !== "undefined") {
    try {
      if (sessionStorage.getItem(DEMO_STORAGE_KEY) === "true") {
        return true;
      }
      const token = sessionStorage.getItem("swasthya_session_token") || "";
      if (token.startsWith(DEMO_TOKEN_PREFIX)) {
        return true;
      }
    } catch {
      // Ignore storage access errors
    }
  }

  // Production deployments never enable Demo Mode automatically;
  // it must be explicitly requested via VITE_DEMO_MODE=true or the offline toggle.
  return false;
}

export function setRuntimeDemoMode(enabled) {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (enabled) {
      sessionStorage.setItem(DEMO_STORAGE_KEY, "true");
    } else {
      sessionStorage.removeItem(DEMO_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function createDemoSessionToken(role = "member") {
  return `${DEMO_TOKEN_PREFIX}${role}`;
}

export function parseDemoTokenRole(token = "") {
  if (!String(token).startsWith(DEMO_TOKEN_PREFIX)) return "";
  return String(token).slice(DEMO_TOKEN_PREFIX.length) || "member";
}
