// Clean up old jobs on the emulators. Fake companies only (bravo, charlie). Never heartwood-9f37f.
// Loads production rules. Does not edit or load the emulator rules file.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from "firebase/firestore";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
import { runJobCleanup } from "../functions/lib/job-cleanup-run.js";
import { LIVE_PROJECT_ID, exportRecord } from "../../app/features/job-cleanup.js";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
const BOX = "38SU5waAy4f9UI9N6JTqDMaYpQg2";
const PROJECT = "demo-job-cleanup";
let env, admin, db, bucket;
const ctx = uid => env.authenticatedContext(uid).firestore();
const old = (id, extra = {}) => ({ companyId: "bravo", tenantId: "bravo", status: "Done", date: "2026-03-02", client: "Acme", address: id + " St",
  sm8JobNo: "B-" + id, assigned: ["bOp"], ...extra });

test.before(async () => {
  assert.equal(PROJECT === LIVE_PROJECT_ID, false);
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_STORAGE_EMULATOR_HOST, "run on the emulators");
  assert.ok(!String(process.env.FIRESTORE_EMULATOR_HOST).includes(LIVE_PROJECT_ID));
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") } });
  admin = initializeApp({ projectId: PROJECT, storageBucket: "demo-job-cleanup.appspot.com" }, "cleanup-test");
  db = getFirestore(admin);
  bucket = getStorage(admin).bucket();
  await env.withSecurityRulesDisabled(async c => {
    const d = c.firestore();
    await setDoc(doc(d, "users/bAdm"), { role: "admin", name: "Bea", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "users/bSup"), { role: "supervisor", name: "Sid", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "users/bOp"), { role: "operator", name: "Bo", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "users/cAdm"), { role: "admin", name: "Cy", companyId: "charlie", tenantId: "charlie" });
    await setDoc(doc(d, "users/" + ALEX), { role: "admin", name: "Alex" });
  });
});
test.after(async () => { if (admin) await deleteApp(admin); if (env) await env.cleanup(); });

test("only that company's admin can record a download, and nobody edits it, the log or the archive", async () => {
  const rec = (uid, companyId) => ({ ...exportRecord({ companyId, uid, jobIds: ["j1"], days: 90, photos: false, counts: { jobs: 1 } }), createdAt: serverTimestamp() });
  await assertSucceeds(setDoc(doc(ctx("bAdm"), "cleanupExports/exportbAdm01"), rec("bAdm", "bravo")));
  await assertSucceeds(getDoc(doc(ctx("bAdm"), "cleanupExports/exportbAdm01")));
  await assertFails(getDoc(doc(ctx("cAdm"), "cleanupExports/exportbAdm01")));
  await assertFails(updateDoc(doc(ctx("bAdm"), "cleanupExports/exportbAdm01"), { used: false, jobIds: ["j1", "j9"] }));
  await assertFails(deleteDoc(doc(ctx("bAdm"), "cleanupExports/exportbAdm01")));
  await assertFails(setDoc(doc(ctx("bSup"), "cleanupExports/exportbSup01"), rec("bSup", "bravo")));
  await assertFails(setDoc(doc(ctx("bOp"), "cleanupExports/exportbOp001"), rec("bOp", "bravo")));
  await assertFails(setDoc(doc(ctx("bAdm"), "cleanupExports/exportbAdm02"), rec("bAdm", "charlie")));
  await assertFails(setDoc(doc(ctx("bAdm"), "cleanupExports/exportbAdm03"), rec("cAdm", "bravo")));
  await assertFails(setDoc(doc(ctx("bAdm"), "cleanupExports/exportbAdm04"), { ...rec("bAdm", "bravo"), used: true }));
  await assertFails(setDoc(doc(ctx("bAdm"), "cleanupExports/exportbAdm05"), { ...rec("bAdm", "bravo"), cutoffDays: 1 }));
  await assertFails(setDoc(doc(ctx("bAdm"), "cleanupExports/exportHeart01"), rec("bAdm", "heartwood")));
  await assertFails(setDoc(doc(ctx(ALEX), "cleanupExports/exportAlexBrv"), rec(ALEX, "bravo")));
  await assertSucceeds(setDoc(doc(ctx(ALEX), "cleanupExports/exportAlexHw1"), rec(ALEX, "heartwood")));
  await assertFails(setDoc(doc(ctx(BOX), "cleanupExports/exportBox0001"), rec(BOX, "heartwood")));
  await db.collection("jobCleanupLog").doc("logBravo").set({ companyId: "bravo", by: "bAdm", count: 1 });
  await db.collection("jobCleanupLog").doc("logHeart").set({ companyId: "heartwood", by: ALEX, count: 1 });
  await assertSucceeds(getDoc(doc(ctx("bAdm"), "jobCleanupLog/logBravo")));
  await assertFails(getDoc(doc(ctx("bAdm"), "jobCleanupLog/logHeart")));
  for (const uid of ["bSup", "bOp", "cAdm", ALEX]) await assertFails(getDoc(doc(ctx(uid), "jobCleanupLog/logBravo")));
  await assertSucceeds(getDoc(doc(ctx(ALEX), "jobCleanupLog/logHeart")));
  await assertFails(setDoc(doc(ctx("bAdm"), "jobCleanupLog/forged"), { companyId: "bravo", by: "bAdm" }));
  await db.collection("jobCleanupArchive").doc("arcBravo").set({ companyId: "bravo", jobId: "j1", job: { id: "j1", companyId: "bravo" } });
  await db.collection("jobCleanupArchive").doc("arcHeart").set({ companyId: "heartwood", jobId: "hwLive", job: { id: "hwLive", companyId: "heartwood" } });
  await assertSucceeds(getDoc(doc(ctx("bAdm"), "jobCleanupArchive/arcBravo")));
  await assertFails(getDoc(doc(ctx("cAdm"), "jobCleanupArchive/arcBravo")));
  await assertFails(getDoc(doc(ctx("bAdm"), "jobCleanupArchive/arcHeart")));
  await assertSucceeds(getDoc(doc(ctx(ALEX), "jobCleanupArchive/arcHeart")));
  await assertFails(setDoc(doc(ctx("bAdm"), "jobCleanupArchive/forgedArc"), { companyId: "bravo", jobId: "j1" }));
  await assertFails(deleteDoc(doc(ctx("bAdm"), "jobCleanupArchive/arcBravo")));
});

