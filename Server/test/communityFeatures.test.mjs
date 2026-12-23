import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createSessionToken } from "../services/sessionService.js";

function getFutureDateString(daysAhead = 3) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getPastDateString(daysAgo = 3) {
  const d = new Date(Date.now() - daysAgo * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

test("Appointment Requests & Health Camp Registration end-to-end", async () => {
  const testPort = 5075;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

  const filesToBackup = [
    "users.json",
    "facilities.json",
    "camps.json",
    "appointments.json",
    "camp_registrations.json",
    "notifications.json",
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

  const testSecret = "test-secret-key-123";
  process.env.SESSION_SECRET = testSecret;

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
      SESSION_SECRET: testSecret,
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
    // Unauthenticated requests must be rejected
    const unauthAppt = await api("/api/appointments");
    assert.equal(unauthAppt.status, 401);
    const unauthReg = await api("/api/camp-registrations");
    assert.equal(unauthReg.status, 401);

    // Worker creates a facility and two camps (one with capacity=1, one without capacity)
    const facRes = await api("/api/facilities", {
      method: "POST",
      token: workerToken,
      body: {
        name: "Coimbatore PHC",
        location: "RS Puram",
        type: "PHC",
        phone: "0422-2541234",
      },
    });
    assert.equal(facRes.status, 201);
    const facilityId = facRes.json.facility.id;

    const futureDate = getFutureDateString(5);
    const pastDate = getPastDateString(2);

    const campLimitedRes = await api("/api/camps", {
      method: "POST",
      token: workerToken,
      body: {
        title: "Eye Screening Camp",
        location: "Town Hall",
        date: futureDate,
        time: "09:30 AM",
        description: "Free vision screening",
        capacity: 1,
      },
    });
    assert.equal(campLimitedRes.status, 201);
    const limitedCampId = campLimitedRes.json.camp.id;

    const campOpenRes = await api("/api/camps", {
      method: "POST",
      token: workerToken,
      body: {
        title: "General Wellness Camp",
        location: "Gandhipuram",
        date: futureDate,
        time: "10:00 AM",
      },
    });
    assert.equal(campOpenRes.status, 201);
    const openCampId = campOpenRes.json.camp.id;

    // 1. Appointment validation: invalid facility & past date rejected
    const badFac = await api("/api/appointments", {
      method: "POST",
      token: memberAToken,
      body: {
        facilityId: "non-existent-fac",
        preferredDate: futureDate,
        preferredTime: "10:00 AM - 11:00 AM",
        reason: "Fever checkup",
      },
    });
    assert.equal(badFac.status, 404);

    const pastAppt = await api("/api/appointments", {
      method: "POST",
      token: memberAToken,
      body: {
        facilityId,
        preferredDate: pastDate,
        preferredTime: "10:00 AM - 11:00 AM",
        reason: "Past date test",
      },
    });
    assert.equal(pastAppt.status, 400);

    // 2. Member A submits valid appointment request (ignores spoofed memberId)
    const createApptA = await api("/api/appointments", {
      method: "POST",
      token: memberAToken,
      body: {
        memberId: "spoofed-id",
        facilityId,
        preferredDate: futureDate,
        preferredTime: "10:00 AM - 11:00 AM",
        reason: "Routine blood pressure check",
      },
    });
    assert.equal(createApptA.status, 201);
    assert.equal(createApptA.json.appointment.status, "Pending");
    assert.equal(createApptA.json.appointment.memberId, "member-test-a");
    const apptAId = createApptA.json.appointment.id;

    // 3. Duplicate appointment slot for same member/facility/date/time is blocked
    const dupApptA = await api("/api/appointments", {
      method: "POST",
      token: memberAToken,
      body: {
        facilityId,
        preferredDate: futureDate,
        preferredTime: "10:00 AM - 11:00 AM",
        reason: "Duplicate click",
      },
    });
    assert.equal(dupApptA.status, 409);

    // 4. Owner isolation: Member B cannot see or cancel Member A's appointment
    const listB = await api("/api/appointments", { token: memberBToken });
    assert.equal(listB.status, 200);
    assert.equal(listB.json.appointments.length, 0);

    const viewB = await api(`/api/appointments/${apptAId}`, { token: memberBToken });
    assert.equal(viewB.status, 403);

    const cancelByB = await api(`/api/appointments/${apptAId}`, {
      method: "DELETE",
      token: memberBToken,
    });
    assert.equal(cancelByB.status, 403);

    // 5. Member cannot approve appointments (worker only)
    const memberApprove = await api(`/api/appointments/${apptAId}/status`, {
      method: "PATCH",
      token: memberAToken,
      body: { status: "Approved" },
    });
    assert.equal(memberApprove.status, 403);

    // 6. Worker approves and then completes Member A's appointment
    const approveRes = await api(`/api/appointments/${apptAId}/status`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Approved" },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json.appointment.status, "Approved");

    // Approved appointment cannot be cancelled via Member DELETE
    const cancelApproved = await api(`/api/appointments/${apptAId}`, {
      method: "DELETE",
      token: memberAToken,
    });
    assert.equal(cancelApproved.status, 400);

    const completeRes = await api(`/api/appointments/${apptAId}/status`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Completed" },
    });
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.json.appointment.status, "Completed");

    // 7. Member B creates and cancels a Pending appointment; Worker rejects another
    const createApptB = await api("/api/appointments", {
      method: "POST",
      token: memberBToken,
      body: {
        facilityId,
        preferredDate: futureDate,
        preferredTime: "11:00 AM - 12:00 PM",
        reason: "General checkup",
      },
    });
    assert.equal(createApptB.status, 201);
    const apptBId = createApptB.json.appointment.id;

    // Reject without reason fails
    const rejectNoReason = await api(`/api/appointments/${apptBId}/status`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Rejected", rejectionReason: "" },
    });
    assert.equal(rejectNoReason.status, 400);

    const rejectOk = await api(`/api/appointments/${apptBId}/status`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Rejected", rejectionReason: "Doctor unavailable in this slot" },
    });
    assert.equal(rejectOk.status, 200);
    assert.equal(rejectOk.json.appointment.status, "Rejected");

    const createApptB2 = await api("/api/appointments", {
      method: "POST",
      token: memberBToken,
      body: {
        facilityId,
        preferredDate: futureDate,
        preferredTime: "02:00 PM - 03:00 PM",
        reason: "Follow-up",
      },
    });
    assert.equal(createApptB2.status, 201);
    const cancelB2 = await api(`/api/appointments/${createApptB2.json.appointment.id}`, {
      method: "DELETE",
      token: memberBToken,
    });
    assert.equal(cancelB2.status, 200);
    assert.equal(cancelB2.json.appointment.status, "Cancelled");

    // 8. Camp registration: invalid camp rejected
    const badCampReg = await api("/api/camp-registrations", {
      method: "POST",
      token: memberAToken,
      body: { campId: "missing-camp" },
    });
    assert.equal(badCampReg.status, 404);

    // 9. Member A registers for limitedCamp (capacity 1)
    const regA = await api("/api/camp-registrations", {
      method: "POST",
      token: memberAToken,
      body: { campId: limitedCampId },
    });
    assert.equal(regA.status, 201);
    assert.equal(regA.json.registration.status, "Registered");
    const regAId = regA.json.registration.id;

    // Duplicate active registration by Member A blocked
    const dupRegA = await api("/api/camp-registrations", {
      method: "POST",
      token: memberAToken,
      body: { campId: limitedCampId },
    });
    assert.equal(dupRegA.status, 409);

    // Capacity reached: Member B blocked from limitedCamp
    const fullRegB = await api("/api/camp-registrations", {
      method: "POST",
      token: memberBToken,
      body: { campId: limitedCampId },
    });
    assert.equal(fullRegB.status, 409);

    // Member A cancels limitedCamp registration -> frees spot for Member B
    const cancelRegA = await api(`/api/camp-registrations/${regAId}`, {
      method: "DELETE",
      token: memberAToken,
    });
    assert.equal(cancelRegA.status, 200);
    assert.equal(cancelRegA.json.registration.status, "Cancelled");

    const regB = await api("/api/camp-registrations", {
      method: "POST",
      token: memberBToken,
      body: { campId: limitedCampId },
    });
    assert.equal(regB.status, 201);
    const regBId = regB.json.registration.id;

    // Worker marks Member B's camp registration as Completed
    const completeRegB = await api(`/api/camp-registrations/${regBId}/status`, {
      method: "PATCH",
      token: workerToken,
      body: { status: "Completed" },
    });
    assert.equal(completeRegB.status, 200);
    assert.equal(completeRegB.json.registration.status, "Completed");

    // GET /api/camps shows registeredCount & availableSpots only for camp with capacity
    const campsCheck = await api("/api/camps");
    assert.equal(campsCheck.status, 200);
    const limitedCampInfo = campsCheck.json.camps.find((c) => c.id === limitedCampId);
    const openCampInfo = campsCheck.json.camps.find((c) => c.id === openCampId);
    assert.equal(limitedCampInfo.registeredCount, 1);
    assert.equal(limitedCampInfo.availableSpots, 0);
    assert.equal(openCampInfo.registeredCount, 0);
    assert.equal("availableSpots" in openCampInfo, false);

    // Notifications generated for status changes and registrations
    const notifRes = await api("/api/notifications", { token: memberAToken });
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.json.notifications.length >= 2);
  } finally {
    serverProc.kill();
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
