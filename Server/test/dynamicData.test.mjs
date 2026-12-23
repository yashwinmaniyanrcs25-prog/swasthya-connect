import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createSessionToken } from "../services/sessionService.js";

test("Dynamic data endpoints enforce auth/roles, compute real stats from JSON, and persist CRUD", async () => {
  const testPort = 5071;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

  const filesToBackup = [
    "users.json",
    "facilities.json",
    "camps.json",
    "reports.json",
    "health_records.json",
    "notifications.json",
  ];

  const backups = {};
  for (const f of filesToBackup) {
    const fp = path.join(serverDir, f);
    backups[f] = fs.existsSync(fp) ? fs.readFileSync(fp, "utf8") : null;
  }

  // Start with clean empty data collections (and preserve users.json)
  for (const f of filesToBackup) {
    if (f !== "users.json") {
      fs.writeFileSync(path.join(serverDir, f), JSON.stringify([], null, 2));
    }
  }

  const seedUsers = [
    { id: "worker-test-1", name: "Test Worker", email: "worker@bitsync.in", role: "worker", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
    { id: "member-test-a", name: "Member A", email: "membera@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
    { id: "member-test-b", name: "Member B", email: "memberb@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
  ];

  const serverProc = spawn(process.execPath, ["server.js"], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(testPort),
      SESSION_SECRET: "test-secret-key-123",
      MONGODB_TEST_SEED_USERS: JSON.stringify(seedUsers),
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

  const workerToken = createSessionToken({
    id: "worker-test-1",
    email: "worker@bitsync.in",
    role: "worker",
    authProvider: "local",
  });
  const memberAToken = createSessionToken({
    id: "member-test-a",
    email: "membera@gmail.com",
    role: "member",
    authProvider: "local",
  });
  const memberBToken = createSessionToken({
    id: "member-test-b",
    email: "memberb@gmail.com",
    role: "member",
    authProvider: "local",
  });

  // Ensure createSessionToken uses same secret via process.env in child? Wait:
  // Child has SESSION_SECRET="test-secret-key-123", so set it in current process too!
  process.env.SESSION_SECRET = "test-secret-key-123";
  const wToken = createSessionToken({
    id: "worker-test-1",
    email: "worker@bitsync.in",
    role: "worker",
    authProvider: "local",
  });
  const mAToken = createSessionToken({
    id: "member-test-a",
    email: "membera@gmail.com",
    role: "member",
    authProvider: "local",
  });
  const mBToken = createSessionToken({
    id: "member-test-b",
    email: "memberb@gmail.com",
    role: "member",
    authProvider: "local",
  });
  void workerToken;
  void memberAToken;
  void memberBToken;

  try {
    // 1. Empty database returns genuine 0 counts (no fabricated metrics)
    const emptyOv = await fetch(`http://localhost:${testPort}/api/dashboard/overview`).then((r) => r.json());
    assert.equal(emptyOv.success, true);
    assert.equal(emptyOv.overview.facilitiesCount, 0);
    assert.equal(emptyOv.overview.campsCount, 0);
    assert.equal(emptyOv.overview.reportsCount, 0);
    assert.equal(emptyOv.overview.areasCovered, 0);

    // 2. Unauthenticated access to protected routes returns 401
    for (const protectedPath of [
      "/api/dashboard/statistics",
      "/api/users/profile",
      "/api/reports",
      "/api/health-records",
      "/api/notifications",
      "/users",
    ]) {
      const unauthRes = await fetch(`http://localhost:${testPort}${protectedPath}`);
      assert.equal(unauthRes.status, 401, `Expected 401 for ${protectedPath}`);
    }

    // 3. Role restriction: member cannot create facilities or camps (403)
    const forbiddenFac = await fetch(`http://localhost:${testPort}/api/facilities`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mAToken}`,
      },
      body: JSON.stringify({
        name: "Unauthorized Clinic",
        location: "Test",
        type: "Clinic",
        phone: "1234567890",
      }),
    });
    assert.equal(forbiddenFac.status, 403);

    // 4. Worker creates facility -> overview stats update
    const createFacRes = await fetch(`http://localhost:${testPort}/api/facilities`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${wToken}`,
      },
      body: JSON.stringify({
        name: "Sathy PHC",
        location: "Sathyamangalam",
        type: "PHC",
        phone: "+91 90000 11111",
      }),
    });
    assert.equal(createFacRes.status, 201);
    const createdFac = await createFacRes.json();

    // Update facility status
    const patchFacRes = await fetch(
      `http://localhost:${testPort}/api/facilities/${createdFac.facility.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${wToken}`,
        },
        body: JSON.stringify({ status: "Limited" }),
      }
    );
    assert.equal(patchFacRes.status, 200);
    const patchedFac = await patchFacRes.json();
    assert.equal(patchedFac.facility.status, "Limited");

    // 5. Worker creates health camp
    const createCampRes = await fetch(`http://localhost:${testPort}/api/camps`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${wToken}`,
      },
      body: JSON.stringify({
        title: "Fever Screening Camp",
        location: "Bhavanisagar",
        date: "2026-12-20",
        time: "09:30 AM",
      }),
    });
    assert.equal(createCampRes.status, 201);

    // 6. Member A submits a report & personal health record; Member B cannot see them
    const createRepRes = await fetch(`http://localhost:${testPort}/api/reports`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mAToken}`,
      },
      body: JSON.stringify({
        title: "Water quality issue",
        location: "Erode",
        category: "concern",
      }),
    });
    assert.equal(createRepRes.status, 201);
    const createdRep = await createRepRes.json();

    const createHrRes = await fetch(`http://localhost:${testPort}/api/health-records`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mAToken}`,
      },
      body: JSON.stringify({
        type: "measurement",
        title: "Blood Pressure",
        value: "118/78 mmHg",
      }),
    });
    assert.equal(createHrRes.status, 201);

    const mBReports = await fetch(`http://localhost:${testPort}/api/reports`, {
      headers: { Authorization: `Bearer ${mBToken}` },
    }).then((r) => r.json());
    assert.equal(mBReports.reports.length, 0);

    const mBRecords = await fetch(`http://localhost:${testPort}/api/health-records`, {
      headers: { Authorization: `Bearer ${mBToken}` },
    }).then((r) => r.json());
    assert.equal(mBRecords.records.length, 0);

    // 7. Reject misplaced camp-named facility creation
    const campInFacRes = await fetch(`http://localhost:${testPort}/api/facilities`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${wToken}`,
      },
      body: JSON.stringify({
        name: "summer camp",
        location: "Somanur",
        type: "PHC",
        phone: "8877998800",
      }),
    });
    assert.equal(campInFacRes.status, 400);

    // 7b. Member cannot update concern status; Worker marks Under Review then Resolved
    const memberPatchDenied = await fetch(
      `http://localhost:${testPort}/api/reports/${createdRep.report.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${mAToken}`,
        },
        body: JSON.stringify({ status: "Resolved" }),
      }
    );
    assert.equal(memberPatchDenied.status, 403);

    const reviewRes = await fetch(
      `http://localhost:${testPort}/api/reports/${createdRep.report.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${wToken}`,
        },
        body: JSON.stringify({ status: "Under Review", workerNote: "Inspecting site" }),
      }
    );
    assert.equal(reviewRes.status, 200);
    assert.equal((await reviewRes.json()).report.status, "Under Review");

    const resolveRes = await fetch(
      `http://localhost:${testPort}/api/reports/${createdRep.report.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${wToken}`,
        },
        body: JSON.stringify({ status: "Resolved", workerNote: "Chlorination completed" }),
      }
    );
    assert.equal(resolveRes.status, 200);

    const mANotifs = await fetch(`http://localhost:${testPort}/api/notifications`, {
      headers: { Authorization: `Bearer ${mAToken}` },
    }).then((r) => r.json());
    assert.ok(mANotifs.notifications.some((n) => n.type === "report" && n.title.includes("Health Concern")));

    const updatedOv = await fetch(`http://localhost:${testPort}/api/dashboard/overview`).then((r) =>
      r.json()
    );
    assert.equal(updatedOv.overview.facilitiesCount, 1);
    assert.equal(updatedOv.overview.campsCount, 1);
    assert.equal(updatedOv.overview.reportsCount, 1);
    assert.equal(updatedOv.overview.areasCovered, 3);
    assert.equal(updatedOv.overview.healthStats.resolvedReports, 1);
    assert.equal(updatedOv.overview.healthStats.userMeasurements, 1);

    // 8. Delete facility -> count drops back to 0
    const delFacRes = await fetch(
      `http://localhost:${testPort}/api/facilities/${createdFac.facility.id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${wToken}` },
      }
    );
    assert.equal(delFacRes.status, 200);

    const afterDelOv = await fetch(`http://localhost:${testPort}/api/dashboard/overview`).then((r) =>
      r.json()
    );
    assert.equal(afterDelOv.overview.facilitiesCount, 0);
  } finally {
    serverProc.kill();
    for (const f of filesToBackup) {
      const fp = path.join(serverDir, f);
      if (backups[f] !== null) {
        fs.writeFileSync(fp, backups[f], "utf8");
      } else if (fs.existsSync(fp)) {
        fs.unlinkSync(fp);
      }
    }
  }
});
