import { useEffect, useState } from "react";
import "./App.css";
function CursorWaves() {
  useEffect(() => {
    let lastX = 0;
    let lastY = 0;
    let lastTime = 0;

    const handleMouseMove = (event) => {
      const now = Date.now();

      // Don't create too many waves
      if (now - lastTime < 70) {
        return;
      }

      lastTime = now;

      const x = event.clientX;
      const y = event.clientY;

      const distance = Math.sqrt(
        Math.pow(x - lastX, 2) +
        Math.pow(y - lastY, 2)
      );

      // Only create a wave when the pointer actually moves
      if (distance < 12) {
        return;
      }

      lastX = x;
      lastY = y;

      const wave = document.createElement("div");

      wave.className = "cursor-wave";

      wave.style.left = `${x}px`;
      wave.style.top = `${y}px`;

      document.body.appendChild(wave);

      setTimeout(() => {
        wave.remove();
      }, 1400);
    };

    const handleClick = (event) => {
      const ripple = document.createElement("div");

      ripple.className = "cursor-ripple";

      ripple.style.left = `${event.clientX}px`;
      ripple.style.top = `${event.clientY}px`;

      document.body.appendChild(ripple);

      setTimeout(() => {
        ripple.remove();
      }, 1000);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("click", handleClick);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("click", handleClick);
    };
  }, []);

  return null;
}
function App() {
  const [screen, setScreen] = useState("home");
  const [role, setRole] = useState("");
const [email, setEmail] = useState("");
const [password, setPassword] = useState("");
const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeSection, setActiveSection] = useState("overview");
  const [facilitySearch, setFacilitySearch] = useState("");
const [facilityFilter, setFacilityFilter] = useState("All");
const [selectedFacility, setSelectedFacility] = useState(null);
const facilities = [
  {
    id: 1,
    name: "Primary Health Centre",
    location: "Sathyamangalam",
    type: "PHC",
    status: "Available",
    services: "General Healthcare, First Aid, Maternal Care",
    phone: "+91 98765 43210",
    hours: "8:00 AM - 8:00 PM",
  },

  {
    id: 2,
    name: "Government Hospital",
    location: "Bhavanisagar",
    type: "Hospital",
    status: "Available",
    services: "Emergency Care, General Medicine, Diagnostics",
    phone: "+91 98765 43211",
    hours: "Open 24 Hours",
  },

  {
    id: 3,
    name: "Community Health Centre",
    location: "Sathyamangalam Rural Area",
    type: "CHC",
    status: "Limited",
    services: "General Consultation, Vaccination",
    phone: "+91 98765 43212",
    hours: "9:00 AM - 5:00 PM",
  },

  {
    id: 4,
    name: "Urban Health Centre",
    location: "Nearby Community",
    type: "Clinic",
    status: "Available",
    services: "Primary Care, Health Screening",
    phone: "+91 98765 43213",
    hours: "9:00 AM - 6:00 PM",
  },

  {
    id: 5,
    name: "Rural Health Sub Centre",
    location: "Village Community",
    type: "Clinic",
    status: "Available",
    services: "Basic Healthcare, Immunization",
    phone: "+91 98765 43214",
    hours: "8:00 AM - 4:00 PM",
  },

  {
    id: 6,
    name: "District Medical Centre",
    location: "Erode District",
    type: "Hospital",
    status: "Available",
    services: "Specialist Consultation, Diagnostics, Emergency",
    phone: "+91 98765 43215",
    hours: "Open 24 Hours",
  },
];
const filteredFacilities = facilities.filter((facility) => {

  const matchesSearch =
    facility.name
      .toLowerCase()
      .includes(facilitySearch.toLowerCase()) ||

    facility.location
      .toLowerCase()
      .includes(facilitySearch.toLowerCase());

  const matchesFilter =
    facilityFilter === "All" ||
    facility.type === facilityFilter;

  return matchesSearch && matchesFilter;
});
// ==========================================
// LOGIN
// ==========================================