async function seed() {
  const recent = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
  const jobs = {
    j1: old("j1"), j2: old("j2", { status: "Cancelled" }), keepOpen: old("keepOpen", { status: "Scheduled" }),
    keepRecent: old("keepRecent", { date: recent }), charlieOld: old("charlieOld", { companyId: "charlie", tenantId: "charlie" }),
    hwLive: { companyId: "heartwood", tenantId: "heartwood", status: "Done", date: "2020-01-01", client: "Creek Rd", address: "1 Creek", sm8JobNo: "HW-1" },
    hwLegacy: { status: "Done", date: "2020-01-01", client: "Legacy yard", address: "2 Creek", sm8JobNo: "HW-OLD" },
  };
  for (const [id, data] of Object.entries(jobs)) await db.collection("jobs").doc(id).set(data);
  await db.collection("jobs").doc("j1").collection("notes").doc("n1").set({ text: "sub note" });
  await db.doc("tenants/bravo/chats/job_j1/messages/m1").set({ text: "see you there", senderUid: "bOp" });
  await bucket.file("tenants/bravo/jobs/j1/photos/a.jpg").save(Buffer.from([1, 2, 3]), { contentType: "image/jpeg" });
  await bucket.file("tenants/bravo/jobs/j2/photos/b.jpg").save(Buffer.from([4, 5]), { contentType: "image/jpeg" });
  await bucket.file("tenants/bravo/jobs/keepOpen/photos/c.jpg").save(Buffer.from([6]), { contentType: "image/jpeg" });
  await bucket.file("tenants/heartwood/jobs/hwLive/photos/hw.jpg").save(Buffer.from([7, 8]), { contentType: "image/jpeg" });
  await db.collection("receipts").doc("r1").set({ uid: "bOp", companyId: "bravo", jobId: "j1", supplier: "Ampol", amountInc: 42, status: "queued" });
  await db.collection("timesheets").doc("bOp_2026-03-02").set({ uid: "bOp", companyId: "bravo", weekStart: "2026-03-02", entries: {
    e1: { date: "2026-03-02", job: "B-j1 spoil", start: "07:00", finish: "15:00" }, e2: { date: "2026-03-03", job: "B-other", start: "07:00", finish: "12:00" } } });
  await db.collection("timesheets").doc("bOp_2026-02-23").set({ uid: "bOp", companyId: "bravo", weekStart: "2026-02-23", sent: true,
    entries: { e3: { date: "2026-02-24", job: "B-j1", start: "07:00", finish: "15:00" } } });
  await db.collection("timesheets").doc("bOp_charlie").set({ uid: "bOp", companyId: "charlie", weekStart: "2026-03-02",
    entries: { e9: { date: "2026-03-02", job: "B-j1", start: "07:00", finish: "15:00" } } });
}
async function download(uid, companyId, jobIds, id) {
  await db.collection("cleanupExports").doc(id).set({ ...exportRecord({ companyId, uid, jobIds, days: 90 }), createdAt: Timestamp.now() });
  return id;
}
const run = (uid, data, extra = {}) => runJobCleanup({ uid, data, db, bucket, FieldValue, projectId: PROJECT, ...extra });
const exists = async p => (await db.doc(p).get()).exists;
const fileExists = async p => (await bucket.file(p).exists())[0];

