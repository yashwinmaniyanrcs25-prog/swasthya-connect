import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { authenticateGoogleUser, GoogleAuthError } from "../services/googleAuthService.js";
import { bootstrapAdminAccount } from "../services/adminBootstrapService.js";

const SERVER_DIR = path.resolve("Server");
const USERS_FILE = path.join(SERVER_DIR, "users.json");

async function startTestServer(port, envOverrides = {}) {
  const child = spawn(process.execPath, ["server.js"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "test",
      SESSION_SECRET: "test-dual-auth-secret-1234567890",
      WORKER_REQUIRE_APPROVAL: "true",
      ...envOverrides,
    },
    stdio: "ignore",
  });

  for (let i = 0; i < 30; i += 1) {
    try {
      const probe = await fetch(`http://localhost:${port}/`);
      if (probe.ok) return child;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  child.kill();
  throw new Error("Timed out starting test server");
}

test("Dual authentication for Member, Worker, and Admin (manual + Google + approval + security)", async () => {
  const originalUsersRaw = fs.existsSync(USERS_FILE) ? fs.readFileSync(USERS_FILE, "utf8") : "[]";
  const port = 5199;
  const baseUrl = `http://localhost:${port}`;
  let serverProc = null;

  try {
    const adminPasswordHash = await bcrypt.hash("AdminPass#2026", 10);
    const workerPasswordHash = await bcrypt.hash("WorkerPass#2026", 10);

    const seededUsers = [
      {
        id: "admin-1",
        name: "Provisioned Admin",
        email: "admin@swasthyaconnect.org",
        password: adminPasswordHash,
        role: "admin",
        accountStatus: "active",
        allowGoogleSignIn: true,
        googleSub: "admin-google-sub-001",
        authProvider: "dual",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "worker-approved-1",
        name: "Approved Worker",
        email: "approved.worker@bitsathy.ac.in",
        password: workerPasswordHash,
        role: "worker",
        accountStatus: "active",
        approvalStatus: "approved",
        authProvider: "local",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "member-google-only-1",
        name: "Google Only Member",
        email: "googleonly.member@gmail.com",
        password: null,
        role: "member",
        accountStatus: "active",
        googleSub: "member-google-sub-001",
        authProvider: "google",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    fs.writeFileSync(USERS_FILE, JSON.stringify(seededUsers, null, 2));

    serverProc = await startTestServer(port);

    // 1. Member manual registration + duplicate rejection + manual login
    const regMember = await fetch(`${baseUrl}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "New Member",
        email: "new.member@gmail.com",
        password: "MemberPass#2026",
        role: "member",
      }),
    });
    assert.equal(regMember.status, 201);
    const regMemberJson = await regMember.json();
    assert.equal(regMemberJson.success, true);
    assert.equal(regMemberJson.user.password, undefined);

    const dupMember = await fetch(`${baseUrl}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "New Member",
        email: "new.member@gmail.com",
        password: "MemberPass#2026",
        role: "member",
      }),
    });
    assert.equal(dupMember.status, 409);

    const loginMember = await fetch(`${baseUrl}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "new.member@gmail.com",
        password: "MemberPass#2026",
        role: "member",
      }),
    });
    assert.equal(loginMember.status, 200);
    const loginMemberJson = await loginMember.json();
    assert.ok(loginMemberJson.sessionToken);
    assert.equal(loginMemberJson.user.password, undefined);
    const profileRes = await fetch(`${baseUrl}/api/users/profile`, {
      headers: { Authorization: `Bearer ${loginMemberJson.sessionToken}` },
    });
    assert.equal(profileRes.status, 200);
    const profileJson = await profileRes.json();
    assert.equal(profileJson.profile?.role || profileJson.user?.role || profileJson.role, "member");

    // 2. Invalid password & unknown email rejection
    const badPass = await fetch(`${baseUrl}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "new.member@gmail.com",
        password: "WrongPassword",
        role: "member",
      }),
    });
    assert.equal(badPass.status, 401);

    const unknownEmail = await fetch(`${baseUrl}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "nobody@gmail.com",
        password: "MemberPass#2026",
        role: "member",
      }),
    });
    assert.equal(unknownEmail.status, 401);

    // 3. Google-only member gets PASSWORD_NOT_SET (not Google-only lock message) & can set password
    const googleOnlyManual = await fetch(`${baseUrl}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "googleonly.member@gmail.com",
        password: "SomePassword123",
        role: "member",
      }),
    });
    assert.equal(googleOnlyManual.status, 401);
    const googleOnlyJson = await googleOnlyManual.json();
    assert.equal(googleOnlyJson.code, "PASSWORD_NOT_SET");
    assert.ok(!googleOnlyJson.message.includes("Please click Continue with Google"));

    // 3b. Existing Google-only account can set password via /auth/set-password and then log in manually
    const existingGoogleUser = seededUsers.find((u) => u.email === "googleonly.member@gmail.com");
    process.env.SESSION_SECRET = "test-dual-auth-secret-1234567890";
    const { createSessionToken } = await import("../services/sessionService.js");
    const googleSessionToken = createSessionToken({
      id: existingGoogleUser.id,
      email: existingGoogleUser.email,
      role: existingGoogleUser.role,
      authProvider: "google",
    });
    const setPwRes = await fetch(`${baseUrl}/auth/set-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${googleSessionToken}`,
      },
      body: JSON.stringify({ newPassword: "LinkedPassword#2026" }),
    });
    assert.equal(setPwRes.status, 200);
    const setPwJson = await setPwRes.json();
    assert.equal(setPwJson.authProvider, "dual");

    const dualManualLogin = await fetch(`${baseUrl}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "googleonly.member@gmail.com",
        password: "LinkedPassword#2026",
        role: "member",
      }),
    });
    assert.equal(dualManualLogin.status, 200);
    const dualManualJson = await dualManualLogin.json();
    assert.equal(dualManualJson.user.id, existingGoogleUser.id);
    assert.equal(dualManualJson.user.authProvider, "dual");

    // 4. Health Worker approval restriction + approved worker manual login
    const regWorker = await fetch(`${baseUrl}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Pending Worker",
        email: "pending.worker@bitsathy.ac.in",
        password: "WorkerPass#2026",
        role: "worker",
      }),
    });
    assert.equal(regWorker.status, 201);

    const pendingWorkerLogin = await fetch(`${baseUrl}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "pending.worker@bitsathy.ac.in",
        password: "WorkerPass#2026",
        role: "worker",
      }),
    });
    assert.equal(pendingWorkerLogin.status, 403);

    const approvedWorkerLogin = await fetch(`${baseUrl}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "approved.worker@bitsathy.ac.in",
        password: "WorkerPass#2026",
        role: "worker",
      }),
    });
    assert.equal(approvedWorkerLogin.status, 200);

    // 5. Public Admin registration blocked; provisioned Admin manual login succeeds
    const regAdmin = await fetch(`${baseUrl}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Fake Admin",
        email: "fakeadmin@gmail.com",
        password: "AdminPass#2026",
        role: "admin",
      }),
    });
    assert.equal(regAdmin.status, 400);

    const adminManualLogin = await fetch(`${baseUrl}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "admin@swasthyaconnect.org",
        password: "AdminPass#2026",
        role: "admin",
      }),
    });
    assert.equal(adminManualLogin.status, 200);
    const adminManualJson = await adminManualLogin.json();
    assert.equal(adminManualJson.user.role, "admin");

    // 6. Logout endpoint
    const logoutRes = await fetch(`${baseUrl}/auth/logout`, { method: "POST" });
    assert.equal(logoutRes.status, 200);

    // 7. Provisioned Admin Google Auth works; unprovisioned Admin Google Auth is blocked
    let memStore = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
    const adminGoogleOk = await authenticateGoogleUser({
      payload: {
        sub: "admin-google-sub-001",
        email: "admin@swasthyaconnect.org",
        name: "Provisioned Admin",
        emailVerified: true,
      },
      role: "admin",
      getUsers: () => memStore,
      saveUsers: (next) => {
        memStore = next;
      },
    });
    assert.equal(adminGoogleOk.isNewUser, false);
    assert.equal(adminGoogleOk.user.role, "admin");

    await assert.rejects(
      () =>
        authenticateGoogleUser({
          payload: {
            sub: "unprovisioned-admin-sub",
            email: "randomadmin@gmail.com",
            name: "Random Admin",
            emailVerified: true,
          },
          role: "admin",
          getUsers: () => memStore,
          saveUsers: (next) => {
            memStore = next;
          },
        }),
      (err) => err instanceof GoogleAuthError && err.statusCode === 403 && err.code === "ADMIN_PROVISION_REQUIRED"
    );
  } finally {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
    }
    fs.writeFileSync(USERS_FILE, originalUsersRaw);
  }
});

