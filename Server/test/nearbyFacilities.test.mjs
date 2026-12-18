import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  geocodeLocation,
  getDirectoryStatus,
  haversineDistanceKm,
  NearbyFacilitiesError,
  OSM_CATEGORIES,
  resetNearbyCachesForTests,
  searchNearbyPlaces,
  validateCategory,
  validateCoordinates,
  validateRadius,
} from "../services/nearbyFacilitiesService.js";
import { resetInFlightSearchesForTests, runCoalescedSearch } from "../routes/nearbyRoutes.js";
import { createSessionToken } from "../services/sessionService.js";

function createTempDirectoryFile(facilities) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swasthya-osm-"));
  const filePath = path.join(dir, "osm-healthcare-directory.json");
  fs.writeFileSync(
    filePath,
    JSON.stringify({
      metadata: {
        source: "Test OSM Extract",
        snapshotDate: "2026-12-07",
        totalCount: facilities.length,
        categoryCounts: {
          hospitals: facilities.filter((f) => f.cat === "hospitals").length,
          clinics: facilities.filter((f) => f.cat === "clinics").length,
          pharmacies: facilities.filter((f) => f.cat === "pharmacies").length,
          diagnostics: facilities.filter((f) => f.cat === "diagnostics").length,
        },
      },
      facilities,
    })
  );
  return { dir, filePath };
}

test("Coordinate, radius, and category validation enforce supported values", () => {
  assert.deepEqual(validateCoordinates("13.0827", "80.2707"), { lat: 13.0827, lng: 80.2707 });
  assert.throws(
    () => validateCoordinates("95", "80"),
    (e) => e instanceof NearbyFacilitiesError && e.code === "INVALID_COORDINATES"
  );
  assert.throws(
    () => validateCoordinates("abc", "80"),
    (e) => e instanceof NearbyFacilitiesError && e.code === "INVALID_COORDINATES"
  );

  assert.equal(validateRadius(undefined), 5000);
  assert.equal(validateRadius("2000"), 2000);
  assert.equal(validateRadius("25000"), 25000);
  assert.throws(
    () => validateRadius("99999"),
    (e) => e instanceof NearbyFacilitiesError && e.code === "INVALID_RADIUS"
  );

  for (const cat of ["hospitals", "clinics", "pharmacies", "diagnostics"]) {
    assert.equal(validateCategory(cat), cat);
    assert.ok(OSM_CATEGORIES.has(cat));
  }
  assert.throws(
    () => validateCategory("restaurants"),
    (e) => e instanceof NearbyFacilitiesError && e.code === "INVALID_CATEGORY"
  );
});