test("cleanupOldJobs refuses cross-company, non-admins, and a live Heartwood wipe", async () => {
  await seed();
  const id = await download("bAdm", "bravo", ["j1", "j2"], "dlrefuse0001");
  const ok = { exportId: id, jobIds: ["j1", "j2"], typed: "DELETE 2 JOBS" };
  assert.equal((await run("bAdm", { ...ok, exportId: "nodownload01" })).reason, "download-first");
  assert.equal((await run("bAdm", { ...ok, typed: "delete" })).reason, "confirm-text");
  assert.equal((await run("bSup", ok)).reason, "admins-only");
  assert.equal((await run("bOp", ok)).reason, "admins-only");
  assert.equal((await run("cAdm", ok)).reason, "not-your-download");
  assert.equal((await run(ALEX, ok)).reason, "not-your-download");
  assert.equal((await run(BOX, ok)).reason, "admins-only");
  assert.equal((await run("bAdm", { ...ok, jobIds: ["j1", "j2", "keepOpen"], typed: "DELETE 3 JOBS" })).reason, "not-in-download");
  const open = await download("bAdm", "bravo", ["keepOpen", "keepRecent", "charlieOld", "hwLive", "hwLegacy"], "dlrefuse0002");
  const r = await run("bAdm", { exportId: open, jobIds: ["keepOpen", "keepRecent", "charlieOld", "hwLive", "hwLegacy"], typed: "DELETE 5 JOBS" });
  assert.equal(r.reason, "not-eligible");
  assert.deepEqual(r.blocked.map(b => b.id + ":" + b.why).sort(), [
    "charlieOld:other-company", "hwLegacy:no-company", "hwLive:other-company", "keepOpen:not-finished", "keepRecent:too-recent",
  ]);
  const stale = await download("bAdm", "bravo", ["j1"], "dlrefuse0003");
  await db.collection("cleanupExports").doc(stale).update({ createdAt: Timestamp.fromMillis(Date.now() - 25 * 3600e3) });
  assert.equal((await run("bAdm", { exportId: stale, jobIds: ["j1"], typed: "DELETE 1 JOBS" })).reason, "download-too-old");

  const hw = await download(ALEX, "heartwood", ["hwLive", "hwLegacy"], "dlheart00001");
  const locked = await run(ALEX, { exportId: hw, jobIds: ["hwLive", "hwLegacy"], typed: "DELETE 2 HEARTWOOD JOBS" }, { projectId: LIVE_PROJECT_ID, allowLiveHeartwood: false });
  assert.equal(locked.reason, "heartwood-live-locked");
  const phrase = await download(ALEX, "heartwood", ["hwLive"], "dlheart00002");
  assert.equal((await run(ALEX, { exportId: phrase, jobIds: ["hwLive"], typed: "DELETE 1 JOBS" })).reason, "confirm-text");
  for (const p of ["jobs/j1", "jobs/j2", "jobs/hwLive", "jobs/hwLegacy", "jobs/charlieOld", "jobs/j1/notes/n1", "tenants/bravo/chats/job_j1/messages/m1"]) assert.equal(await exists(p), true, p);
  assert.equal(await fileExists("tenants/bravo/jobs/j1/photos/a.jpg"), true);
  assert.equal(await fileExists("tenants/heartwood/jobs/hwLive/photos/hw.jpg"), true);
});