test("Admin created via bootstrapAdminAccount (create:admin) provisions in MongoDB without modifying users.json", async () => {
  process.env.NODE_ENV = "test";
  const originalUsersRaw = fs.existsSync(USERS_FILE) ? fs.readFileSync(USERS_FILE, "utf8") : "[]";
  const testEmail = `bootstrap.admin.${Date.now()}@swasthyaconnect.org`;

  const createdAdmin = await bootstrapAdminAccount({
    name: "Bootstrap Admin",
    email: `  ${testEmail.toUpperCase()} `,
    password: "BootstrapAdmin#2026",
  });

  assert.equal(createdAdmin.role, "admin");
  assert.equal(createdAdmin.email, testEmail);
  assert.equal(createdAdmin.accountStatus, "active");

  // Duplicate normalized email is rejected by MongoDB user repository
  await assert.rejects(
    () =>
      bootstrapAdminAccount({
        name: "Duplicate Admin",
        email: testEmail.toUpperCase(),
        password: "AnotherStrongPassword#1",
      }),
    /already exists/i
  );

  // JSON source file remains completely unchanged
  const currentUsersRaw = fs.existsSync(USERS_FILE) ? fs.readFileSync(USERS_FILE, "utf8") : "[]";
  assert.equal(currentUsersRaw, originalUsersRaw);
});
