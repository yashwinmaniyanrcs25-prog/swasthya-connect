import React from "react";
import TactileButton from "./ui/TactileButton";
import { useLanguage } from "../i18n/LanguageContext.jsx";

function QuickActionCard({ title, description, badge, primary = false, onClick }) {
  return (
    <button
      type="button"
      className={`simple-quick-card ${primary ? "is-primary" : ""}`}
      onClick={onClick}
    >
      <div className="simple-quick-card-head">
        <strong>{title}</strong>
        {badge?.text ? (
          <span
            className={`hub-badge ${
              badge.tone === "alert" ? "tone-alert" : badge.tone === "warn" ? "tone-warn" : ""
            }`}
          >
            {badge.text}
          </span>
        ) : null}
      </div>
      <p>{description}</p>
      <span className="simple-quick-arrow" aria-hidden="true">→</span>
    </button>
  );
}

function CategoryDirectoryGroup({ title, items = [] }) {
  return (
    <div className="simple-category-card">
      <h3 className="simple-category-title">{title}</h3>
      <div className="simple-category-list">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`simple-item-row ${item.active ? "active" : ""}`}
            onClick={item.onSelect}
          >
            <div className="simple-item-text">
              <strong>{item.title}</strong>
              <small>{item.description}</small>
            </div>
            <div className="simple-item-meta">
              {item.badge?.text ? (
                <span
                  className={`hub-badge ${
                    item.badge.tone === "alert"
                      ? "tone-alert"
                      : item.badge.tone === "warn"
                        ? "tone-warn"
                        : ""
                  }`}
                >
                  {item.badge.text}
                </span>
              ) : null}
              <span aria-hidden="true" className="simple-row-chevron">›</span>
            </div>
          </button>
        ))}
      </div>
    </div>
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
  vaultDocumentsCount = 0,
  onNavigate,
  onQuickNav,
}) {
  const { t } = useLanguage();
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

  const quickActions = [
    {
      id: "appointments",
      title: t("simpleUi.memberQaApptTitle"),
      description: t("simpleUi.memberQaApptDesc"),
      badge:
        pendingAppointments > 0
          ? { text: t("hub.badges.pending", { count: pendingAppointments }), tone: "warn" }
          : null,
      primary: true,
      onClick: () => onNavigate?.("appointments"),
    },
    {
      id: "facilities",
      title: t("simpleUi.memberQaFacTitle"),
      description: t("simpleUi.memberQaFacDesc"),
      onClick: () => onNavigate?.("facilities"),
    },
    {
      id: "timeline",
      title: t("simpleUi.memberQaRecTitle"),
      description: t("simpleUi.memberQaRecDesc"),
      badge:
        timelineEvents.length > 0
          ? { text: t("hub.badges.events", { count: timelineEvents.length }) }
          : null,
      onClick: () => onNavigate?.("timeline"),
    },
    {
      id: "report-concern",
      title: t("simpleUi.memberQaConTitle"),
      description: t("simpleUi.memberQaConDesc"),
      onClick: () => onNavigate?.("report-concern"),
    },
  ];

  const categories = [
    {
      title: t("simpleUi.catMyHealth"),
      items: [
        {
          id: "timeline",
          title: t("hub.cards.timelineTitle"),
          description: t("hub.cards.timelineDesc"),
          badge: { text: t("hub.badges.events", { count: timelineEvents.length }) },
          active: activeId === "timeline",
          onSelect: () => onNavigate?.("timeline"),
        },
        {
          id: "reminders",
          title: t("hub.cards.remindersTitle"),
          description: t("hub.cards.remindersDesc"),
          badge:
            (reminderCounts.overdue ?? 0) > 0
              ? { text: t("hub.badges.overdue", { count: reminderCounts.overdue }), tone: "warn" }
              : { text: t("hub.badges.upcoming", { count: reminderCounts.upcoming ?? 0 }) },
          active: activeId === "reminders",
          onSelect: () => onNavigate?.("reminders"),
        },
        {
          id: "family",
          title: t("hub.cards.familyTitle"),
          description: t("hub.cards.familyDesc"),
          badge:
            pendingInvites > 0
              ? { text: t("hub.badges.pendingInvite", { count: pendingInvites }), tone: "alert" }
              : { text: t("hub.badges.profiles", { count: familyProfiles.length }) },
          active: activeId === "family",
          onSelect: () => onNavigate?.("family"),
        },
        {
          id: "vault",
          title: t("hub.cards.vaultTitle"),
          description: t("hub.cards.vaultDesc"),
          badge: { text: t("hub.badges.documents", { count: Number(vaultDocumentsCount) || 0 }) },
          active: activeId === "vault",
          onSelect: () => onNavigate?.("vault"),
        },
      ],
    },
    {
      title: t("simpleUi.catHealthcare"),
      items: [
        {
          id: "appointments",
          title: t("hub.cards.appointmentsTitle"),
          description: t("hub.cards.appointmentsDesc"),
          badge:
            pendingAppointments > 0
              ? { text: t("hub.badges.pending", { count: pendingAppointments }), tone: "warn" }
              : { text: t("hub.badges.total", { count: appointments.length }) },
          active: activeId === "appointments",
          onSelect: () => onNavigate?.("appointments"),
        },
        {
          id: "camps",
          title: t("hub.cards.campsTitle"),
          description: t("hub.cards.campsDesc"),
          badge:
            activeRegistrations > 0
              ? { text: t("hub.badges.registered", { count: activeRegistrations }) }
              : { text: t("hub.badges.upcoming", { count: upcomingCamps }) },
          active: activeId === "camps",
          onSelect: () => onNavigate?.("camps"),
        },
        {
          id: "facilities",
          title: t("simpleUi.memberQaFacTitle"),
          description: t("simpleUi.memberQaFacDesc"),
          active: false,
          onSelect: () => onNavigate?.("facilities"),
        },
      ],
    },
    {
      title: t("simpleUi.catCommunity"),
      items: [
        {
          id: "feedback",
          title: t("hub.cards.feedbackTitle"),
          description: t("hub.cards.feedbackDesc"),
          badge:
            openSubmissions > 0
              ? { text: t("hub.badges.open", { count: openSubmissions }) }
              : { text: t("hub.badges.submitted", { count: feedbackComplaints.length }) },
          active: activeId === "feedback",
          onSelect: () => onNavigate?.("feedback"),
        },
        {
          id: "awareness",
          title: t("hub.cards.awarenessTitle"),
          description: t("hub.cards.awarenessDesc"),
          badge: { text: t("hub.badges.campaigns", { count: awarenessCount }) },
          active: activeId === "awareness",
          onSelect: () => onNavigate?.("awareness"),
        },
        {
          id: "report-concern",
          title: t("simpleUi.memberQaConTitle"),
          description: t("simpleUi.memberQaConDesc"),
          active: false,
          onSelect: () => onNavigate?.("report-concern"),
        },
      ],
    },
    {
      title: t("simpleUi.catSupport"),
      items: [
        {
          id: "emergency",
          title: t("hub.cards.emergencyTitle"),
          description: t("hub.cards.emergencyDesc"),
          badge: {
            text:
              emergencyContactsCount > 0
                ? t("hub.badges.contacts", { count: emergencyContactsCount })
                : t("hub.badges.emergencyDefault"),
            tone: "alert",
          },
          active: activeId === "emergency",
          onSelect: () => onNavigate?.("emergency"),
        },
        {
          id: "education",
          title: t("hub.cards.educationTitle"),
          description: t("hub.cards.educationDesc"),
          badge: { text: t("hub.badges.guides", { count: educationCount }) },
          active: activeId === "education",
          onSelect: () => onNavigate?.("education"),
        },
        {
          id: "swasthya-ai",
          title: t("nav.swasthyaAi"),
          description: t("ai.subtitle"),
          active: false,
          onSelect: () => onNavigate?.("swasthya-ai"),
        },
      ],
    },
  ];

  return (
    <section className="dashboard-hub-section simple-hub" id="member-services-hub">
      <div className="dashboard-hub-header">
        <div>
          <h2 className="hub-main-heading">{t("simpleUi.startHere")}</h2>
          <p className="hub-main-subtitle">{t("hub.memberSubtitle")}</p>
        </div>

        <nav className="dashboard-subnav" aria-label={t("hub.memberHeading")}>
          <button
            type="button"
            className="active"
            onClick={() => onQuickNav?.("member-services-hub")}
          >
            {t("hub.memberNavServices")}
          </button>
          <button type="button" onClick={() => onQuickNav?.("member-overview-stats")}>
            {t("hub.memberNavMetrics")}
          </button>
          <button type="button" onClick={() => onQuickNav?.("member-recent-activity")}>
            {t("hub.memberNavActivity")}
          </button>
          <button type="button" onClick={() => onQuickNav?.("notifications")}>
            {t("hub.memberNavNotifications")}
          </button>
        </nav>
      </div>

      <div className="simple-quick-grid">
        {quickActions.map((qa) => (
          <QuickActionCard key={qa.id} {...qa} />
        ))}
      </div>

      <div className="simple-directory-head">
        <h3>{t("simpleUi.allServices")}</h3>
      </div>

      <div className="simple-group-grid">
        {categories.map((cat) => (
          <CategoryDirectoryGroup key={cat.title} title={cat.title} items={cat.items} />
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
  const { t } = useLanguage();

  const quickActions = [
    {
      id: "appointments",
      title: t("simpleUi.workerQaApptTitle"),
      description: t("simpleUi.workerQaApptDesc"),
      badge: {
        text: t("hub.badges.pending", { count: pendingAppointmentsCount }),
        tone: pendingAppointmentsCount > 0 ? "warn" : "default",
      },
      primary: pendingAppointmentsCount > 0,
      onClick: () => onNavigate?.("appointments"),
    },
    {
      id: "facilities",
      title: t("simpleUi.workerQaFacTitle"),
      description: t("simpleUi.workerQaFacDesc"),
      badge: { text: t("hub.badges.facilities", { count: facilitiesCount }) },
      primary: facilitiesCount === 0,
      onClick: () => onNavigate?.("facilities"),
    },
    {
      id: "camps",
      title: t("simpleUi.workerQaCampTitle"),
      description: t("simpleUi.workerQaCampDesc"),
      badge: { text: t("hub.badges.camps", { count: campsCount }) },
      onClick: () => onNavigate?.("camps"),
    },
  ];

  const categories = [
    {
      title: t("simpleUi.catOperations"),
      items: [
        {
          id: "registrations",
          title: t("hub.cards.workerRegistrationsTitle"),
          description: t("hub.cards.workerRegistrationsDesc"),
          badge: { text: t("hub.badges.active", { count: activeRegistrationsCount }) },
          active: activeId === "registrations",
          onSelect: () => onNavigate?.("registrations"),
        },
        {
          id: "feedback",
          title: t("hub.cards.workerComplaintsTitle"),
          description: t("hub.cards.workerComplaintsDesc"),
          badge: {
            text: t("hub.badges.unresolved", { count: openComplaintsCount }),
            tone: openComplaintsCount > 0 ? "alert" : "default",
          },
          active: activeId === "feedback",
          onSelect: () => onNavigate?.("feedback"),
        },
        {
          id: "reports",
          title: t("hub.cards.workerReportsTitle"),
          description: t("hub.cards.workerReportsDesc"),
          badge: { text: t("hub.badges.reports", { count: reportsCount }) },
          active: activeId === "reports",
          onSelect: () => onNavigate?.("reports"),
        },
      ],
    },
    {
      title: t("simpleUi.catCommSupport"),
      items: [
        {
          id: "education",
          title: t("hub.cards.educationTitle"),
          description: t("hub.cards.workerEducationDesc"),
          badge: { text: t("hub.badges.guides", { count: educationCount }) },
          active: activeId === "education",
          onSelect: () => onNavigate?.("education"),
        },
        {
          id: "emergency",
          title: t("hub.cards.emergencyTitle"),
          description: t("hub.cards.workerEmergencyDesc"),
          badge: { text: t("hub.badges.hospitals") },
          active: activeId === "emergency",
          onSelect: () => onNavigate?.("emergency"),
        },
        {
          id: "awareness",
          title: t("hub.cards.awarenessTitle"),
          description: t("hub.cards.workerAwarenessDesc"),
          badge: { text: t("hub.badges.campaigns", { count: awarenessCount }) },
          active: activeId === "awareness",
          onSelect: () => onNavigate?.("awareness"),
        },
      ],
    },
  ];

  return (
    <section className="dashboard-hub-section simple-hub" id="worker-operations-hub">
      <div className="dashboard-hub-header">
        <div>
          <h2 className="hub-main-heading">{t("simpleUi.startHere")}</h2>
          <p className="hub-main-subtitle">{t("hub.workerSubtitle")}</p>
        </div>

        <TactileButton
          variant="primary"
          size="md"
          className="hub-primary-cta"
          onClick={onAddFacility}
        >
          {t("hub.workerAddFacilityCta")}
        </TactileButton>
      </div>

      <div className="simple-quick-grid is-three">
        {quickActions.map((qa) => (
          <QuickActionCard key={qa.id} {...qa} />
        ))}
      </div>

      <div className="simple-directory-head">
        <h3>{t("simpleUi.allServices")}</h3>
      </div>

      <div className="simple-group-grid is-two">
        {categories.map((cat) => (
          <CategoryDirectoryGroup key={cat.title} title={cat.title} items={cat.items} />
        ))}
      </div>
    </section>
  );
}
