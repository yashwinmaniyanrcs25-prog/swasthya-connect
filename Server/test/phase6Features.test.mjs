import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createSessionToken } from "../services/sessionService.js";

test("Emergency Assistance contacts & Health Education Library end-to-end", async () => {
  const testPort = 5082;
  const serverDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const contactsPath = path.join(serverDir, "data", "emergency_contacts.json");
  const contactsBackup = fs.existsSync(contactsPath)
    ? fs.readFileSync(contactsPath, "utf8")
    : null;

  fs.mkdirSync(path.dirname(contactsPath), { recursive: true });
  fs.writeFileSync(contactsPath, JSON.stringify([], null, 2));

  const testSecret = "phase6-test-secret-key-123456";
  process.env.SESSION_SECRET = testSecret;

  const serverProc = spawn(process.execPath, ["server.js"], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(testPort),
      SESSION_SECRET: testSecret,
      MONGODB_TEST_SEED_USERS: JSON.stringify([
        { id: "worker-p6-1", name: "Worker P6", email: "worker@bitsathy.ac.in", role: "worker", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        { id: "member-p6-a", name: "Member P6 A", email: "membera@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
        { id: "member-p6-b", name: "Member P6 B", email: "memberb@gmail.com", role: "member", authProvider: "local", approvalStatus: "approved", accountStatus: "active" },
      ]),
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

  const workerToken = createSessionToken({
    id: "worker-p6-1",
    email: "worker@bitsathy.ac.in",
    role: "worker",
    authProvider: "local",
  });
  const memberAToken = createSessionToken({
    id: "member-p6-a",
    email: "membera@gmail.com",
    role: "member",
    authProvider: "local",
  });
  const memberBToken = createSessionToken({
    id: "member-p6-b",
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
    // 1. Unauthenticated access rejected
    const unauth = await api("/api/emergency-contacts");
    assert.equal(unauth.status, 401);

    // 2. Worker cannot access private emergency contacts
    const workerAttempt = await api("/api/emergency-contacts", { token: workerToken });
    assert.equal(workerAttempt.status, 403);

    // 3. Invalid phone / missing fields rejected
    const badPhone = await api("/api/emergency-contacts", {
      method: "POST",
      token: memberAToken,
      body: { name: "Mom", relationship: "Parent", phone: "123" },
    });
    assert.equal(badPhone.status, 400);

    // 4. Create 1st contact & duplicate phone check
    const c1 = await api("/api/emergency-contacts", {
      method: "POST",
      token: memberAToken,
      body: {
        memberId: "spoofed-member",
        name: "Karthik",
        relationship: "Parent",
        phone: "+91 98765 43210",
        isPrimary: true,
      },
    });
    assert.equal(c1.status, 201);
    assert.equal(c1.json.contact.memberId, "member-p6-a");
    assert.equal(c1.json.contact.phone, "+919876543210");
    const c1Id = c1.json.contact.id;

    const dup = await api("/api/emergency-contacts", {
      method: "POST",
      token: memberAToken,
      body: { name: "Duplicate", relationship: "Other", phone: "9876543210" },
    });
    assert.equal(dup.status, 409);

    // 5. Cross-account isolation: Member B cannot see, edit, or delete Member A's contact
    const listB = await api("/api/emergency-contacts", { token: memberBToken });
    assert.equal(listB.status, 200);
    assert.equal(listB.json.contacts.length, 0);

    const editB = await api(`/api/emergency-contacts/${c1Id}`, {
      method: "PATCH",
      token: memberBToken,
      body: { name: "Hacked" },
    });
    assert.equal(editB.status, 403);

    const delB = await api(`/api/emergency-contacts/${c1Id}`, {
      method: "DELETE",
      token: memberBToken,
    });
    assert.equal(delB.status, 403);

    // 6. Concurrent creates up to 5 limit (4 more valid, 6th rejected)
    const parallelAdds = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        api("/api/emergency-contacts", {
          method: "POST",
          token: memberAToken,
          body: {
            name: `Contact ${i}`,
            relationship: "Sibling",
            phone: `987650000${i}`,
          },
        })
      )
    );
    const createdCount = parallelAdds.filter((r) => r.status === 201).length;
    const rejectedCount = parallelAdds.filter((r) => r.status === 409).length;
    assert.equal(createdCount, 4);
    assert.equal(rejectedCount, 1);

    // 7. Update and delete contact
    const upd = await api(`/api/emergency-contacts/${c1Id}`, {
      method: "PATCH",
      token: memberAToken,
      body: { name: "Karthik Updated" },
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.json.contact.name, "Karthik Updated");

    const delA = await api(`/api/emergency-contacts/${c1Id}`, {
      method: "DELETE",
      token: memberAToken,
    });
    assert.equal(delA.status, 200);

    // 8. Health Education Library endpoints
    const eduAll = await api("/api/health-education");
    assert.equal(eduAll.status, 200);
    assert.ok(eduAll.json.articles.length >= 8);
    assert.ok(eduAll.json.disclaimer);
    for (const art of eduAll.json.articles) {
      assert.ok(art.translations?.en?.title);
      assert.ok(art.translations?.ta?.title);
      assert.ok(Array.isArray(art.referenceLinks) && art.referenceLinks.length > 0);
    }

    const eduCat = await api("/api/health-education?category=Nutrition");
    assert.equal(eduCat.status, 200);
    assert.equal(eduCat.json.articles.length, 1);

    const eduSearch = await api("/api/health-education?search=112");
    assert.equal(eduSearch.status, 200);
    assert.ok(eduSearch.json.articles.length >= 1);

    const eduOne = await api("/api/health-education/edu-firstaid-emergency");
    assert.equal(eduOne.status, 200);
    assert.equal(eduOne.json.article.id, "edu-firstaid-emergency");

    const eduMissing = await api("/api/health-education/non-existent-id");
    assert.equal(eduMissing.status, 404);
  } finally {
    serverProc.kill();
    if (contactsBackup !== null) {
      fs.writeFileSync(contactsPath, contactsBackup, "utf8");
    } else if (fs.existsSync(contactsPath)) {
      fs.unlinkSync(contactsPath);
    }
  }
});
