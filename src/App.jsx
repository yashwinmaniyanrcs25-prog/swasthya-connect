import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";
import {
  DEMO_CREDENTIALS,
  isDemoModeEnabled,
  setRuntimeDemoMode,
} from "./config/demoMode.js";
import { handleDemoAuthRequest } from "./demo/demoApiHandler.js";
import TactileButton from "./components/ui/TactileButton";
import {
  AdminRoleIcon,
  BellIcon,
  BrandMarkIcon,
  CampIcon,
  EyeIcon,
  FacilityIcon,
  HeartPulseIcon,
  OverviewIcon,
  PinIcon,
  ReportIcon,
  UserRoleIcon,
  WorkerRoleIcon,
} from "./components/ui/MonoIcons";
import SwasthyaAiChat, { AiSparkIcon } from "./components/SwasthyaAiChat";
import AnatomicalHeart3D from "./components/AnatomicalHeart3D";
import GoogleSignInButton from "./components/GoogleSignInButton";
import NearbyFacilitiesSection from "./components/NearbyFacilitiesSection";
import PhoneLocationSharePage from "./components/PhoneLocationSharePage";
import AppointmentsSection from "./components/AppointmentsSection";
import CampRegistrationsSection from "./components/CampRegistrationsSection";
import HealthTimelineSection from "./components/HealthTimelineSection";
import HealthRemindersSection from "./components/HealthRemindersSection";
import FeedbackComplaintsSection from "./components/FeedbackComplaintsSection";
import FamilyProfilesSection from "./components/FamilyProfilesSection";
import EmergencyAssistanceSection from "./components/EmergencyAssistanceSection";
import HealthEducationSection from "./components/HealthEducationSection";
import AdminDashboardSection from "./components/AdminDashboardSection";
import CommunityAwarenessSection from "./components/CommunityAwarenessSection";
import MedicalDocumentVaultSection from "./components/MedicalDocumentVaultSection";
import { MemberServicesHub, WorkerOperationsHub } from "./components/DashboardHubs";
import { applyServiceWorkerUpdate, registerAppServiceWorker } from "./utils/swRegistration";
import { apiUrl } from "./config/api";
import {
  createCamp,
  createFacility,
  createHealthRecord,
  createReport,
  deleteCamp,
  deleteFacility,
  deleteHealthRecord,
  deleteReport,
  fetchAppointments,
  fetchAwarenessCampaigns,
  fetchCampRegistrations,
  fetchCamps,
  fetchDashboardOverview,
  fetchDashboardStatistics,
  fetchEmergencyContacts,
  fetchFacilities,
  fetchFamilyInvitations,
  fetchFamilyProfiles,
  fetchFeedbackComplaints,
  fetchHealthEducation,
  fetchHealthRecords,
  fetchHealthTimeline,
  fetchMedicalDocuments,
  fetchMyCampaignRegistrations,
  fetchNotifications,
  fetchReminders,
  fetchReports,
  fetchUserProfile,
  fetchWorkerCampaigns,
  markNotificationRead,
  updateFacility,
  updateReportStatus,
} from "./services/dashboardApi";

const POLL_INTERVAL_MS = 15_000;

function formatRelativeOrDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCampDayMonth(dateStr) {
  if (!dateStr) return { day: "--", month: "---" };
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) {
    const parts = String(dateStr).split(/[\s-]+/);
    return { day: parts[0] || "--", month: (parts[1] || "---").slice(0, 3).toUpperCase() };
  }
  return {
    day: String(d.getDate()).padStart(2, "0"),
    month: d.toLocaleString("en-US", { month: "short" }).toUpperCase(),
  };
}

function getInitialShareToken() {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("shareLocationToken") || "";
}

function App() {
  const [shareLocationToken, setShareLocationToken] = useState(getInitialShareToken);
  const [screen, setScreen] = useState(() =>
    getInitialShareToken() ? "phone-location-share" : "home"
  );
  const [role, setRole] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [authView, setAuthView] = useState("signin");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const [passwordNotSetPrompt, setPasswordNotSetPrompt] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeSection, setActiveSection] = useState("overview");
  const [facilitySearch, setFacilitySearch] = useState("");
  const [facilityFilter, setFacilityFilter] = useState("All");
  const [selectedFacility, setSelectedFacility] = useState(null);

  // Live data states
  const [facilities, setFacilities] = useState([]);
  const [campsList, setCampsList] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [campRegistrations, setCampRegistrations] = useState([]);
  const [timelineEvents, setTimelineEvents] = useState([]);
  const [remindersList, setRemindersList] = useState([]);
  const [reminderCounts, setReminderCounts] = useState({
    upcoming: 0,
    overdue: 0,
    completed: 0,
    total: 0,
  });
  const [feedbackComplaints, setFeedbackComplaints] = useState([]);
  const [familyProfiles, setFamilyProfiles] = useState([]);
  const [familyInvitations, setFamilyInvitations] = useState({
    incoming: [],
    sent: [],
  });
  const [emergencyContacts, setEmergencyContacts] = useState([]);
  const [educationArticles, setEducationArticles] = useState([]);
  const [awarenessCampaigns, setAwarenessCampaigns] = useState([]);
  const [myCampaignRegistrations, setMyCampaignRegistrations] = useState([]);
  const [vaultDocuments, setVaultDocuments] = useState([]);
  const [vaultUsage, setVaultUsage] = useState({
    count: 0,
    maxCount: 50,
    totalBytes: 0,
    maxBytes: 100 * 1024 * 1024,
  });
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [networkBanner, setNetworkBanner] = useState("");
  const [waitingSw, setWaitingSw] = useState(null);
  const [memberView, setMemberView] = useState("overview");
  const [workerView, setWorkerView] = useState("overview");
  const [overview, setOverview] = useState(null);
  const [dashboardStats, setDashboardStats] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [reports, setReports] = useState([]);
  const [healthRecords, setHealthRecords] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");
  const [systemStatus, setSystemStatus] = useState("checking");

  // Inline CRUD form states
  const [workerActionPanel, setWorkerActionPanel] = useState("");
  const [memberActionPanel, setMemberActionPanel] = useState("");
  const [facilityForm, setFacilityForm] = useState({
    name: "",
    location: "",
    type: "PHC",
    phone: "",
    status: "Available",
    services: "",
    hours: "",
  });
  const [campForm, setCampForm] = useState({
    title: "",
    location: "",
    date: "",
    time: "",
    description: "",
    capacity: "",
  });
  const [reportForm, setReportForm] = useState({
    title: "",
    location: "",
    category: "concern",
    description: "",
  });
  const [recordForm, setRecordForm] = useState({
    type: "measurement",
    title: "",
    value: "",
    notes: "",
  });

  const refreshInFlightRef = useRef(false);
  const activeAbortRef = useRef(null);
  const didRestoreSessionRef = useRef(false);
  const screenRef = useRef(screen);
  screenRef.current = screen;

  const loadLiveData = useCallback(
    async ({ silent = false } = {}) => {
      if (refreshInFlightRef.current) return;
      refreshInFlightRef.current = true;
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
      }
      const controller = new AbortController();
      activeAbortRef.current = controller;

      if (!silent) {
        setDataLoading(true);
      }

      try {
        const [ovRes, facRes, campsRes, eduRes] = await Promise.all([
          fetchDashboardOverview(controller.signal),
          fetchFacilities({}, controller.signal),
          fetchCamps(controller.signal),
          fetchHealthEducation({}, controller.signal),
        ]);

        setOverview(ovRes.overview || null);
        setSystemStatus(ovRes.systemStatus || "active");
        setFacilities(Array.isArray(facRes.facilities) ? facRes.facilities : []);
        setCampsList(Array.isArray(campsRes.camps) ? campsRes.camps : []);
        setEducationArticles(Array.isArray(eduRes.articles) ? eduRes.articles : []);
        setLastUpdated(ovRes.overview?.lastUpdated || new Date().toISOString());
        setDataError("");

        const token = sessionStorage.getItem("swasthya_session_token");
        if (token) {
          try {
            const [statsRes, profRes, repRes, notifRes, apptRes, regRes, fcRes] = await Promise.all([
              fetchDashboardStatistics(controller.signal),
              fetchUserProfile(controller.signal),
              fetchReports(controller.signal),
              fetchNotifications(controller.signal),
              fetchAppointments({}, controller.signal),
              fetchCampRegistrations({}, controller.signal),
              fetchFeedbackComplaints({}, controller.signal),
            ]);
            const restoredUser = profRes.profile || null;
            setDashboardStats(statsRes);
            setUserProfile(restoredUser);
            setReports(Array.isArray(repRes.reports) ? repRes.reports : []);
            setNotifications(Array.isArray(notifRes.notifications) ? notifRes.notifications : []);
            setUnreadCount(notifRes.unreadCount || 0);
            setAppointments(Array.isArray(apptRes.appointments) ? apptRes.appointments : []);
            setCampRegistrations(
              Array.isArray(regRes.registrations) ? regRes.registrations : []
            );
            setFeedbackComplaints(Array.isArray(fcRes.items) ? fcRes.items : []);

            if (restoredUser?.role) {
              setRole(restoredUser.role);
              if (!didRestoreSessionRef.current) {
                didRestoreSessionRef.current = true;
                if (shareLocationToken) {
                  setScreen("phone-location-share");
                } else if (
                  screenRef.current === "home" ||
                  screenRef.current === "role" ||
                  screenRef.current === "email"
                ) {
                  setScreen(
                    restoredUser.role === "admin"
                      ? "admin-dashboard"
                      : restoredUser.role === "worker"
                        ? "worker-dashboard"
                        : "member-dashboard"
                  );
                }
              }
            }

            if (restoredUser?.role === "member") {
              const [hrRes, tlRes, remRes, fpRes, fiRes, ecRes, campgRes, myCregRes, docRes] =
                await Promise.all([
                  fetchHealthRecords(controller.signal),
                  fetchHealthTimeline({}, controller.signal),
                  fetchReminders({}, controller.signal),
                  fetchFamilyProfiles(controller.signal),
                  fetchFamilyInvitations(controller.signal),
                  fetchEmergencyContacts(controller.signal),
                  fetchAwarenessCampaigns({}, controller.signal),
                  fetchMyCampaignRegistrations(controller.signal),
                  fetchMedicalDocuments({}, controller.signal).catch(() => ({
                    documents: [],
                    usage: { count: 0, maxCount: 50, totalBytes: 0, maxBytes: 100 * 1024 * 1024 },
                  })),
                ]);
              setHealthRecords(Array.isArray(hrRes.records) ? hrRes.records : []);
              setTimelineEvents(Array.isArray(tlRes.events) ? tlRes.events : []);
              setRemindersList(Array.isArray(remRes.reminders) ? remRes.reminders : []);
              setReminderCounts(
                remRes.counts || { upcoming: 0, overdue: 0, completed: 0, total: 0 }
              );
              setFamilyProfiles(Array.isArray(fpRes.profiles) ? fpRes.profiles : []);
              setFamilyInvitations({
                incoming: Array.isArray(fiRes.incoming) ? fiRes.incoming : [],
                sent: Array.isArray(fiRes.sent) ? fiRes.sent : [],
              });
              setEmergencyContacts(Array.isArray(ecRes.contacts) ? ecRes.contacts : []);
              setAwarenessCampaigns(Array.isArray(campgRes.campaigns) ? campgRes.campaigns : []);
              setMyCampaignRegistrations(
                Array.isArray(myCregRes.registrations) ? myCregRes.registrations : []
              );
              setVaultDocuments(Array.isArray(docRes.documents) ? docRes.documents : []);
              if (docRes.usage) setVaultUsage(docRes.usage);
            } else if (restoredUser?.role === "worker") {
              const wCampgRes = await fetchWorkerCampaigns(controller.signal);
              setAwarenessCampaigns(Array.isArray(wCampgRes.campaigns) ? wCampgRes.campaigns : []);
            }
          } catch (authErr) {
            if (authErr?.name === "AbortError") throw authErr;
            if (authErr?.status === 401 || authErr?.status === 404) {
              sessionStorage.removeItem("swasthya_session_token");
              didRestoreSessionRef.current = false;
              setUserProfile(null);
              setRole("");
              setDashboardStats(null);
              setReports([]);
              setHealthRecords([]);
              setAppointments([]);
              setCampRegistrations([]);
              setTimelineEvents([]);
              setRemindersList([]);
              setReminderCounts({ upcoming: 0, overdue: 0, completed: 0, total: 0 });
              setFeedbackComplaints([]);
              setFamilyProfiles([]);
              setFamilyInvitations({ incoming: [], sent: [] });
              setEmergencyContacts([]);
              setAwarenessCampaigns([]);
              setMyCampaignRegistrations([]);
              setVaultDocuments([]);
              setNotifications([]);
              setUnreadCount(0);
              if (
                screenRef.current === "worker-dashboard" ||
                screenRef.current === "member-dashboard"
              ) {
                setScreen("home");
                setMessage("Your session has expired. Please sign in again.");
              }
            }
          }
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        setSystemStatus("offline");
        setDataError(
          err?.message || "Unable to load live data from the SwasthyaConnect backend."
        );
      } finally {
        refreshInFlightRef.current = false;
        setDataLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    loadLiveData();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        loadLiveData({ silent: true });
      }
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        loadLiveData({ silent: true });
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
      }
    };
  }, [loadLiveData]);

  useEffect(() => {
    const cleanupSw = registerAppServiceWorker({
      onUpdateAvailable: (worker) => setWaitingSw(worker),
    });

    const handleOffline = () => {
      setIsOnline(false);
      setNetworkBanner(
        "Offline — Saved Health Education guides remain available; private features require internet."
      );
    };

    const handleOnline = () => {
      setIsOnline(true);
      setNetworkBanner("Back online — refreshing live data...");
      loadLiveData({ silent: true });
      setTimeout(() => setNetworkBanner(""), 3500);
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      cleanupSw();
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [loadLiveData]);

  const filteredFacilities = facilities.filter((facility) => {
    const matchesSearch =
      (facility.name || "").toLowerCase().includes(facilitySearch.toLowerCase()) ||
      (facility.location || "").toLowerCase().includes(facilitySearch.toLowerCase());

    const matchesFilter =
      facilityFilter === "All" || facility.type === facilityFilter;

    return matchesSearch && matchesFilter;
  });
// ==========================================
// LOGIN
// ==========================================

const loginUser = async () => {
  setMessage("");
  setPasswordNotSetPrompt(false);

  if (!email.trim()) {
    setMessage("Please enter your email address.");
    return;
  }

  if (!password) {
    setMessage("Please enter your password.");
    return;
  }

  try {
    setLoading(true);

    let responseOk = false;
    let data = {};

    if (isDemoModeEnabled()) {
      const demoRes = handleDemoAuthRequest("/login", {
        email: email.trim(),
        password,
        role,
      });
      responseOk = demoRes.ok;
      data = demoRes.data;
    } else {
      const response = await fetch(
        apiUrl("/login"),
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            email: email.trim(),
            password: password,
            role: role,
          }),
        }
      );

      data = await response.json().catch(() => ({}));
      responseOk = response.ok;
    }

    if (responseOk && data.success) {
      if (data.sessionToken) {
        sessionStorage.setItem("swasthya_session_token", data.sessionToken);
      }

      const authedUser = data.user || { email: email.trim(), role };
      didRestoreSessionRef.current = true;
      setUserProfile(authedUser);
      setRole(authedUser.role || role);
      setPassword("");
      setMessage("Login successful!");
      loadLiveData({ silent: true });

      setScreen(
        shareLocationToken
          ? "phone-location-share"
          : (authedUser.role || role) === "admin"
            ? "admin-dashboard"
            : (authedUser.role || role) === "worker"
              ? "worker-dashboard"
              : "member-dashboard"
      );

    } else {

      if (data.code === "PASSWORD_NOT_SET") {
        setPasswordNotSetPrompt(true);
      }
      setMessage(
        data.message || "Login failed."
      );

    }

  } catch (error) {

    console.error(error);

    setMessage(
      "Unable to connect to the server. Please make sure the backend is running."
    );

  } finally {

    setLoading(false);

  }
};

