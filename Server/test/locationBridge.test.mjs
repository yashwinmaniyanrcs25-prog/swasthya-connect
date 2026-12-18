import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  cancelPairingSession,
  createPairingSession,
  LocationBridgeError,
  markPhoneConnected,
  pollPairingStatus,
  resetPairingSessionsForTests,
  submitPhoneLocation,
} from "../services/locationBridgeService.js";
import { createSessionToken } from "../services/sessionService.js";

test("Location bridge creates high-entropy session, pairs phone, transfers once, and prevents replay", async () => {
  await resetPairingSessionsForTests();

  const created = await createPairingSession("user-1");
  assert.ok(created.token.length >= 32);
  assert.equal(created.ttlSeconds, 120);

  const initStatus = await pollPairingStatus(created.token, "user-1");
  assert.equal(initStatus.status, "waiting");

  const conn = await markPhoneConnected(created.token, "user-1");
  assert.equal(conn.status, "connected");

  const sub = await submitPhoneLocation(created.token, "user-1", {
    lat: 11.0168,
    lng: 76.9558,
    accuracy: 18,
    timestamp: 1733680000000,
  });
  assert.equal(sub.status, "received");

  // Replay submission rejected
  await assert.rejects(
    () => submitPhoneLocation(created.token, "user-1", { lat: 11, lng: 77 }),
    (e) => e instanceof LocationBridgeError && e.statusCode === 409 && e.code === "PAIRING_ALREADY_USED"
  );

  // Laptop retrieves once
  const received = await pollPairingStatus(created.token, "user-1");
  assert.equal(received.status, "received");
  assert.equal(received.location.lat, 11.0168);
  assert.equal(received.location.lng, 76.9558);
  assert.equal(received.location.accuracy, 18);
  assert.equal(received.location.source, "Paired phone GPS");

  // Second poll fails because token was invalidated on retrieval
  await assert.rejects(
    () => pollPairingStatus(created.token, "user-1"),
    (e) => e instanceof LocationBridgeError && e.statusCode === 404 && e.code === "PAIRING_NOT_FOUND"
  );
});

test("Location bridge rejects invalid token, expired token, wrong account, and supports cancellation", async () => {
  await resetPairingSessionsForTests();

  // Invalid token
  await assert.rejects(
    () => pollPairingStatus("short", "user-1"),
    (e) => e instanceof LocationBridgeError && e.statusCode === 400
  );

  // Wrong account
  const created = await createPairingSession("user-1");
  await assert.rejects(
    () => markPhoneConnected(created.token, "attacker-user-2"),
    (e) => e instanceof LocationBridgeError && e.statusCode === 403 && e.code === "PAIRING_ACCOUNT_MISMATCH"
  );

  // Cancellation invalidates token
  const cancelled = await cancelPairingSession(created.token, "user-1");
  assert.equal(cancelled.cancelled, true);
  await assert.rejects(
    () => pollPairingStatus(created.token, "user-1"),
    (e) => e instanceof LocationBridgeError && e.statusCode === 404
  );

  // Expired token
  const shortLived = await createPairingSession("user-1", { ttlMs: 20 });
  await new Promise((r) => setTimeout(r, 40));
  await assert.rejects(
    () => pollPairingStatus(shortLived.token, "user-1"),
    (e) => e instanceof LocationBridgeError && e.statusCode === 404
  );
});

test("Express /api/location-bridge endpoints work end-to-end with local OSM nearby search", async () => {
  const testPort = 5076;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  process.env.SESSION_SECRET = "test-bridge-secret";

  const laptopToken = createSessionToken({
    id: "bridge-user-1",
    email: "bridge@gmail.com",
    role: "member",
    authProvider: "local",
  });
  const otherToken = createSessionToken({
    id: "bridge-user-2",
    email: "other@gmail.com",
    role: "member",
    authProvider: "local",
  });

  const serverProc = spawn(process.execPath, ["server.js"], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(testPort),
      SESSION_SECRET: "test-bridge-secret",
      MONGODB_TEST_SEED_USERS: JSON.stringify([
        { id: "bridge-user-1", name: "Bridge User 1", email: "bridge@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        { id: "bridge-user-2", name: "Bridge User 2", email: "other@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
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
    // 1. Create pairing session
    const createRes = await fetch(`http://localhost:${testPort}/api/location-bridge/create`, {
      method: "POST",
      headers: { Authorization: `Bearer ${laptopToken}` },
    });
    assert.equal(createRes.status, 201);
    const { token } = await createRes.json();

    // 2. Wrong user rejected
    const wrongUserRes = await fetch(
      `http://localhost:${testPort}/api/location-bridge/${token}/connect`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${otherToken}` },
      }
    );
    assert.equal(wrongUserRes.status, 403);

    // 3. Same user phone connects & submits Coimbatore coords
    const connRes = await fetch(
      `http://localhost:${testPort}/api/location-bridge/${token}/connect`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${laptopToken}` },
      }
    );
    assert.equal(connRes.status, 200);

    const subRes = await fetch(
      `http://localhost:${testPort}/api/location-bridge/${token}/submit`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${laptopToken}`,
        },
        body: JSON.stringify({ lat: 11.0168, lng: 76.9558, accuracy: 22 }),
      }
    );
    assert.equal(subRes.status, 200);

    // 4. Laptop polls and receives Coimbatore coords
    const pollRes = await fetch(
      `http://localhost:${testPort}/api/location-bridge/${token}/status`,
      { headers: { Authorization: `Bearer ${laptopToken}` } }
    );
    assert.equal(pollRes.status, 200);
    const pollData = await pollRes.json();
    assert.equal(pollData.status, "received");
    assert.equal(pollData.location.lat, 11.0168);

    // 5. Laptop searches nearby hospitals with those exact phone coords
    const nearbyRes = await fetch(
      `http://localhost:${testPort}/api/nearby-facilities?lat=${pollData.location.lat}&lng=${pollData.location.lng}&radius=5000&type=hospitals`,
      { headers: { Authorization: `Bearer ${laptopToken}` } }
    );
    assert.equal(nearbyRes.status, 200);
    const nearbyData = await nearbyRes.json();
    assert.ok(nearbyData.count > 0);
  } finally {
    serverProc.kill();
  }
});
