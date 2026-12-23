import { useCallback, useEffect, useState } from "react";
import { fetchCommunityAnalytics } from "../services/dashboardApi";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import TactileButton from "./ui/TactileButton";
import LanguageSelector from "./ui/LanguageSelector";
import { BellIcon, BrandMarkIcon, CampIcon, FacilityIcon, PinIcon, ReportIcon } from "./ui/MonoIcons";
import "./CommunityHealthAnalyticsPage.css";

function TrendLineChart({ data = [], emptyLabel }) {
  if (!Array.isArray(data) || data.length === 0) {
    return <p className="cha-empty-inline">{emptyLabel}</p>;
  }

  const width = 640;
  const height = 220;
  const padX = 44;
  const padY = 28;
  const chartW = width - padX * 2;
  const chartH = height - padY * 2;
  const maxVal = Math.max(...data.map((d) => d.count), 1);

  const points = data.map((d, idx) => {
    const x = data.length === 1 ? padX + chartW / 2 : padX + (idx / (data.length - 1)) * chartW;
    const y = padY + chartH - (d.count / maxVal) * chartH;
    return { ...d, x, y };
  });

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x} ${padY + chartH} L ${points[0].x} ${padY + chartH} Z`
      : "";

  return (
    <div className="cha-svg-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} className="cha-line-svg" role="img" aria-label="Concern trends chart">
        {[0, 0.5, 1].map((ratio) => {
          const y = padY + chartH - ratio * chartH;
          return (
            <g key={ratio}>
              <line x1={padX} y1={y} x2={width - padX} y2={y} className="cha-grid-line" />
              <text x={padX - 10} y={y + 4} textAnchor="end" className="cha-axis-label">
                {Math.round(maxVal * ratio)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} className="cha-trend-area" />}
        {points.length > 1 && <path d={linePath} className="cha-trend-line" />}

        {points.map((p) => (
          <g key={p.date}>
            <circle cx={p.x} cy={p.y} r={4.5} className="cha-trend-dot" />
            <text x={p.x} y={height - 6} textAnchor="middle" className="cha-axis-label">
              {p.date.slice(5)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function HorizontalBarChart({ items = [], emptyLabel }) {
  if (!Array.isArray(items) || items.length === 0) {
    return <p className="cha-empty-inline">{emptyLabel}</p>;
  }
  const maxVal = Math.max(...items.map((item) => item.value), 1);

  return (
    <div className="cha-bar-list">
      {items.map((item) => {
        const pct = Math.max(4, Math.round((item.value / maxVal) * 100));
        return (
          <div key={item.label} className="cha-bar-row">
            <div className="cha-bar-meta">
              <span className="cha-bar-label">{item.label}</span>
              <strong className="cha-bar-val">{item.value}</strong>
            </div>
            <div className="cha-bar-track">
              <div
                className={`cha-bar-fill ${item.tone || ""}`.trim()}
                style={{ width: `${item.value === 0 ? 0 : pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function CommunityHealthAnalyticsPage({
  userProfile,
  unreadCount = 0,
  authNavActions,
  onBackToDashboard,
}) {
  const { t } = useLanguage();
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAnalytics = useCallback(async (signal) => {
    try {
      setLoading(true);
      setError("");
      const res = await fetchCommunityAnalytics(signal);
      if (res?.success && res.analytics) {
        setAnalytics(res.analytics);
      } else {
        throw new Error(res?.message || "Unable to load community health analytics.");
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      setError(err?.message || "Unable to load community health analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadAnalytics(controller.signal);
    return () => controller.abort();
  }, [loadAnalytics]);

  const totals = analytics?.totals || {};
  const statusItems = [
    {
      label: t("analytics.pendingConcerns"),
      value: analytics?.statusBreakdown?.pending ?? 0,
      tone: "tone-muted",
    },
    {
      label: t("analytics.underReviewConcerns"),
      value: analytics?.statusBreakdown?.underReview ?? 0,
      tone: "tone-mid",
    },
    {
      label: t("analytics.resolvedConcerns"),
      value: analytics?.statusBreakdown?.resolved ?? 0,
      tone: "tone-bright",
    },
  ];

  const categoryItems = (analytics?.categoryBreakdown || []).map((c) => ({
    label: c.category.replace(/_/g, " "),
    value: c.count,
  }));

  const facilityItems = (analytics?.facilityTypes || []).map((f) => ({
    label: f.type,
    value: f.count,
  }));

  return (
    <div className="cha-page">
      <nav className="navbar" aria-label={t("analytics.title")}>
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
          <LanguageSelector compact />
          <button
            type="button"
            className="notification-btn"
            aria-label={t("nav.notifications")}
            title={
              userProfile
                ? t("notifications.unreadCount", { count: unreadCount })
                : t("auth.signInSubtitle")
            }
          >
            <BellIcon />
          </button>
          {authNavActions}
        </div>
      </nav>

      <main className="cha-container">
        <header className="cha-header">
          <div className="cha-header-left">
            <button type="button" className="back-dashboard" onClick={onBackToDashboard}>
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 12H5M12 19l-7-7 7-7" />
              </svg>
              <span>{t("common.backToDashboard")}</span>
            </button>

            <span className="section-label">{t("analytics.eyebrow")}</span>
            <h1>{t("analytics.title")}</h1>
            <p>{t("analytics.subtitle")}</p>
            {analytics?.lastUpdated && (
              <span className="cha-updated-meta">
                {t("analytics.lastUpdated", {
                  time: new Date(analytics.lastUpdated).toLocaleString(),
                })}
              </span>
            )}
          </div>

          <TactileButton
            variant="secondary"
            size="sm"
            loading={loading}
            onClick={() => loadAnalytics()}
          >
            {t("common.refreshData")}
          </TactileButton>
        </header>

        {loading ? (
          <div className="cha-state-card">{t("analytics.loadingMessage")}</div>
        ) : error ? (
          <div className="cha-state-card cha-error-card" role="alert">
            <h3>{t("analytics.errorTitle")}</h3>
            <p>{error}</p>
            <TactileButton variant="primary" size="sm" onClick={() => loadAnalytics()}>
              {t("common.retry")}
            </TactileButton>
          </div>
        ) : (
          <>
            <section className="cha-kpi-grid" aria-label={t("analytics.title")}>
              <div className="cha-kpi-card">
                <span className="cha-kpi-label">
                  <ReportIcon size={14} /> {t("analytics.totalConcerns")}
                </span>
                <strong className="cha-kpi-value">{totals.totalConcerns ?? 0}</strong>
              </div>
              <div className="cha-kpi-card">
                <span className="cha-kpi-label">{t("analytics.pendingConcerns")}</span>
                <strong className="cha-kpi-value">{totals.pendingConcerns ?? 0}</strong>
              </div>
              <div className="cha-kpi-card">
                <span className="cha-kpi-label">{t("analytics.underReviewConcerns")}</span>
                <strong className="cha-kpi-value">{totals.underReviewConcerns ?? 0}</strong>
              </div>
              <div className="cha-kpi-card">
                <span className="cha-kpi-label">{t("analytics.resolvedConcerns")}</span>
                <strong className="cha-kpi-value">{totals.resolvedConcerns ?? 0}</strong>
              </div>
              <div className="cha-kpi-card">
                <span className="cha-kpi-label">
                  <FacilityIcon size={14} /> {t("analytics.availableFacilities")}
                </span>
                <strong className="cha-kpi-value">{totals.availableFacilities ?? 0}</strong>
              </div>
              <div className="cha-kpi-card">
                <span className="cha-kpi-label">
                  <CampIcon size={14} /> {t("analytics.upcomingCamps")}
                </span>
                <strong className="cha-kpi-value">{totals.upcomingCamps ?? 0}</strong>
              </div>
              <div className="cha-kpi-card">
                <span className="cha-kpi-label">{t("analytics.healthMeasurements")}</span>
                <strong className="cha-kpi-value">{totals.healthMeasurements ?? 0}</strong>
              </div>
              <div className="cha-kpi-card">
                <span className="cha-kpi-label">
                  <PinIcon size={14} /> {t("analytics.areasCovered")}
                </span>
                <strong className="cha-kpi-value">{totals.areasCovered ?? 0}</strong>
              </div>
            </section>

            <section className="cha-charts-grid">
              <div className="cha-panel cha-panel-wide">
                <h2>{t("analytics.trendChartTitle")}</h2>
                <TrendLineChart
                  data={analytics?.concernTrends || []}
                  emptyLabel={t("analytics.noTrendData")}
                />
              </div>

              <div className="cha-panel">
                <h2>{t("analytics.statusChartTitle")}</h2>
                <HorizontalBarChart
                  items={statusItems}
                  emptyLabel={t("common.noData")}
                />
              </div>

              <div className="cha-panel">
                <h2>{t("analytics.categoryChartTitle")}</h2>
                <HorizontalBarChart
                  items={categoryItems}
                  emptyLabel={t("analytics.noCategoryData")}
                />
              </div>

              <div className="cha-panel">
                <h2>{t("analytics.facilityChartTitle")}</h2>
                <HorizontalBarChart
                  items={facilityItems}
                  emptyLabel={t("analytics.noFacilityData")}
                />
              </div>
            </section>

            <section className="cha-panel">
              <h2>{t("analytics.upcomingCampsTitle")}</h2>
              {(analytics?.upcomingCamps || []).length === 0 ? (
                <p className="cha-empty-inline">{t("analytics.noCampsData")}</p>
              ) : (
                <div className="cha-camps-grid">
                  {analytics.upcomingCamps.map((camp) => (
                    <div key={camp.id} className="cha-camp-card">
                      <strong>{camp.title}</strong>
                      <p>{camp.location}</p>
                      <span>
                        {camp.date} {camp.time ? `• ${camp.time}` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