const registerUser = async () => {
  setMessage("");

  if (!fullName.trim() || !email.trim() || !password) {
    setMessage("Full name, email address, and password are required.");
    return;
  }

  if (password.length < 6) {
    setMessage("Password must contain at least 6 characters.");
    return;
  }

  if (
    role === "worker" &&
    (() => {
      const parts = email.trim().toLowerCase().split("@");
      return parts.length !== 2 || !parts[0] || parts[1] !== "bitsathy.ac.in";
    })()
  ) {
    setMessage("Health Workers must use their @bitsathy.ac.in email.");
    return;
  }

  try {
    setLoading(true);
    let responseOk = false;
    let data = {};
    if (isDemoModeEnabled()) {
      const demoRes = handleDemoAuthRequest("/register", {
        name: fullName.trim(),
        email: email.trim(),
        password,
        role,
      });
      responseOk = demoRes.ok;
      data = demoRes.data;
    } else {
      const response = await fetch(apiUrl("/register"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: fullName.trim(),
          email: email.trim(),
          password,
          role,
        }),
      });
      data = await response.json();
      responseOk = response.ok;
    }
    if (!responseOk || !data.success) {
      setMessage(data.message || "Unable to create account.");
      return;
    }

    setPassword("");
    setFullName("");
    setAuthView("signin");
    setMessage(
      data.user?.approvalStatus === "pending"
        ? "Account created. Your Health Worker account is pending administrator approval."
        : "Account created successfully. Please sign in with your email and password."
    );
  } catch (error) {
    console.error(error);
    setMessage("Unable to connect to the server. Please make sure the backend is running.");
  } finally {
    setLoading(false);
  }
};

const requestPasswordReset = async () => {
  setMessage("");
  if (!email.trim()) {
    setMessage("Please enter your email address first.");
    return;
  }

  try {
    setLoading(true);
    let responseOk = false;
    let data = {};
    if (isDemoModeEnabled()) {
      const demoRes = handleDemoAuthRequest("/auth/password-reset/request", {
        email: email.trim(),
        role,
      });
      responseOk = demoRes.ok;
      data = demoRes.data;
    } else {
      const response = await fetch(apiUrl("/auth/password-reset/request"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), role }),
      });
      data = await response.json();
      responseOk = response.ok;
    }
    if (!responseOk || !data.success) {
      setMessage(data.message || "Unable to request password reset.");
      return;
    }
    setResetRequested(true);
    setMessage(data.message || "Verification code issued. Check your email or server log.");
  } catch (error) {
    console.error(error);
    setMessage("Unable to connect to the server. Please make sure the backend is running.");
  } finally {
    setLoading(false);
  }
};

