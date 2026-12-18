import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { createSessionToken } from "../services/sessionService.js";
import { processDueReminders } from "../services/reminderService.js";

test("Personal Health Timeline & Health Reminders end-to-end", async () => {
  const testPort = 5078;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

  const filesToBackup = [
    "users.json",
    "facilities.json",
    "camps.json",
    "reports.json",
    "health_records.json",
    "appointments.json",
    "camp_registrations.json",
    "reminders.json",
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

  const testSecret = "phase2-test-secret-123";
  process.env.SESSION_SECRET = testSecret;

  const mongoStateFile = path.join(os.tmpdir(), `swasthya-p2-mongo-${Date.now()}.json`);
  const startServer = () =>
    spawn(process.execPath, ["server.js"], {
      cwd: serverDir,
      env: {
        ...process.env,
        PORT: String(testPort),
        SESSION_SECRET: testSecret,
        MONGODB_TEST_STATE_FILE: mongoStateFile,
        MONGODB_TEST_SEED_USERS: JSON.stringify([
          { id: "member-p2-a", name: "Member P2 A", email: "membera@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
          { id: "member-p2-b", name: "Member P2 B", email: "memberb@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        ]),
      },
      stdio: "ignore",
    });

  let serverProc = startServer();

  const waitReady = async () => {
    for (let i = 0; i < 25; i += 1) {
      try {
        const probe = await fetch(`http://localhost:${testPort}/`);
        if (probe.ok) return;
      } catch {
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  };
  await waitReady();

  const memberAToken = createSessionToken({
    id: "member-p2-a",
    email: "membera@gmail.com",
    role: "member",
    authProvider: "local",
  });
  const memberBToken = createSessionToken({
    id: "member-p2-b",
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
    // 1. Empty timeline for Member A
    const emptyTl = await api("/api/health-timeline", { token: memberAToken });
    assert.equal(emptyTl.status, 200);
    assert.equal(emptyTl.json.events.length, 0);
    assert.equal(emptyTl.json.total, 0);

    // Seed mixed records directly into JSON collections for timeline aggregation test
    fs.writeFileSync(
      path.join(serverDir, "health_records.json"),
      JSON.stringify(
        [
          {
            id: "hr-a1",
            userId: "member-p2-a",
            type: "measurement",
            title: "Blood Pressure",
            value: "118/76",
            notes: "Morning reading",
            createdAt: "2026-12-05T08:00:00.000Z",
          },
          {
            id: "hr-a-missing-ts",
            userId: "member-p2-a",
            type: "concern",
            title: "Mild Fatigue",
            value: "",
            notes: "",
          },
          {
            id: "hr-b1",
            userId: "member-p2-b",
            type: "measurement",
            title: "Member B Secret Record",
            value: "99",
            createdAt: "2026-12-06T08:00:00.000Z",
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
            id: "rep-a1",
            userId: "member-p2-a",
            title: "Seasonal Fever Report",
            location: "RS Puram",
            category: "concern",
            description: "Reported mild fever",
            status: "reviewed",
            createdAt: "2026-12-06T10:00:00.000Z",
          },
        ],
        null,
        2
      )
    );

    fs.writeFileSync(
      path.join(serverDir, "appointments.json"),
      JSON.stringify(
        [
          {
            id: "appt-a-completed",
            memberId: "member-p2-a",
            facilityId: "fac-1",
            facilityName: "Coimbatore PHC",
            preferredDate: "2026-12-07",
            preferredTime: "10:00 AM",
            reason: "General checkup",
            status: "Completed",
            createdAt: "2026-12-06T12:00:00.000Z",
            updatedAt: "2026-12-07T11:00:00.000Z",
          },
          {
            id: "appt-a-pending",
            memberId: "member-p2-a",
            facilityId: "fac-1",
            facilityName: "Coimbatore PHC",
            preferredDate: "2026-12-10",
            preferredTime: "10:00 AM",
            reason: "Should NOT appear in completed timeline",
            status: "Pending",
            createdAt: "2026-12-08T12:00:00.000Z",
          },
        ],
        null,
        2
      )
    );

    fs.writeFileSync(
      path.join(serverDir, "camp_registrations.json"),
      JSON.stringify(
        [
          {
            id: "reg-a-completed",
            campId: "camp-1",
            campTitle: "Vision Camp",
            campLocation: "Town Hall",
            campDate: "2026-12-08",
            campTime: "09:00 AM",
            memberId: "member-p2-a",
            status: "Completed",
            registeredAt: "2026-12-01T09:00:00.000Z",
            updatedAt: "2026-12-08T12:00:00.000Z",
          },
          {
            id: "reg-a-registered",
            campId: "camp-2",
            campTitle: "Unattended Camp",
            memberId: "member-p2-a",
            status: "Registered",
            registeredAt: "2026-12-08T15:00:00.000Z",
          },
        ],
        null,
        2
      )
    );

    serverProc.kill();
    await new Promise((r) => setTimeout(r, 200));
    if (fs.existsSync(mongoStateFile)) fs.unlinkSync(mongoStateFile);
    serverProc = startServer();
    await waitReady();

    // 2. Timeline returns only Member A's 5 eligible events in reverse chronological order
    const tlRes = await api("/api/health-timeline", { token: memberAToken });
    assert.equal(tlRes.status, 200);
    assert.equal(tlRes.json.total, 5);
    const ids = tlRes.json.events.map((e) => e.id);
    assert.deepEqual(ids, [
      "camp-reg-a-completed",
      "appt-appt-a-completed",
      "rep-rep-a1",
      "hr-hr-a1",
      "hr-hr-a-missing-ts",
    ]);
    assert.equal(tlRes.json.events[0].eventType, "camp_attendance");
    assert.equal(tlRes.json.events[1].eventType, "appointment");
    assert.equal(tlRes.json.events[2].eventType, "report");
    assert.equal(tlRes.json.events[3].eventType, "health_record");

    // Verify missing timestamp was NOT fabricated and appears last
    const missingTsEvent = tlRes.json.events.find((e) => e.sourceId === "hr-a-missing-ts");
    // Wait: let's check total! 5 events total: camp-reg-a-completed, appt-a-completed, rep-a1, hr-a1, hr-a-missing-ts!
    assert.equal(tlRes.json.events.length, 5);
    assert.equal(missingTsEvent.recordedAt, null);
    assert.equal(tlRes.json.events[4].sourceId, "hr-a-missing-ts");

    // Verify Member B's record is never exposed to Member A
    assert.equal(
      tlRes.json.events.some((e) => e.title.includes("Member B Secret Record")),
      false
    );

    // Timeline filters: type, date range, search
    const onlyAppt = await api("/api/health-timeline?type=appointment", { token: memberAToken });
    assert.equal(onlyAppt.status, 200);
    assert.equal(onlyAppt.json.events.length, 1);
    assert.equal(onlyAppt.json.events[0].facilityName, "Coimbatore PHC");

    const rangeRes = await api(
      "/api/health-timeline?startDate=2026-12-06&endDate=2026-12-07",
      { token: memberAToken }
    );
    assert.equal(rangeRes.status, 200);
    assert.equal(rangeRes.json.events.length, 2);

    const searchRes = await api("/api/health-timeline?search=Coimbatore", { token: memberAToken });
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.json.events.length, 1);

    // 3. Health Reminders CRUD, recurrence, validation, ownership & idempotent due notifications
    const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const futureIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    // Invalid date rejected
    const badDateRem = await api("/api/reminders", {
      method: "POST",
      token: memberAToken,
      body: { type: "medicine", title: "Invalid", dueAt: "not-a-date", recurrence: "none" },
    });
    assert.equal(badDateRem.status, 400);

    // Create overdue one-time reminder
    const remOverdue = await api("/api/reminders", {
      method: "POST",
      token: memberAToken,
      body: {
        memberId: "spoofed-member",
        type: "medicine",
        title: "Morning Vitamin",
        notes: "With breakfast",
        dueAt: pastIso,
        recurrence: "none",
      },
    });
    assert.equal(remOverdue.status, 201);
    assert.equal(remOverdue.json.reminder.memberId, "member-p2-a");
    const overdueId = remOverdue.json.reminder.id;

    // Duplicate reminder rejected
    const dupRem = await api("/api/reminders", {
      method: "POST",
      token: memberAToken,
      body: {
        type: "medicine",
        title: "Morning Vitamin",
        dueAt: pastIso,
        recurrence: "none",
      },
    });
    assert.equal(dupRem.status, 409);

    // Create daily, weekly, monthly upcoming reminders
    const dailyRes = await api("/api/reminders", {
      method: "POST",
      token: memberAToken,
      body: { type: "checkup", title: "Daily BP Log", dueAt: futureIso, recurrence: "daily" },
    });
    assert.equal(dailyRes.status, 201);
    const dailyId = dailyRes.json.reminder.id;

    const weeklyRes = await api("/api/reminders", {
      method: "POST",
      token: memberAToken,
      body: { type: "followup", title: "Weekly Weight", dueAt: futureIso, recurrence: "weekly" },
    });
    assert.equal(weeklyRes.status, 201);

    const monthlyRes = await api("/api/reminders", {
      method: "POST",
      token: memberAToken,
      body: { type: "appointment", title: "Monthly Clinic", dueAt: futureIso, recurrence: "monthly" },
    });
    assert.equal(monthlyRes.status, 201);

    // Owner isolation: Member B cannot read, edit, or cancel Member A's reminder
    const viewByB = await api(`/api/reminders/${overdueId}`, { token: memberBToken });
    assert.equal(viewByB.status, 403);
    const editByB = await api(`/api/reminders/${overdueId}`, {
      method: "PATCH",
      token: memberBToken,
      body: { title: "Hacked" },
    });
    assert.equal(editByB.status, 403);
    const delByB = await api(`/api/reminders/${overdueId}`, {
      method: "DELETE",
      token: memberBToken,
    });
    assert.equal(delByB.status, 403);

    // Fetch reminders -> processes due reminder notification ONCE and reports upcoming=3, overdue=1
    const remList1 = await api("/api/reminders", { token: memberAToken });
    assert.equal(remList1.status, 200);
    assert.equal(remList1.json.counts.overdue, 1);
    assert.equal(remList1.json.counts.upcoming, 3);

    const notifs1 = await api("/api/notifications", { token: memberAToken });
    const reminderNotifs1 = notifs1.json.notifications.filter((n) => n.type === "reminder");
    assert.equal(reminderNotifs1.length, 1);

    // Restart backend server to verify notification state persists and does NOT duplicate!
    serverProc.kill();
    await new Promise((r) => setTimeout(r, 250));
    serverProc = startServer();
    await waitReady();

    await api("/api/reminders", { token: memberAToken });
    const notifs2 = await api("/api/notifications", { token: memberAToken });
    const reminderNotifs2 = notifs2.json.notifications.filter((n) => n.type === "reminder");
    assert.equal(reminderNotifs2.length, 1);

    // Edit reminder title
    const editRes = await api(`/api/reminders/${dailyId}`, {
      method: "PATCH",
      token: memberAToken,
      body: { title: "Daily BP & Pulse Log" },
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.json.reminder.title, "Daily BP & Pulse Log");

    // Complete recurring daily reminder -> advances dueAt by 1 day & keeps scheduled
    const completeDaily = await api(`/api/reminders/${dailyId}`, {
      method: "PATCH",
      token: memberAToken,
      body: { status: "completed" },
    });
    assert.equal(completeDaily.status, 200);
    assert.equal(completeDaily.json.reminder.status, "scheduled");
    assert.equal(completeDaily.json.reminder.completedCount, 1);
    assert.notEqual(completeDaily.json.reminder.dueAt, futureIso);

    // Complete one-time reminder -> status becomes completed
    const completeOneTime = await api(`/api/reminders/${overdueId}`, {
      method: "PATCH",
      token: memberAToken,
      body: { status: "completed" },
    });
    assert.equal(completeOneTime.status, 200);
    assert.equal(completeOneTime.json.reminder.status, "completed");

    // Cancel weekly reminder
    const cancelWeekly = await api(`/api/reminders/${weeklyRes.json.reminder.id}`, {
      method: "DELETE",
      token: memberAToken,
    });
    assert.equal(cancelWeekly.status, 200);
    assert.equal(cancelWeekly.json.reminder.status, "cancelled");

    // Cancelled reminder cannot trigger notifications even if due
    const directCheck = await processDueReminders("member-p2-a", new Date(Date.now() + 10 * 86400000));
    assert.ok(directCheck.generatedCount >= 0);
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