test("cleanupOldJobs archives then deletes the jobs, and leaves other companies and legacy Heartwood", async () => {
  const id = await download("bAdm", "bravo", ["j1", "j2"], "dlrun0000001");
  const r = await run("bAdm", { exportId: id, jobIds: ["j1", "j2"], typed: "delete 2 jobs" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.deleted, 2);
  assert.equal(r.photosDeleted, 2);
  for (const p of ["jobs/j1", "jobs/j2", "jobs/j1/notes/n1", "tenants/bravo/chats/job_j1/messages/m1"]) assert.equal(await exists(p), false, p);
  assert.equal(await fileExists("tenants/bravo/jobs/j1/photos/a.jpg"), false);
  assert.equal(await fileExists("tenants/bravo/jobCleanupArchive/j1/photos_a.jpg"), true);
  assert.equal(await fileExists("tenants/bravo/jobs/keepOpen/photos/c.jpg"), true);
  for (const p of ["jobs/keepOpen", "jobs/keepRecent", "jobs/charlieOld", "jobs/hwLive", "jobs/hwLegacy", "receipts/r1", "timesheets/bOp_2026-03-02", "timesheets/bOp_charlie"]) {
    assert.equal(await exists(p), true, p);
  }
  const sheet = (await db.doc("timesheets/bOp_2026-03-02").get()).data();
  assert.deepEqual(Object.keys(sheet.entries).sort(), ["e1", "e2"]);
  const archive = (await db.collection("jobCleanupArchive").doc("dlrun0000001_j1").get()).data();
  assert.equal(archive.companyId, "bravo");
  assert.equal(archive.job.client, "Acme");
  assert.equal(archive.job.companyId, "bravo");
  assert.equal(archive.subcollections.notes[0].text, "sub note");
  const log = (await db.collection("jobCleanupLog").doc(r.logId).get()).data();
  assert.equal(log.by, "bAdm");
  assert.equal(log.companyId, "bravo");
  assert.deepEqual(log.jobIds.sort(), ["j1", "j2"]);
  assert.ok(log.at);
  assert.equal(log.includeTimesheets, false);
  assert.equal((await db.doc("cleanupExports/" + id).get()).data().used, true);
  assert.equal((await run("bAdm", { exportId: id, jobIds: ["j1", "j2"], typed: "DELETE 2 JOBS" })).reason, "download-already-used");
});

test("with the timesheet box ticked, only this company's named entries go, and a sent sheet is kept", async () => {
  await db.collection("jobs").doc("j3").set(old("j3", { sm8JobNo: "B-j1" }));
  const id = await download("bAdm", "bravo", ["j3"], "dlrunts00001");
  const r = await run("bAdm", { exportId: id, jobIds: ["j3"], typed: "DELETE 1 JOBS", includeTimesheets: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.timesheetEntriesRemoved, 1);
  const sheet = (await db.doc("timesheets/bOp_2026-03-02").get()).data();
  assert.deepEqual(Object.keys(sheet.entries), ["e2"]);
  const sent = (await db.doc("timesheets/bOp_2026-02-23").get()).data();
  assert.deepEqual(Object.keys(sent.entries), ["e3"]);
  const other = (await db.doc("timesheets/bOp_charlie").get()).data();
  assert.deepEqual(Object.keys(other.entries), ["e9"]);
  assert.equal(await exists("jobs/hwLive"), true);
  assert.equal(await exists("jobs/hwLegacy"), true);
});

test("a Heartwood admin can delete one explicitly tagged job on the emulator, and not the legacy row", async () => {
  const id = await download(ALEX, "heartwood", ["hwLive"], "dlheartok001");
  const r = await run(ALEX, { exportId: id, jobIds: ["hwLive"], typed: "DELETE 1 HEARTWOOD JOBS" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.deleted, 1);
  assert.equal(await exists("jobs/hwLive"), false);
  assert.equal(await exists("jobs/hwLegacy"), true);
  assert.equal(await fileExists("tenants/heartwood/jobs/hwLive/photos/hw.jpg"), false);
  assert.equal(await fileExists("tenants/heartwood/jobCleanupArchive/hwLive/photos_hw.jpg"), true);
  const archive = (await db.collection("jobCleanupArchive").doc("dlheartok001_hwLive").get()).data();
  assert.equal(archive.companyId, "heartwood");
  assert.equal(archive.job.client, "Creek Rd");
  assert.equal(await exists("jobs/charlieOld"), true);
  assert.equal(await exists("receipts/r1"), true);
});