const confirmPasswordReset = async () => {
  setMessage("");
  if (!email.trim() || !resetCode.trim() || !newPassword) {
    setMessage("Email, verification code, and new password are required.");
    return;
  }
  if (newPassword.length < 6) {
    setMessage("Password must contain at least 6 characters.");
    return;
  }

  try {
    setLoading(true);
    let responseOk = false;
    let data = {};
    if (isDemoModeEnabled()) {
      const demoRes = handleDemoAuthRequest("/auth/password-reset/confirm", {
        email: email.trim(),
        role,
        code: resetCode.trim(),
        newPassword,
      });
      responseOk = demoRes.ok;
      data = demoRes.data;
    } else {
      const response = await fetch(apiUrl("/auth/password-reset/confirm"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          role,
          code: resetCode.trim(),
          newPassword,
        }),
      });
      data = await response.json();
      responseOk = response.ok;
    }
    if (!responseOk || !data.success) {
      setMessage(data.message || "Unable to update password.");
      return;
    }
    setResetCode("");
    setNewPassword("");
    setResetRequested(false);
    setAuthView("signin");
    setMessage(data.message || "Password updated. Please sign in.");
  } catch (error) {
    console.error(error);
    setMessage("Unable to connect to the server. Please make sure the backend is running.");
  } finally {
    setLoading(false);
  }
};
 
  const signOut = () => {
    if (!isDemoModeEnabled()) {
      fetch(apiUrl("/auth/logout"), { method: "POST" }).catch(() => {});
    }
    sessionStorage.removeItem("swasthya_session_token");
    window.google?.accounts?.id?.disableAutoSelect?.();
    didRestoreSessionRef.current = false;
    setScreen("home");
    setRole("");
    setEmail("");
    setPassword("");
    setUserProfile(null);
    setDashboardStats(null);
    setReports([]);
    setHealthRecords([]);
    setAppointments([]);
    setCampRegistrations([]);
    setTimelineEvents([]);
    setRemindersList([]);
    setReminderCounts({ upcoming: 0, overdue: 0, completed: 0, total: 0 });
    setFeedbackComplaints([]);
    setFamilyProfiles([]);
    setFamilyInvitations({ incoming: [], sent: [] });
    setEmergencyContacts([]);
    setAwarenessCampaigns([]);
    setMyCampaignRegistrations([]);
    setVaultDocuments([]);
    setNotifications([]);
    setUnreadCount(0);
    setShowNotifications(false);
    setMessage("");
    setActiveSection("overview");
    setMemberView("overview");
    setWorkerView("overview");
  };

  const getDashboardScreen = () => {
    const activeRole = userProfile?.role || role;
    if (activeRole === "admin") return "admin-dashboard";
    return activeRole === "worker" ? "worker-dashboard" : "member-dashboard";
  };

  const renderAuthNavActions = () => {
    if (userProfile) {
      const targetDash = getDashboardScreen();
      const onDashboard = screen === targetDash;
      return (
        <>
          <div className="auth-user-chip" title={userProfile.email}>
            <span>{userProfile.name || userProfile.email}</span>
            <span className="auth-user-role">{userProfile.role}</span>
          </div>
          <TactileButton
            variant={onDashboard ? "primary" : "secondary"}
            size="sm"
            className={`nav-dashboard-btn ${onDashboard ? "active" : ""}`}
            onClick={() => setScreen(targetDash)}
          >
            {onDashboard ? "Dashboard" : "← Back to Dashboard"}
          </TactileButton>
          <TactileButton variant="secondary" size="sm" className="signin-button" onClick={signOut}>
            Logout →
          </TactileButton>
        </>
      );
    }

    return (
      <TactileButton variant="primary" size="sm" className="signin-button" onClick={openSignIn}>
        Sign In →
      </TactileButton>
    );
  };

  // ==========================================
  // NAVIGATION
  // ==========================================

  const navigateTo = (section) => {
    setActiveSection(section);

    const element = document.getElementById(section);

    if (element) {
      element.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  const openSignIn = () => {
    setMessage("");
    setScreen("role");
  };

  // ==========================================
  // HOME
  // ==========================================

  if (screen === "home") {
    return (
      <div className="dashboard sc-animate-in">
        <div className="medical-background" aria-hidden="true">
          <div className="medical-grid"></div>
        </div>
        {/* =====================================
            NAVBAR
        ===================================== */}

        <nav className="navbar" aria-label="Primary navigation">

          <div className="brand">
            <div className="brand-icon">
              <BrandMarkIcon size={18} />
            </div>

            <div>
              <strong>Swasthya</strong>
              <span>Connect</span>
            </div>
          </div>


          <div className="nav-links">

            <button
              className={
                activeSection === "overview"
                  ? "nav-link active"
                  : "nav-link"
              }
              onClick={() => navigateTo("overview")}
            >
              <OverviewIcon />
              <span>Overview</span>
            </button>


            <button
              className="nav-link"
              onClick={() => {
                setScreen("facilities");
                setMessage("");
              }}
            >
              <FacilityIcon />
              <span>Facilities</span>
            </button>


            <button
              className={
                activeSection === "camps"
                  ? "nav-link active"
                  : "nav-link"
              }
              onClick={() => navigateTo("camps")}
            >
              <CampIcon />
              <span>Camps</span>
            </button>


            <button
              className={
                activeSection === "reports"
                  ? "nav-link active"
                  : "nav-link"
              }
              onClick={() => navigateTo("reports")}
            >
              <ReportIcon />
              <span>Reports</span>
            </button>

            <button
              className="nav-link nav-link-ai"
              onClick={() => {
                setScreen("swasthya-ai");
                setMessage("");
              }}
            >
              <AiSparkIcon />
              <span>Swasthya AI</span>
            </button>

          </div>


          <div className="nav-right">

            <button
              className="notification-btn"
              onClick={() => {
                setMessage(
                  userProfile
                    ? `You have ${unreadCount} unread notification(s).`
                    : "Sign in to view your notifications."
                );
              }}
              title="Notifications"
              aria-label="Notifications"
            >
              <BellIcon />
            </button>

            {renderAuthNavActions()}

          </div>

        </nav>


        {/* =====================================
            HERO / HEADER
        ===================================== */}

        <header
          className="header sc-hero"
          id="overview"
        >

          <div className="sc-hero-copy">

            <div className="sc-hero-meta-row">
              <span className="section-label sc-kicker">
                COMMUNITY HEALTH INFRASTRUCTURE
              </span>
              <div className="status">
                <span className="status-dot"></span>
                {systemStatus === "offline"
                  ? "BACKEND OFFLINE"
                  : systemStatus === "demo"
                    ? "DEMO MODE"
                    : systemStatus === "checking"
                      ? "CONNECTING..."
                      : "SYSTEM ACTIVE"}
              </div>
            </div>

            <h1 className="sc-display-title">
              Swasthya Connect
            </h1>

            <p className="sc-hero-lead">
              Precision community healthcare coordination — connecting residents,
              health workers, nearby facilities, and clinical guidance in one
              unified monochrome console.
            </p>

            <div className="sc-hero-actions">
              <TactileButton
                variant="primary"
                size="md"
                onClick={() => {
                  setScreen("facilities");
                  setMessage("");
                }}
              >
                Explore Facilities →
              </TactileButton>
              <TactileButton
                variant="secondary"
                size="md"
                onClick={() => {
                  setScreen("swasthya-ai");
                  setMessage("");
                }}
              >
                Open Swasthya AI
              </TactileButton>
            </div>

          </div>


          <div className="sc-hero-visual">
            <AnatomicalHeart3D />
          </div>

        </header>


        {/* =====================================
            NOTIFICATION MESSAGE
        ===================================== */}

        {message && (
          <div
            className="message"
            style={{
              width: "88%",
              maxWidth: "1400px",
              margin: "0 auto 20px",
            }}
          >
            {message}
          </div>
        )}


        {/* =====================================
            SUMMARY CARDS
        ===================================== */}

        <section className="cards">

          <div className="card">
            <h3>
              <FacilityIcon size={14} /> Healthcare Facilities
            </h3>

            <div className="number">
              {dataLoading ? "—" : dataError ? "N/A" : (overview?.facilitiesCount ?? 0)}
            </div>

            <p>
              {lastUpdated ? `Updated ${formatRelativeOrDate(lastUpdated)}` : "Registered facilities"}
            </p>
          </div>


          <div className="card">
            <h3>
              <CampIcon size={14} /> Health Camps
            </h3>

            <div className="number">
              {dataLoading ? "—" : dataError ? "N/A" : (overview?.campsCount ?? 0)}
            </div>

            <p>
              Active / upcoming camps
            </p>
          </div>


          <div className="card">
            <h3>
              <ReportIcon size={14} /> Community Reports
            </h3>

            <div className="number">
              {dataLoading ? "—" : dataError ? "N/A" : (overview?.reportsCount ?? 0)}
            </div>

            <p>
              Reports received
            </p>
          </div>


          <div className="card">
            <h3>
              <PinIcon size={14} /> Areas Covered
            </h3>

            <div className="number">
              {dataLoading ? "—" : dataError ? "N/A" : (overview?.areasCovered ?? 0)}
            </div>

            <p>
              Communities connected
            </p>
          </div>

        </section>

        {dataError && (
          <div className="sc-offline-alert" role="alert">
            <div>
              <strong>Backend Connection Unavailable</strong>
              <p>
                Unable to reach the SwasthyaConnect API ({dataError}). If the backend is on a free-tier host (e.g. Render), it may be waking up from sleep (30–60s) — click Retry Connection. Live metrics are shown as N/A until connected.
              </p>
            </div>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              {import.meta.env?.VITE_DEMO_MODE !== "false" && !isDemoModeEnabled() && (
                <TactileButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setRuntimeDemoMode(true);
                    loadLiveData();
                  }}
                >
                  Enter Demo Mode
                </TactileButton>
              )}
              <TactileButton
                variant="secondary"
                size="sm"
                onClick={() => loadLiveData()}
                loading={dataLoading}
              >
                Retry Connection
              </TactileButton>
            </div>
          </div>
        )}


        {/* =====================================
            MAIN CONTENT
        ===================================== */}

        <section className="main-grid">


          {/* =================================
              FACILITIES
          ================================= */}

          <div
            className="panel"
            id="facilities"
          >

            <div className="panel-header">

              <div>

                <h2>
                  Healthcare Facilities
                </h2>

                <p>
                  Find healthcare services near your community
                </p>

              </div>

              <button
                onClick={() => {
                  setScreen("facilities");
                  setMessage("");
                }}
              >
                View All
              </button>

            </div>

            {dataLoading ? (
              <p className="empty-state-inline">Loading facilities...</p>
            ) : (overview?.recentFacilities?.length ?? 0) === 0 ? (
              <p className="empty-state-inline">
                No healthcare facilities registered yet.
              </p>
            ) : (
              overview.recentFacilities.map((fac) => (
                <div className="facility" key={fac.id}>
                  <div>
                    <strong>{fac.name}</strong>
                    <p>{fac.location}</p>
                  </div>
                  <span
                    className={
                      fac.status === "Available" ? "available" : "limited"
                    }
                  >
                    {fac.status}
                  </span>
                </div>
              ))
            )}

          </div>


          {/* =================================
              HEALTH CAMPS
          ================================= */}

          <div
            className="panel"
            id="camps"
          >

            <div className="panel-header">

              <div>

                <h2>
                  Upcoming Health Camps
                </h2>

                <p>
                  Health services coming to your community
                </p>

              </div>

              <button
                onClick={() => {
                  setMessage(
                    `${overview?.campsCount ?? 0} health camps are currently active or upcoming.`
                  );
                }}
              >
                View All
              </button>

            </div>

            {dataLoading ? (
              <p className="empty-state-inline">Loading health camps...</p>
            ) : (overview?.upcomingCamps?.length ?? 0) === 0 ? (
              <p className="empty-state-inline">
                No upcoming health camps scheduled yet.
              </p>
            ) : (
              overview.upcomingCamps.map((camp) => {
                const { day, month } = formatCampDayMonth(camp.date);
                return (
                  <div className="camp" key={camp.id}>
                    <div className="date">
                      <strong>{day}</strong>
                      <span>{month}</span>
                    </div>
                    <div>
                      <strong>{camp.title}</strong>
                      <p>
                        {camp.location} • {camp.time}
                      </p>
                    </div>
                  </div>
                );
              })
            )}

          </div>

        </section>


        {/* =====================================
            COMMUNITY REPORTS
        ===================================== */}

        <section
          className="panel community"
          id="reports"
        >

          <div className="panel-header">

            <div>

              <h2>
                Community Health Overview
              </h2>

              <p>
                Understanding health needs across connected communities
              </p>

            </div>

            <button
              onClick={() => {
                loadLiveData();
                setMessage("Community health overview refreshed from live backend records.");
              }}
            >
              Refresh Data
            </button>

          </div>


          <div className="health-stats">

            <div>
              <span>
                Health Concerns
              </span>

              <strong>
                {dataLoading ? "—" : (overview?.healthStats?.healthConcerns ?? 0)}
              </strong>
            </div>


            <div>
              <span>
                User Measurements
              </span>

              <strong>
                {dataLoading ? "—" : (overview?.healthStats?.userMeasurements ?? 0)}
              </strong>
            </div>


            <div>
              <span>
                Resolved Reports
              </span>

              <strong>
                {dataLoading ? "—" : (overview?.healthStats?.resolvedReports ?? 0)}
              </strong>
            </div>


            <div>
              <span>
                Pending Reports
              </span>

              <strong>
                {dataLoading ? "—" : (overview?.healthStats?.pendingReports ?? 0)}
              </strong>
            </div>

          </div>

        </section>


        {/* =====================================
            QUICK FEATURES
        ===================================== */}

        <section className="panel sources">

          <div className="panel-header">

            <div>

              <h2>
                What Swasthya Connect Provides
              </h2>

              <p>
                One platform for community healthcare access
              </p>

            </div>

          </div>


          <div className="source-list">

            <button
              type="button"
              className="sc-feature-pill"
              onClick={() => {
                setScreen("facilities");
                setMessage("");
              }}
            >
              <FacilityIcon size={15} />
              <span>Find Healthcare</span>
            </button>

            <button
              type="button"
              className="sc-feature-pill"
              onClick={() => navigateTo("camps")}
            >
              <CampIcon size={15} />
              <span>Discover Health Camps</span>
            </button>

            <button
              type="button"
              className="sc-feature-pill"
              onClick={() => navigateTo("reports")}
            >
              <ReportIcon size={15} />
              <span>Submit Health Reports</span>
            </button>

            <button
              type="button"
              className="sc-feature-pill"
              onClick={() => navigateTo("reports")}
            >
              <OverviewIcon size={15} />
              <span>Track Community Health</span>
            </button>

            <button
              type="button"
              className="sc-feature-pill"
              onClick={() => {
                if (userProfile) {
                  setScreen(getDashboardScreen());
                } else {
                  openSignIn();
                }
              }}
            >
              <UserRoleIcon size={15} />
              <span>Connect Communities</span>
            </button>

          </div>

        </section>


        {/* =====================================
            FOOTER
        ===================================== */}

        <footer>
          Swasthya Connect • Community Healthcare Information Platform
        </footer>

      </div>
    );
  }

