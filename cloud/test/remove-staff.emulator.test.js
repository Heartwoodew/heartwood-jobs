// Remove from company, on the Firestore emulator. Fake companies only. Production rules.
// Does not load or edit cloud/emulator/firestore.rules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { buildRemovalPlan } from "../functions/shared/remove-staff.js";
import { removalDeps } from "../functions/remove-staff-apply.js";
import { runRemoveStaff, runRestoreStaff } from "../functions/shared/remove-staff.js";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");

const PROJECT = "demo-remove-staff";
const LIVE = "heartwood-9f37f";
let env;
let adminApp;
let db;

const ctx = uid => env.authenticatedContext(uid).firestore();

test.before(async () => {
  assert.notEqual(PROJECT, LIVE);
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "run on the Firestore emulator");
  assert.ok(!String(process.env.FIRESTORE_EMULATOR_HOST).includes(LIVE));
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
  adminApp = initializeApp({ projectId: PROJECT }, "remove-staff-test");
  db = getFirestore(adminApp);
  const trialEnd = Timestamp.fromDate(new Date("2027-01-01T00:00:00Z"));
  const company = {
    name: "Bravo Civil", ownerUid: "bAdmin", status: "active", plan: "trial", isTest: false, trialEndsAt: trialEnd,
  };
  await db.collection("companies").doc("bravo").set(company);
  await db.collection("companies").doc("charlie").set({ ...company, name: "Charlie Co", ownerUid: "cAdmin" });
  await db.collection("companies").doc("solo").set({ ...company, name: "Solo Co", ownerUid: "soloAdmin" });
  const people = {
    bAdmin: { role: "admin", name: "Bea", email: "bea@bravo.test", companyId: "bravo", tenantId: "bravo" },
    bAdmin2: { role: "admin", name: "Bo", email: "bo@bravo.test", companyId: "bravo", tenantId: "bravo" },
    bMgr: { role: "manager", name: "Mo", email: "mo@bravo.test", companyId: "bravo", tenantId: "bravo" },
    bOp: { role: "operator", name: "Riley", email: "riley@bravo.test", companyId: "bravo", tenantId: "bravo" },
    bLab: { role: "labourer", name: "Lee", email: "lee@bravo.test", companyId: "bravo", tenantId: "bravo" },
    cAdmin: { role: "admin", name: "Cy", email: "cy@charlie.test", companyId: "charlie", tenantId: "charlie" },
    soloAdmin: { role: "admin", name: "Sol", email: "sol@solo.test", companyId: "solo", tenantId: "solo" },
  };
  for (const [uid, data] of Object.entries(people)) await db.collection("users").doc(uid).set(data);
  await db.collection("jobs").doc("past").set({
    companyId: "bravo", tenantId: "bravo", date: "2020-01-01", status: "Scheduled", assigned: ["bOp"], assignedNames: ["Riley"], client: "Old",
  });
  await db.collection("jobs").doc("later").set({
    companyId: "bravo", tenantId: "bravo", date: "2099-01-01", status: "Scheduled", assigned: ["bOp", "bLab"], assignedNames: ["Riley", "Lee"], client: "New",
  });
  await db.collection("jobMoney").doc("later").set({ jobId: "later", companyId: "bravo", poAmount: 900 });
  await db.collection("timesheets").doc("bOp_2026-11-09").set({
    uid: "bOp", name: "Riley", companyId: "bravo", weekStart: "2026-11-09", weekEnd: "2026-11-15", totalHrs: 8, days: {},
  });
  await db.collection("receipts").doc("r1").set({ uid: "bOp", companyId: "bravo", amountInc: 40, status: "queued" });
  await db.collection("companies").doc("bravo").collection("leaveRequests").doc("lv0000000000000001").set({
    uid: "bOp", name: "Riley", status: "Pending",
  });
  await db.collection("invites").doc("inv1").set({
    status: "pending", name: "Casey", email: "casey@bravo.test", role: "operator", companyId: "bravo", tenantId: "bravo", token: "a".repeat(43),
  });
  await db.collection("inviteEmails").doc("bravo:casey@bravo.test").set({
    email: "casey@bravo.test", status: "pending", inviteId: "inv1", tenantId: "bravo",
  });
});

test.after(async () => {
  if (env) await env.cleanup();
  if (adminApp) await deleteApp(adminApp);
});

test("a labourer still cannot read prices, and an operator can read their job before removal", async () => {
  await assertFails(getDoc(doc(ctx("bLab"), "jobMoney/later")));
  await assertSucceeds(getDoc(doc(ctx("bOp"), "jobs/later")));
  await assertSucceeds(getDoc(doc(ctx("bOp"), "timesheets/bOp_2026-11-09")));
  const sheet = await getDoc(doc(ctx("bAdmin2"), "timesheets/bOp_2026-11-09"));
  assert.equal(sheet.data().totalHrs, 8);
});

