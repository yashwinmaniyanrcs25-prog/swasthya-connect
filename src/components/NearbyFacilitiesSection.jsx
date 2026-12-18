import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import QRCode from "qrcode";
import {
  cancelLocationBridgeSession,
  createLocationBridgeSession,
  fetchNearbyFacilitiesByCoords,
  fetchNearbyFacilitiesByLocation,
  fetchNearbyFacilitiesStatus,
  pollLocationBridgeStatus,
} from "../services/dashboardApi";
import {
  acquireBestPosition,
  evaluateGpsAccuracy,
  formatGpsAccuracy,
  getDeviceGeolocationSourceLabel,
} from "../utils/gpsAccuracy";
import "./NearbyFacilitiesSection.css";

const RADIUS_OPTIONS = [
  { label: "2 km", value: 2000 },
  { label: "5 km", value: 5000 },
  { label: "10 km", value: 10000 },
  { label: "25 km", value: 25000 },
];

const CATEGORY_OPTIONS = [
  { id: "hospitals", label: "Hospitals" },
  { id: "clinics", label: "Clinics" },
  { id: "pharmacies", label: "Pharmacies" },
  { id: "diagnostics", label: "Diagnostics" },
];

function formatApproxDistance(km) {
  if (typeof km !== "number") return null;
  if (km < 1) {
    return `~${Math.round(km * 1000)} m (approx. straight-line)`;
  }
  return `~${km.toFixed(1)} km (approx. straight-line)`;
}

