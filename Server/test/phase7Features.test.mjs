import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { bootstrapAdminAccount } from "../services/adminBootstrapService.js";
import { createSessionToken } from "../services/sessionService.js";

test("Admin Dashboard & Community Health Awareness end-to-end", async () => {
  const testPort = 5083;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const mongoStateFile = path.join(os.tmpdir(), `swasthya-p7-mongo-${Date.now()}.json`);
  process.env.MONGODB_TEST_STATE_FILE = mongoStateFile;

  const filesToBackup = [
    path.join(serverDir, "users.json"),
    path.join(serverDir, "facilities.json"),
    path.join(serverDir, "notifications.json"),
    path.join(serverDir, "data", "health_education_articles.json"),
    path.join(serverDir, "data", "health_awareness_campaigns.json"),
    path.join(serverDir, "data", "health_campaign_registrations.json"),
    path.join(serverDir, "data", "admin_audit_logs.json"),
  ];

  const backups = {};
  for (const fp of filesToBackup) {
    backups[fp] = fs.existsSync(fp) ? fs.readFileSync(fp, "utf8") : null;
  }

  for (const fp of filesToBackup) {
    if (!fp.endsWith("users.json") && !fp.endsWith("health_education_articles.json")) {
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      fs.writeFileSync(fp, JSON.stringify([], null, 2));
    }
  }

  const usersPath = path.join(serverDir, "users.json");
  const existingUsers = JSON.parse(fs.readFileSync(usersPath, "utf8"));
  const testUsers = [
    ...existingUsers,
    {
      id: "member-p7-a",
      name: "Member P7 A",
      email: "memberp7a@gmail.com",
      role: "member",
      accountStatus: "active",
      password: null,
    },
    {
      id: "member-p7-b",
      name: "Member P7 B",
      email: "memberp7b@gmail.com",
      role: "member",
      accountStatus: "active",
      password: null,
    },
    {
      id: "worker-p7-pending",
      name: "Pending Worker",
      email: "pendingworker@bitsathy.ac.in",
      role: "worker",
      accountStatus: "active",
      approvalStatus: "pending",
      password: null,
    },
    {
      id: "worker-p7-other",
      name: "Other Approved Worker",
      email: "otherworker@bitsathy.ac.in",
      role: "worker",
      accountStatus: "active",
      approvalStatus: "approved",
      password: null,
    },
  ];
  fs.writeFileSync(usersPath, JSON.stringify(testUsers, null, 2));

  const adminEmail = `admin-p7-${Date.now()}@bitsathy.ac.in`;
  const adminPassword = "StrongAdminPassword123!";
  const createdAdmin = await bootstrapAdminAccount({
    name: "Test Admin",
    email: adminEmail,
    password: adminPassword,
    usersFile: usersPath,
  });
  assert.equal(createdAdmin.role, "admin");

  // Duplicate / privilege escalation blocked
  await assert.rejects(() =>
    bootstrapAdminAccount({
      name: "Dup Admin",
      email: "memberp7a@gmail.com",
      password: adminPassword,
      usersFile: usersPath,
    })
  );

  const testSecret = "phase7-test-secret-key-123456";
  process.env.SESSION_SECRET = testSecret;

  const serverProc = spawn(process.execPath, ["server.js"], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(testPort),
      SESSION_SECRET: testSecret,
      MONGODB_TEST_STATE_FILE: mongoStateFile,
      MONGODB_TEST_SEED_USERS: JSON.stringify(testUsers),
    },
    stdio: "ignore",
  });

  for (let i = 0; i < 25; i += 1) {
    try {
      const probe = await fetch(`http://localhost:${testPort}/health`);
      if (probe.ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  const memberAToken = createSessionToken({
    id: "member-p7-a",
    email: "memberp7a@gmail.com",
    role: "member",
  });
  const memberBToken = createSessionToken({
    id: "member-p7-b",
    email: "memberp7b@gmail.com",
    role: "member",
  });
  const pendingWorkerToken = createSessionToken({
    id: "worker-p7-pending",
    email: "pendingworker@bitsathy.ac.in",
    role: "worker",
  });
  const otherWorkerToken = createSessionToken({
    id: "worker-p7-other",
    email: "otherworker@bitsathy.ac.in",
    role: "worker",
  });

  const api = async (urlPath, { method = "GET", token = "", body } = {}) => {
    const res = await fetch(`http://localhost:${testPort}${urlPath}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  try {
    // 1. Public registration cannot create admin
    const regAdmin = await api("/register", {
      method: "POST",
      body: { name: "Hacker", email: "hack@bitsathy.ac.in", password: "password123", role: "admin" },
    });
    assert.equal(regAdmin.status, 400);

    // 2. Admin login succeeds
    const adminLogin = await api("/login", {
      method: "POST",
      body: { email: adminEmail, password: adminPassword, role: "admin" },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.json.sessionToken;
    assert.ok(adminToken);

    // 3. Member & Worker cannot access Admin APIs
    assert.equal((await api("/api/admin/overview", { token: memberAToken })).status, 403);
    assert.equal((await api("/api/admin/overview", { token: otherWorkerToken })).status, 403);
    assert.equal((await api("/api/admin/audit-logs", { token: memberAToken })).status, 403);

    // 4. Pending worker blocked until Admin approves
    const blockedWorker = await api("/api/facilities", {
      method: "POST",
      token: pendingWorkerToken,
      body: { name: "Test PHC", location: "Town", type: "PHC", phone: "1234567" },
    });
    assert.equal(blockedWorker.status, 403);

    const approveWorker = await api("/api/admin/workers/worker-p7-pending/approval", {
      method: "PATCH",
      token: adminToken,
      body: { approvalStatus: "approved" },
    });
    assert.equal(approveWorker.status, 200);

    // Approved worker can now create facility -> Admin verifies it
    const facRes = await api("/api/facilities", {
      method: "POST",
      token: pendingWorkerToken,
      body: { name: "Verified PHC", location: "RS Puram", type: "PHC", phone: "0422-2541111" },
    });
    assert.equal(facRes.status, 201);
    const facilityId = facRes.json.facility.id;

    const verifyFac = await api(`/api/admin/facilities/${facilityId}/verify`, {
      method: "PATCH",
      token: adminToken,
      body: { verificationStatus: "verified", isActive: true },
    });
    assert.equal(verifyFac.status, 200);
    assert.equal(verifyFac.json.facility.verificationStatus, "verified");

    // 5. Education draft -> publish -> archive visibility
    const draftArt = await api("/api/admin/education", {
      method: "POST",
      token: adminToken,
      body: {
        category: "General Health",
        sourceOrganization: "WHO",
        referenceLinks: [{ label: "WHO", url: "https://www.who.int/" }],
        status: "draft",
        en: { title: "Draft Only Guide", content: ["Draft paragraph."] },
      },
    });
    assert.equal(draftArt.status, 201);
    const artId = draftArt.json.article.id;

    const pubBefore = await api("/api/health-education");
    assert.equal(pubBefore.json.articles.some((a) => a.id === artId), false);

    await api(`/api/admin/education/${artId}`, {
      method: "PATCH",
      token: adminToken,
      body: { status: "published" },
    });
    const pubAfter = await api("/api/health-education");
    assert.equal(pubAfter.json.articles.some((a) => a.id === artId), true);

    await api(`/api/admin/education/${artId}`, {
      method: "PATCH",
      token: adminToken,
      body: { status: "archived" },
    });
    const pubArchived = await api("/api/health-education");
    assert.equal(pubArchived.json.articles.some((a) => a.id === artId), false);

    // 6. Community Health Awareness Campaign + Capacity + Worker Authorization
    const campgRes = await api("/api/admin/campaigns", {
      method: "POST",
      token: adminToken,
      body: {
        title: "Diabetes Awareness Drive",
        description: "Community screening & awareness session.",
        category: "Diabetes Awareness",
        startDate: "2026-12-20",
        endDate: "2026-12-21",
        venue: "Town Hall",
        address: "Main Road, Coimbatore",
        organizer: "SwasthyaConnect",
        capacity: 1,
        assignedWorkerId: "worker-p7-pending",
        status: "Published",
      },
    });
    assert.equal(campgRes.status, 201);
    const campgId = campgRes.json.campaign.id;

    // Member A registers, duplicate blocked, Member B blocked at capacity=1
    const regA = await api(`/api/campaigns/${campgId}/register`, {
      method: "POST",
      token: memberAToken,
    });
    assert.equal(regA.status, 201);
    const regAId = regA.json.registration.id;

    const dupA = await api(`/api/campaigns/${campgId}/register`, {
      method: "POST",
      token: memberAToken,
    });
    assert.equal(dupA.status, 409);

    const fullB = await api(`/api/campaigns/${campgId}/register`, {
      method: "POST",
      token: memberBToken,
    });
    assert.equal(fullB.status, 409);

    // Authorized worker marks attendance; unauthorized worker blocked (403)
    const unauthAtt = await api(`/api/worker/campaigns/${campgId}/registrations/${regAId}`, {
      method: "PATCH",
      token: otherWorkerToken,
      body: { status: "attended" },
    });
    assert.equal(unauthAtt.status, 403);

    const authAtt = await api(`/api/worker/campaigns/${campgId}/registrations/${regAId}`, {
      method: "PATCH",
      token: pendingWorkerToken,
      body: { status: "attended" },
    });
    assert.equal(authAtt.status, 200);
    assert.equal(authAtt.json.registration.status, "attended");

    // Member A cancels -> Member B can now register
    const cancelA = await api(`/api/campaigns/${campgId}/register`, {
      method: "DELETE",
      token: memberAToken,
    });
    assert.equal(cancelA.status, 200);

    const regB = await api(`/api/campaigns/${campgId}/register`, {
      method: "POST",
      token: memberBToken,
    });
    assert.equal(regB.status, 201);

    // Admin overview & audit logs reflect real actions
    const ov = await api("/api/admin/overview", { token: adminToken });
    assert.equal(ov.status, 200);
    assert.ok(ov.json.metrics.publishedCampaigns >= 1);

    const logs = await api("/api/admin/audit-logs", { token: adminToken });
    assert.equal(logs.status, 200);
    assert.ok(logs.json.logs.length >= 4);
  } finally {
    serverProc.kill();
    for (const fp of filesToBackup) {
      if (backups[fp] !== null) {
        fs.writeFileSync(fp, backups[fp]);
      } else if (fs.existsSync(fp)) {
        fs.unlinkSync(fp);
      }
    }
  }
});