// ==========================================
// PHONE LOCATION SHARE BRIDGE
// ==========================================

if (screen === "phone-location-share") {
  return (
    <PhoneLocationSharePage
      token={shareLocationToken}
      userProfile={userProfile}
      onOpenSignIn={openSignIn}
      onDone={() => {
        setShareLocationToken("");
        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          url.searchParams.delete("shareLocationToken");
          window.history.replaceState({}, "", url.toString());
        }
        setScreen("facilities");
      }}
    />
  );
}

// ==========================================
// SWASTHYA AI GUIDE
// ==========================================

if (screen === "swasthya-ai") {
  return (
    <SwasthyaAiChat
      onNavigateHome={(section) => {
        setScreen("home");
        if (section) {
          setTimeout(() => navigateTo(section), 50);
        }
      }}
      onOpenFacilities={() => {
        setScreen("facilities");
        setMessage("");
      }}
      onOpenSignIn={openSignIn}
      isSignedIn={Boolean(userProfile)}
      userProfile={userProfile}
      onBackToDashboard={() => setScreen(getDashboardScreen())}
      onSignOut={signOut}
    />
  );
}

// ==========================================
// HEALTHCARE FACILITIES
// ==========================================

if (screen === "facilities") {
  return (
    <div className="facilities-page">

      {/* NAVBAR */}

      <nav className="navbar">

        <div className="brand">
          <div className="brand-icon">
            <BrandMarkIcon size={18} />
          </div>

          <div>
            <strong>Swasthya</strong>
            <span>Connect</span>
          </div>
        </div>


        <div className="nav-right">

          <button
            className="notification-btn"
            aria-label="Notifications"
            onClick={() => {
              setMessage(
                userProfile
                  ? `You have ${unreadCount} unread notification(s).`
                  : "Sign in to view your notifications."
              );
            }}
          >
            <BellIcon />
          </button>

          {renderAuthNavActions()}

        </div>

      </nav>


      {/* PAGE HEADER */}

      <header className="facilities-header">

        <button
          type="button"
          className="back-dashboard"
          onClick={() => {
            if (userProfile) {
              setScreen(getDashboardScreen());
            } else {
              setScreen("home");
              setActiveSection("facilities");
            }
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          <span>Back to Dashboard</span>
        </button>


        <span className="section-label">
          HEALTHCARE ACCESS
        </span>


        <h1>
          Healthcare Facilities
        </h1>


        <p>
          Find hospitals, primary health centres,
          clinics and other healthcare services
          available in your community.
        </p>

      </header>


      {/* NEARBY HEALTHCARE FACILITIES (OPENSTREETMAP) */}
      <NearbyFacilitiesSection
        isSignedIn={Boolean(userProfile)}
        onOpenSignIn={openSignIn}
      />

      {/* SEARCH + FILTER */}

      <section className="facility-controls">

        <div className="facility-search">

          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>

          <input
            type="text"
            className="sc-bare-input"
            placeholder="Search by facility or location..."
            value={facilitySearch}
            onChange={(e) =>
              setFacilitySearch(e.target.value)
            }
          />

        </div>


        <div className="facility-filters">

          {["All", "Hospital", "PHC", "CHC", "Clinic"].map(
            (filter) => (

              <button
                key={filter}
                className={
                  facilityFilter === filter
                    ? "filter-button active"
                    : "filter-button"
                }
                onClick={() =>
                  setFacilityFilter(filter)
                }
              >
                {filter}
              </button>

            )
          )}

        </div>

      </section>


      {/* RESULTS */}

      <section className="facility-results">

        <div className="results-heading">

          <div>

            <h2>
              Available Facilities
            </h2>

            <p>
              Showing {filteredFacilities.length} facilities
            </p>

          </div>

        </div>


        {filteredFacilities.length === 0 ? (

          <div className="empty-facilities">

            <div className="sc-empty-icon" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
            </div>

            <h3>
              No facilities found
            </h3>

            <p>
              Try changing your search or filter.
            </p>

          </div>

        ) : (

          <div className="facility-grid">

            {filteredFacilities.map((facility) => (

              <div
                className="facility-card"
                key={facility.id}
              >

                <div className="facility-card-top">

                  <div className="facility-icon">
                    <FacilityIcon size={18} />
                  </div>


                  <span
                    className={
                      facility.status === "Available"
                        ? "facility-status available"
                        : "facility-status limited"
                    }
                  >
                    ● {facility.status}
                  </span>

                </div>


                <h3>
                  {facility.name}
                </h3>


                <p className="facility-location">
                  {facility.location}
                </p>


                <div className="facility-type">
                  {facility.type}
                </div>


                <p className="facility-services">
                  {facility.services}
                </p>


                <div className="facility-card-footer">

                  <span>
                    🕐 {facility.hours}
                  </span>

                  <button
                    onClick={() =>
                      setSelectedFacility(facility)
                    }
                  >
                    View Details →
                  </button>

                </div>

              </div>

            ))}

          </div>

        )}

      </section>


      {/* FACILITY DETAILS MODAL */}

      {selectedFacility && (

        <div
          className="facility-modal-overlay"
          onClick={() =>
            setSelectedFacility(null)
          }
        >

          <div
            className="facility-modal"
            onClick={(e) =>
              e.stopPropagation()
            }
          >

            <button
              className="modal-close"
              onClick={() =>
                setSelectedFacility(null)
              }
            >
              ×
            </button>


            <div className="modal-icon">
              🏥
            </div>


            <span className="section-label">
              {selectedFacility.type}
            </span>


            <h2>
              {selectedFacility.name}
            </h2>


            <p className="modal-location">
              📍 {selectedFacility.location}
            </p>


            <div className="modal-status">

              <span
                className={
                  selectedFacility.status === "Available"
                    ? "facility-status available"
                    : "facility-status limited"
                }
              >
                ● {selectedFacility.status}
              </span>

            </div>


            <div className="modal-info">

              <div>
                <span>
                  🩺 Services
                </span>

                <strong>
                  {selectedFacility.services}
                </strong>
              </div>


              <div>
                <span>
                  🕐 Operating Hours
                </span>

                <strong>
                  {selectedFacility.hours}
                </strong>
              </div>


              <div>
                <span>
                  📞 Contact
                </span>

                <strong>
                  {selectedFacility.phone}
                </strong>
              </div>

            </div>


            <button
              className="primary-button"
              onClick={() => {
                window.location.href =
                  `tel:${selectedFacility.phone}`;
              }}
            >
              📞 Contact Facility
            </button>

            {role === "worker" && (
              <div className="inline-row-actions" style={{ marginTop: "12px", justifyContent: "center" }}>
                <button
                  type="button"
                  className="mini-action-btn"
                  onClick={async () => {
                    try {
                      const nextStatus =
                        selectedFacility.status === "Available" ? "Limited" : "Available";
                      const res = await updateFacility(selectedFacility.id, {
                        status: nextStatus,
                      });
                      setSelectedFacility(res.facility);
                      await loadLiveData({ silent: true });
                    } catch (err) {
                      setMessage(err.message);
                    }
                  }}
                >
                  Toggle Status ({selectedFacility.status === "Available" ? "Set Limited" : "Set Available"})
                </button>
                <button
                  type="button"
                  className="mini-action-btn danger"
                  onClick={async () => {
                    try {
                      await deleteFacility(selectedFacility.id);
                      setSelectedFacility(null);
                      await loadLiveData({ silent: true });
                    } catch (err) {
                      setMessage(err.message);
                    }
                  }}
                >
                  Delete Facility
                </button>
              </div>
            )}

          </div>

        </div>

      )}

    </div>
  );
}
  // ==========================================
  // ROLE SELECTION
  // ==========================================

  if (screen === "role") {
    return (
      <div className="auth-page sc-animate-in">
        <div className="medical-background" aria-hidden="true">
          <div className="medical-grid"></div>
        </div>

        <div className="auth-card sc-auth-console">
          <div className="sc-auth-topbar">
            <TactileButton
              variant="ghost"
              size="sm"
              className="back-button"
              onClick={() => setScreen("home")}
            >
              ← Back
            </TactileButton>
            <span className="sc-mono-label">ACCESS GATEWAY // 01</span>
          </div>

          <div className="sc-gateway-brand">
            <div className="sc-gateway-emblem">
              <BrandMarkIcon size={24} />
            </div>
            <div>
              <span className="sc-kicker">SWASTHYACONNECT</span>
            </div>
          </div>

          <h1 className="sc-display-title sc-gateway-title">
            Access Gateway
          </h1>

          <p className="sc-gateway-subtitle">
            Select your operational role to authenticate into the community
            healthcare console.
          </p>

          <div className="sc-role-list" role="radiogroup" aria-label="Account role">
            <button
              type="button"
              className={
                role === "worker"
                  ? "role-card selected"
                  : "role-card"
              }
              aria-pressed={role === "worker"}
              onClick={() => {
                setRole("worker");
                setMessage("");
              }}
            >
              <div className="role-icon">
                <WorkerRoleIcon />
              </div>
              <div className="sc-role-copy">
                <h3>Health Worker</h3>
                <p>Authorized BITSync clinical &amp; field personnel</p>
              </div>
              <span className="sc-role-check" aria-hidden="true">
                {role === "worker" ? "SELECTED" : "→"}
              </span>
            </button>

            <button
              type="button"
              className={
                role === "member"
                  ? "role-card selected"
                  : "role-card"
              }
              aria-pressed={role === "member"}
              onClick={() => {
                setRole("member");
                setMessage("");
              }}
            >
              <div className="role-icon">
                <UserRoleIcon />
              </div>
              <div className="sc-role-copy">
                <h3>Community Member</h3>
                <p>Personal health records, camps &amp; family profiles</p>
              </div>
              <span className="sc-role-check" aria-hidden="true">
                {role === "member" ? "SELECTED" : "→"}
              </span>
            </button>

            <button
              type="button"
              className={
                role === "admin"
                  ? "role-card selected"
                  : "role-card"
              }
              aria-pressed={role === "admin"}
              onClick={() => {
                setRole("admin");
                setMessage("");
              }}
            >
              <div className="role-icon">
                <AdminRoleIcon />
              </div>
              <div className="sc-role-copy">
                <h3>Administrator</h3>
                <p>Platform governance, verification &amp; audit logs</p>
              </div>
              <span className="sc-role-check" aria-hidden="true">
                {role === "admin" ? "SELECTED" : "→"}
              </span>
            </button>
          </div>

          {role && (
            <div className="sc-gateway-cta">
              <TactileButton
                variant="primary"
                size="lg"
                className="primary-button"
                onClick={() => {
                  setMessage("");
                  setEmail("");
                  setPassword("");
                  setFullName("");
                  setResetCode("");
                  setNewPassword("");
                  setResetRequested(false);
                  setAuthView("signin");
                  setShowPassword(false);
                  setScreen("email");
                }}
              >
                Continue →
              </TactileButton>
            </div>
          )}
        </div>
      </div>
    );
  }


  // ==========================================
  // EMAIL SCREEN
  // ==========================================

  // ==========================================
// LOGIN SCREEN
// ==========================================

if (screen === "email") {
  return (
    <div className="auth-page sc-animate-in">
      <div className="medical-background" aria-hidden="true">
        <div className="medical-grid"></div>
      </div>

      <div className="auth-card sc-auth-console">
        <div className="sc-auth-topbar">
          <TactileButton
            variant="ghost"
            size="sm"
            className="back-button"
            onClick={() => setScreen("role")}
          >
            ← Back
          </TactileButton>
          <span className="sc-mono-label">CREDENTIALS // {role.toUpperCase()}</span>
        </div>

        <div className="sc-gateway-brand">
          <div className="sc-gateway-emblem">
            {role === "admin" ? <AdminRoleIcon size={22} /> : role === "worker" ? <WorkerRoleIcon size={22} /> : <UserRoleIcon size={22} />}
          </div>
          <div>
            <span className="sc-kicker">SWASTHYACONNECT</span>
          </div>
        </div>

        <h1 className="sc-display-title sc-gateway-title">
          {role === "admin"
            ? authView === "forgot"
              ? "Reset Admin Password"
              : "Administrator Sign In"
            : role === "worker"
              ? authView === "register"
                ? "Health Worker Registration"
                : authView === "forgot"
                  ? "Reset Worker Password"
                  : "Health Worker Sign In"
              : authView === "register"
                ? "Create Member Account"
                : authView === "forgot"
                  ? "Reset Member Password"
                  : "Community Member Sign In"}
        </h1>

        <p className="sc-gateway-subtitle">
          {authView === "register"
            ? "Create your SwasthyaConnect account with email and password."
            : authView === "forgot"
              ? "Verify your email to set or reset your manual login password."
              : "Sign in with Email & Password or continue with Google."}
        </p>

        <div className="sc-gateway-form">
          {isDemoModeEnabled() && authView === "signin" && (() => {
            const cred = DEMO_CREDENTIALS[role] || DEMO_CREDENTIALS.member;
            return (
              <div
                style={{
                  border: "1px solid #404040",
                  background: "rgba(255,255,255,0.04)",
                  borderRadius: "10px",
                  padding: "12px 14px",
                  marginBottom: "16px",
                }}
              >
                <div style={{ fontSize: "11px", letterSpacing: "0.08em", color: "#bdbdbd", textTransform: "uppercase", marginBottom: "6px" }}>
                  Demo Mode Active — {cred.label}
                </div>
                <div style={{ fontSize: "12px", color: "#f5f5f5", lineHeight: 1.5, marginBottom: "10px" }}>
                  Email: <code>{cred.email}</code>
                  <br />
                  Password: <code>{cred.password}</code>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="sc-auth-link-btn"
                    onClick={() => {
                      setEmail(cred.email);
                      setPassword(cred.password);
                      setMessage("Demo credentials filled. Click Sign In to continue.");
                    }}
                  >
                    Fill Demo Credentials
                  </button>
                  <button
                    type="button"
                    className="sc-auth-link-btn"
                    onClick={() => {
                      const demoRes = handleDemoAuthRequest("/login", {
                        email: cred.email,
                        password: cred.password,
                        role: cred.role,
                      });
                      if (demoRes.ok && demoRes.data?.sessionToken) {
                        sessionStorage.setItem("swasthya_session_token", demoRes.data.sessionToken);
                        const authedUser = demoRes.data.user;
                        didRestoreSessionRef.current = true;
                        setUserProfile(authedUser);
                        setRole(authedUser.role || cred.role);
                        setEmail(cred.email);
                        setPassword("");
                        setMessage("Signed in with Demo Mode!");
                        loadLiveData({ silent: true });
                        setScreen(
                          authedUser.role === "admin"
                            ? "admin-dashboard"
                            : authedUser.role === "worker"
                              ? "worker-dashboard"
                              : "member-dashboard"
                        );
                      }
                    }}
                  >
                    One-Click Demo Sign In →
                  </button>
                </div>
              </div>
            );
          })()}

          {authView === "register" && role !== "admin" && (
            <>
              <label htmlFor="auth-name-input">Full Name</label>
              <input
                id="auth-name-input"
                className="auth-input"
                type="text"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  setMessage("");
                }}
                placeholder="Enter your full name"
              />
            </>
          )}

          <label htmlFor="auth-email-input">
            Email Address
          </label>

          <input
            id="auth-email-input"
            className="auth-input"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setMessage("");
            }}
            placeholder={
              role === "worker"
                ? "name@bitsathy.ac.in"
                : "name@gmail.com"
            }
          />

          {role === "worker" && (
            <p className="email-hint">
              Health Workers must use their
              <strong> @bitsathy.ac.in </strong>
              email address.
            </p>
          )}

          {role === "member" && (
            <p className="email-hint">
              Community Members can use their
              personal email address.
            </p>
          )}

          {authView !== "forgot" && (
            <>
              <label htmlFor="auth-password-input">
                Password
              </label>

              <div className="sc-password-field">
                <input
                  id="auth-password-input"
                  className="auth-input"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setMessage("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !loading) {
                      if (authView === "register") {
                        registerUser();
                      } else {
                        loginUser();
                      }
                    }
                  }}
                  placeholder={authView === "register" ? "Minimum 6 characters" : "Enter your password"}
                />
                <button
                  type="button"
                  className="sc-password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  <EyeIcon open={showPassword} />
                </button>
              </div>
            </>
          )}

          {authView === "forgot" && resetRequested && (
            <>
              <label htmlFor="auth-reset-code">Verification Code</label>
              <input
                id="auth-reset-code"
                className="auth-input"
                type="text"
                value={resetCode}
                onChange={(e) => {
                  setResetCode(e.target.value);
                  setMessage("");
                }}
                placeholder="6-digit verification code"
              />

              <label htmlFor="auth-new-password">New Password</label>
              <div className="sc-password-field">
                <input
                  id="auth-new-password"
                  className="auth-input"
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setMessage("");
                  }}
                  placeholder="Minimum 6 characters"
                />
                <button
                  type="button"
                  className="sc-password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  <EyeIcon open={showPassword} />
                </button>
              </div>
            </>
          )}

          {message && (
            <div className="message" role="alert">
              <div>{message}</div>
              {passwordNotSetPrompt && authView === "signin" && (
                <button
                  type="button"
                  className="sc-auth-link-btn"
                  style={{ marginTop: "8px", display: "inline-block" }}
                  onClick={() => {
                    setPasswordNotSetPrompt(false);
                    setAuthView("forgot");
                    setResetRequested(false);
                    setMessage("Request a 6-digit verification code to set a password for your account.");
                  }}
                >
                  Set a Password Now →
                </button>
              )}
            </div>
          )}

          {authView === "signin" && (
            <TactileButton
              variant="primary"
              size="lg"
              className="primary-button"
              onClick={loginUser}
              loading={loading}
              disabled={loading}
            >
              {loading ? "Signing In..." : "Sign In →"}
            </TactileButton>
          )}

          {authView === "register" && role !== "admin" && (
            <TactileButton
              variant="primary"
              size="lg"
              className="primary-button"
              onClick={registerUser}
              loading={loading}
              disabled={loading}
            >
              {loading ? "Creating Account..." : "Create Account →"}
            </TactileButton>
          )}

          {authView === "forgot" && (
            <TactileButton
              variant="primary"
              size="lg"
              className="primary-button"
              onClick={resetRequested ? confirmPasswordReset : requestPasswordReset}
              loading={loading}
              disabled={loading}
            >
              {loading
                ? "Processing..."
                : resetRequested
                  ? "Update Password →"
                  : "Send Verification Code →"}
            </TactileButton>
          )}

          <div className="sc-auth-links">
            {authView === "signin" ? (
              <>
                <button
                  type="button"
                  className="sc-auth-link-btn"
                  onClick={() => {
                    setAuthView("forgot");
                    setResetRequested(false);
                    setMessage("");
                  }}
                >
                  Forgot / Set Password?
                </button>
                {role !== "admin" && (
                  <button
                    type="button"
                    className="sc-auth-link-btn"
                    onClick={() => {
                      setAuthView("register");
                      setMessage("");
                    }}
                  >
                    Create Account
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="sc-auth-link-btn"
                onClick={() => {
                  setAuthView("signin");
                  setResetRequested(false);
                  setMessage("");
                }}
              >
                ← Back to Sign In
              </button>
            )}
          </div>

          <div className="auth-divider">
            <span>OR</span>
          </div>

          <GoogleSignInButton
            role={role}
            disabled={loading}
            onLoadingChange={(isBusy) => setLoading(isBusy)}
            onSuccess={(data) => {
              if (data.sessionToken) {
                sessionStorage.setItem("swasthya_session_token", data.sessionToken);
              }
              const authedUser = data.user || { email: "", role };
              didRestoreSessionRef.current = true;
              setUserProfile(authedUser);
              setRole(authedUser.role || role);
              if (authedUser.email) {
                setEmail(authedUser.email);
              }
              setMessage(data.message || "Google sign-in successful!");
              loadLiveData({ silent: true });
              setScreen(
                shareLocationToken
                  ? "phone-location-share"
                  : (authedUser.role || role) === "admin"
                    ? "admin-dashboard"
                    : (authedUser.role || role) === "worker"
                      ? "worker-dashboard"
                      : "member-dashboard"
              );
            }}
            onError={(errMsg) => setMessage(errMsg)}
          />
        </div>
      </div>
    </div>
  );
}

  // ==========================================
  // ADMIN DASHBOARD
  // ==========================================

  if (screen === "admin-dashboard") {
    return (
      <div className="worker-dashboard sc-animate-in">
        <nav className="worker-navbar" aria-label="Administrator navigation">
          <div className="worker-brand">
            <div className="worker-brand-icon"><AdminRoleIcon size={18} /></div>
            <div>
              <strong>Swasthya</strong>
              <span>Admin Console</span>
            </div>
          </div>

          <div className="worker-nav-links">
            <button type="button" className="worker-nav-active">
              <OverviewIcon />
              <span>Admin Console</span>
            </button>
            <button type="button" onClick={() => setScreen("facilities")}>
              <FacilityIcon />
              <span>Facilities</span>
            </button>
            <button
              type="button"
              className="nav-link-ai"
              onClick={() => {
                setScreen("swasthya-ai");
                setMessage("");
              }}
            >
              <AiSparkIcon />
              <span>Swasthya AI</span>
            </button>
          </div>

          <div className="worker-nav-actions">{renderAuthNavActions()}</div>
        </nav>

        <main className="worker-main">
          {message && <div className="member-message">{message}</div>}
          <AdminDashboardSection onNotify={(msg) => setMessage(msg)} />
        </main>
      </div>
    );
  }

  // ==========================================
  // OTP SCREEN
  // ==========================================

  

  // ==========================================
  // HEALTH WORKER DASHBOARD
  // ==========================================

  if (screen === "worker-dashboard") {
  return (
    <div className="worker-dashboard sc-animate-in">

      {/* TOP NAVBAR */}
      <nav className="worker-navbar" aria-label="Health Worker navigation">

        <div className="worker-brand">
          <div className="worker-brand-icon">
            <BrandMarkIcon size={18} />
          </div>

          <div>
            <strong>Swasthya</strong>
            <span>Worker</span>
          </div>
        </div>


        <div className="worker-nav-links">

          <button className="worker-nav-active">
            <OverviewIcon />
            <span>Overview</span>
          </button>

          <button onClick={() => setScreen("facilities")}>
            <FacilityIcon />
            <span>Facilities</span>
          </button>

          <button onClick={() => setWorkerView("camps")}>
            <CampIcon />
            <span>Health Camps</span>
          </button>

          <button onClick={() => setWorkerView("reports")}>
            <ReportIcon />
            <span>Reports</span>
          </button>

          <button
            className="nav-link-ai"
            onClick={() => {
              setScreen("swasthya-ai");
              setMessage("");
            }}
          >
            <AiSparkIcon />
            <span>Swasthya AI</span>
          </button>

        </div>


        <TactileButton
          variant="secondary"
          size="sm"
          className="worker-logout"
          onClick={signOut}
        >
          Logout →
        </TactileButton>

      </nav>


      {/* MAIN CONTENT */}

      <main className="worker-main">

        {/* HEADER */}

        <section className="worker-welcome">

          <div>
            <span className="worker-label">
              HEALTH WORKER PORTAL
            </span>

            <h1>
              Welcome back, <span>{userProfile?.name || "Health Worker"}</span>
            </h1>

            <p>
              Manage healthcare services, health camps
              and community reports from one place.
            </p>
          </div>


          <div className="worker-status">
            <span></span>
            {systemStatus === "offline" ? "Backend Offline" : systemStatus === "demo" ? "Demo Mode Active" : "System Active"}
          </div>

        </section>

        {message && (
          <div className="member-message">
            {message}
          </div>
        )}

        {workerView === "overview" ? (
          <WorkerOperationsHub
            activeId={workerActionPanel || "facilities"}
            facilitiesCount={dashboardStats?.statistics?.facilitiesCount ?? facilities.length}
            campsCount={dashboardStats?.statistics?.campsCount ?? campsList.length}
            reportsCount={dashboardStats?.statistics?.reportsCount ?? reports.length}
            pendingAppointmentsCount={
              dashboardStats?.statistics?.pendingAppointmentsCount ??
              appointments.filter((a) => a.status === "Pending").length
            }
            activeRegistrationsCount={
              dashboardStats?.statistics?.campRegistrationsCount ??
              campRegistrations.filter((r) => r.status === "Registered" || r.status === "Completed")
                .length
            }
            openComplaintsCount={
              dashboardStats?.statistics?.openComplaintsCount ??
              feedbackComplaints.filter(
                (fc) => !["Resolved", "Closed", "Withdrawn", "Rejected"].includes(fc.status)
              ).length
            }
            educationCount={educationArticles.length}
            awarenessCount={awarenessCampaigns.length}
            onAddFacility={() => {
              setWorkerActionPanel("facility");
              setTimeout(() => {
                document
                  .getElementById("worker-sec-facility-form")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }, 50);
            }}
            onNavigate={(id) => {
              if (id === "facilities") {
                setWorkerActionPanel("facility");
                setTimeout(() => {
                  document
                    .getElementById("worker-sec-facility-form")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }, 50);
                return;
              }
              if (id === "camps") {
                setWorkerActionPanel("camp");
                setTimeout(() => {
                  document
                    .getElementById("worker-sec-facility-form")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }, 50);
                return;
              }
              if (id === "reports") {
                setScreen("reports");
                return;
              }
              setWorkerView(id);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        ) : (
          <div className="feature-view-bar">
            <button
              type="button"
              className="feature-back-btn"
              onClick={() => {
                setWorkerView("overview");
                loadLiveData({ silent: true });
              }}
            >
              ← Back to Operations Overview
            </button>
            <div className="feature-switcher-pills">
              {[
                { id: "appointments", label: "Appointments" },
                { id: "registrations", label: "Camp Registrations" },
                { id: "feedback", label: "Complaints" },
                { id: "education", label: "Education Library" },
                { id: "emergency", label: "Emergency Info" },
                { id: "awareness", label: "Awareness Campaigns" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`community-filter-pill ${workerView === tab.id ? "active" : ""}`}
                  onClick={() => setWorkerView(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}


        {/* STATISTICS */}

        <section className="worker-stats">

          <div className="worker-stat-card">

            <div className="worker-stat-icon">
              <FacilityIcon size={18} />
            </div>

            <div>
              <span>Healthcare Facilities</span>
              <strong>{dashboardStats?.statistics?.facilitiesCount ?? overview?.facilitiesCount ?? 0}</strong>
              <small>Registered facilities</small>
            </div>

          </div>


          <div className="worker-stat-card">

            <div className="worker-stat-icon">
              <CampIcon size={18} />
            </div>

            <div>
              <span>Health Camps</span>
              <strong>{dashboardStats?.statistics?.campsCount ?? overview?.campsCount ?? 0}</strong>
              <small>Active / upcoming</small>
            </div>

          </div>


          <div className="worker-stat-card">

            <div className="worker-stat-icon">
              <ReportIcon size={18} />
            </div>

            <div>
              <span>Community Reports</span>
              <strong>{dashboardStats?.statistics?.reportsCount ?? overview?.reportsCount ?? 0}</strong>
              <small>Reports received</small>
            </div>

          </div>


          <div className="worker-stat-card">

            <div className="worker-stat-icon">
              <PinIcon size={18} />
            </div>

            <div>
              <span>Areas Covered</span>
              <strong>{dashboardStats?.statistics?.areasCovered ?? overview?.areasCovered ?? 0}</strong>
              <small>Communities connected</small>
            </div>

          </div>

        </section>


        {/* LOWER GRID */}

        <section className="worker-content-grid">


          {/* COMMUNITY REPORTS */}

          <div className="worker-panel">

            <div className="worker-panel-header">

              <div>
                <span className="worker-label">
                  COMMUNITY
                </span>

                <h2>Recent Reports</h2>

                <p>
                  Latest health concerns from your communities.
                </p>
              </div>

              <button
                className="worker-view-btn"
                onClick={() => loadLiveData()}
              >
                Refresh
              </button>

            </div>

            {reports.length === 0 ? (
              <p className="empty-state-inline">
                No community reports submitted yet.
              </p>
            ) : (
              reports.slice(0, 6).map((rep) => (
                <div className="worker-report" key={rep.id}>
                  <div className="report-icon"><ReportIcon size={16} /></div>
                  <div className="report-info">
                    <strong>{rep.title}</strong>
                    <span>
                      {rep.location} · {formatRelativeOrDate(rep.createdAt)}
                    </span>
                  </div>
                  <div className="inline-row-actions">
                    <span
                      className={
                        rep.status === "resolved" || rep.status === "reviewed"
                          ? "report-reviewed"
                          : "report-new"
                      }
                    >
                      {rep.status}
                    </span>
                    {rep.status !== "resolved" && (
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={async () => {
                          try {
                            await updateReportStatus(
                              rep.id,
                              rep.status === "new" ? "reviewed" : "resolved"
                            );
                            await loadLiveData({ silent: true });
                          } catch (err) {
                            setMessage(err.message);
                          }
                        }}
                      >
                        {rep.status === "new" ? "Review" : "Resolve"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="mini-action-btn danger"
                      onClick={async () => {
                        try {
                          await deleteReport(rep.id);
                          await loadLiveData({ silent: true });
                        } catch (err) {
                          setMessage(err.message);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))
            )}

          </div>


          {/* UPCOMING CAMPS */}

          <div className="worker-panel">

            <div className="worker-panel-header">

              <div>
                <span className="worker-label">
                  SCHEDULE
                </span>

                <h2>Upcoming Health Camps</h2>

                <p>
                  Manage your upcoming healthcare activities.
                </p>
              </div>

              <button
                className="worker-view-btn"
                onClick={() =>
                  setWorkerActionPanel(
                    workerActionPanel === "camp" ? "" : "camp"
                  )
                }
              >
                + Add Camp
              </button>

            </div>

            {(dashboardStats?.upcomingCamps?.length ?? 0) === 0 ? (
              <p className="empty-state-inline">
                No upcoming health camps scheduled yet.
              </p>
            ) : (
              dashboardStats.upcomingCamps.map((camp) => {
                const { day, month } = formatCampDayMonth(camp.date);
                return (
                  <div className="worker-camp" key={camp.id}>
                    <div className="camp-date">
                      <strong>{day}</strong>
                      <span>{month}</span>
                    </div>
                    <div className="camp-info" style={{ flex: 1 }}>
                      <strong>{camp.title}</strong>
                      <span className="sc-camp-loc">
                        <PinIcon size={13} /> {camp.location} · {camp.time}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="mini-action-btn danger"
                      onClick={async () => {
                        try {
                          await deleteCamp(camp.id);
                          await loadLiveData({ silent: true });
                        } catch (err) {
                          setMessage(err.message);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                );
              })
            )}

          </div>

        </section>


        {/* QUICK ACTIONS */}

        <section className="worker-quick">

          <div>
            <span className="worker-label">
              QUICK ACTIONS
            </span>

            <h2>What would you like to do?</h2>
          </div>


          <div className="quick-buttons">

            <button
              onClick={() =>
                setWorkerActionPanel(
                  workerActionPanel === "facility" ? "" : "facility"
                )
              }
            >
              <span><FacilityIcon size={16} /></span>
              Add Facility
            </button>

            <button
              onClick={() =>
                setWorkerActionPanel(
                  workerActionPanel === "camp" ? "" : "camp"
                )
              }
            >
              <span><CampIcon size={16} /></span>
              Create Health Camp
            </button>

            <button onClick={() => setScreen("facilities")}>
              <span><FacilityIcon size={16} /></span>
              Manage Facilities
            </button>

            <button onClick={() => loadLiveData()}>
              <span><OverviewIcon size={16} /></span>
              Refresh Live Data
            </button>

          </div>

          {workerActionPanel === "facility" && (
            <form
              id="worker-sec-facility-form"
              className="inline-crud-form"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await createFacility(facilityForm);
                  setMessage(res.message || "Facility added.");
                  setFacilityForm({
                    name: "",
                    location: "",
                    type: "PHC",
                    phone: "",
                    status: "Available",
                    services: "",
                    hours: "",
                  });
                  setWorkerActionPanel("");
                  await loadLiveData({ silent: true });
                } catch (err) {
                  setMessage(err.message);
                }
              }}
            >
              <h3>Add Healthcare Facility</h3>
              <div className="crud-grid">
                <input
                  className="auth-input"
                  placeholder="Facility Name *"
                  value={facilityForm.name}
                  onChange={(e) =>
                    setFacilityForm({ ...facilityForm, name: e.target.value })
                  }
                  required
                />
                <input
                  className="auth-input"
                  placeholder="Location / Area *"
                  value={facilityForm.location}
                  onChange={(e) =>
                    setFacilityForm({ ...facilityForm, location: e.target.value })
                  }
                  required
                />
                <select
                  className="auth-input"
                  value={facilityForm.type}
                  onChange={(e) =>
                    setFacilityForm({ ...facilityForm, type: e.target.value })
                  }
                >
                  <option value="PHC">PHC</option>
                  <option value="Hospital">Hospital</option>
                  <option value="CHC">CHC</option>
                  <option value="Clinic">Clinic</option>
                </select>
                <input
                  className="auth-input"
                  placeholder="Phone Number *"
                  value={facilityForm.phone}
                  onChange={(e) =>
                    setFacilityForm({ ...facilityForm, phone: e.target.value })
                  }
                  required
                />
                <input
                  className="auth-input"
                  placeholder="Services (e.g. Primary Care)"
                  value={facilityForm.services}
                  onChange={(e) =>
                    setFacilityForm({ ...facilityForm, services: e.target.value })
                  }
                />
                <input
                  className="auth-input"
                  placeholder="Hours (e.g. 9:00 AM - 5:00 PM)"
                  value={facilityForm.hours}
                  onChange={(e) =>
                    setFacilityForm({ ...facilityForm, hours: e.target.value })
                  }
                />
              </div>
              <button type="submit" className="primary-button">
                Save Facility →
              </button>
            </form>
          )}

          {workerActionPanel === "camp" && (
            <form
              className="inline-crud-form"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await createCamp(campForm);
                  setMessage(res.message || "Health camp created.");
                  setCampForm({
                    title: "",
                    location: "",
                    date: "",
                    time: "",
                    description: "",
                    capacity: "",
                  });
                  setWorkerActionPanel("");
                  await loadLiveData({ silent: true });
                } catch (err) {
                  setMessage(err.message);
                }
              }}
            >
              <h3>Create Health Camp</h3>
              <div className="crud-grid">
                <input
                  className="auth-input"
                  placeholder="Camp Title *"
                  value={campForm.title}
                  onChange={(e) =>
                    setCampForm({ ...campForm, title: e.target.value })
                  }
                  required
                />
                <input
                  className="auth-input"
                  placeholder="Location *"
                  value={campForm.location}
                  onChange={(e) =>
                    setCampForm({ ...campForm, location: e.target.value })
                  }
                  required
                />
                <input
                  className="auth-input"
                  type="date"
                  value={campForm.date}
                  onChange={(e) =>
                    setCampForm({ ...campForm, date: e.target.value })
                  }
                  required
                />
                <input
                  className="auth-input"
                  placeholder="Time (e.g. 9:00 AM) *"
                  value={campForm.time}
                  onChange={(e) =>
                    setCampForm({ ...campForm, time: e.target.value })
                  }
                  required
                />
                <input
                  className="auth-input"
                  type="number"
                  min="1"
                  placeholder="Capacity (optional)"
                  value={campForm.capacity}
                  onChange={(e) =>
                    setCampForm({ ...campForm, capacity: e.target.value })
                  }
                />
              </div>
              <button type="submit" className="primary-button">
                Schedule Camp →
              </button>
            </form>
          )}

        </section>

        {workerView !== "overview" && (
          <section className="dedicated-feature-stage">
            {workerView === "appointments" && (
              <AppointmentsSection
                role="worker"
                facilities={facilities}
                appointments={appointments}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {workerView === "registrations" && (
              <CampRegistrationsSection
                role="worker"
                camps={campsList}
                registrations={campRegistrations}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {workerView === "feedback" && (
              <FeedbackComplaintsSection
                role="worker"
                facilities={facilities}
                items={feedbackComplaints}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {workerView === "education" && (
              <HealthEducationSection
                articles={educationArticles}
                loading={dataLoading}
                error={dataError}
                isOnline={isOnline}
              />
            )}
            {workerView === "emergency" && (
              <EmergencyAssistanceSection
                role="worker"
                isSignedIn={Boolean(userProfile)}
                contacts={[]}
                loading={dataLoading}
                error={dataError}
              />
            )}
            {workerView === "awareness" && (
              <CommunityAwarenessSection
                role="worker"
                campaigns={awarenessCampaigns}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
          </section>
        )}

      </main>

    </div>
  );
}

  // ==========================================
  // COMMUNITY MEMBER DASHBOARD
  // ==========================================

 if (screen === "member-dashboard") {
  return (
    <div className="member-dashboard sc-animate-in">
      {(networkBanner || !isOnline || waitingSw) && (
        <div className={`offline-status-strip ${!isOnline ? "is-offline" : ""}`} role="status">
          <span>
            {networkBanner ||
              (!isOnline
                ? "Offline — Saved Health Education guides remain available; private features require internet."
                : "New SwasthyaConnect version ready.")}
          </span>
          {waitingSw && (
            <TactileButton
              variant="primary"
              size="sm"
              className="community-btn-primary"
              onClick={() => applyServiceWorkerUpdate(waitingSw)}
            >
              Update App
            </TactileButton>
          )}
        </div>
      )}

      {/* =========================
          NAVBAR
      ========================= */}

      <nav className="member-navbar" aria-label="Member navigation">

        <div className="member-brand">

          <div className="member-brand-icon">
            <BrandMarkIcon size={18} />
          </div>

          <div>
            <strong>Swasthya</strong>
            <span>Member</span>
          </div>

        </div>


        <div className="member-nav-links">

          <button className="member-nav-active" onClick={() => setMemberView("overview")}>
            <OverviewIcon />
            <span>Home</span>
          </button>

          <button
            onClick={() =>
              setScreen("facilities")
            }
          >
            <FacilityIcon />
            <span>Facilities</span>
          </button>

          <button
            onClick={() =>
              setMemberView("camps")
            }
          >
            <CampIcon />
            <span>Health Camps</span>
          </button>

          <button
            onClick={() =>
              setMemberView("timeline")
            }
          >
            <ReportIcon />
            <span>My Health</span>
          </button>

          <button
            className="nav-link-ai"
            onClick={() => {
              setScreen("swasthya-ai");
              setMessage("");
            }}
          >
            <AiSparkIcon />
            <span>Swasthya AI</span>
          </button>

        </div>


        <div className="member-nav-actions">

          <button
            className="member-notification"
            onClick={() => setShowNotifications((prev) => !prev)}
            title="Notifications"
            aria-label="Notifications"
          >
            <BellIcon />
            {unreadCount > 0 && <span className="sc-notif-count">{unreadCount}</span>}
          </button>

          <TactileButton
            variant="secondary"
            size="sm"
            className="member-logout"
            onClick={signOut}
          >
            Logout →
          </TactileButton>

        </div>

      </nav>

      {showNotifications && (
        <div className="notifications-drawer">
          <div className="notifications-drawer-head">
            <strong>Notifications</strong>
            <button type="button" onClick={() => setShowNotifications(false)}>
              ×
            </button>
          </div>
          {notifications.length === 0 ? (
            <p className="empty-state-inline">No notifications yet.</p>
          ) : (
            notifications.slice(0, 6).map((n) => (
              <div
                key={n.id}
                className="notification-item"
                onClick={async () => {
                  try {
                    await markNotificationRead(n.id);
                    await loadLiveData({ silent: true });
                  } catch {
                    // ignore
                  }
                }}
              >
                <strong>{n.title}</strong>
                <p>{n.message}</p>
                <small>{formatRelativeOrDate(n.createdAt)}</small>
              </div>
            ))
          )}
        </div>
      )}


      {/* =========================
          MAIN CONTENT
      ========================= */}

      <main className="member-main">


        {/* WELCOME */}

        <section className="member-welcome">

          <div>

            <span className="member-label">
              COMMUNITY MEMBER PORTAL
            </span>

            <h1>
              Welcome, <span>{userProfile?.name || "Member"}</span>
            </h1>

            <p>
              Find healthcare services, discover health
              camps and keep track of your health information.
            </p>

          </div>


          <div className="member-status">
            <span></span>
            {systemStatus === "offline" ? "Backend Offline" : systemStatus === "demo" ? "Demo Mode Active" : "Account Active"}
          </div>

        </section>


        {/* MESSAGE */}

        {message && (
          <div className="member-message">
            {message}
          </div>
        )}

        {memberView === "overview" ? (
          <MemberServicesHub
            activeId=""
            appointments={appointments}
            camps={campsList}
            campRegistrations={campRegistrations}
            timelineEvents={timelineEvents}
            reminderCounts={reminderCounts}
            feedbackComplaints={feedbackComplaints}
            familyProfiles={familyProfiles}
            familyInvitations={familyInvitations}
            emergencyContactsCount={emergencyContacts.length}
            educationCount={educationArticles.length}
            awarenessCount={awarenessCampaigns.length}
            vaultDocumentsCount={Array.isArray(vaultDocuments) ? vaultDocuments.length : 0}
            onQuickNav={(target) => {
              if (target === "notifications") {
                setShowNotifications(true);
                window.scrollTo({ top: 0, behavior: "smooth" });
                return;
              }
              document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            onNavigate={(id) => {
              setMemberView(id);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        ) : (
          <div className="feature-view-bar">
            <button
              type="button"
              className="feature-back-btn"
              onClick={() => {
                setMemberView("overview");
                loadLiveData({ silent: true });
              }}
            >
              ← Back to Dashboard Overview
            </button>
            <div className="feature-switcher-pills">
              {[
                { id: "appointments", label: "Appointments" },
                { id: "camps", label: "Health Camps" },
                { id: "timeline", label: "Timeline" },
                { id: "reminders", label: "Reminders" },
                { id: "feedback", label: "Feedback" },
                { id: "family", label: "Family Profiles" },
                { id: "emergency", label: "Emergency" },
                { id: "education", label: "Health Library" },
                { id: "awareness", label: "Awareness" },
                { id: "vault", label: "Document Vault" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`community-filter-pill ${memberView === tab.id ? "active" : ""}`}
                  onClick={() => setMemberView(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}


        {/* =========================
            STATISTICS
        ========================= */}

        <section className="member-stats" id="member-overview-stats">

          <div className="member-stat-card">

            <div className="member-stat-icon">
              <FacilityIcon size={18} />
            </div>

            <div>

              <span>Nearby Facilities</span>

              <strong>{dashboardStats?.statistics?.facilitiesCount ?? overview?.facilitiesCount ?? 0}</strong>

              <small>
                Healthcare services
              </small>

            </div>

          </div>


          <div className="member-stat-card">

            <div className="member-stat-icon">
              <CampIcon size={18} />
            </div>

            <div>

              <span>Health Camps</span>

              <strong>{dashboardStats?.statistics?.campsCount ?? overview?.campsCount ?? 0}</strong>

              <small>
                Available camps
              </small>

            </div>

          </div>


          <div className="member-stat-card">

            <div className="member-stat-icon">
              <ReportIcon size={18} />
            </div>

            <div>

              <span>My Reports</span>

              <strong>{dashboardStats?.statistics?.myReportsCount ?? 0}</strong>

              <small>
                Submitted reports
              </small>

            </div>

          </div>


          <div className="member-stat-card">

            <div className="member-stat-icon">
              <HeartPulseIcon size={18} />
            </div>

            <div>

              <span>Health Records</span>

              <strong>{dashboardStats?.statistics?.myHealthRecordsCount ?? 0}</strong>

              <small>
                Saved records
              </small>

            </div>

          </div>

        </section>


        {/* =========================
            MAIN GRID
        ========================= */}

        <section className="member-content-grid">


          {/* MY HEALTH */}

          <div className="member-panel">

            <div className="member-panel-header">

              <div>

                <span className="member-label">
                  PERSONAL HEALTH
                </span>

                <h2>
                  My Health
                </h2>

                <p>
                  Keep track of your personal health information.
                </p>

              </div>

              <button
                className="member-view-btn"
                onClick={() =>
                  setMemberActionPanel(
                    memberActionPanel === "record" ? "" : "record"
                  )
                }
              >
                + Add Record
              </button>

            </div>


            <div className="member-health-grid">

              <div className="member-health-card">

                <div>
                  ❤️
                </div>

                <span>
                  Health Concerns
                </span>

                <strong>
                  {dashboardStats?.statistics?.myConcernsCount ?? 0}
                </strong>

              </div>


              <div className="member-health-card">

                <div>
                  📏
                </div>

                <span>
                  Measurements
                </span>

                <strong>
                  {dashboardStats?.statistics?.myMeasurementsCount ?? 0}
                </strong>

              </div>


              <div className="member-health-card">

                <div>
                  💊
                </div>

                <span>
                  Medications
                </span>

                <strong>
                  {dashboardStats?.statistics?.myMedicationsCount ?? 0}
                </strong>

              </div>


              <div className="member-health-card">

                <div>
                  📋
                </div>

                <span>
                  Reports
                </span>

                <strong>
                  {dashboardStats?.statistics?.myReportsCount ?? 0}
                </strong>

              </div>

            </div>

            {healthRecords.length > 0 && (
              <div className="member-records-list">
                {healthRecords.slice(0, 4).map((hr) => (
                  <div className="worker-report" key={hr.id}>
                    <div className="report-info">
                      <strong>{hr.title}</strong>
                      <span>
                        {hr.type} {hr.value ? `· ${hr.value}` : ""} ·{" "}
                        {formatRelativeOrDate(hr.createdAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="mini-action-btn danger"
                      onClick={async () => {
                        try {
                          await deleteHealthRecord(hr.id);
                          await loadLiveData({ silent: true });
                        } catch (err) {
                          setMessage(err.message);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}

          </div>


          {/* QUICK ACTIONS */}

          <div className="member-panel">

            <div className="member-panel-header">

              <div>

                <span className="member-label">
                  SERVICES
                </span>

                <h2>
                  Quick Actions
                </h2>

                <p>
                  Access important healthcare services.
                </p>

              </div>

            </div>


            <button
              className="member-action"
              onClick={() =>
                setScreen("facilities")
              }
            >

              <div className="member-action-icon">
                🏥
              </div>

              <div>

                <strong>
                  Find Healthcare
                </strong>

                <small>
                  Search hospitals and health centres
                </small>

              </div>

              <b>
                →
              </b>

            </button>


            <button
              className="member-action"
              onClick={() =>
                setScreen("swasthya-ai")
              }
            >

              <div className="member-action-icon">
                ✨
              </div>

              <div>

                <strong>
                  Ask Swasthya AI
                </strong>

                <small>
                  Get multilingual health guidance
                </small>

              </div>

              <b>
                →
              </b>

            </button>


            <button
              className="member-action"
              onClick={() =>
                setMemberActionPanel(
                  memberActionPanel === "report" ? "" : "report"
                )
              }
            >

              <div className="member-action-icon">
                📋
              </div>

              <div>

                <strong>
                  Submit Health Report
                </strong>

                <small>
                  Report a community health concern
                </small>

              </div>

              <b>
                →
              </b>

            </button>


            <button
              className="member-action"
              onClick={() =>
                setMemberActionPanel(
                  memberActionPanel === "record" ? "" : "record"
                )
              }
            >

              <div className="member-action-icon">
                ❤️
              </div>

              <div>

                <strong>
                  Add Health Record
                </strong>

                <small>
                  Save a measurement, concern or medication
                </small>

              </div>

              <b>
                →
              </b>

            </button>

          </div>

        </section>

        {memberActionPanel === "report" && (
          <form
            className="inline-crud-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await createReport(reportForm);
                setMessage(res.message || "Report submitted.");
                setReportForm({
                  title: "",
                  location: "",
                  category: "concern",
                  description: "",
                });
                setMemberActionPanel("");
                await loadLiveData({ silent: true });
              } catch (err) {
                setMessage(err.message);
              }
            }}
          >
            <h3>Submit Community Health Report</h3>
            <div className="crud-grid">
              <input
                className="auth-input"
                placeholder="Concern Title *"
                value={reportForm.title}
                onChange={(e) =>
                  setReportForm({ ...reportForm, title: e.target.value })
                }
                required
              />
              <input
                className="auth-input"
                placeholder="Area / Location *"
                value={reportForm.location}
                onChange={(e) =>
                  setReportForm({ ...reportForm, location: e.target.value })
                }
                required
              />
              <input
                className="auth-input"
                placeholder="Description"
                value={reportForm.description}
                onChange={(e) =>
                  setReportForm({ ...reportForm, description: e.target.value })
                }
              />
            </div>
            <button type="submit" className="primary-button">
              Submit Report →
            </button>
          </form>
        )}

        {memberActionPanel === "record" && (
          <form
            className="inline-crud-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await createHealthRecord(recordForm);
                setMessage(res.message || "Health record saved.");
                setRecordForm({
                  type: "measurement",
                  title: "",
                  value: "",
                  notes: "",
                });
                setMemberActionPanel("");
                await loadLiveData({ silent: true });
              } catch (err) {
                setMessage(err.message);
              }
            }}
          >
            <h3>Add Personal Health Record</h3>
            <div className="crud-grid">
              <select
                className="auth-input"
                value={recordForm.type}
                onChange={(e) =>
                  setRecordForm({ ...recordForm, type: e.target.value })
                }
              >
                <option value="measurement">Measurement</option>
                <option value="concern">Health Concern</option>
                <option value="medication">Medication</option>
              </select>
              <input
                className="auth-input"
                placeholder="Title (e.g. Blood Pressure) *"
                value={recordForm.title}
                onChange={(e) =>
                  setRecordForm({ ...recordForm, title: e.target.value })
                }
                required
              />
              <input
                className="auth-input"
                placeholder="Value (e.g. 120/80 mmHg)"
                value={recordForm.value}
                onChange={(e) =>
                  setRecordForm({ ...recordForm, value: e.target.value })
                }
              />
            </div>
            <button type="submit" className="primary-button">
              Save Record →
            </button>
          </form>
        )}


        {memberView === "overview" ? (
          <section className="member-recent-summary-grid" id="member-recent-activity">
            <div className="summary-digest-card">
              <div className="summary-digest-head">
                <h3>Recent Health Activity</h3>
                <button
                  type="button"
                  className="community-btn-ghost"
                  onClick={() => setMemberView("timeline")}
                >
                  Open Timeline →
                </button>
              </div>
              {timelineEvents.length === 0 ? (
                <p className="community-hint-text">
                  No recent healthcare events recorded yet.
                </p>
              ) : (
                <ul className="summary-digest-list">
                  {timelineEvents.slice(0, 3).map((ev) => (
                    <li key={ev.id}>
                      <strong>{ev.title}</strong>
                      <span>
                        {ev.eventLabel}
                        {ev.recordedAt
                          ? ` • ${new Date(ev.recordedAt).toLocaleDateString()}`
                          : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="summary-digest-card">
              <div className="summary-digest-head">
                <h3>Upcoming &amp; Overdue Reminders</h3>
                <button
                  type="button"
                  className="community-btn-ghost"
                  onClick={() => setMemberView("reminders")}
                >
                  Open Reminders →
                </button>
              </div>
              {remindersList.filter((r) => r.status === "scheduled").length === 0 ? (
                <p className="community-hint-text">
                  No active reminders scheduled.
                </p>
              ) : (
                <ul className="summary-digest-list">
                  {remindersList
                    .filter((r) => r.status === "scheduled")
                    .slice(0, 3)
                    .map((rem) => {
                      const overdue = new Date(rem.dueAt).getTime() < Date.now();
                      return (
                        <li key={rem.id}>
                          <strong>{rem.title}</strong>
                          <span className={overdue ? "dob-needs-correction" : ""}>
                            {overdue ? "Overdue • " : "Due • "}
                            {new Date(rem.dueAt).toLocaleString([], {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </li>
                      );
                    })}
                </ul>
              )}
            </div>
          </section>
        ) : (
          <section className="dedicated-feature-stage">
            {memberView === "appointments" && (
              <AppointmentsSection
                role="member"
                facilities={facilities}
                appointments={appointments}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {memberView === "camps" && (
              <CampRegistrationsSection
                role="member"
                camps={campsList}
                registrations={campRegistrations}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {memberView === "timeline" && (
              <HealthTimelineSection
                events={timelineEvents}
                loading={dataLoading}
                error={dataError}
                onViewSource={(ev) => {
                  if (ev.sourceCollection === "reports") setScreen("reports");
                  else if (ev.sourceCollection === "health_records") {
                    setMemberView("overview");
                    setMemberActionPanel("record");
                  }
                }}
              />
            )}
            {memberView === "reminders" && (
              <HealthRemindersSection
                reminders={remindersList}
                counts={reminderCounts}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {memberView === "feedback" && (
              <FeedbackComplaintsSection
                role="member"
                facilities={facilities}
                items={feedbackComplaints}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {memberView === "family" && (
              <FamilyProfilesSection
                profiles={familyProfiles}
                invitations={familyInvitations}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {memberView === "emergency" && (
              <EmergencyAssistanceSection
                role="member"
                isSignedIn={Boolean(userProfile)}
                contacts={emergencyContacts}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {memberView === "education" && (
              <HealthEducationSection
                articles={educationArticles}
                loading={dataLoading}
                error={dataError}
                isOnline={isOnline}
              />
            )}
            {memberView === "awareness" && (
              <CommunityAwarenessSection
                role="member"
                campaigns={awarenessCampaigns}
                myRegistrations={myCampaignRegistrations}
                loading={dataLoading}
                error={dataError}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
            {memberView === "vault" && (
              <MedicalDocumentVaultSection
                documents={vaultDocuments}
                usage={vaultUsage}
                loading={dataLoading}
                error={dataError}
                isOnline={isOnline}
                onRefresh={() => loadLiveData({ silent: true })}
                onNotify={(msg) => setMessage(msg)}
              />
            )}
          </section>
        )}

        {/* =========================
            EXPLORE
        ========================= */}

        <section className="member-explore">

          <div>

            <span className="member-label">
              SWASTHYA CONNECT
            </span>

            <h2>
              Explore your healthcare network
            </h2>

            <p>
              Access healthcare services available
              to your community.
            </p>

          </div>


          <div className="member-explore-grid">

            <button
              onClick={() =>
                setScreen("facilities")
              }
            >

              <span>🏥</span>

              <strong>
                Healthcare Facilities
              </strong>

              <small>
                Find hospitals and health centres
              </small>

            </button>


            <button
              onClick={() =>
                setMessage(
                  "Health Camps module selected."
                )
              }
            >

              <span><CampIcon size={18} /></span>

              <strong>
                Health Camps
              </strong>

              <small>
                Discover camps near you
              </small>

            </button>


            <button
              onClick={() =>
                setMessage(
                  "My Health module selected."
                )
              }
            >

              <span><HeartPulseIcon size={18} /></span>

              <strong>
                My Health
              </strong>

              <small>
                Manage your health information
              </small>

            </button>


            <button
              onClick={() =>
                setMessage(
                  "My Reports module selected."
                )
              }
            >

              <span><ReportIcon size={18} /></span>

              <strong>
                My Reports
              </strong>

              <small>
                Track your health reports
              </small>

            </button>

          </div>

        </section>


        <footer className="member-footer">
          Swasthya Connect • Community Member Portal
        </footer>

      </main>

    </div>
  );
}
  return null;
}

export default App;