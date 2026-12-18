import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  authenticateGoogleUser,
  GoogleAuthError,
  isAllowedWorkerEmail,
  verifyGoogleIdToken,
} from "../services/googleAuthService.js";
import { createSessionToken, verifySessionToken } from "../services/sessionService.js";

const EXPECTED_AUDIENCE = "test-google-client-id.apps.googleusercontent.com";
const FUTURE_EXP = Math.floor(Date.now() / 1000) + 3600;
const PAST_EXP = Math.floor(Date.now() / 1000) - 60;

test("verifyGoogleIdToken accepts valid token and rejects invalid, expired, wrong-audience, and unverified tokens", async () => {
  // 1. Valid token
  const validPayload = await verifyGoogleIdToken("valid.mock.google.id.token.string", {
    expectedAudience: EXPECTED_AUDIENCE,
    verifier: async () => ({
      iss: "https://accounts.google.com",
      aud: EXPECTED_AUDIENCE,
      exp: FUTURE_EXP,
      sub: "google-sub-12345",
      email: "User@Example.com",
      email_verified: true,
      name: "Test User",
    }),
  });
  assert.equal(validPayload.sub, "google-sub-12345");
  assert.equal(validPayload.email, "user@example.com");
  assert.equal(validPayload.emailVerified, true);

  // 2. Invalid ID token
  await assert.rejects(
    () =>
      verifyGoogleIdToken("bad.mock.google.id.token.string", {
        expectedAudience: EXPECTED_AUDIENCE,
        verifier: async () => {
          throw new Error("Invalid token signature");
        },
      }),
    (err) => err instanceof GoogleAuthError && err.statusCode === 401 && err.code === "INVALID_ID_TOKEN"
  );

  // 3. Expired ID token
  await assert.rejects(
    () =>
      verifyGoogleIdToken("expired.mock.google.id.token.string", {
        expectedAudience: EXPECTED_AUDIENCE,
        verifier: async () => ({
          iss: "https://accounts.google.com",
          aud: EXPECTED_AUDIENCE,
          exp: PAST_EXP,
          sub: "google-sub-12345",
          email: "user@example.com",
          email_verified: true,
        }),
      }),
    (err) => err instanceof GoogleAuthError && err.statusCode === 401 && err.code === "TOKEN_EXPIRED"
  );

  // 4. Incorrect audience
  await assert.rejects(
    () =>
      verifyGoogleIdToken("wrong.aud.google.id.token.string", {
        expectedAudience: EXPECTED_AUDIENCE,
        verifier: async () => ({
          iss: "https://accounts.google.com",
          aud: "other-client-id.apps.googleusercontent.com",
          exp: FUTURE_EXP,
          sub: "google-sub-12345",
          email: "user@example.com",
          email_verified: true,
        }),
      }),
    (err) => err instanceof GoogleAuthError && err.statusCode === 401 && err.code === "INVALID_AUDIENCE"
  );

  // 5. Unverified email
  await assert.rejects(
    () =>
      verifyGoogleIdToken("unverified.google.id.token.string", {
        expectedAudience: EXPECTED_AUDIENCE,
        verifier: async () => ({
          iss: "https://accounts.google.com",
          aud: EXPECTED_AUDIENCE,
          exp: FUTURE_EXP,
          sub: "google-sub-12345",
          email: "user@example.com",
          email_verified: false,
        }),
      }),
    (err) => err instanceof GoogleAuthError && err.statusCode === 403 && err.code === "EMAIL_NOT_VERIFIED"
  );
});

