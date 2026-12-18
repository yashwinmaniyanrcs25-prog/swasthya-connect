import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { createSessionToken } from "../services/sessionService.js";

test("Feedback & Complaints Management and Family Health Profiles end-to-end", async () => {
  const testPort = 5079;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

  const filesToBackup = [
    "users.json",
    "facilities.json",
    "health_records.json",
    "reports.json",
    "notifications.json",
    "feedback_complaints.json",
    "family_profiles.json",
    "family_sharing_invitations.json",
    "family_access_permissions.json",
  ];

  const backups = {};
  for (const f of filesToBackup) {
    const fp = path.join(serverDir, f);
    backups[f] = fs.existsSync(fp) ? fs.readFileSync(fp, "utf8") : null;
  }

  for (const f of filesToBackup) {
    if (f !== "users.json") {
      fs.writeFileSync(path.join(serverDir, f), JSON.stringify([], null, 2));
    }
  }

  // Ensure Member A & Member B exist in users.json for family invitation lookup
  const existingUsers = JSON.parse(fs.readFileSync(path.join(serverDir, "users.json"), "utf8"));
  const testUsers = [
    ...existingUsers,
    {
      id: "member-p3-a",
      name: "Member Alpha",
      email: "alpha-p3@gmail.com",
      role: "member",
      password: null,
    },
    {
      id: "member-p3-b",
      name: "Member Beta",
      email: "beta-p3@gmail.com",
      role: "member",
      password: null,
    },
  ];
  fs.writeFileSync(path.join(serverDir, "users.json"), JSON.stringify(testUsers, null, 2));

  // Seed health records and reports for Member Beta to verify granular consent filtering
  fs.writeFileSync(
    path.join(serverDir, "health_records.json"),
    JSON.stringify(
      [
        {
          id: "hr-beta-1",
          userId: "member-p3-b",
          type: "measurement",
          title: "Beta Blood Sugar",
          value: "95 mg/dL",
          createdAt: "2026-12-08T09:00:00.000Z",
        },
      ],
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(serverDir, "reports.json"),
    JSON.stringify(
      [
        {
          id: "rep-beta-1",
          userId: "member-p3-b",
          title: "Beta Private Report",
          location: "Town",
          category: "concern",
          status: "new",
          createdAt: "2026-12-08T10:00:00.000Z",
        },
      ],
      null,
      2
    )
  );

  const testSecret = "phase3-test-secret-123";
  process.env.SESSION_SECRET = testSecret;

  const mongoStateFile = path.join(os.tmpdir(), `swasthya-p3-mongo-${Date.now()}.json`);
  const startServer = () =>
    spawn(process.execPath, ["server.js"], {
      cwd: serverDir,
      env: {
        ...process.env,
        PORT: String(testPort),
        SESSION_SECRET: testSecret,
        MONGODB_TEST_STATE_FILE: mongoStateFile,
        MONGODB_TEST_SEED_USERS: JSON.stringify([
          { id: "worker-p3-1", name: "Worker P3", email: "worker@bitsathy.ac.in", role: "worker", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
          { id: "member-p3-a", name: "Member P3 A", email: "alpha-p3@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
          { id: "member-p3-b", name: "Member P3 B", email: "beta-p3@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        ]),
      },
      stdio: "ignore",
    });

  let serverProc = startServer();

  const waitReady = async () => {
    for (let i = 0; i < 30; i += 1) {
      try {
        const probe = await fetch(`http://localhost:${testPort}/`);
        if (probe.ok) break;
      } catch {
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  };
  await waitReady();

  const workerToken = createSessionToken({
    id: "worker-p3-1",
    email: "worker@bitsathy.ac.in",
    role: "worker",
    authProvider: "local",
  });
  const memberAToken = createSessionToken({
    id: "member-p3-a",
    email: "alpha-p3@gmail.com",
    role: "member",
    authProvider: "local",
  });
  const memberBToken = createSessionToken({
    id: "member-p3-b",
    email: "beta-p3@gmail.com",
    role: "member",
    authProvider: "local",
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
    // Seed a facility
    const facRes = await api("/api/facilities", {
      method: "POST",
      token: workerToken,
      body: {
        name: "Gandhipuram PHC",
        location: "Coimbatore",
        type: "PHC",
        phone: "0422-2223344",
      },
    });
    assert.equal(facRes.status, 201);
    const facilityId = facRes.json.facility.id;

    // ==========================================
    // PART A: FEEDBACK & COMPLAINTS
    // ==========================================

    // 1. Member A submits feedback and a formal complaint
    const fbRes = await api("/api/feedback-complaints", {
      method: "POST",
      token: memberAToken,
      body: {
        facilityId,
        type: "feedback",
        category: "service_quality",
        title: "Helpful pharmacy staff",
        description: "Quick counter service today.",
      },
    });
    assert.equal(fbRes.status, 201);

    const compRes = await api("/api/feedback-complaints", {
      method: "POST",
      token: memberAToken,
      body: {
        memberId: "spoofed-user",
        facilityId,
        type: "complaint",
        category: "waiting_time",
        title: "Long waiting queue",
        description: "Waited over 2 hours in outpatient queue.",
      },
    });
    assert.equal(compRes.status, 201);
    assert.equal(compRes.json.item.memberId, "member-p3-a");
    assert.equal(compRes.json.item.status, "Submitted");
    const complaintId = compRes.json.item.id;

    // 2. Member B cannot view Member A's complaint
    const listB = await api("/api/feedback-complaints", { token: memberBToken });
    assert.equal(listB.status, 200);
    assert.equal(listB.json.items.length, 0);

    const viewByB = await api(`/api/feedback-complaints/${complaintId}`, { token: memberBToken });
    assert.equal(viewByB.status, 403);

    // 3. Worker reviews, requests info, member responds, worker resolves with mandatory note
    const underRev = await api(`/api/feedback-complaints/${complaintId}`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Under Review" },
    });
    assert.equal(underRev.status, 200);

    const reqInfo = await api(`/api/feedback-complaints/${complaintId}`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Awaiting Member Response" },
    });
    assert.equal(reqInfo.status, 200);

    const memberFollowUp = await api(`/api/feedback-complaints/${complaintId}/responses`, {
      method: "POST",
      token: memberAToken,
      body: { message: "Happened between 10 AM and 12 PM." },
    });
    assert.equal(memberFollowUp.status, 201);
    assert.equal(memberFollowUp.json.item.status, "Under Review");
    assert.equal(memberFollowUp.json.item.responses.length, 1);

    // Resolve without note fails
    const resolveNoNote = await api(`/api/feedback-complaints/${complaintId}`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Resolved", resolutionNote: "" },
    });
    assert.equal(resolveNoNote.status, 400);

    const resolveOk = await api(`/api/feedback-complaints/${complaintId}`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Resolved", resolutionNote: "Added an extra triage desk." },
    });
    assert.equal(resolveOk.status, 200);
    assert.equal(resolveOk.json.item.status, "Resolved");
    assert.ok(resolveOk.json.item.statusHistory.length >= 4);

    // Invalid transition after Resolved -> Under Review fails
    const invalidTrans = await api(`/api/feedback-complaints/${complaintId}`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Under Review" },
    });
    assert.equal(invalidTrans.status, 400);

    // Rejection requires reason
    const comp2 = await api("/api/feedback-complaints", {
      method: "POST",
      token: memberAToken,
      body: {
        facilityId,
        type: "complaint",
        category: "other",
        title: "Test rejection",
        description: "Testing mandatory rejection reason.",
      },
    });
    const rejectNoReason = await api(`/api/feedback-complaints/${comp2.json.item.id}`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Rejected", rejectionReason: "" },
    });
    assert.equal(rejectNoReason.status, 400);

    // ==========================================
    // PART B: FAMILY HEALTH PROFILES & CONSENT
    // ==========================================

    // 1. Unauthorized member cannot create facilities
    const memberFacAttempt = await api("/api/facilities", {
      method: "POST",
      token: memberAToken,
      body: {
        name: "Unauthorized Clinic",
        location: "Nowhere",
        type: "Clinic",
        phone: "1234567890",
      },
    });
    assert.equal(memberFacAttempt.status, 403);

    // 2. Guardian minor profile requires guardianConfirmed: true
    const badMinor = await api("/api/family-profiles", {
      method: "POST",
      token: memberAToken,
      body: {
        displayName: "Child One",
        relationship: "Child",
        profileType: "guardian_minor",
        guardianConfirmed: false,
      },
    });
    assert.equal(badMinor.status, 400);

    // 3. DOB validation rejects 0200-12-12, impossible leap day, and future dates
    for (const invalidDob of ["0200-12-12", "1899-12-31", "2023-02-29", "2099-01-01"]) {
      const badDobRes = await api("/api/family-profiles", {
        method: "POST",
        token: memberAToken,
        body: {
          displayName: "DOB Test",
          relationship: "Other",
          dateOfBirth: invalidDob,
          profileType: "unlinked",
        },
      });
      assert.equal(badDobRes.status, 400);
    }

    const goodMinor = await api("/api/family-profiles", {
      method: "POST",
      token: memberAToken,
      body: {
        displayName: "Child One",
        relationship: "Child",
        profileType: "guardian_minor",
        guardianConfirmed: true,
      },
    });
    assert.equal(goodMinor.status, 201);
    assert.equal(goodMinor.json.profile.profileType, "guardian_minor");

    // 2. Member A creates an unlinked adult profile, edits it, and cannot access records without consent
    const adultProf = await api("/api/family-profiles", {
      method: "POST",
      token: memberAToken,
      body: {
        displayName: "Beta Sibling",
        relationship: "Sibling",
        profileType: "unlinked",
      },
    });
    assert.equal(adultProf.status, 201);
    const adultProfId = adultProf.json.profile.id;

    const editProf = await api(`/api/family-profiles/${adultProfId}`, {
      method: "PATCH",
      token: memberAToken,
      body: { displayName: "Beta Brother" },
    });
    assert.equal(editProf.status, 200);
    assert.equal(editProf.json.profile.displayName, "Beta Brother");

    // Family relationship alone does NOT grant access to records
    const noConsentRead = await api(`/api/family-profiles/${adultProfId}/shared-health-records`, {
      token: memberAToken,
    });
    assert.equal(noConsentRead.status, 403);

    // Member B cannot access Member A's profiles
    const listProfB = await api("/api/family-profiles", { token: memberBToken });
    assert.equal(listProfB.status, 200);
    assert.equal(listProfB.json.profiles.length, 0);

    // 3. Self-invitation is rejected
    const selfInv = await api(`/api/family-profiles/${adultProfId}/invitations`, {
      method: "POST",
      token: memberAToken,
      body: { invitedEmail: "alpha-p3@gmail.com" },
    });
    assert.equal(selfInv.status, 400);

    // 4. Send valid invitation to Member Beta
    const sendInv = await api(`/api/family-profiles/${adultProfId}/invitations`, {
      method: "POST",
      token: memberAToken,
      body: { invitedEmail: "beta-p3@gmail.com" },
    });
    assert.equal(sendInv.status, 201);
    const invId = sendInv.json.invitation.id;

    // Member A (sender) cannot accept their own sent invitation
    const wrongAccept = await api(`/api/family-invitations/${invId}/respond`, {
      method: "PATCH",
      token: memberAToken,
      body: { action: "accept", approvedCategories: ["health_records"] },
    });
    assert.equal(wrongAccept.status, 403);

    // Member Beta accepts with ONLY health_records (not reports!)
    const betaAccept = await api(`/api/family-invitations/${invId}/respond`, {
      method: "PATCH",
      token: memberBToken,
      body: { action: "accept", approvedCategories: ["health_records"] },
    });
    assert.equal(betaAccept.status, 200);
    const permissionId = betaAccept.json.permission.id;

    // Replay of accepted invitation is rejected
    const replayInv = await api(`/api/family-invitations/${invId}/respond`, {
      method: "PATCH",
      token: memberBToken,
      body: { action: "accept", approvedCategories: ["health_records", "reports"] },
    });
    assert.equal(replayInv.status, 409);

    // 5. Member A reads shared health records -> gets ONLY healthRecords, NOT reports
    const sharedRes = await api(`/api/family-profiles/${adultProfId}/shared-health-records`, {
      token: memberAToken,
    });
    assert.equal(sharedRes.status, 200);
    assert.equal(sharedRes.json.sharedData.healthRecords.length, 1);
    assert.equal("reports" in sharedRes.json.sharedData, false);

    // Owner cannot escalate permissions
    const escalateRes = await api(`/api/family-profiles/${adultProfId}/sharing-permissions`, {
      method: "PATCH",
      token: memberAToken,
      body: { allowedCategories: ["health_records", "reports"] },
    });
    assert.equal(escalateRes.status, 403);

    // 6. Member Beta revokes consent -> immediate loss of access
    const revokeRes = await api(
      `/api/family-profiles/${adultProfId}/sharing-permissions/${permissionId}`,
      { method: "DELETE", token: memberBToken }
    );
    assert.equal(revokeRes.status, 200);

    const afterRevoke = await api(`/api/family-profiles/${adultProfId}/shared-health-records`, {
      token: memberAToken,
    });
    assert.equal(afterRevoke.status, 403);

    // 7. Expired invitation is rejected
    const expiredInvId = "finv-expired-test";
    const expiredRecord = {
      id: expiredInvId,
      profileId: adultProfId,
      profileName: "Beta Brother",
      relationship: "Sibling",
      ownerMemberId: "member-p3-a",
      ownerName: "Member Alpha",
      invitedUserId: "member-p3-b",
      invitedEmail: "beta-p3@gmail.com",
      status: "pending",
      expiresAt: new Date(Date.now() - 60000).toISOString(),
      createdAt: new Date(Date.now() - 120000).toISOString(),
    };
    const stateObj = fs.existsSync(mongoStateFile)
      ? JSON.parse(fs.readFileSync(mongoStateFile, "utf8"))
      : {};
    stateObj.family_sharing_invitations = [
      ...(stateObj.family_sharing_invitations || []),
      expiredRecord,
    ];
    fs.writeFileSync(mongoStateFile, JSON.stringify(stateObj));
    serverProc.kill();
    await new Promise((r) => setTimeout(r, 200));
    serverProc = startServer();
    await waitReady();

    const expiredResp = await api(`/api/family-invitations/${expiredInvId}/respond`, {
      method: "PATCH",
      token: memberBToken,
      body: { action: "accept", approvedCategories: ["health_records"] },
    });
    assert.equal(expiredResp.status, 410);

    // 8. Delete minor profile
    const delMinor = await api(`/api/family-profiles/${goodMinor.json.profile.id}`, {
      method: "DELETE",
      token: memberAToken,
    });
    assert.equal(delMinor.status, 200);
  } finally {
    serverProc.kill();
    if (fs.existsSync(mongoStateFile)) {
      try {
        fs.unlinkSync(mongoStateFile);
      } catch {
        // ignore cleanup
      }
    }
    for (const f of filesToBackup) {
      const fp = path.join(serverDir, f);
      if (backups[f] !== null) {
        fs.writeFileSync(fp, backups[f]);
      } else if (fs.existsSync(fp)) {
        fs.unlinkSync(fp);
      }
    }
  }
});
