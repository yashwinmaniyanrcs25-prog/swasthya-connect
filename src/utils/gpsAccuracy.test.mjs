import test from "node:test";
import assert from "node:assert/strict";
import {
  acquireBestPosition,
  COARSE_GPS_WARNING,
  evaluateGpsAccuracy,
  getDeviceGeolocationSourceLabel,
  selectBetterReading,
} from "./gpsAccuracy.js";

test("evaluateGpsAccuracy classifies all 5 accuracy tiers accurately", () => {
  const high = evaluateGpsAccuracy(25);
  assert.equal(high.category, "high_precision");
  assert.equal(high.label, "High precision");
  assert.equal(high.requiresConfirmation, false);

  const good = evaluateGpsAccuracy(80);
  assert.equal(good.category, "good");
  assert.equal(good.label, "Good");
  assert.equal(good.requiresConfirmation, false);

  const moderate = evaluateGpsAccuracy(200);
  assert.equal(moderate.category, "moderate");
  assert.equal(moderate.label, "Moderate");
  assert.equal(moderate.requiresConfirmation, false);

  const approx = evaluateGpsAccuracy(600);
  assert.equal(approx.category, "approximate");
  assert.equal(approx.label, "Approximate");
  assert.equal(approx.requiresConfirmation, true);
  assert.equal(approx.warningMessage, COARSE_GPS_WARNING);

  const poor = evaluateGpsAccuracy(20000);
  assert.equal(poor.category, "poor");
  assert.equal(poor.label, "Poor");
  assert.equal(poor.requiresConfirmation, true);
  assert.equal(poor.formattedAccuracy, "20.0 km (20,000 m)");
});

test("selectBetterReading retains lowest accuracy reading without modifying coordinates", () => {
  const coarse = { coords: { latitude: 11.0168123, longitude: 76.9558456, accuracy: 20000 } };
  const finer = { coords: { latitude: 11.0171234, longitude: 76.9561234, accuracy: 35 } };
  const worse = { coords: { latitude: 11.019, longitude: 76.959, accuracy: 120 } };

  let best = selectBetterReading(null, coarse);
  best = selectBetterReading(best, finer);
  best = selectBetterReading(best, worse);

  assert.equal(best.coords.accuracy, 35);
  assert.equal(best.coords.latitude, 11.0171234);
  assert.equal(best.coords.longitude, 76.9561234);
});

test("acquireBestPosition collects improving mobile readings, stops at <=50m, and calls clearWatch", async () => {
  let clearedId = null;
  let successCb = null;

  const mockGeo = {
    watchPosition(onSuccess) {
      successCb = onSuccess;
      return 42;
    },
    clearWatch(id) {
      clearedId = id;
    },
  };

  let progressCount = 0;
  let completedPos = null;

  acquireBestPosition({
    geolocation: mockGeo,
    maxWaitMs: 5000,
    onProgress: () => {
      progressCount += 1;
    },
    onComplete: (pos) => {
      completedPos = pos;
    },
  });

  // Reading 1: 400m
  successCb({ coords: { latitude: 11.01, longitude: 76.95, accuracy: 400 } });
  assert.equal(progressCount, 1);
  assert.equal(completedPos, null);

  // Reading 2: 28m (<= 50m target -> stops watch immediately)
  successCb({ coords: { latitude: 11.0168, longitude: 76.9558, accuracy: 28 } });
  assert.equal(progressCount, 2);
  assert.equal(completedPos.coords.accuracy, 28);
  assert.equal(clearedId, 42);
});

test("acquireBestPosition cleans up watchPosition on permission denial and timeout", async () => {
  let cleared = false;
  let errCb = null;

  const mockGeoDeny = {
    watchPosition(_ok, onErr) {
      errCb = onErr;
      return 7;
    },
    clearWatch() {
      cleared = true;
    },
  };

  let capturedErr = null;
  acquireBestPosition({
    geolocation: mockGeoDeny,
    maxWaitMs: 5000,
    onError: (e) => {
      capturedErr = e;
    },
  });

  errCb({ code: 1, PERMISSION_DENIED: 1, message: "Denied" });
  assert.equal(cleared, true);
  assert.equal(capturedErr.code, 1);

  // Timeout with no readings
  let timeoutCleared = false;
  let timeoutErr = null;
  acquireBestPosition({
    geolocation: {
      watchPosition: () => 9,
      clearWatch: () => {
        timeoutCleared = true;
      },
    },
    maxWaitMs: 30,
    onError: (e) => {
      timeoutErr = e;
    },
  });

  await new Promise((r) => setTimeout(r, 60));
  assert.equal(timeoutCleared, true);
  assert.equal(timeoutErr.code, 3);
});

test("getDeviceGeolocationSourceLabel distinguishes mobile vs desktop without claiming satellite GPS", () => {
  assert.match(getDeviceGeolocationSourceLabel("Mozilla/5.0 (Linux; Android 14)"), /Mobile\/device/);
  assert.match(getDeviceGeolocationSourceLabel("Mozilla/5.0 (Windows NT 10.0; Win64)"), /Desktop\/network-derived/);
});
