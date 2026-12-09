export const TARGET_HIGH_PRECISION_METERS = 50;
export const CONFIRMATION_REQUIRED_ABOVE_METERS = 250;
export const MAX_ACQUISITION_MS = 60000;

export const COARSE_GPS_WARNING =
  "Your device is providing an approximate location. Nearby results may be inaccurate. Please enable device location services or enter your location manually.";

export function formatGpsAccuracy(accuracyMeters) {
  if (typeof accuracyMeters !== "number" || !Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
    return "Unknown";
  }
  const roundedMeters = Math.round(accuracyMeters);
  if (roundedMeters >= 1000) {
    const km = (roundedMeters / 1000).toFixed(1);
    return `${km} km (${roundedMeters.toLocaleString("en-US")} m)`;
  }
  return `${roundedMeters} m`;
}

/**
 * Classifies GPS accuracy into 5 tiers:
 * 0-50 m: High precision
 * 51-100 m: Good
 * 101-250 m: Moderate
 * 251-1000 m: Approximate (requires explicit user confirmation)
 * > 1000 m: Poor (requires explicit user confirmation)
 */
export function evaluateGpsAccuracy(accuracyMeters) {
  const valid =
    typeof accuracyMeters === "number" && Number.isFinite(accuracyMeters) && accuracyMeters >= 0;

  if (!valid) {
    return {
      category: "unknown",
      label: "Approximate",
      requiresConfirmation: true,
      isCoarse: true,
      accuracyMeters: null,
      formattedAccuracy: "Unknown",
      warningMessage: COARSE_GPS_WARNING,
    };
  }

  let category = "poor";
  let label = "Poor";
  if (accuracyMeters <= 50) {
    category = "high_precision";
    label = "High precision";
  } else if (accuracyMeters <= 100) {
    category = "good";
    label = "Good";
  } else if (accuracyMeters <= 250) {
    category = "moderate";
    label = "Moderate";
  } else if (accuracyMeters <= 1000) {
    category = "approximate";
    label = "Approximate";
  }

  const requiresConfirmation = accuracyMeters > CONFIRMATION_REQUIRED_ABOVE_METERS;

  return {
    category,
    label,
    requiresConfirmation,
    isCoarse: requiresConfirmation,
    accuracyMeters: Math.round(accuracyMeters),
    formattedAccuracy: formatGpsAccuracy(accuracyMeters),
    warningMessage: requiresConfirmation ? COARSE_GPS_WARNING : null,
  };
}

export function selectBetterReading(currentBest, nextPosition) {
  if (!nextPosition?.coords) return currentBest;
  if (!currentBest) return nextPosition;

  const curAcc =
    typeof currentBest.coords?.accuracy === "number"
      ? currentBest.coords.accuracy
      : Number.POSITIVE_INFINITY;
  const nextAcc =
    typeof nextPosition.coords?.accuracy === "number"
      ? nextPosition.coords.accuracy
      : Number.POSITIVE_INFINITY;

  return nextAcc < curAcc ? nextPosition : currentBest;
}

export function getDeviceGeolocationSourceLabel(userAgent = "") {
  const ua = (userAgent || (typeof navigator !== "undefined" ? navigator.userAgent : "") || "").toLowerCase();
  const isMobile = /android|iphone|ipad|ipod|mobile/i.test(ua);
  return isMobile
    ? "Mobile/device geolocation (provider depends on device/OS)"
    : "Desktop/network-derived geolocation (provider depends on browser/OS)";
}

/**
 * Uses watchPosition to collect successive readings for up to 60s,
 * retaining the lowest-accuracy reading and stopping immediately once
 * accuracy <= 50 m or on timeout/error/cancel.
 */
export function acquireBestPosition({
  geolocation,
  onProgress,
  onComplete,
  onError,
  targetAccuracyMeters = TARGET_HIGH_PRECISION_METERS,
  maxWaitMs = MAX_ACQUISITION_MS,
}) {
  let watchId = null;
  let timerId = null;
  let finished = false;
  let bestReading = null;

  const cleanup = () => {
    if (watchId !== null && typeof geolocation.clearWatch === "function") {
      geolocation.clearWatch(watchId);
      watchId = null;
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const finishWithBest = () => {
    if (finished) return;
    finished = true;
    cleanup();
    if (bestReading) {
      onComplete?.(bestReading);
    } else {
      onError?.({ code: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "Location request timed out." });
    }
  };

  timerId = setTimeout(finishWithBest, maxWaitMs);

  watchId = geolocation.watchPosition(
    (position) => {
      if (finished) return;
      const updated = selectBetterReading(bestReading, position);
      if (updated !== bestReading) {
        bestReading = updated;
        onProgress?.(bestReading);
      }

      const acc = bestReading?.coords?.accuracy;
      if (typeof acc === "number" && acc <= targetAccuracyMeters) {
        finished = true;
        cleanup();
        onComplete?.(bestReading);
      }
    },
    (geoErr) => {
      if (finished) return;
      // Permission denied: stop immediately
      if (geoErr?.code === 1 || geoErr?.code === geoErr?.PERMISSION_DENIED) {
        finished = true;
        cleanup();
        onError?.(geoErr);
        return;
      }
      // If we already have a reading and hit a timeout, return best reading
      if (bestReading) {
        finishWithBest();
        return;
      }
      finished = true;
      cleanup();
      onError?.(geoErr);
    },
    {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: maxWaitMs,
    }
  );

  return () => {
    if (finished) return;
    finished = true;
    cleanup();
  };
}
