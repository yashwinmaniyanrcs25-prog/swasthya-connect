import test from "node:test";
import assert from "node:assert/strict";

// Minimal browser globals for testing dashboardApi in Node
globalThis.window = { location: { hostname: "localhost" } };
const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { fetchDashboardOverview, fetchDashboardStatistics, createFacility } = await import(
  "./dashboardApi.js"
);

test("dashboardApi sends Bearer session token and throws clean errors on API failure", async () => {
  const originalFetch = globalThis.fetch;
  try {
    sessionStorage.setItem("swasthya_session_token", "app-session-token-xyz");

    let capturedUrl = "";
    let capturedHeaders = null;
    globalThis.fetch = async (url, opts) => {
      capturedUrl = url;
      capturedHeaders = opts.headers;
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, statistics: { facilitiesCount: 2 } }),
      };
    };

    const stats = await fetchDashboardStatistics();
    assert.equal(capturedUrl, "http://localhost:5000/api/dashboard/statistics");
    assert.equal(capturedHeaders.Authorization, "Bearer app-session-token-xyz");
    assert.equal(stats.statistics.facilitiesCount, 2);

    // Error state handling
    globalThis.fetch = async () => ({
      ok: false,
      status: 500,
      json: async () => ({ success: false, message: "Database read failed" }),
    });

    await assert.rejects(() => fetchDashboardOverview(), /Database read failed/);

    // Mutation call
    globalThis.fetch = async (url, opts) => ({
      ok: true,
      status: 201,
      json: async () => ({ success: true, facility: JSON.parse(opts.body) }),
    });
    const created = await createFacility({ name: "Test PHC", location: "Erode", type: "PHC", phone: "123456" });
    assert.equal(created.facility.name, "Test PHC");
  } finally {
    globalThis.fetch = originalFetch;
    sessionStorage.removeItem("swasthya_session_token");
  }
});