export default function NearbyFacilitiesSection({ isSignedIn = false, onOpenSignIn }) {
  const [manualLocation, setManualLocation] = useState("");
  const [radius, setRadius] = useState(5000);
  const [category, setCategory] = useState("hospitals");
  const [activeCoords, setActiveCoords] = useState(null);
  const [gpsMeta, setGpsMeta] = useState(null);
  const [pendingCoarseGps, setPendingCoarseGps] = useState(null);
  const [mapCenter, setMapCenter] = useState(null);
  const [activeManualQuery, setActiveManualQuery] = useState("");
  const [resolvedLabel, setResolvedLabel] = useState("");
  const [searchSource, setSearchSource] = useState("");

  const [results, setResults] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locatingHint, setLocatingHint] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [snapshotDate, setSnapshotDate] = useState("");
  const [tileError, setTileError] = useState(false);
  const [searchDiagnostics, setSearchDiagnostics] = useState(null);

  // Phone-to-Laptop GPS bridge state
  const [bridgeSession, setBridgeSession] = useState(null); // { token, qrDataUrl, shareUrl, status, expiresAt }
  const [bridgeSecondsLeft, setBridgeSecondsLeft] = useState(0);
  const [bridgeError, setBridgeError] = useState("");
  const bridgePollTimerRef = useRef(null);
  const bridgeCountdownRef = useRef(null);

  const abortRef = useRef(null);
  const cancelWatchRef = useRef(null);
  const requestSeqRef = useRef(0);
  const isSearchingRef = useRef(false);
  const manualInputRef = useRef(null);
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersLayerRef = useRef(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchNearbyFacilitiesStatus(controller.signal)
      .then((data) => {
        if (active && data?.snapshotDate) {
          setSnapshotDate(data.snapshotDate);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
      abortRef.current?.abort();
      cancelWatchRef.current?.();
      cancelWatchRef.current = null;
      clearInterval(bridgePollTimerRef.current);
      clearInterval(bridgeCountdownRef.current);
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // Initialize / update Leaflet map when mapCenter or results change
  useEffect(() => {
    if (!mapCenter || errorMsg || !mapContainerRef.current) {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markersLayerRef.current = null;
      }
      return;
    }

    // Recreate Leaflet instance if the DOM container changed after a conditional unmount
    if (
      mapInstanceRef.current &&
      mapInstanceRef.current.getContainer() !== mapContainerRef.current
    ) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
    }

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [mapCenter.lat, mapCenter.lng],
        zoom: 13,
      });

      const tileLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors (ODbL)',
      });
      tileLayer.on("tileerror", () => {
        setTileError(true);
      });
      tileLayer.addTo(map);

      markersLayerRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
    }

    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    layer.clearLayers();

    // Search center marker
    L.circleMarker([mapCenter.lat, mapCenter.lng], {
      radius: 8,
      color: "#f5f5f5",
      fillColor: "#d0d0d0",
      fillOpacity: 0.9,
      weight: 2,
    })
      .bindPopup("Search location")
      .addTo(layer);

    // Search radius circle
    L.circle([mapCenter.lat, mapCenter.lng], {
      radius,
      color: "#bdbdbd",
      fillColor: "#f5f5f5",
      fillOpacity: 0.06,
      weight: 1,
    }).addTo(layer);

    const bounds = [[mapCenter.lat, mapCenter.lng]];

    for (const item of results) {
      if (typeof item.lat !== "number" || typeof item.lng !== "number") continue;
      bounds.push([item.lat, item.lng]);
      const marker = L.circleMarker([item.lat, item.lng], {
        radius: 7,
        color: "#f5f5f5",
        fillColor: "#bdbdbd",
        fillOpacity: 0.9,
        weight: 2,
      });
      const distText = formatApproxDistance(item.distanceKm) || "";
      marker.bindPopup(
        `<strong>${item.name.replace(/</g, "&lt;")}</strong><br/>${item.primaryType}<br/>${distText}`
      );
      marker.addTo(layer);
    }

    if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
    } else {
      map.setView([mapCenter.lat, mapCenter.lng], 13);
    }
  }, [mapCenter, results, radius, errorMsg]);

  const runSearch = async ({
    coords,
    locationText,
    nextRadius = radius,
    nextCategory = category,
    forceSupersede = false,
  }) => {
    if (isSearchingRef.current && !forceSupersede) {
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    isSearchingRef.current = true;
    setLoading(true);
    setErrorMsg("");
    setHasSearched(true);

    try {
      let data;
      if (coords) {
        data = await fetchNearbyFacilitiesByCoords(
          {
            lat: coords.lat,
            lng: coords.lng,
            radius: nextRadius,
            type: nextCategory,
          },
          controller.signal
        );
        if (seq !== requestSeqRef.current) return;
        setSearchSource(
          coords.source === "phone_bridge" ? "phone_bridge" : "gps"
        );
        setResolvedLabel(
          coords.source === "phone_bridge"
            ? "Paired phone GPS"
            : "Your current location"
        );
        setMapCenter({ lat: coords.lat, lng: coords.lng });
      } else if (locationText) {
        data = await fetchNearbyFacilitiesByLocation(
          {
            location: locationText,
            radius: nextRadius,
            type: nextCategory,
          },
          controller.signal
        );
        if (seq !== requestSeqRef.current) return;
        setSearchSource("manual");
        setResolvedLabel(data.resolvedLocation || locationText);
        if (data.center) {
          setMapCenter(data.center);
        }
      } else {
        isSearchingRef.current = false;
        setLoading(false);
        return;
      }

      if (seq !== requestSeqRef.current) return;
      if (data.snapshotDate) {
        setSnapshotDate(data.snapshotDate);
      }
      const nextFacilities = Array.isArray(data.facilities) ? data.facilities : [];
      setResults(nextFacilities);
      const usedCenter = coords || data.center || null;
      setSearchDiagnostics({
        source:
          coords?.source === "phone_bridge"
            ? "Paired phone GPS"
            : coords
              ? "GPS"
              : "Manual",
        accuracy: coords ? gpsMeta?.formattedAccuracy || "Unknown" : "N/A",
        lat: usedCenter?.lat ?? null,
        lng: usedCenter?.lng ?? null,
        category: nextCategory,
        radius: nextRadius,
        backendCount: typeof data.count === "number" ? data.count : nextFacilities.length,
        totalInRadius:
          typeof data.totalMatchesInRadius === "number"
            ? data.totalMatchesInRadius
            : nextFacilities.length,
        renderedCards: nextFacilities.length,
      });
    } catch (err) {
      if (err?.name === "AbortError" || seq !== requestSeqRef.current) return;
      // Preserve previous successful facility results on temporary provider errors
      setErrorMsg(err?.message || "Unable to fetch nearby healthcare facilities.");
    } finally {
      if (seq === requestSeqRef.current) {
        isSearchingRef.current = false;
        setLoading(false);
      }
    }
  };

  const handleUseCurrentLocation = () => {
    setErrorMsg("");
    setPermissionDenied(false);

    if (!isSignedIn) {
      setErrorMsg("Please sign in to search nearby healthcare facilities.");
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErrorMsg(
        "Geolocation is not supported by your browser. Please enter a city, locality, or PIN code below."
      );
      return;
    }

    // Invalidate previous manual location search state and any active watcher
    cancelWatchRef.current?.();
    cancelWatchRef.current = null;
    abortRef.current?.abort();
    isSearchingRef.current = false;
    setLoading(false);
    setActiveCoords(null);
    setPendingCoarseGps(null);
    setActiveManualQuery("");
    setManualLocation("");
    setSearchSource("gps");
    setResolvedLabel("");
    setResults([]);
    setSearchDiagnostics(null);
    setHasSearched(false);

    setLocating(true);
    setLocatingHint("Acquiring best device location (up to 60s)...");

    cancelWatchRef.current = acquireBestPosition({
      geolocation: navigator.geolocation,
      onProgress: (position) => {
        const acc = position?.coords?.accuracy;
        if (typeof acc === "number") {
          setLocatingHint(`Refining location (${formatGpsAccuracy(acc)})...`);
        }
      },
      onComplete: (position) => {
        cancelWatchRef.current = null;
        setLocating(false);
        setLocatingHint("");
        const coords = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        const accuracyCheck = evaluateGpsAccuracy(position.coords.accuracy);
        const sourceLabel = getDeviceGeolocationSourceLabel();
        const meta = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: accuracyCheck.accuracyMeters,
          formattedAccuracy: accuracyCheck.formattedAccuracy,
          accuracyCategory: accuracyCheck.label,
          isCoarse: accuracyCheck.requiresConfirmation,
          warningMessage: accuracyCheck.warningMessage,
          source: sourceLabel,
          timestamp: new Date(position.timestamp || Date.now()).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
        };
        setGpsMeta(meta);

        if (accuracyCheck.requiresConfirmation) {
          setPendingCoarseGps({ coords, meta });
          return;
        }

        setActiveCoords(coords);
        runSearch({ coords, forceSupersede: true });
      },
      onError: (geoErr) => {
        cancelWatchRef.current = null;
        setLocating(false);
        setLocatingHint("");
        setActiveCoords(null);
        setPendingCoarseGps(null);
        setGpsMeta(null);
        if (geoErr?.code === 1 || geoErr?.code === geoErr?.PERMISSION_DENIED) {
          setPermissionDenied(true);
          setErrorMsg(
            "Location permission was denied. Enter your city, locality, or PIN code below to search nearby facilities."
          );
        } else if (geoErr?.code === 3 || geoErr?.code === geoErr?.TIMEOUT) {
          setErrorMsg(
            "Location request timed out. Please try again or enter your city or PIN code manually."
          );
        } else {
          setErrorMsg(
            "Your current location is unavailable. Please enter your city, locality, or PIN code manually."
          );
        }
      },
    });
  };

  const handleManualSearch = (e) => {
    e.preventDefault();
    cancelWatchRef.current?.();
    cancelWatchRef.current = null;
    setLocating(false);
    setLocatingHint("");
    if (!isSignedIn) {
      setErrorMsg("Please sign in to search nearby healthcare facilities.");
      return;
    }
    const trimmed = manualLocation.trim();
    if (trimmed.length < 2) {
      setErrorMsg("Please enter a city, locality, or PIN code.");
      return;
    }
    setPermissionDenied(false);
    setActiveCoords(null);
    setPendingCoarseGps(null);
    setGpsMeta(null);
    setSearchSource("manual");
    setActiveManualQuery(trimmed);
    runSearch({ locationText: trimmed, forceSupersede: true });
  };

  const handleConfirmApproximateGps = () => {
    if (!pendingCoarseGps) return;
    const { coords } = pendingCoarseGps;
    setPendingCoarseGps(null);
    setActiveCoords(coords);
    runSearch({ coords, forceSupersede: true });
  };

  const handlePreferManualLocation = () => {
    setPendingCoarseGps(null);
    setActiveCoords(null);
    setGpsMeta(null);
    setSearchSource("");
    manualInputRef.current?.focus();
  };

  const handleCategoryChange = (nextCat) => {
    setCategory(nextCat);
    if (activeCoords) {
      runSearch({ coords: activeCoords, nextCategory: nextCat });
    } else if (activeManualQuery) {
      runSearch({ locationText: activeManualQuery, nextCategory: nextCat });
    }
  };

  const handleRadiusChange = (nextRad) => {
    setRadius(nextRad);
    if (activeCoords) {
      runSearch({ coords: activeCoords, nextRadius: nextRad });
    } else if (activeManualQuery) {
      runSearch({ locationText: activeManualQuery, nextRadius: nextRad });
    }
  };

  const handleRetry = () => {
    if (activeCoords) {
      runSearch({ coords: activeCoords });
    } else if (activeManualQuery) {
      runSearch({ locationText: activeManualQuery });
    }
  };

  const stopBridgeTimers = () => {
    clearInterval(bridgePollTimerRef.current);
    clearInterval(bridgeCountdownRef.current);
    bridgePollTimerRef.current = null;
    bridgeCountdownRef.current = null;
  };

  const handleCancelPhoneBridge = async () => {
    stopBridgeTimers();
    const token = bridgeSession?.token;
    setBridgeSession(null);
    setBridgeSecondsLeft(0);
    setBridgeError("");
    if (token) {
      try {
        await cancelLocationBridgeSession(token);
      } catch {
        // ignore if already consumed/expired
      }
    }
  };

  const handleStartPhoneBridge = async () => {
    setErrorMsg("");
    setBridgeError("");
    setPermissionDenied(false);

    if (!isSignedIn) {
      setErrorMsg("Please sign in to pair your phone and search nearby healthcare facilities.");
      return;
    }

    stopBridgeTimers();
    setBridgeSession(null);

    try {
      const created = await createLocationBridgeSession();
      const origin = window.location.origin;
      const shareUrl = `${origin}/?shareLocationToken=${encodeURIComponent(created.token)}`;
      const qrDataUrl = await QRCode.toDataURL(shareUrl, {
        width: 220,
        margin: 2,
      });

      setBridgeSession({
        token: created.token,
        shareUrl,
        qrDataUrl,
        status: "waiting",
        expiresAt: created.expiresAt,
      });
      setBridgeSecondsLeft(created.ttlSeconds || 120);

      bridgeCountdownRef.current = setInterval(() => {
        setBridgeSecondsLeft((prev) => {
          if (prev <= 1) {
            stopBridgeTimers();
            setBridgeSession(null);
            setBridgeError(
              "Phone pairing expired (2 minutes). Click 'Get Accurate Location From Phone' to generate a new QR code."
            );
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      bridgePollTimerRef.current = setInterval(async () => {
        try {
          const st = await pollLocationBridgeStatus(created.token);
          if (st.status === "connected") {
            setBridgeSession((prev) =>
              prev ? { ...prev, status: "connected" } : prev
            );
          } else if (st.status === "received" && st.location) {
            stopBridgeTimers();
            setBridgeSession(null);
            setBridgeSecondsLeft(0);

            // Clear stale manual and desktop GPS state
            cancelWatchRef.current?.();
            cancelWatchRef.current = null;
            setLocating(false);
            setLocatingHint("");
            setPendingCoarseGps(null);
            setActiveManualQuery("");
            setManualLocation("");

            const accuracyCheck = evaluateGpsAccuracy(st.location.accuracy);
            const phoneMeta = {
              lat: st.location.lat,
              lng: st.location.lng,
              accuracy: accuracyCheck.accuracyMeters,
              formattedAccuracy: accuracyCheck.formattedAccuracy,
              accuracyCategory: accuracyCheck.label,
              isCoarse: false,
              source: "Paired phone GPS",
              timestamp: new Date(st.location.timestamp || Date.now()).toLocaleTimeString(
                [],
                { hour: "2-digit", minute: "2-digit", second: "2-digit" }
              ),
            };
            const phoneCoords = {
              lat: st.location.lat,
              lng: st.location.lng,
              source: "phone_bridge",
            };
            setGpsMeta(phoneMeta);
            setActiveCoords(phoneCoords);
            setSearchSource("phone_bridge");
            setResolvedLabel("Paired phone GPS");
            runSearch({ coords: phoneCoords, forceSupersede: true });
          }
        } catch (pollErr) {
          stopBridgeTimers();
          setBridgeSession(null);
          setBridgeSecondsLeft(0);
          setBridgeError(
            pollErr?.message || "Phone pairing session ended or expired."
          );
        }
      }, 2000);
    } catch (err) {
      setBridgeError(err?.message || "Unable to start phone location pairing.");
    }
  };

  const handleClear = () => {
    cancelWatchRef.current?.();
    cancelWatchRef.current = null;
    stopBridgeTimers();
    setBridgeSession(null);
    setBridgeSecondsLeft(0);
    setBridgeError("");
    abortRef.current?.abort();
    isSearchingRef.current = false;
    setLocating(false);
    setLocatingHint("");
    setLoading(false);
    setActiveCoords(null);
    setPendingCoarseGps(null);
    setGpsMeta(null);
    setMapCenter(null);
    setActiveManualQuery("");
    setManualLocation("");
    setResolvedLabel("");
    setSearchSource("");
    setResults([]);
    setSearchDiagnostics(null);
    setHasSearched(false);
    setErrorMsg("");
    setPermissionDenied(false);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
    }
  };

  return (
    <section className="nearby-section" aria-label="Nearby Healthcare Facilities">
      <div className="nearby-header">
        <div>
          <span className="section-label">OPENSTREETMAP LOCAL DIRECTORY</span>
          <h2>Nearby Healthcare Facilities</h2>
          <p>
            Search hospitals, clinics, pharmacies, and diagnostics using free
            OpenStreetMap data near your location or any city, locality, or PIN code.
          </p>
          {snapshotDate && (
            <p className="nearby-snapshot-meta">
              OSM Data Snapshot: <strong>{snapshotDate}</strong> · ODbL
            </p>
          )}
        </div>
        {(hasSearched || activeCoords || activeManualQuery) && (
          <button type="button" className="nearby-clear-btn" onClick={handleClear}>
            Clear Location &amp; Results
          </button>
        )}
      </div>

      {!isSignedIn && (
        <div className="nearby-alert nearby-alert-warn" style={{ marginBottom: "18px" }}>
          <div>
            <strong>Sign In Required for Live Nearby Search</strong>
            <p>
              Please sign in to search nearby OpenStreetMap healthcare facilities.
            </p>
          </div>
          {onOpenSignIn && (
            <button type="button" className="nearby-retry-btn" onClick={onOpenSignIn}>
              Sign In →
            </button>
          )}
        </div>
      )}

      {/* Controls */}
      <div className="nearby-controls-card">
        <div className="nearby-location-row">
          <button
            type="button"
            className="nearby-geo-btn"
            onClick={handleUseCurrentLocation}
            disabled={locating || loading}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 21s-6-5.686-6-10a6 6 0 1 1 12 0c0 4.314-6 10-6 10z" />
              <circle cx="12" cy="11" r="2" />
            </svg>
            <span>{locating ? locatingHint || "Acquiring Location..." : "Use My Current Location"}</span>
          </button>

          <button
            type="button"
            className="nearby-phone-btn"
            onClick={handleStartPhoneBridge}
            disabled={loading}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="6" y="2" width="12" height="20" rx="2" />
              <line x1="12" y1="18" x2="12.01" y2="18" />
            </svg>
            <span>Get Accurate Location From Phone</span>
          </button>

          <form className="nearby-manual-form" onSubmit={handleManualSearch}>
            <input
              ref={manualInputRef}
              type="text"
              value={manualLocation}
              onChange={(e) => setManualLocation(e.target.value)}
              placeholder="Or enter city, locality, or PIN code (e.g. Coimbatore or 641001)"
              aria-label="Manual city, locality, or PIN code"
            />
            <button type="submit" className="nearby-search-btn" disabled={loading || locating}>
              {loading ? "Searching..." : "Search"}
            </button>
          </form>
        </div>

        <div className="nearby-filters-row">
          <div className="nearby-category-pills" role="group" aria-label="Facility category">
            {CATEGORY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`filter-button ${category === opt.id ? "active" : ""}`}
                onClick={() => handleCategoryChange(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="nearby-radius-select">
            <label htmlFor="nearby-radius">Radius:</label>
            <select
              id="nearby-radius"
              value={radius}
              onChange={(e) => handleRadiusChange(Number(e.target.value))}
            >
              {RADIUS_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {searchSource && resolvedLabel && !errorMsg && !pendingCoarseGps && (
          <div className="nearby-source-banner">
            {searchSource === "manual"
              ? `Manual location search: ${resolvedLabel}`
              : searchSource === "phone_bridge"
                ? `Paired phone GPS (${gpsMeta?.accuracyCategory || "Device GPS"} · ${gpsMeta?.formattedAccuracy || ""} · ${radius / 1000} km radius)`
                : gpsMeta?.isCoarse
                  ? `Approximate location (${gpsMeta.accuracyCategory} · ${gpsMeta.formattedAccuracy} · ${radius / 1000} km radius) — ${gpsMeta.source}`
                  : `${gpsMeta?.source || "Device geolocation"} (${gpsMeta?.accuracyCategory || "Precise"} · ${gpsMeta?.formattedAccuracy || ""} · ${radius / 1000} km radius)`}
            {import.meta.env.DEV && searchDiagnostics && (
              <div className="nearby-dev-coords" style={{ marginTop: "4px" }}>
                Dev Search Diagnostics · source: {searchDiagnostics.source}
                {searchDiagnostics.source === "GPS"
                  ? ` · accuracy: ${searchDiagnostics.accuracy}`
                  : ""}
                {typeof searchDiagnostics.lat === "number" &&
                typeof searchDiagnostics.lng === "number"
                  ? ` · coords: ${searchDiagnostics.lat.toFixed(6)}, ${searchDiagnostics.lng.toFixed(6)}`
                  : ""}{" "}
                · category: {searchDiagnostics.category} · radius: {searchDiagnostics.radius}m ·
                backendCount: {searchDiagnostics.backendCount} · totalInRadius:{" "}
                {searchDiagnostics.totalInRadius} · renderedCards: {results.length}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Phone-to-Laptop GPS Bridge QR Panel */}
      {(bridgeSession || bridgeError) && (
        <div className="nearby-bridge-card" role="region" aria-label="Phone GPS Pairing">
          {bridgeError ? (
            <div className="nearby-bridge-error">
              <div>
                <strong>Phone Location Pairing Failed</strong>
                <p>{bridgeError}</p>
              </div>
              <button
                type="button"
                className="nearby-retry-btn"
                onClick={handleStartPhoneBridge}
              >
                Try Again
              </button>
            </div>
          ) : (
            <div className="nearby-bridge-grid">
              <div className="nearby-qr-box">
                <img
                  src={bridgeSession.qrDataUrl}
                  alt="Scan this QR code with your phone to share GPS location"
                />
              </div>
              <div className="nearby-bridge-info">
                <span className="nearby-bridge-pill">
                  {bridgeSession.status === "connected"
                    ? "● Phone Connected — Waiting for GPS Approval"
                    : "● Waiting for Phone Connection"}
                </span>
                <h3>Scan with Your Phone Camera</h3>
                <p>
                  Open the link on your smartphone (signed in with the same SwasthyaConnect
                  account) and tap <strong>Approve &amp; Share My Current Location</strong>.
                </p>
                <p className="nearby-bridge-expiry">
                  Expires in{" "}
                  <strong>
                    {Math.floor(bridgeSecondsLeft / 60)}:
                    {String(bridgeSecondsLeft % 60).padStart(2, "0")}
                  </strong>{" "}
                  · One-time location handoff
                </p>
                <button
                  type="button"
                  className="nearby-clear-btn"
                  onClick={handleCancelPhoneBridge}
                >
                  Cancel Sharing
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Coarse GPS Accuracy Warning & Explicit Confirmation */}
      {pendingCoarseGps && (
        <div className="nearby-alert nearby-alert-warn nearby-coarse-box" role="alert">
          <div>
            <strong>
              {pendingCoarseGps.meta.accuracyCategory} Location Accuracy ({pendingCoarseGps.meta.formattedAccuracy})
            </strong>
            <p>{pendingCoarseGps.meta.warningMessage}</p>
            <p style={{ marginTop: "4px", fontSize: "12.5px" }}>
              Source: {pendingCoarseGps.meta.source}
            </p>
            {import.meta.env.DEV && (
              <p className="nearby-dev-coords" style={{ marginTop: "6px" }}>
                Dev GPS Diagnostics · lat: {pendingCoarseGps.meta.lat.toFixed(6)}, lng:{" "}
                {pendingCoarseGps.meta.lng.toFixed(6)} · accuracy:{" "}
                {pendingCoarseGps.meta.formattedAccuracy} · reading:{" "}
                {pendingCoarseGps.meta.timestamp}
              </p>
            )}
          </div>
          <div className="nearby-coarse-actions">
            <button
              type="button"
              className="nearby-search-btn"
              onClick={handlePreferManualLocation}
            >
              Enter Location Manually
            </button>
            <button
              type="button"
              className="nearby-retry-btn"
              onClick={handleConfirmApproximateGps}
            >
              Continue with Approximate Location
            </button>
          </div>
        </div>
      )}

      {/* Error / Permission Denied State */}
      {errorMsg && (
        <div
          className={`nearby-alert ${permissionDenied ? "nearby-alert-warn" : "nearby-alert-err"}`}
          role="alert"
        >
          <div>
            <strong>
              {permissionDenied ? "Location Permission Denied" : "Unable to Load Nearby Facilities"}
            </strong>
            <p>{errorMsg}</p>
          </div>
          {(activeCoords || activeManualQuery) && (
            <button
              type="button"
              className="nearby-retry-btn"
              onClick={handleRetry}
              disabled={loading || locating}
            >
              {loading ? "Retrying..." : "Retry"}
            </button>
          )}
        </div>
      )}

      {/* Interactive Leaflet Map */}
      {mapCenter && !errorMsg && (
        <div className="nearby-map-wrap">
          {tileError && (
            <div className="nearby-tile-warning">
              Map tiles could not load right now; the facility list below remains fully available.
            </div>
          )}
          <div ref={mapContainerRef} className="nearby-leaflet-map" />
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && (
        <div className="nearby-grid" aria-busy="true" aria-label="Loading nearby facilities">
          {[1, 2, 3].map((n) => (
            <div className="nearby-skeleton-card" key={n}>
              <div className="skel-line skel-short" />
              <div className="skel-line skel-title" />
              <div className="skel-line skel-full" />
              <div className="skel-line skel-mid" />
            </div>
          ))}
        </div>
      )}

      {/* No Results */}
      {!loading && hasSearched && !errorMsg && results.length === 0 && (
        <div className="empty-facilities">
          <div>🏥</div>
          <h3>No nearby facilities found</h3>
          <p>
            No {category} were found within {radius / 1000} km in the local OpenStreetMap
            directory. Try increasing the search radius or selecting another healthcare
            category.
          </p>
          {radius < 25000 && (
            <button
              type="button"
              className="nearby-search-btn"
              style={{ marginTop: "12px" }}
              onClick={() => handleRadiusChange(25000)}
            >
              Expand Search to 25 km
            </button>
          )}
        </div>
      )}

      {/* Results */}
      {!loading && results.length > 0 && (
        <>
          <div className="nearby-grid">
            {results.map((item) => (
              <article className="nearby-card" key={item.osmId}>
                <div className="nearby-card-top">
                  <span className="facility-type">{item.primaryType}</span>
                  {typeof item.distanceKm === "number" && (
                    <span className="nearby-distance-pill">
                      {formatApproxDistance(item.distanceKm)}
                    </span>
                  )}
                </div>

                <h3>{item.name}</h3>

                {item.address ? (
                  <p className="nearby-address">📍 {item.address}</p>
                ) : (
                  <p className="nearby-missing-note">
                    Address not mapped in OpenStreetMap
                  </p>
                )}

                <div className="nearby-meta">
                  {item.phone && <span>📞 {item.phone}</span>}
                  {item.hasMissingDetails && (
                    <span className="nearby-missing-note">
                      Some contact/address details are incomplete in community OSM data.
                    </span>
                  )}
                </div>

                <div className="nearby-card-actions">
                  <a
                    href={item.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nearby-maps-link"
                  >
                    Open in Google Maps ↗
                  </a>
                  <a
                    href={item.osmUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nearby-web-link"
                  >
                    OSM Details ↗
                  </a>
                  {item.website && (
                    <a
                      href={item.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nearby-web-link"
                    >
                      Website ↗
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
          <p className="nearby-attribution">
            Distances are approximate straight-line distances. Map &amp; facility data &copy;{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener noreferrer"
            >
              OpenStreetMap contributors
            </a>{" "}
            (ODbL).
          </p>
        </>
      )}
    </section>
  );
}