const loginUser = async () => {
  setMessage("");

  if (!email.trim()) {
    setMessage("Please enter your email address.");
    return;
  }

  if (!password) {
    setMessage("Please enter your password.");
    return;
  }

  if (
    role === "worker" &&
    !email.toLowerCase().endsWith("@bitsync.in")
  ) {
    setMessage(
      "Health Workers must use their @bitsync.in email."
    );
    return;
  }

  try {
    setLoading(true);

    const response = await fetch(
      "http://localhost:5000/login",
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

    const data = await response.json();

    if (data.success) {

      setMessage("Login successful!");

      setTimeout(() => {

        if (role === "worker") {
          setScreen("worker-dashboard");
        } else {
          setScreen("member-dashboard");
        }

      }, 400);

    } else {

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
 
  const signOut = () => {
    setScreen("home");
    setRole("");
    setEmail("");
   
    setMessage("");
    setActiveSection("overview");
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
      <div className="dashboard">
  <CursorWaves />

  {/* everything else */}
        <div className="medical-background">

  <div className="medical-orb orb-one"></div>
  <div className="medical-orb orb-two"></div>
  <div className="medical-orb orb-three"></div>

  <div className="medical-grid"></div>

  <div className="ecg-line">
    <svg
      viewBox="0 0 1200 180"
      preserveAspectRatio="none"
    >
      <path
        d="M0 90
           L120 90
           L150 90
           L170 55
           L190 125
           L215 90
           L330 90
           L350 90
           L370 40
           L395 140
           L420 90
           L540 90
           L560 90
           L580 60
           L600 120
           L625 90
           L760 90
           L780 90
           L800 45
           L825 135
           L850 90
           L980 90
           L1000 90
           L1020 55
           L1040 125
           L1065 90
           L1200 90"
      />
    </svg>
  </div>

  <div className="network-node node-one"></div>
  <div className="network-node node-two"></div>
  <div className="network-node node-three"></div>
  <div className="network-node node-four"></div>

</div>
        {/* =====================================
            NAVBAR
        ===================================== */}

        <nav className="navbar">

          <div className="brand">
            <div className="brand-icon">
              🩺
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
              🏠 Overview
            </button>


         <button
  className="nav-link"
  onClick={() => {
    setScreen("facilities");
    setMessage("");
  }}
>
  🏥 Facilities
</button>


            <button
              className={
                activeSection === "camps"
                  ? "nav-link active"
                  : "nav-link"
              }
              onClick={() => navigateTo("camps")}
            >
              🩺 Camps
            </button>


            <button
              className={
                activeSection === "reports"
                  ? "nav-link active"
                  : "nav-link"
              }
              onClick={() => navigateTo("reports")}
            >
              📋 Reports
            </button>

          </div>


          <div className="nav-right">

            <button
              className="notification-btn"
              onClick={() => {
                setMessage("You have no new notifications.");
              }}
              title="Notifications"
            >
              🔔
            </button>


            <button
              className="signin-button"
              onClick={openSignIn}
            >
              Sign In →
            </button>

          </div>

        </nav>


        {/* =====================================
            HERO / HEADER
        ===================================== */}

        <header
          className="header"
          id="overview"
        >

          <div>

            <span className="section-label">
              COMMUNITY HEALTHCARE PLATFORM
            </span>

            <h1>
              Swasthya Connect
            </h1>

            <p>
              Connecting communities with healthcare
              facilities, health camps and trusted
              health information.
            </p>

          </div>


          <div className="header-actions">

            <div className="status">
              <span className="status-dot"></span>
              System Active
            </div>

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
              🏥 Healthcare Facilities
            </h3>

            <div className="number">
              24
            </div>

            <p>
              Registered facilities
            </p>
          </div>


          <div className="card">
            <h3>
              🩺 Health Camps
            </h3>

            <div className="number">
              12
            </div>

            <p>
              Active / upcoming camps
            </p>
          </div>


          <div className="card">
            <h3>
              👥 Community Reports
            </h3>

            <div className="number">
              186
            </div>

            <p>
              Reports received
            </p>
          </div>


          <div className="card">
            <h3>
              📍 Areas Covered
            </h3>

            <div className="number">
              18
            </div>

            <p>
              Communities connected
            </p>
          </div>

        </section>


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
                  setMessage(
                    "24 healthcare facilities are currently registered."
                  );
                }}
              >
                View All
              </button>

            </div>


            <div className="facility">

              <div>

                <strong>
                  Primary Health Centre
                </strong>

                <p>
                  Sathyamangalam
                </p>

              </div>

              <span className="available">
                Available
              </span>

            </div>


            <div className="facility">

              <div>

                <strong>
                  Government Hospital
                </strong>

                <p>
                  Bhavanisagar
                </p>

              </div>

              <span className="available">
                Available
              </span>

            </div>


            <div className="facility">

              <div>

                <strong>
                  Community Health Centre
                </strong>

                <p>
                  Nearby Rural Area
                </p>

              </div>

              <span className="limited">
                Limited
              </span>

            </div>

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
                    "12 health camps are currently active or upcoming."
                  );
                }}
              >
                View All
              </button>

            </div>


            <div className="camp">

              <div className="date">
                <strong>18</strong>
                <span>AUG</span>
              </div>

              <div>

                <strong>
                  General Health Check-up
                </strong>

                <p>
                  Community Hall • 9:00 AM
                </p>

              </div>

            </div>


            <div className="camp">

              <div className="date">
                <strong>22</strong>
                <span>AUG</span>
              </div>

              <div>

                <strong>
                  Blood Pressure Screening
                </strong>

                <p>
                  Village Health Centre • 10:00 AM
                </p>

              </div>

            </div>


            <div className="camp">

              <div className="date">
                <strong>27</strong>
                <span>AUG</span>
              </div>

              <div>

                <strong>
                  Awareness & Screening Camp
                </strong>

                <p>
                  Government School • 9:30 AM
                </p>

              </div>

            </div>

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
                setMessage(
                  "Community health report generation is ready."
                );
              }}
            >
              Generate Report
            </button>

          </div>


          <div className="health-stats">

            <div>
              <span>
                Health Concerns
              </span>

              <strong>
                68
              </strong>
            </div>


            <div>
              <span>
                User Measurements
              </span>

              <strong>
                94
              </strong>
            </div>


            <div>
              <span>
                Resolved Reports
              </span>

              <strong>
                52
              </strong>
            </div>


            <div>
              <span>
                Pending Reports
              </span>

              <strong>
                16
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

            <span>
              🏥 Find Healthcare
            </span>

            <span>
              🩺 Discover Health Camps
            </span>

            <span>
              📋 Submit Health Reports
            </span>

            <span>
              📊 Track Community Health
            </span>

            <span>
              👥 Connect Communities
            </span>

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
// HEALTHCARE FACILITIES
// ==========================================

