import {
  DEMO_CREDENTIALS,
  createDemoSessionToken,
  parseDemoTokenRole,
} from "../config/demoMode.js";
import { createInitialDemoState } from "./demoData.js";

let demoState = createInitialDemoState();

function nextId(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

function getDemoUserFromSession() {
  const token =
    typeof sessionStorage !== "undefined"
      ? sessionStorage.getItem("swasthya_session_token") || ""
      : "";
  const role = parseDemoTokenRole(token) || "member";
  return (
    demoState.users.find((u) => u.role === role && u.approvalStatus === "approved") ||
    demoState.users[0]
  );
}

function computeOverview() {
  const areas = new Set([
    ...demoState.facilities.map((f) => f.area || f.location),
    ...demoState.camps.map((c) => c.area || c.location),
  ]);
  const resolvedReports = demoState.reports.filter((r) => r.status === "resolved").length;
  const pendingReports = demoState.reports.filter((r) => r.status !== "resolved").length;
  return {
    facilitiesCount: demoState.facilities.length,
    campsCount: demoState.camps.length,
    reportsCount: demoState.reports.length,
    areasCovered: areas.size,
    userMeasurements: demoState.healthRecords.length,
    resolvedReports,
    pendingReports,
    lastUpdated: new Date().toISOString(),
  };
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function matchCategory(facType = "", filterType = "hospitals") {
  const t = String(facType).toLowerCase();
  const f = String(filterType).toLowerCase();
  if (!f || f === "all") return true;
  if (f === "hospitals" || f === "hospital") return t.includes("hospital") || t.includes("phc");
  if (f === "clinics" || f === "clinic") return t.includes("clinic") || t.includes("phc");
  if (f === "pharmacies" || f === "pharmacy") return t.includes("pharmacy");
  return t.includes(f);
}

export function handleDemoAuthRequest(path, body = {}) {
  if (path === "/login") {
    const email = String(body.email || "").trim().toLowerCase();
    const role = String(body.role || "member").toLowerCase();
    const password = String(body.password || "");
    const cred = DEMO_CREDENTIALS[role];
    if (!cred) {
      return { ok: false, status: 400, data: { success: false, message: "Invalid role selected." } };
    }
    if (email !== cred.email.toLowerCase() || password !== cred.password) {
      return {
        ok: false,
        status: 401,
        data: {
          success: false,
          message: `Demo Mode: use ${cred.email} / ${cred.password} (or click Quick Fill Demo Credentials).`,
        },
      };
    }
    const user = demoState.users.find((u) => u.role === role) || cred;
    return {
      ok: true,
      status: 200,
      data: {
        success: true,
        demoMode: true,
        sessionToken: createDemoSessionToken(role),
        user,
      },
    };
  }

  if (path === "/auth/google") {
    const role = String(body.role || "member").toLowerCase();
    const user =
      demoState.users.find((u) => u.role === role && u.approvalStatus === "approved") ||
      demoState.users[0];
    return {
      ok: true,
      status: 200,
      data: {
        success: true,
        demoMode: true,
        sessionToken: createDemoSessionToken(user.role),
        user,
      },
    };
  }

  if (path === "/register") {
    const role = String(body.role || "member").toLowerCase();
    if (role === "admin") {
      return {
        ok: false,
        status: 403,
        data: { success: false, message: "Administrator self-registration is disabled." },
      };
    }
    return {
      ok: true,
      status: 201,
      data: {
        success: true,
        demoMode: true,
        message: "Demo Mode: account preview created. Use the Demo Credentials to sign in.",
        user: {
          id: nextId("demo-user"),
          name: body.name || "Demo User",
          email: body.email || "demo.user@swasthyaconnect.demo",
          role,
          approvalStatus: role === "worker" ? "pending" : "approved",
        },
      },
    };
  }

  if (path === "/auth/password-reset/request") {
    return {
      ok: true,
      status: 200,
      data: {
        success: true,
        demoMode: true,
        message: "Demo Mode: password reset preview is disabled; please use the provided demo credentials.",
      },
    };
  }

  if (path === "/auth/password-reset/confirm") {
    return {
      ok: true,
      status: 200,
      data: {
        success: true,
        demoMode: true,
        message: "Demo Mode: please sign in using the provided demo credentials.",
      },
    };
  }

  return { ok: true, status: 200, data: { success: true } };
}

const EMERGENCY_KEYWORDS = [
  "chest pain",
  "difficulty breathing",
  "shortness of breath",
  "can't breathe",
  "cannot breathe",
  "unconscious",
  "seizure",
  "stroke",
  "severe bleeding",
  "poison",
  "heart attack",
];

export function handleDemoAiRequest(path, body = {}) {
  if (path === "/ai/status") {
    return {
      ok: true,
      status: 200,
      data: {
        success: true,
        available: true,
        model: "Swasthya Demo Clinical Guide",
        demoMode: true,
      },
    };
  }

  if (path === "/ai/chat") {
    const text = String(body.message || "").trim();
    const lower = text.toLowerCase();
    const matchedEmergency = EMERGENCY_KEYWORDS.find((kw) => lower.includes(kw));

    if (matchedEmergency) {
      return {
        ok: true,
        status: 200,
        data: {
          success: true,
          emergency: true,
          language: "English",
          reply: {
            response_type: "emergency_alert",
            summary: `Your message mentions "${matchedEmergency}", which can be a medical emergency.`,
            follow_up_question: "",
            possible_explanations: [
              "Acute cardiac, respiratory, or neurological emergencies require immediate in-person evaluation.",
            ],
            warning_signs: [
              "Severe chest pressure, fainting, bluish lips, or sudden weakness on one side",
            ],
            recommended_next_steps: [
              "Call 112 (or local emergency services) immediately.",
              "Do not drive yourself; ask a family member or bystander for assistance.",
            ],
            safe_precautions: ["Rest in a comfortable position while waiting for emergency help."],
            disclaimer:
              "Demo Mode emergency safety screening active. This is not a medical diagnosis.",
          },
        },
      };
    }

    let topic = "general wellness";
    if (lower.includes("fever") || lower.includes("headache") || lower.includes("kachal")) {
      topic = "fever and headache";
    } else if (lower.includes("cough") || lower.includes("cold") || lower.includes("throat")) {
      topic = "cough and cold";
    } else if (lower.includes("stomach") || lower.includes("nausea") || lower.includes("abdomen")) {
      topic = "stomach discomfort";
    } else if (lower.includes("tired") || lower.includes("fatigue") || lower.includes("weak")) {
      topic = "fatigue";
    } else if (lower.includes("skin") || lower.includes("rash") || lower.includes("itch")) {
      topic = "skin irritation";
    }

    return {
      ok: true,
      status: 200,
      data: {
        success: true,
        emergency: false,
        language: "English",
        reply: {
          response_type: "health_guidance",
          summary: `Demo Mode Guidance for ${topic}: Monitor symptoms closely, stay hydrated, and consult a nearby Primary Health Centre (PHC) if symptoms persist beyond 48 hours.`,
          follow_up_question:
            "How long have you noticed these symptoms, and do you have any fever or other discomfort?",
          possible_explanations: [
            "Mild viral or seasonal irritation",
            "Dehydration, physical strain, or environmental factors",
          ],
          warning_signs: [
            "High fever (>102°F / 38.9°C) lasting more than 2 days",
            "Shortness of breath, persistent vomiting, or confusion",
          ],
          recommended_next_steps: [
            "Visit Sathyamangalam Government PHC or book an appointment via the Appointments tab.",
            "Keep a brief log of temperature and symptom timing in your Personal Health Timeline.",
          ],
          safe_precautions: [
            "Drink clean water or ORS regularly and get adequate rest.",
            "Avoid self-medicating with leftover antibiotics.",
          ],
          disclaimer:
            "DEMO MODE RESPONSE: Sample educational guidance only. Connect the live Groq backend for full multilingual AI responses.",
        },
      },
    };
  }

  return { ok: false, status: 404, data: { success: false, message: "Unknown AI endpoint" } };
}

export async function handleDemoDashboardRequest(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const [pathname, queryString = ""] = path.split("?");
  const params = new URLSearchParams(queryString);
  const body = options.body ? JSON.parse(options.body) : {};
  const user = getDemoUserFromSession();

  // Public overview & stats
  if (pathname === "/api/dashboard/overview") {
    return { success: true, demoMode: true, systemStatus: "demo", overview: computeOverview() };
  }
  if (pathname === "/api/dashboard/statistics") {
    const ov = computeOverview();
    return {
      success: true,
      demoMode: true,
      statistics: {
        ...ov,
        myAppointmentsCount: demoState.appointments.length,
        myCampRegistrationsCount: demoState.campRegistrations.length,
        myRemindersCount: demoState.reminders.filter((r) => r.status !== "completed").length,
      },
    };
  }
  if (pathname === "/api/users/profile") {
    return { success: true, profile: user };
  }

  // Facilities
  if (pathname === "/api/facilities" && method === "GET") {
    const search = (params.get("search") || "").trim().toLowerCase();
    const type = params.get("type") || "All";
    const filtered = demoState.facilities.filter((f) => {
      const matchType = type === "All" || f.type.toLowerCase() === type.toLowerCase();
      const matchSearch =
        !search ||
        f.name.toLowerCase().includes(search) ||
        f.location.toLowerCase().includes(search);
      return matchType && matchSearch;
    });
    return { success: true, facilities: filtered };
  }
  if (pathname === "/api/facilities" && method === "POST") {
    const created = {
      id: nextId("demo-fac"),
      name: body.name || "New Community Clinic",
      type: body.type || "Clinic",
      location: body.location || "Sathyamangalam",
      area: body.location || "Sathyamangalam",
      phone: body.phone || "04295-220000",
      timings: body.timings || "09:00 AM - 05:00 PM",
      services: ["General OPD"],
      lat: 11.505,
      lng: 77.239,
      verified: true,
      verificationStatus: "verified",
    };
    demoState.facilities = [created, ...demoState.facilities];
    return { success: true, facility: created };
  }
  if (pathname.startsWith("/api/facilities/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.facilities = demoState.facilities.map((f) =>
      f.id === id ? { ...f, ...body } : f
    );
    return { success: true, facility: demoState.facilities.find((f) => f.id === id) };
  }
  if (pathname.startsWith("/api/facilities/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.facilities = demoState.facilities.filter((f) => f.id !== id);
    return { success: true };
  }

  // Nearby facilities
  if (pathname === "/api/nearby-facilities/status") {
    return {
      success: true,
      available: true,
      totalFacilities: demoState.facilities.length,
      source: "demo-directory",
    };
  }
  if (pathname === "/api/nearby-facilities") {
    const lat = Number(params.get("lat")) || 11.5048;
    const lng = Number(params.get("lng")) || 77.2385;
    const radiusKm = (Number(params.get("radius")) || 5000) / 1000;
    const type = params.get("type") || "hospitals";
    const results = demoState.facilities
      .filter((f) => matchCategory(f.type, type))
      .map((f) => ({
        ...f,
        distanceKm: Number(haversineKm(lat, lng, f.lat, f.lng).toFixed(2)),
      }))
      .filter((f) => f.distanceKm <= Math.max(radiusKm, 25))
      .sort((a, b) => a.distanceKm - b.distanceKm);
    return {
      success: true,
      center: { lat, lng, label: params.get("location") || "Sathyamangalam (Demo)" },
      facilities: results,
    };
  }

  // Camps
  if (pathname === "/api/camps" && method === "GET") {
    return { success: true, camps: demoState.camps };
  }
  if (pathname === "/api/camps" && method === "POST") {
    const created = {
      id: nextId("demo-camp"),
      title: body.title || "Community Health Camp",
      location: body.location || "Sathyamangalam",
      area: body.location || "Sathyamangalam",
      date: body.date || offsetDate(5),
      time: body.time || "09:00 AM - 01:00 PM",
      organizer: user.name,
      services: ["General Screening"],
      capacity: Number(body.capacity) || 100,
      registeredCount: 0,
    };
    demoState.camps = [created, ...demoState.camps];
    return { success: true, camp: created };
  }
  if (pathname.startsWith("/api/camps/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.camps = demoState.camps.filter((c) => c.id !== id);
    return { success: true };
  }

  // Reports
  if (pathname === "/api/reports" && method === "GET") {
    return { success: true, reports: demoState.reports };
  }
  if (pathname === "/api/reports" && method === "POST") {
    const created = {
      id: nextId("demo-rep"),
      userId: user.id,
      reporterName: user.name,
      title: body.title || "Community Health Report",
      location: body.location || "Sathyamangalam",
      category: body.category || "concern",
      description: body.description || "",
      status: "pending",
      createdAt: new Date().toISOString().slice(0, 10),
    };
    demoState.reports = [created, ...demoState.reports];
    return { success: true, report: created };
  }
  if (pathname.startsWith("/api/reports/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/")[3]);
    demoState.reports = demoState.reports.map((r) =>
      r.id === id ? { ...r, status: body.status || r.status } : r
    );
    return { success: true, report: demoState.reports.find((r) => r.id === id) };
  }
  if (pathname.startsWith("/api/reports/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.reports = demoState.reports.filter((r) => r.id !== id);
    return { success: true };
  }

  // Health Records
  if (pathname === "/api/health-records" && method === "GET") {
    return { success: true, records: demoState.healthRecords };
  }
  if (pathname === "/api/health-records" && method === "POST") {
    const created = {
      id: nextId("demo-hr"),
      userId: user.id,
      type: body.type || "measurement",
      title: body.title || "Vital Measurement",
      value: body.value || "",
      notes: body.notes || "",
      recordedAt: new Date().toISOString().slice(0, 10),
    };
    demoState.healthRecords = [created, ...demoState.healthRecords];
    return { success: true, record: created };
  }
  if (pathname.startsWith("/api/health-records/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.healthRecords = demoState.healthRecords.filter((r) => r.id !== id);
    return { success: true };
  }

  // Notifications
  if (pathname === "/api/notifications" && method === "GET") {
    const unreadCount = demoState.notifications.filter((n) => !n.read).length;
    return { success: true, notifications: demoState.notifications, unreadCount };
  }
  if (pathname.startsWith("/api/notifications/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/")[3]);
    demoState.notifications = demoState.notifications.map((n) =>
      n.id === id ? { ...n, read: true } : n
    );
    return { success: true };
  }

  // Appointments
  if (pathname === "/api/appointments" && method === "GET") {
    return { success: true, appointments: demoState.appointments };
  }
  if (pathname === "/api/appointments" && method === "POST") {
    const fac = demoState.facilities.find((f) => f.id === body.facilityId);
    const created = {
      id: nextId("demo-appt"),
      userId: user.id,
      memberName: user.name,
      memberEmail: user.email,
      facilityId: body.facilityId || "demo-fac-1",
      facilityName: fac?.name || body.facilityName || "Sathyamangalam Government PHC",
      date: body.date || offsetDate(2),
      timeSlot: body.timeSlot || "10:30 AM",
      reason: body.reason || "General consultation",
      status: "pending",
      createdAt: new Date().toISOString().slice(0, 10),
    };
    demoState.appointments = [created, ...demoState.appointments];
    return { success: true, appointment: created };
  }
  if (pathname.startsWith("/api/appointments/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/")[3]);
    demoState.appointments = demoState.appointments.map((a) =>
      a.id === id ? { ...a, ...body } : a
    );
    return { success: true, appointment: demoState.appointments.find((a) => a.id === id) };
  }
  if (pathname.startsWith("/api/appointments/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.appointments = demoState.appointments.filter((a) => a.id !== id);
    return { success: true };
  }

  // Camp Registrations
  if (pathname === "/api/camp-registrations" && method === "GET") {
    return { success: true, registrations: demoState.campRegistrations };
  }
  if (pathname === "/api/camp-registrations" && method === "POST") {
    const camp = demoState.camps.find((c) => c.id === body.campId);
    const created = {
      id: nextId("demo-creg"),
      userId: user.id,
      memberName: user.name,
      campId: body.campId,
      campTitle: camp?.title || "Health Camp",
      campDate: camp?.date || offsetDate(4),
      campLocation: camp?.location || "Community Hall",
      status: "registered",
      createdAt: new Date().toISOString().slice(0, 10),
    };
    demoState.campRegistrations = [created, ...demoState.campRegistrations];
    return { success: true, registration: created };
  }
  if (pathname.startsWith("/api/camp-registrations/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/")[3]);
    demoState.campRegistrations = demoState.campRegistrations.map((r) =>
      r.id === id ? { ...r, status: body.status || r.status } : r
    );
    return { success: true };
  }
  if (pathname.startsWith("/api/camp-registrations/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.campRegistrations = demoState.campRegistrations.filter((r) => r.id !== id);
    return { success: true };
  }

  // Health Timeline
  if (pathname === "/api/health-timeline") {
    const events = [
      ...demoState.healthRecords.map((r) => ({
        id: `tl-${r.id}`,
        eventType: "measurement",
        title: `${r.title}: ${r.value}`,
        details: r.notes,
        date: r.recordedAt,
      })),
      ...demoState.appointments.map((a) => ({
        id: `tl-${a.id}`,
        eventType: "appointment",
        title: `Appointment at ${a.facilityName}`,
        details: `${a.reason} (${a.status})`,
        date: a.date,
      })),
      ...demoState.campRegistrations.map((c) => ({
        id: `tl-${c.id}`,
        eventType: "camp",
        title: `Registered: ${c.campTitle}`,
        details: c.campLocation,
        date: c.campDate,
      })),
    ].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return { success: true, events };
  }

  // Reminders
  if (pathname === "/api/reminders" && method === "GET") {
    const counts = {
      upcoming: demoState.reminders.filter((r) => r.status === "upcoming").length,
      overdue: demoState.reminders.filter((r) => r.status === "overdue").length,
      completed: demoState.reminders.filter((r) => r.status === "completed").length,
      total: demoState.reminders.length,
    };
    return { success: true, reminders: demoState.reminders, counts };
  }
  if (pathname === "/api/reminders" && method === "POST") {
    const created = {
      id: nextId("demo-rem"),
      userId: user.id,
      title: body.title || "Health Reminder",
      type: body.type || "checkup",
      dueDate: body.dueDate || offsetDate(1),
      dueTime: body.dueTime || "09:00",
      frequency: body.frequency || "once",
      notes: body.notes || "",
      status: "upcoming",
    };
    demoState.reminders = [created, ...demoState.reminders];
    return { success: true, reminder: created };
  }
  if (pathname.startsWith("/api/reminders/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.reminders = demoState.reminders.map((r) =>
      r.id === id ? { ...r, ...body } : r
    );
    return { success: true, reminder: demoState.reminders.find((r) => r.id === id) };
  }
  if (pathname.startsWith("/api/reminders/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.reminders = demoState.reminders.filter((r) => r.id !== id);
    return { success: true };
  }

  // Feedback & Complaints
  if (pathname === "/api/feedback-complaints" && method === "GET") {
    return { success: true, items: demoState.feedbackComplaints };
  }
  if (pathname === "/api/feedback-complaints" && method === "POST") {
    const created = {
      id: nextId("demo-fc"),
      userId: user.id,
      userName: user.name,
      type: body.type || "feedback",
      subject: body.subject || "Feedback",
      message: body.message || "",
      status: "open",
      createdAt: new Date().toISOString().slice(0, 10),
    };
    demoState.feedbackComplaints = [created, ...demoState.feedbackComplaints];
    return { success: true, item: created };
  }
  if (pathname.startsWith("/api/feedback-complaints/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.feedbackComplaints = demoState.feedbackComplaints.map((i) =>
      i.id === id ? { ...i, ...body } : i
    );
    return { success: true };
  }
  if (pathname.startsWith("/api/feedback-complaints/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.feedbackComplaints = demoState.feedbackComplaints.filter((i) => i.id !== id);
    return { success: true };
  }

  // Family Profiles & Invitations
  if (pathname === "/api/family-profiles" && method === "GET") {
    return { success: true, profiles: demoState.familyProfiles };
  }
  if (pathname === "/api/family-profiles" && method === "POST") {
    const created = { id: nextId("demo-fam"), ownerId: user.id, ...body };
    demoState.familyProfiles = [created, ...demoState.familyProfiles];
    return { success: true, profile: created };
  }
  if (pathname.startsWith("/api/family-profiles/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/")[3]);
    demoState.familyProfiles = demoState.familyProfiles.map((p) =>
      p.id === id ? { ...p, ...body } : p
    );
    return { success: true };
  }
  if (pathname.startsWith("/api/family-profiles/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/")[3]);
    demoState.familyProfiles = demoState.familyProfiles.filter((p) => p.id !== id);
    return { success: true };
  }
  if (pathname === "/api/family-invitations") {
    return { success: true, ...demoState.familyInvitations };
  }

  // Emergency Contacts
  if (pathname === "/api/emergency-contacts" && method === "GET") {
    return { success: true, contacts: demoState.emergencyContacts };
  }
  if (pathname === "/api/emergency-contacts" && method === "POST") {
    const created = { id: nextId("demo-ec"), userId: user.id, ...body };
    demoState.emergencyContacts = [...demoState.emergencyContacts, created];
    return { success: true, contact: created };
  }
  if (pathname.startsWith("/api/emergency-contacts/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.emergencyContacts = demoState.emergencyContacts.map((c) =>
      c.id === id ? { ...c, ...body } : c
    );
    return { success: true };
  }
  if (pathname.startsWith("/api/emergency-contacts/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.emergencyContacts = demoState.emergencyContacts.filter((c) => c.id !== id);
    return { success: true };
  }

  // Health Education
  if (pathname === "/api/health-education") {
    const search = (params.get("search") || "").trim().toLowerCase();
    const category = params.get("category") || "";
    const articles = demoState.educationArticles.filter((a) => {
      const catMatch = !category || category === "All" || a.category === category;
      const searchMatch =
        !search ||
        a.title.toLowerCase().includes(search) ||
        a.summary.toLowerCase().includes(search);
      return catMatch && searchMatch;
    });
    return { success: true, articles };
  }

  // Campaigns
  if (pathname === "/api/campaigns" || pathname === "/api/worker/campaigns") {
    return { success: true, campaigns: demoState.campaigns };
  }
  if (pathname === "/api/my-campaign-registrations") {
    return { success: true, registrations: demoState.myCampaignRegistrations };
  }
  if (pathname.endsWith("/register") && method === "POST") {
    const campaignId = decodeURIComponent(pathname.split("/")[3]);
    const created = {
      id: nextId("demo-mcreg"),
      campaignId,
      userId: user.id,
      status: "registered",
      createdAt: new Date().toISOString().slice(0, 10),
    };
    demoState.myCampaignRegistrations = [...demoState.myCampaignRegistrations, created];
    return { success: true, registration: created };
  }

  // Medical Document Vault
  if (pathname === "/api/documents" && method === "GET") {
    const totalBytes = demoState.vaultDocuments.reduce((sum, d) => sum + (d.sizeBytes || 0), 0);
    return {
      success: true,
      documents: demoState.vaultDocuments,
      usage: { count: demoState.vaultDocuments.length, maxCount: 50, totalBytes, maxBytes: 100 * 1024 * 1024 },
    };
  }
  if (pathname.startsWith("/api/documents/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.vaultDocuments = demoState.vaultDocuments.map((d) =>
      d.id === id ? { ...d, ...body } : d
    );
    return { success: true };
  }
  if (pathname.startsWith("/api/documents/") && method === "DELETE") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.vaultDocuments = demoState.vaultDocuments.filter((d) => d.id !== id);
    return { success: true };
  }

  // Admin endpoints
  if (pathname === "/api/admin/overview") {
    return {
      success: true,
      overview: {
        totalUsers: demoState.users.length,
        activeUsers: demoState.users.filter((u) => u.accountStatus === "active").length,
        pendingWorkers: demoState.users.filter((u) => u.role === "worker" && u.approvalStatus === "pending").length,
        totalFacilities: demoState.facilities.length,
        verifiedFacilities: demoState.facilities.filter((f) => f.verified).length,
        totalCamps: demoState.camps.length,
        totalReports: demoState.reports.length,
        totalArticles: demoState.educationArticles.length,
        activeCampaigns: demoState.campaigns.length,
      },
    };
  }
  if (pathname === "/api/admin/users") {
    return { success: true, users: demoState.users };
  }
  if (pathname.startsWith("/api/admin/users/") && pathname.endsWith("/status") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/")[4]);
    demoState.users = demoState.users.map((u) =>
      u.id === id ? { ...u, accountStatus: body.accountStatus || u.accountStatus } : u
    );
    return { success: true };
  }
  if (pathname.startsWith("/api/admin/workers/") && pathname.endsWith("/review") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/")[4]);
    demoState.users = demoState.users.map((u) =>
      u.id === id ? { ...u, approvalStatus: body.approvalStatus || u.approvalStatus } : u
    );
    return { success: true };
  }
  if (pathname === "/api/admin/facilities") {
    return { success: true, facilities: demoState.facilities };
  }
  if (pathname.startsWith("/api/admin/facilities/") && pathname.endsWith("/verify") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/")[4]);
    demoState.facilities = demoState.facilities.map((f) =>
      f.id === id
        ? {
            ...f,
            verified: body.verificationStatus === "verified",
            verificationStatus: body.verificationStatus || f.verificationStatus,
          }
        : f
    );
    return { success: true };
  }
  if (pathname === "/api/admin/education" && method === "GET") {
    return { success: true, articles: demoState.educationArticles };
  }
  if (pathname === "/api/admin/education" && method === "POST") {
    const created = {
      id: nextId("demo-edu"),
      published: true,
      readTime: "4 min read",
      createdAt: new Date().toISOString().slice(0, 10),
      ...body,
    };
    demoState.educationArticles = [created, ...demoState.educationArticles];
    return { success: true, article: created };
  }
  if (pathname.startsWith("/api/admin/education/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.educationArticles = demoState.educationArticles.map((a) =>
      a.id === id ? { ...a, ...body } : a
    );
    return { success: true };
  }
  if (pathname === "/api/admin/campaigns" && method === "GET") {
    return { success: true, campaigns: demoState.campaigns };
  }
  if (pathname === "/api/admin/campaigns" && method === "POST") {
    const created = {
      id: nextId("demo-cmp"),
      status: "active",
      registeredCount: 0,
      ...body,
    };
    demoState.campaigns = [created, ...demoState.campaigns];
    return { success: true, campaign: created };
  }
  if (pathname.startsWith("/api/admin/campaigns/") && method === "PATCH") {
    const id = decodeURIComponent(pathname.split("/").pop());
    demoState.campaigns = demoState.campaigns.map((c) =>
      c.id === id ? { ...c, ...body } : c
    );
    return { success: true };
  }
  if (pathname === "/api/admin/audit-logs") {
    return { success: true, logs: demoState.auditLogs };
  }

  return { success: true, demoMode: true };
}

export function handleDemoDocumentUpload({ file, displayName, category, onProgress }) {
  if (typeof onProgress === "function") onProgress(100);
  const created = {
    id: nextId("demo-doc"),
    displayName: displayName || file?.name || "Demo Document",
    originalFilename: file?.name || "demo-upload.txt",
    category: category || "Other Medical Documents",
    sizeBytes: file?.size || 512,
    mimeType: file?.type || "text/plain",
    uploadedAt: new Date().toISOString().slice(0, 10),
    demoContent: `Uploaded in SwasthyaConnect Demo Mode: ${file?.name || "document"}`,
  };
  demoState.vaultDocuments = [created, ...demoState.vaultDocuments];
  return Promise.resolve({ success: true, document: created });
}

export function handleDemoDocumentDownload(id, fallbackFilename = "demo-document.txt") {
  const doc = demoState.vaultDocuments.find((d) => d.id === id);
  const content =
    doc?.demoContent ||
    `SwasthyaConnect Demo Document (${fallbackFilename})\nFictional sample for faculty demonstration.`;
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = doc?.originalFilename || fallbackFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