test("Local bounding-box + Haversine search filters by category, radius, sorts ascending, and handles empty/missing dataset", () => {
  resetNearbyCachesForTests();
  const { dir, filePath } = createTempDirectoryFile([
    {
      id: "way/2001",
      cat: "hospitals",
      type: "hospital",
      name: "Far Regional Hospital",
      lat: 13.15,
      lng: 80.32,
      addr: null,
      phone: null,
      web: null,
    },
    {
      id: "node/1001",
      cat: "hospitals",
      type: "hospital",
      name: "Near Chennai Hospital",
      lat: 13.085,
      lng: 80.272,
      addr: "Main Road, Chennai",
      phone: "+91 44 2222 0000",
      web: "https://example.org",
    },
    {
      id: "node/1002",
      cat: "pharmacies",
      type: "pharmacy",
      name: "Chennai Pharmacy",
      lat: 13.084,
      lng: 80.271,
      addr: "Anna Salai, Chennai",
      phone: null,
      web: null,
    },
  ]);

  try {
    const res = searchNearbyPlaces({
      lat: 13.0827,
      lng: 80.2707,
      radius: 25000,
      category: "hospitals",
      directoryPath: filePath,
    });

    assert.equal(res.snapshotDate, "2026-12-07");
    assert.equal(res.facilities.length, 2);
    assert.equal(res.facilities[0].osmId, "node/1001");
    assert.equal(res.facilities[1].osmId, "way/2001");
    assert.ok(res.facilities[0].distanceKm < res.facilities[1].distanceKm);
    assert.equal(res.facilities[0].distanceKm, haversineDistanceKm(13.0827, 80.2707, 13.085, 80.272));
    assert.equal(res.facilities[1].hasMissingDetails, true);

    // Radius 2km excludes Far Regional Hospital (~9 km away)
    const smallRad = searchNearbyPlaces({
      lat: 13.0827,
      lng: 80.2707,
      radius: 2000,
      category: "hospitals",
      directoryPath: filePath,
    });
    assert.equal(smallRad.facilities.length, 1);
    assert.equal(smallRad.facilities[0].osmId, "node/1001");

    // Location with no facilities returns 0 cleanly
    const noResults = searchNearbyPlaces({
      lat: 8.0883,
      lng: 77.5385,
      radius: 5000,
      category: "hospitals",
      directoryPath: filePath,
    });
    assert.equal(noResults.facilities.length, 0);

    // Missing dataset returns 503 DATASET_UNAVAILABLE
    resetNearbyCachesForTests();
    assert.throws(
      () =>
        searchNearbyPlaces({
          lat: 13.0827,
          lng: 80.2707,
          radius: 5000,
          category: "hospitals",
          directoryPath: path.join(dir, "missing.json"),
        }),
      (e) => e instanceof NearbyFacilitiesError && e.statusCode === 503 && e.code === "DATASET_UNAVAILABLE"
    );

    const badStatus = getDirectoryStatus({ directoryPath: path.join(dir, "missing.json") });
    assert.equal(badStatus.configured, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("geocodeLocation uses Nominatim with User-Agent, caches results, and never falls back to default coordinates on failure", async () => {
  resetNearbyCachesForTests();
  let calls = 0;
  const okRes = await geocodeLocation("Chennai", {
    fetchFn: async (url, options) => {
      calls += 1;
      assert.match(url, /nominatim/i);
      assert.match(options.headers["User-Agent"], /SwasthyaConnect/);
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            lat: "13.0827",
            lon: "80.2707",
            display_name: "Chennai, Tamil Nadu, India",
          },
        ],
      };
    },
  });
  assert.equal(okRes.lat, 13.0827);
  assert.equal(calls, 1);

  // Second identical call hits geocodeCache
  const cached = await geocodeLocation("Chennai", {
    fetchFn: async () => {
      calls += 1;
      return { ok: false, status: 500 };
    },
  });
  assert.equal(cached.lat, 13.0827);
  assert.equal(calls, 1);

  // Not found throws 404 (never falls back to Chennai)
  await assert.rejects(
    () =>
      geocodeLocation("NonexistentPlaceXYZ", {
        fetchFn: async () => ({
          ok: true,
          status: 200,
          json: async () => [],
        }),
      }),
    (e) => e instanceof NearbyFacilitiesError && e.statusCode === 404 && e.code === "LOCATION_NOT_FOUND"
  );
});

test("runCoalescedSearch releases lock on success and error, coalesces concurrent identical searches, and isolates categories", async () => {
  resetInFlightSearchesForTests();
  let providerCalls = 0;
  const slowTask = () =>
    new Promise((resolve) => {
      providerCalls += 1;
      setTimeout(() => resolve(["hospital-1"]), 30);
    });

  const [r1, r2] = await Promise.all([
    runCoalescedSearch("u1:manual:chennai:hospitals:5000", slowTask),
    runCoalescedSearch("u1:manual:chennai:hospitals:5000", slowTask),
  ]);
  assert.equal(providerCalls, 1);
  assert.deepEqual(r1, ["hospital-1"]);
  assert.deepEqual(r2, ["hospital-1"]);

  await assert.rejects(
    () =>
      runCoalescedSearch("u1:manual:chennai:clinics:5000", async () => {
        throw new NearbyFacilitiesError("Nominatim error", 502, "NOMINATIM_HTTP_ERROR");
      }),
    (e) => e.statusCode === 502
  );
  const retryOk = await runCoalescedSearch("u1:manual:chennai:clinics:5000", async () => ["clinic-ok"]);
  assert.deepEqual(retryOk, ["clinic-ok"]);
});

test("Express /api/nearby-facilities enforces auth, validates coordinates, and searches local directory", async () => {
  const testPort = 5077;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const { dir, filePath } = createTempDirectoryFile([
    {
      id: "node/9001",
      cat: "hospitals",
      type: "hospital",
      name: "Coimbatore Medical College Hospital",
      lat: 11.0168,
      lng: 76.9558,
      addr: "Coimbatore, TN",
      phone: null,
      web: null,
    },
  ]);

  process.env.SESSION_SECRET = "test-local-osm-secret";
  const token = createSessionToken({
    id: "member-osm-1",
    email: "member@gmail.com",
    role: "member",
    authProvider: "local",
  });

  const serverProc = spawn(process.execPath, ["server.js"], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(testPort),
      SESSION_SECRET: "test-local-osm-secret",
      OSM_HEALTHCARE_FILE: filePath,
      MONGODB_TEST_SEED_USERS: JSON.stringify([
        { id: "member-osm-1", name: "Member OSM", email: "member@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
      ]),
    },
    stdio: "ignore",
  });

  for (let i = 0; i < 40; i += 1) {
    try {
      const probe = await fetch(`http://localhost:${testPort}/`);
      if (probe.ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  try {
    const unauth = await fetch(
      `http://localhost:${testPort}/api/nearby-facilities?lat=11.0168&lng=76.9558&radius=5000&type=hospitals`
    );
    assert.equal(unauth.status, 401);

    const okRes = await fetch(
      `http://localhost:${testPort}/api/nearby-facilities?lat=11.0168&lng=76.9558&radius=5000&type=hospitals`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(okRes.status, 200);
    const data = await okRes.json();
    assert.equal(data.count, 1);
    assert.equal(data.facilities[0].name, "Coimbatore Medical College Hospital");
  } finally {
    serverProc.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