test("a manager and another company's admin cannot remove staff", async () => {
  const deps = removalDeps(db);
  const manager = await runRemoveStaff({ callerUid: "bMgr", targetUid: "bOp", confirm: true }, deps);
  assert.equal(manager.reason, "not-admin");
  const cross = await runRemoveStaff({ callerUid: "cAdmin", targetUid: "bOp", confirm: true }, deps);
  assert.equal(cross.reason, "wrong-company");
  const self = await runRemoveStaff({ callerUid: "soloAdmin", targetUid: "soloAdmin", confirm: true }, deps);
  assert.equal(self.reason, "self");
  const solo = (await db.collection("users").doc("soloAdmin").get()).data();
  assert.equal(solo.removedAt, undefined);
  const still = (await db.collection("users").doc("bOp").get()).data();
  assert.equal(still.role, "operator");
  assert.equal(still.removedAt, undefined);
  const last = buildRemovalPlan({
    confirm: true,
    today: "2026-12-01",
    callerUid: "stranger",
    callerProfile: { role: "admin", companyId: "solo", name: "Stranger" },
    company: { name: "Solo Co", ownerUid: "soloAdmin" },
    companyId: "solo",
    targetUid: "soloAdmin",
    targetProfile: { role: "admin", name: "Sol", companyId: "solo" },
    staff: [{ uid: "soloAdmin", role: "admin", name: "Sol", companyId: "solo" }],
    jobs: [],
  });
  assert.equal(last.reason, "last-admin");
});

test("removing a person keeps history, drops future jobs, and blocks their reads", async () => {
  const preview = await runRemoveStaff({ callerUid: "bAdmin2", targetUid: "bOp", confirm: false }, removalDeps(db));
  assert.equal(preview.preview, true);
  assert.equal(preview.futureJobs, 1);
  assert.match(preview.name, /Riley/);
  const done = await runRemoveStaff({ callerUid: "bAdmin2", targetUid: "bOp", confirm: true }, removalDeps(db));
  assert.equal(done.ok, true);
  assert.equal(done.deletesAuth, false);
  assert.equal(done.deletesHistory, false);
  assert.deepEqual(done.jobIds, ["later"]);
  const person = (await db.collection("users").doc("bOp").get()).data();
  assert.ok(person.removedAt);
  assert.equal(person.removedBy, "bAdmin2");
  assert.equal(person.removedCompanyName, "Bravo Civil");
  assert.equal(person.role, "operator");
  assert.equal(person.email, "riley@bravo.test");
  const past = (await db.collection("jobs").doc("past").get()).data();
  assert.deepEqual(past.assigned, ["bOp"]);
  const later = (await db.collection("jobs").doc("later").get()).data();
  assert.deepEqual(later.assigned, ["bLab"]);
  assert.deepEqual(later.assignedNames, ["Lee"]);
  const sheet = (await db.collection("timesheets").doc("bOp_2026-11-09").get()).data();
  assert.equal(sheet.totalHrs, 8);
  const receipt = await db.collection("receipts").doc("r1").get();
  assert.equal(receipt.exists, true);
  assert.equal(receipt.data().amountInc, 40);
  const leave = await db.collection("companies").doc("bravo").collection("leaveRequests").doc("lv0000000000000001").get();
  assert.equal(leave.exists, true);
  await assertFails(getDoc(doc(ctx("bOp"), "jobs/later")));
  await assertFails(getDoc(doc(ctx("bOp"), "jobs/past")));
  await assertFails(getDoc(doc(ctx("bOp"), "timesheets/bOp_2026-11-09")));
  await assertFails(getDoc(doc(ctx("bOp"), "companies/bravo")));
  await assertFails(getDoc(doc(ctx("bOp"), "jobMoney/later")));
  await assertSucceeds(getDoc(doc(ctx("bOp"), "users/bOp")));
  const kept = await getDoc(doc(ctx("bAdmin2"), "timesheets/bOp_2026-11-09"));
  assert.equal(kept.data().totalHrs, 8);
  await assertFails(getDoc(doc(ctx("bLab"), "jobMoney/later")));
});

test("a pending invite is cancelled and can be told apart from a deleted document", async () => {
  const result = await runRemoveStaff({ callerUid: "bAdmin", inviteId: "inv1", confirm: true }, removalDeps(db));
  assert.equal(result.ok, true);
  assert.equal(result.kind, "invite");
  const invite = (await db.collection("invites").doc("inv1").get()).data();
  assert.equal(invite.status, "cancelled");
  assert.equal(invite.name, "Casey");
  assert.equal(invite.cancelledBy, "bAdmin");
  const lock = (await db.collection("inviteEmails").doc("bravo:casey@bravo.test").get()).data();
  assert.equal(lock.status, "cancelled");
});

test("an admin can add a removed person back, and they are not put on the future job", async () => {
  const result = await runRestoreStaff({ callerUid: "bAdmin2", targetUid: "bOp" }, removalDeps(db));
  assert.equal(result.ok, true);
  const person = (await db.collection("users").doc("bOp").get()).data();
  assert.equal(person.removedAt, undefined);
  assert.equal(person.restoredBy, "bAdmin2");
  assert.equal(person.role, "operator");
  await assertSucceeds(getDoc(doc(ctx("bOp"), "jobs/past")));
  const later = (await db.collection("jobs").doc("later").get()).data();
  assert.deepEqual(later.assigned, ["bLab"]);
  const sheet = (await db.collection("timesheets").doc("bOp_2026-11-09").get()).data();
  assert.equal(sheet.totalHrs, 8);
});

test("the second admin can remove the owner, and the company still has an owner", async () => {
  const result = await runRemoveStaff({ callerUid: "bAdmin2", targetUid: "bAdmin", confirm: true }, removalDeps(db));
  assert.equal(result.ok, true);
  assert.equal(result.nextOwner, "bAdmin2");
  const company = (await db.collection("companies").doc("bravo").get()).data();
  assert.equal(company.ownerUid, "bAdmin2");
  assert.equal(company.name, "Bravo Civil");
  const owner = (await db.collection("users").doc("bAdmin").get()).data();
  assert.ok(owner.removedAt);
  assert.equal(owner.role, "admin");
  await assertFails(updateDoc(doc(ctx("bAdmin2"), "users/bAdmin"), { removedAt: null }));
});