test("authenticateGoogleUser handles new Google user, existing Google user, and protects existing password accounts", async () => {
  let store = [
    {
      id: "1",
      name: "Local User",
      email: "local@example.com",
      password: "$2a$10$hashedpassword",
      role: "member",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  ];
  const getUsers = () => store;
  const saveUsers = (next) => {
    store = next;
  };

  // 1. New Google user
  const firstLogin = await authenticateGoogleUser({
    payload: {
      sub: "sub-new-001",
      email: "googleuser@gmail.com",
      name: "Google Member",
      emailVerified: true,
    },
    role: "member",
    getUsers,
    saveUsers,
  });

  assert.equal(firstLogin.isNewUser, true);
  assert.equal(firstLogin.user.googleSub, "sub-new-001");
  assert.equal(firstLogin.user.authProvider, "google");
  assert.equal(firstLogin.user.password, null);
  assert.equal(store.length, 2);

  // 2. Existing Google user
  const secondLogin = await authenticateGoogleUser({
    payload: {
      sub: "sub-new-001",
      email: "googleuser@gmail.com",
      name: "Google Member",
      emailVerified: true,
    },
    role: "member",
    getUsers,
    saveUsers,
  });

  assert.equal(secondLogin.isNewUser, false);
  assert.equal(secondLogin.user.id, firstLogin.user.id);
  assert.equal(store.length, 2);

  // 3. Existing email/password account is never overwritten or merged
  await assert.rejects(
    () =>
      authenticateGoogleUser({
        payload: {
          sub: "sub-attacker-999",
          email: "local@example.com",
          name: "Local User",
          emailVerified: true,
        },
        role: "member",
        getUsers,
        saveUsers,
      }),
    (err) => err instanceof GoogleAuthError && err.statusCode === 409 && err.code === "PASSWORD_ACCOUNT_EXISTS"
  );
  assert.equal(store[0].password, "$2a$10$hashedpassword");
  assert.equal(store[0].googleSub, undefined);
});

test("Health Worker domain validation enforces exact @bitsathy.ac.in domain", async () => {
  assert.equal(isAllowedWorkerEmail("nurse@bitsathy.ac.in"), true);
  assert.equal(isAllowedWorkerEmail("  NURSE@BITSATHY.AC.IN "), true);
  assert.equal(isAllowedWorkerEmail("nurse@gmail.com"), false);
  assert.equal(isAllowedWorkerEmail("nurse@bitsync.in"), false);
  assert.equal(isAllowedWorkerEmail("nurse@bitsathy.ac.in.example.com"), false);
  assert.equal(isAllowedWorkerEmail("nurse@fakebitsathy.ac.in"), false);
  assert.equal(isAllowedWorkerEmail("@bitsathy.ac.in"), false);

  let store = [];
  const getUsers = () => store;
  const saveUsers = (next) => {
    store = next;
  };

  // Valid @bitsathy.ac.in worker via Google
  const workerRes = await authenticateGoogleUser({
    payload: {
      sub: "sub-worker-001",
      email: "healthworker@bitsathy.ac.in",
      name: "BIT Health Worker",
      emailVerified: true,
    },
    role: "worker",
    getUsers,
    saveUsers,
  });
  assert.equal(workerRes.isNewUser, true);
  assert.equal(workerRes.user.role, "worker");

  // Existing worker login via Google
  const existingWorkerRes = await authenticateGoogleUser({
    payload: {
      sub: "sub-worker-001",
      email: "healthworker@bitsathy.ac.in",
      name: "BIT Health Worker",
      emailVerified: true,
    },
    role: "worker",
    getUsers,
    saveUsers,
  });
  assert.equal(existingWorkerRes.isNewUser, false);
  assert.equal(existingWorkerRes.user.role, "worker");

  // Unrelated domain rejected for worker
  await assert.rejects(
    () =>
      authenticateGoogleUser({
        payload: {
          sub: "sub-worker-bad-1",
          email: "someone@gmail.com",
          name: "Someone",
          emailVerified: true,
        },
        role: "worker",
        getUsers,
        saveUsers,
      }),
    (err) =>
      err instanceof GoogleAuthError &&
      err.statusCode === 400 &&
      err.code === "WORKER_DOMAIN_REQUIRED" &&
      err.message.includes("@bitsathy.ac.in")
  );

  // Lookalike domain rejected for worker
  await assert.rejects(
    () =>
      authenticateGoogleUser({
        payload: {
          sub: "sub-worker-bad-2",
          email: "attacker@bitsathy.ac.in.example.com",
          name: "Attacker",
          emailVerified: true,
        },
        role: "worker",
        getUsers,
        saveUsers,
      }),
    (err) =>
      err instanceof GoogleAuthError &&
      err.statusCode === 400 &&
      err.code === "WORKER_DOMAIN_REQUIRED" &&
      err.message.includes("@bitsathy.ac.in")
  );

  // College email signing in as member does NOT silently assign worker role
  const memberCollegeRes = await authenticateGoogleUser({
    payload: {
      sub: "sub-member-college",
      email: "student@bitsathy.ac.in",
      name: "Student Member",
      emailVerified: true,
    },
    role: "member",
    getUsers,
    saveUsers,
  });
  assert.equal(memberCollegeRes.user.role, "member");
});

test("createSessionToken issues verifiable app session token distinct from Google ID token", () => {
  const user = {
    id: "u-123",
    email: "googleuser@gmail.com",
    role: "member",
    authProvider: "google",
  };
  const token = createSessionToken(user);
  assert.ok(token && typeof token === "string");
  const verified = verifySessionToken(token);
  assert.equal(verified.uid, "u-123");
  assert.equal(verified.email, "googleuser@gmail.com");
  assert.equal(verified.provider, "google");

  // Tampered token fails
  assert.equal(verifySessionToken(`${token}tampered`), null);
});

test("Existing email/password login and /auth/google CSRF/token validation work on Express server", async () => {
  const testPort = 5059;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const usersPath = path.join(serverDir, "users.json");
  const usersBackup = fs.readFileSync(usersPath, "utf8");

  const serverProc = spawn(process.execPath, ["server.js"], {
    cwd: serverDir,
    env: { ...process.env, PORT: String(testPort), GOOGLE_CLIENT_ID: EXPECTED_AUDIENCE },
    stdio: "ignore",
  });

  for (let i = 0; i < 20; i += 1) {
    try {
      const probe = await fetch(`http://localhost:${testPort}/`);
      if (probe.ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  try {
    // 1. CSRF check rejects missing X-Requested-With and disallowed origin
    const csrfRes = await fetch(`http://localhost:${testPort}/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "abc", role: "member" }),
    });
    assert.equal(csrfRes.status, 403);

    // 2. Invalid ID token rejected by real endpoint
    const invalidRes = await fetch(`http://localhost:${testPort}/auth/google`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: JSON.stringify({ idToken: "invalid.google.token.value.1234567890", role: "member" }),
    });
    assert.equal(invalidRes.status, 401);

    // 3. Existing email/password registration & login continue working and return sessionToken
    const uniqueEmail = `test-local-${Date.now()}@gmail.com`;
    const regRes = await fetch(`http://localhost:${testPort}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Local Tester",
        email: uniqueEmail,
        password: "password123",
        role: "member",
      }),
    });
    assert.equal(regRes.status, 201);

    const loginRes = await fetch(`http://localhost:${testPort}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: uniqueEmail,
        password: "password123",
        role: "member",
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginData = await loginRes.json();
    assert.equal(loginData.success, true);
    assert.ok(loginData.sessionToken);

    // 4. Worker registration rejects unrelated and lookalike domains, accepts @bitsathy.ac.in, and login works
    const badWorkerReg = await fetch(`http://localhost:${testPort}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Invalid Worker",
        email: `worker-${Date.now()}@bitsathy.ac.in.example.com`,
        password: "password123",
        role: "worker",
      }),
    });
    assert.equal(badWorkerReg.status, 400);
    const badWorkerData = await badWorkerReg.json();
    assert.ok(badWorkerData.message.includes("@bitsathy.ac.in"));

    const workerEmail = `test-worker-${Date.now()}@BITSATHY.AC.IN`;
    const workerReg = await fetch(`http://localhost:${testPort}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Valid Worker",
        email: workerEmail,
        password: "password123",
        role: "worker",
      }),
    });
    assert.equal(workerReg.status, 201);

    const workerLogin = await fetch(`http://localhost:${testPort}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: workerEmail.toLowerCase(),
        password: "password123",
        role: "worker",
      }),
    });
    assert.equal(workerLogin.status, 200);
    const workerLoginData = await workerLogin.json();
    assert.equal(workerLoginData.success, true);
    assert.equal(workerLoginData.user.role, "worker");
    assert.ok(workerLoginData.sessionToken);
  } finally {
    serverProc.kill();
    fs.writeFileSync(usersPath, usersBackup, "utf8");
  }
});
