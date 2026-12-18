import React from "react";
import TactileButton from "./ui/TactileButton";

function HubCard({
  index = 0,
  accent = "emerald",
  title,
  description,
  badges = [],
  cta,
  active = false,
  priority = false,
  onSelect,
}) {
  const indexCode = String(index + 1).padStart(2, "0");

  return (
    <button
      type="button"
      data-accent={accent}
      className={`hub-card ${active ? "active" : ""} ${priority ? "priority" : ""}`}
      onClick={onSelect}
      aria-pressed={active}
    >
      <div className="hub-card-top">
        <span className="hub-card-index" aria-hidden="true">
          {indexCode}
        </span>
        <div className="hub-card-badges">
          {badges
            .filter((b) => b && b.text)
            .map((b, idx) => (
              <span
                key={idx}
                className={`hub-badge ${b.tone === "alert" ? "tone-alert" : b.tone === "warn" ? "tone-warn" : ""}`}
              >
                {b.text}
              </span>
            ))}
        </div>
      </div>

      <h3 className="hub-card-title">{title}</h3>
      <p className="hub-card-desc">{description}</p>

      <span className="hub-card-cta">{cta} →</span>
    </button>
  );
}

export function MemberServicesHub({
  activeId = "",
  appointments = [],
  camps = [],
  campRegistrations = [],
  timelineEvents = [],
  reminderCounts = { upcoming: 0, overdue: 0 },
  feedbackComplaints = [],
  familyProfiles = [],
  familyInvitations = { incoming: [] },
  emergencyContactsCount = 0,
  educationCount = 0,
  awarenessCount = 0,
  vaultDocumentsCount: _vaultDocumentsCount = 0,
  onNavigate,
  onQuickNav,
}) {
  const pendingAppointments = appointments.filter((a) => a.status === "Pending").length;
  const upcomingCamps = camps.filter(
    (c) => c.status !== "cancelled" && c.status !== "completed"
  ).length;
  const activeRegistrations = campRegistrations.filter(
    (r) => r.status === "Registered"
  ).length;
  const openSubmissions = feedbackComplaints.filter(
    (fc) => !["Resolved", "Closed", "Withdrawn", "Rejected"].includes(fc.status)
  ).length;
  const pendingInvites = (familyInvitations?.incoming || []).filter(
    (inv) => inv.status === "pending"
  ).length;

  const cards = [
    {
      id: "appointments",
      accent: "emerald",
      icon: "📅",
      title: "Appointments",
      description: "Request facility visits, view approved slots, and track pending requests.",
      badges: [
        {
          text:
            pendingAppointments > 0
              ? `${pendingAppointments} pending`
              : `${appointments.length} total`,
        },
      ],
      cta: "Manage Appointments",
    },
    {
      id: "camps",
      accent: "sky",
      icon: "🏕️",
      title: "Health Camp Registration",
      description: "Discover upcoming community health camps and reserve your spot.",
      badges: [
        { text: `${upcomingCamps} upcoming` },
        activeRegistrations > 0 ? { text: `${activeRegistrations} registered` } : null,
      ],
      cta: "Explore Health Camps",
    },
    {
      id: "timeline",
      accent: "violet",
      icon: "🩺",
      title: "My Health Timeline",
      description: "Review your chronological health records, reports, and completed visits.",
      badges: [{ text: `${timelineEvents.length} events` }],
      cta: "View Health History",
    },
    {
      id: "reminders",
      accent: "amber",
      icon: "🔔",
      title: "Health Reminders",
      description: "Organize daily medicines, doctor visits, and personal checkup alerts.",
      badges: [
        { text: `${reminderCounts.upcoming ?? 0} upcoming` },
        (reminderCounts.overdue ?? 0) > 0
          ? { text: `${reminderCounts.overdue} overdue`, tone: "warn" }
          : null,
      ],
      cta: "Manage Reminders",
      priority: (reminderCounts.overdue ?? 0) > 0,
    },
    {
      id: "feedback",
      accent: "coral",
      icon: "💬",
      title: "Feedback & Complaints",
      description: "Share facility feedback, file complaints, and follow worker responses.",
      badges: [
        {
          text:
            openSubmissions > 0
              ? `${openSubmissions} open`
              : `${feedbackComplaints.length} submitted`,
        },
      ],
      cta: "Feedback & Complaints",
    },
    {
      id: "family",
      accent: "indigo",
      icon: "👨‍👩‍👧‍👦",
      title: "Family Health Profiles",
      description: "Manage family member profiles and explicit adult sharing consent.",
      badges: [
        { text: `${familyProfiles.length} profiles` },
        pendingInvites > 0 ? { text: `${pendingInvites} pending invite`, tone: "alert" } : null,
      ],
      cta: "Manage Family",
      priority: pendingInvites > 0,
    },
    {
      id: "emergency",
      accent: "coral",
      icon: "🚨",
      title: "Emergency Assistance",
      description: "Call 112, reach trusted contacts, share location, and find nearby hospitals.",
      badges: [
        {
          text:
            emergencyContactsCount > 0
              ? `${emergencyContactsCount} contacts`
              : "112 & Nearby",
          tone: "alert",
        },
      ],
      cta: "Open Emergency Help",
      priority: true,
    },
    {
      id: "education",
      accent: "emerald",
      icon: "📚",
      title: "Health Education Library",
      description: "Read curated public-health guides in English and Tamil (தமிழ்).",
      badges: [{ text: `${educationCount} guides` }],
      cta: "Browse Library",
    },
    {
      id: "awareness",
      accent: "sky",
      icon: "📣",
      title: "Community Health Awareness",
      description: "Discover public-health campaigns, events, and register to participate.",
      badges: [{ text: `${awarenessCount} campaigns` }],
      cta: "Explore Campaigns",
    },
    {
      id: "vault",
      accent: "indigo",
      icon: "🔒",
      title: "Medical Document Vault",
      description: "Encrypted personal storage for prescriptions, lab reports, and scans.",
      badges: [{ text: `${vaultDocumentsCount} documents` }],
      cta: "Open Vault",
    },
  ];

  return (
    <section className="dashboard-hub-section" id="member-services-hub">
      <div className="dashboard-hub-header">
        <div>
          <h2 className="hub-main-heading">My Healthcare Services</h2>
          <p className="hub-main-subtitle">
            Your personal healthcare services, health records and family management — all in one
            place.
          </p>
        </div>

        <nav className="dashboard-subnav" aria-label="Member dashboard sections">
          <button
            type="button"
            className="active"
            onClick={() => onQuickNav?.("member-services-hub")}
          >
            My Healthcare Services
          </button>
          <button type="button" onClick={() => onQuickNav?.("member-overview-stats")}>
            Overview Metrics
          </button>
          <button type="button" onClick={() => onQuickNav?.("member-recent-activity")}>
            Recent Activity
          </button>
          <button type="button" onClick={() => onQuickNav?.("notifications")}>
            Notifications
          </button>
        </nav>
      </div>

      <div className="hub-cards-grid">
        {cards.map((card, idx) => (
          <HubCard
            key={card.id}
            index={idx}
            {...card}
            active={activeId === card.id}
            onSelect={() => onNavigate?.(card.id)}
          />
        ))}
      </div>
    </section>
  );
}