if (screen === "facilities") {
  return (
    <div className="facilities-page">

      {/* NAVBAR */}

      <nav className="navbar">

        <div className="brand">
          <div className="brand-icon">
            🩺
          </div>

          <div>
            <strong>Swasthya</strong>
            <span>Connect</span>
          </div>
        </div>


        <div className="nav-right">

          <button
            className="notification-btn"
            onClick={() => {
              setMessage("You have no new notifications.");
            }}
          >
            🔔
          </button>

          <button
            className="signin-button"
            onClick={openSignIn}
          >
            Sign In →
          </button>

        </div>

      </nav>


      {/* PAGE HEADER */}

      <header className="facilities-header">

        <button
          className="back-dashboard"
          onClick={() => {
            setScreen("home");
            setActiveSection("facilities");
          }}
        >
          ← Back to Dashboard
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


      {/* SEARCH + FILTER */}

      <section className="facility-controls">

        <div className="facility-search">

          <span>
            🔎
          </span>

          <input
            type="text"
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

            <div>
              🔍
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
                    🏥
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
                  📍 {facility.location}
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
      <div className="auth-page">

        <div className="auth-card">

          <button
            className="back-button"
            onClick={() => setScreen("home")}
          >
            ← Back
          </button>


          <div className="auth-icon">
            🩺
          </div>


          <h1>
            Welcome to Swasthya Connect
          </h1>


          <p className="auth-subtitle">
            Choose your role to continue
          </p>


          <button
            className={
              role === "worker"
                ? "role-card selected"
                : "role-card"
            }
            onClick={() => {
              setRole("worker");
              setMessage("");
            }}
          >

            <div className="role-icon">
              👨‍⚕️
            </div>

            <div>

              <h3>
                Health Worker
              </h3>

              <p>
                For authorized BITSync health workers
              </p>

            </div>

          </button>


          <button
            className={
              role === "member"
                ? "role-card selected"
                : "role-card"
            }
            onClick={() => {
              setRole("member");
              setMessage("");
            }}
          >

            <div className="role-icon">
              👥
            </div>

            <div>

              <h3>
                Community Member
              </h3>

              <p>
                For community members
              </p>

            </div>

          </button>


          {role && (
            <button
              className="primary-button"
              onClick={() => {
                setMessage("");
                setEmail("");
               
                setScreen("email");
              }}
            >
              Continue →
            </button>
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
    <div className="auth-page">

      <div className="auth-card">

        <button
          className="back-button"
          onClick={() => setScreen("role")}
        >
          ← Back
        </button>


        <div className="auth-icon">
          {role === "worker" ? "👨‍⚕️" : "👥"}
        </div>


        <h1>
          {role === "worker"
            ? "Health Worker Sign In"
            : "Community Member Sign In"}
        </h1>


        <p className="auth-subtitle">
          Sign in to your Swasthya Connect account.
        </p>


        {/* EMAIL */}

        <label>
          Email Address
        </label>

        <input
          className="auth-input"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setMessage("");
          }}
          placeholder={
            role === "worker"
              ? "name@bitsync.in"
              : "name@gmail.com"
          }
        />


        {role === "worker" && (
          <p className="email-hint">
            Health Workers must use their
            <strong> @bitsync.in </strong>
            email address.
          </p>
        )}


        {role === "member" && (
          <p className="email-hint">
            Community Members can use their
            personal email address.
          </p>
        )}


        {/* PASSWORD */}

        <label>
          Password
        </label>

        <input
          className="auth-input"
          type="password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setMessage("");
          }}
          placeholder="Enter your password"
        />


        {/* MESSAGE */}

        {message && (
          <div className="message">
            {message}
          </div>
        )}


        {/* LOGIN BUTTON */}

        <button
          className="primary-button"
          onClick={loginUser}
          disabled={loading}
        >
          {loading
            ? "Signing In..."
            : "Sign In →"}
        </button>

      </div>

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
    <div className="worker-dashboard">

      {/* TOP NAVBAR */}
      <nav className="worker-navbar">

        <div className="worker-brand">
          <div className="worker-brand-icon">
            🩺
          </div>

          <div>
            <strong>Swasthya</strong>
            <span>Connect</span>
          </div>
        </div>


        <div className="worker-nav-links">

          <button className="worker-nav-active">
            🏠 Overview
          </button>

          <button>
            🏥 Facilities
          </button>

          <button>
            🩺 Health Camps
          </button>

          <button>
            📋 Reports
          </button>

          <button>
            📍 Communities
          </button>

        </div>


        <button
          className="worker-logout"
          onClick={signOut}
        >
          Logout →
        </button>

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
              Welcome back, <span>Health Worker</span>
            </h1>

            <p>
              Manage healthcare services, health camps
              and community reports from one place.
            </p>
          </div>


          <div className="worker-status">
            <span></span>
            System Active
          </div>

        </section>


        {/* STATISTICS */}

        <section className="worker-stats">

          <div className="worker-stat-card">

            <div className="worker-stat-icon">
              🏥
            </div>

            <div>
              <span>Healthcare Facilities</span>
              <strong>24</strong>
              <small>Registered facilities</small>
            </div>

          </div>


          <div className="worker-stat-card">

            <div className="worker-stat-icon">
              🩺
            </div>

            <div>
              <span>Health Camps</span>
              <strong>12</strong>
              <small>Active / upcoming</small>
            </div>

          </div>


          <div className="worker-stat-card">

            <div className="worker-stat-icon">
              📋
            </div>

            <div>
              <span>Community Reports</span>
              <strong>186</strong>
              <small>Reports received</small>
            </div>

          </div>


          <div className="worker-stat-card">

            <div className="worker-stat-icon">
              📍
            </div>

            <div>
              <span>Areas Covered</span>
              <strong>18</strong>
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

              <button className="worker-view-btn">
                View All
              </button>

            </div>


            <div className="worker-report">

              <div className="report-icon">
                💧
              </div>

              <div className="report-info">
                <strong>
                  Water quality concern
                </strong>

                <span>
                  Sathyamangalam · 2 hours ago
                </span>
              </div>

              <span className="report-new">
                New
              </span>

            </div>


            <div className="worker-report">

              <div className="report-icon">
                🏥
              </div>

              <div className="report-info">
                <strong>
                  Medical camp request
                </strong>

                <span>
                  Bhavani · 5 hours ago
                </span>
              </div>

              <span className="report-new">
                New
              </span>

            </div>


            <div className="worker-report">

              <div className="report-icon">
                💊
              </div>

              <div className="report-info">
                <strong>
                  Medicine availability
                </strong>

                <span>
                  Gobichettipalayam · Yesterday
                </span>
              </div>

              <span className="report-reviewed">
                Reviewed
              </span>

            </div>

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

              <button className="worker-view-btn">
                View All
              </button>

            </div>


            <div className="worker-camp">

              <div className="camp-date">
                <strong>18</strong>
                <span>AUG</span>
              </div>

              <div className="camp-info">
                <strong>
                  General Health Check-up
                </strong>

                <span>
                  📍 Community Hall · 9:00 AM
                </span>
              </div>

            </div>


            <div className="worker-camp">

              <div className="camp-date">
                <strong>22</strong>
                <span>AUG</span>
              </div>

              <div className="camp-info">
                <strong>
                  Women's Health Camp
                </strong>

                <span>
                  📍 Primary Health Centre · 10:30 AM
                </span>
              </div>

            </div>


            <div className="worker-camp">

              <div className="camp-date">
                <strong>27</strong>
                <span>AUG</span>
              </div>

              <div className="camp-info">
                <strong>
                  Diabetes Screening
                </strong>

                <span>
                  📍 Community Centre · 8:30 AM
                </span>
              </div>

            </div>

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

            <button>
              <span>🏥</span>
              Add Facility
            </button>

            <button>
              <span>🩺</span>
              Create Health Camp
            </button>

            <button>
              <span>📋</span>
              Review Reports
            </button>

            <button>
              <span>📍</span>
              Manage Communities
            </button>

          </div>

        </section>

      </main>

    </div>
  );
}

  // ==========================================
  // COMMUNITY MEMBER DASHBOARD
  // ==========================================

 if (screen === "member-dashboard") {
  return (
    <div className="member-dashboard">

      {/* =========================
          NAVBAR
      ========================= */}

      <nav className="member-navbar">

        <div className="member-brand">

          <div className="member-brand-icon">
            🩺
          </div>

          <div>
            <strong>Swasthya</strong>
            <span>Connect</span>
          </div>

        </div>


        <div className="member-nav-links">

          <button className="member-nav-active">
            🏠 Home
          </button>

          <button
            onClick={() =>
              setScreen("facilities")
            }
          >
            🏥 Healthcare
          </button>

          <button
            onClick={() =>
              setMessage("Health Camps will be available soon.")
            }
          >
            🩺 Health Camps
          </button>

          <button
            onClick={() =>
              setMessage("Your health records will appear here.")
            }
          >
            ❤️ My Health
          </button>

          <button
            onClick={() =>
              setMessage("Your submitted reports will appear here.")
            }
          >
            📋 My Reports
          </button>

        </div>


        <div className="member-nav-actions">

          <button
            className="member-notification"
            onClick={() =>
              setMessage("You have no new notifications.")
            }
          >
            🔔
          </button>

          <button
            className="member-logout"
            onClick={signOut}
          >
            Logout →
          </button>

        </div>

      </nav>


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
              Your health, <span>connected.</span>
            </h1>

            <p>
              Find healthcare services, discover health
              camps and keep track of your health information.
            </p>

          </div>


          <div className="member-status">
            <span></span>
            Account Active
          </div>

        </section>


        {/* MESSAGE */}

        {message && (
          <div className="member-message">
            {message}
          </div>
        )}


        {/* =========================
            STATISTICS
        ========================= */}

        <section className="member-stats">

          <div className="member-stat-card">

            <div className="member-stat-icon">
              🏥
            </div>

            <div>

              <span>Nearby Facilities</span>

              <strong>24</strong>

              <small>
                Healthcare services
              </small>

            </div>

          </div>


          <div className="member-stat-card">

            <div className="member-stat-icon">
              🩺
            </div>

            <div>

              <span>Health Camps</span>

              <strong>12</strong>

              <small>
                Available camps
              </small>

            </div>

          </div>


          <div className="member-stat-card">

            <div className="member-stat-icon">
              📋
            </div>

            <div>

              <span>My Reports</span>

              <strong>02</strong>

              <small>
                Submitted reports
              </small>

            </div>

          </div>


          <div className="member-stat-card">

            <div className="member-stat-icon">
              ❤️
            </div>

            <div>

              <span>Health Records</span>

              <strong>03</strong>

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
                  setMessage(
                    "Health records module selected."
                  )
                }
              >
                View →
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
                  01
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
                  03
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
                  02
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
                  02
                </strong>

              </div>

            </div>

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
                setMessage(
                  "Health Camps module selected."
                )
              }
            >

              <div className="member-action-icon">
                🩺
              </div>

              <div>

                <strong>
                  Health Camps
                </strong>

                <small>
                  Discover upcoming health camps
                </small>

              </div>

              <b>
                →
              </b>

            </button>


            <button
              className="member-action"
              onClick={() =>
                setMessage(
                  "Report submission module selected."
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
                  Report a health concern
                </small>

              </div>

              <b>
                →
              </b>

            </button>


            <button
              className="member-action"
              onClick={() =>
                setMessage(
                  "My Reports module selected."
                )
              }
            >

              <div className="member-action-icon">
                📊
              </div>

              <div>

                <strong>
                  My Reports
                </strong>

                <small>
                  Track your submitted reports
                </small>

              </div>

              <b>
                →
              </b>

            </button>

          </div>

        </section>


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

              <span>🩺</span>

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

              <span>❤️</span>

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

              <span>📋</span>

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