export function WorkerOperationsHub({
  activeId = "",
  facilitiesCount = 0,
  campsCount = 0,
  reportsCount = 0,
  pendingAppointmentsCount = 0,
  activeRegistrationsCount = 0,
  openComplaintsCount = 0,
  educationCount = 0,
  awarenessCount = 0,
  vaultDocumentsCount: _vaultDocumentsCount = 0,
  onNavigate,
  onAddFacility,
}) {
  const cards = [
    {
      id: "facilities",
      accent: "emerald",
      icon: "🏥",
      title: "Facility Management",
      description: "Add and maintain operational healthcare facilities for community access.",
      badges: [{ text: `${facilitiesCount} facilities` }],
      cta: "Add Healthcare Facility",
      priority: facilitiesCount === 0,
    },
    {
      id: "appointments",
      accent: "amber",
      icon: "📋",
      title: "Appointment Management",
      description: "Review, approve, reject, or complete member appointment requests.",
      badges: [
        {
          text: `${pendingAppointmentsCount} pending`,
          tone: pendingAppointmentsCount > 0 ? "warn" : "default",
        },
      ],
      cta: "Manage Appointments",
      priority: pendingAppointmentsCount > 0,
    },
    {
      id: "camps",
      accent: "sky",
      icon: "⛺",
      title: "Health Camps",
      description: "Schedule and coordinate upcoming community health camps.",
      badges: [{ text: `${campsCount} camps` }],
      cta: "Schedule Health Camp",
    },
    {
      id: "registrations",
      accent: "violet",
      icon: "🩺",
      title: "Camp Registrations",
      description: "Track camp sign-ups and mark member attendance.",
      badges: [{ text: `${activeRegistrationsCount} active` }],
      cta: "View Registrations",
    },
    {
      id: "feedback",
      accent: "coral",
      icon: "💬",
      title: "Complaints",
      description: "Respond to member feedback and resolve facility complaints.",
      badges: [
        {
          text: `${openComplaintsCount} unresolved`,
          tone: openComplaintsCount > 0 ? "alert" : "default",
        },
      ],
      cta: "Review Complaints",
      priority: openComplaintsCount > 0,
    },
    {
      id: "reports",
      accent: "indigo",
      icon: "📊",
      title: "Reports & Analytics",
      description: "Inspect submitted community health reports and trends.",
      badges: [{ text: `${reportsCount} reports` }],
      cta: "Open Reports",
    },
    {
      id: "education",
      accent: "emerald",
      icon: "📚",
      title: "Health Education Library",
      description: "Access bilingual English & Tamil public-health reference guides.",
      badges: [{ text: `${educationCount} guides` }],
      cta: "Browse Library",
    },
    {
      id: "emergency",
      accent: "coral",
      icon: "🚨",
      title: "Emergency Assistance",
      description: "Quick 112 guidance and nearby OSM hospital directory lookup.",
      badges: [{ text: "112 & Hospitals" }],
      cta: "Open Emergency Info",
    },
    {
      id: "awareness",
      accent: "sky",
      icon: "📣",
      title: "Community Health Awareness",
      description: "View awareness campaigns and manage attendance for assigned events.",
      badges: [{ text: `${awarenessCount} campaigns` }],
      cta: "View Campaigns",
    },
  ];

  return (
    <section className="dashboard-hub-section" id="worker-operations-hub">
      <div className="dashboard-hub-header">
        <div>
          <h2 className="hub-main-heading">Healthcare Operations</h2>
          <p className="hub-main-subtitle">
            Manage operational facilities, review pending appointments, coordinate health camps, and
            resolve member complaints.
          </p>
        </div>

        <TactileButton
          variant="primary"
          size="md"
          className="hub-primary-cta"
          onClick={onAddFacility}
        >
          + Add Healthcare Facility
        </TactileButton>
      </div>

      <div className="hub-cards-grid">
        {cards.map((card, idx) => (
          <HubCard
            key={card.id}
            index={idx}
            {...card}
            active={activeId === card.id}
            onSelect={() => onNavigate?.(card.id)}
          />
        ))}
      </div>
    </section>
  );
}
