import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LIVE_PROJECT_ID, buildCleanupExport, checkCleanupRequest, cleanupBlocker, confirmOk, confirmPhrase, cutoffDate, cutoffDays,
  exportRecord, finishedOn, heartwoodLiveReason, jobsCsv, linkedTimesheetRows, selectOldJobs, timesheetRemovals, EXPORT_MAX_AGE_MS,
} from "../../app/features/job-cleanup.js";
import { SYNC_UID, callerScope } from "../functions/lib/job-cleanup-run.js";

const NOW = Date.parse("2026-11-11T02:00:00Z"); // 12:00 Brisbane
const opts = { companyId: "bravo", now: NOW, days: 90 };
const job = (id, extra = {}) => ({ id, companyId: "bravo", status: "Done", date: "2026-05-01", client: "Acme", address: id + " Test St", assigned: ["op1"], ...extra });

test("cut-off is 90 days by default, adjustable, and never below 30", () => {
  assert.equal(cutoffDays(undefined), 90);
  assert.equal(cutoffDays(5), 30);
  assert.equal(cutoffDays(99999), 3650);
  assert.equal(cutoffDate(NOW, 90), "2026-08-13");
  assert.equal(cutoffDate(Date.parse("2026-11-11T14:30:00Z"), 90), "2026-08-14"); // just after midnight Brisbane
});

test("only finished jobs of this company older than the cut-off are listed", () => {
  const jobs = [
    job("old"), job("cancel", { status: "Cancelled" }), job("inv", { status: "Invoiced" }), job("legacy", { status: "", sm8Status: "Completed" }),
    job("recent", { date: "2026-10-30" }), job("recentDone", { date: "2026-01-01", completedAt: { seconds: Date.parse("2026-10-01T00:00:00Z") / 1000 } }),
    job("open", { status: "Scheduled" }), job("progress", { status: "In progress" }),
    job("other", { companyId: "charlie" }), job("hw", { companyId: undefined }), job("held", { retention: { state: "held" } }), job("nodate", { date: "" }),
  ];
  assert.deepEqual(selectOldJobs(jobs, opts).map(j => j.id).sort(), ["cancel", "inv", "legacy", "old"]);
  assert.equal(cleanupBlocker(jobs.find(j => j.id === "hw"), opts), "no-company");
  assert.equal(cleanupBlocker(jobs.find(j => j.id === "hw"), { companyId: "heartwood", now: NOW, days: 90 }), "no-company");
  assert.equal(cleanupBlocker(jobs.find(j => j.id === "other"), opts), "other-company");
  assert.equal(cleanupBlocker(jobs.find(j => j.id === "recentDone"), opts), "too-recent");
  assert.equal(cleanupBlocker(jobs.find(j => j.id === "open"), opts), "not-finished");
  assert.equal(finishedOn(jobs.find(j => j.id === "recentDone")), "2026-10-01");
});

test("the confirmation must be typed exactly (any case)", () => {
  assert.equal(confirmPhrase(12), "DELETE 12 JOBS");
  assert.equal(confirmPhrase(2, "heartwood"), "DELETE 2 HEARTWOOD JOBS");
  assert.equal(confirmOk("delete 12 jobs", 12), true);
  assert.equal(confirmOk("DELETE 11 JOBS", 12), false);
  assert.equal(confirmOk("", 12), false);
  assert.equal(confirmOk("DELETE 2 JOBS", 2, "heartwood"), false);
  assert.equal(confirmOk("delete 2 heartwood jobs", 2, "heartwood"), true);
});

test("the download has job details, notes, linked timesheets, receipt details and optional photos", () => {
  const jobs = [job("j1", { sm8JobNo: "B-101", notes: "=HYPERLINK(\"x\")", log: [{ at: "2026-05-01", byName: "Bo", text: "Done" }] }), job("j2", { date: "2026-04-01" })];
  const sheets = [{ id: "op1_2026-04-27", uid: "op1", name: "Bo", weekStart: "2026-04-27", entries: {
    e1: { date: "2026-05-01", start: "07:00", finish: "15:00", job: "B-101 spoil" },
    e2: { date: "2026-04-29", start: "07:00", finish: "12:00", job: "other work" },
  } }, { id: "op1_2026-03-30", uid: "op1", name: "Bo", weekStart: "2026-03-30", entries: { e3: { date: "2026-04-01", start: "06:00", finish: "10:00", job: "" } } }];
  const receipts = [{ id: "r1", jobId: "j1", supplier: "Ampol", amountInc: 42, uid: "op1" }, { id: "r2", jobId: "zzz", supplier: "x" }];
  const photos = [{ jobId: "j1", name: "a.jpg", bytes: new Uint8Array([1, 2, 3]) }, { jobId: "nope", name: "b.jpg", bytes: new Uint8Array([4]) }];
  const out = buildCleanupExport({ companyId: "bravo", jobs, sheets, receipts, photos, now: NOW, days: 90, by: "Bea" });
  assert.deepEqual(out.counts, { jobs: 2, timesheetRows: 2, receipts: 1, photos: 1 });
  const text = Buffer.from(out.zip).toString("latin1");
  for (const name of ["README.txt", "jobs.csv", "timesheets.csv", "receipts.csv", "photos/B-101_j1/a.jpg"]) assert.ok(text.includes(name), name);
  assert.ok(!text.includes("b.jpg"));
  assert.match(jobsCsv(jobs), /"'=HYPERLINK/);
  const rows = linkedTimesheetRows(sheets, jobs);
  assert.deepEqual(rows.map(r => [r.job.id, r.entry.date, r.link]), [["j1", "2026-05-01", "named"], ["j2", "2026-04-01", "same-day"]]);
  assert.match(out.filename, /^old-jobs-bravo-2026-11-11\.zip$/);
});

test("timesheet removal only touches entries that name a deleted job, and never a sent sheet", () => {
  const jobs = [job("j1", { sm8JobNo: "B-101" })];
  const plans = timesheetRemovals([
    { id: "a", entries: { e1: { job: "B-101" }, e2: { job: "B-202" } } },
    { id: "b", entries: { e3: { job: "b-101 spoil" } } },
    { id: "c", sent: true, entries: { e4: { job: "B-101" } } },
    { id: "d", entries: { e5: { job: "" } } },
  ], jobs);
  assert.deepEqual(plans, [{ id: "a", removeEntryIds: ["e1"], deleteSheet: false }, { id: "b", removeEntryIds: ["e3"], deleteSheet: true }]);
});

test("the server refuses without a fresh, unused download by the same admin, the typed text, and eligible jobs", () => {
  const jobs = [job("j1"), job("j2")];
  const exportDoc = { ...exportRecord({ companyId: "bravo", uid: "adm", jobIds: ["j1", "j2"], days: 90 }), createdAtMs: NOW - 60000 };
  const base = { uid: "adm", companyId: "bravo", isAdmin: true, exportDoc, nowMs: NOW, jobIds: ["j1", "j2"], jobs, typed: "DELETE 2 JOBS" };
  assert.equal(checkCleanupRequest(base).ok, true);
  const why = over => checkCleanupRequest({ ...base, ...over }).reason;
  assert.equal(why({ uid: "" }), "sign-in");
  assert.equal(why({ isAdmin: false }), "admins-only");
  assert.equal(why({ exportDoc: null }), "download-first");
  assert.equal(why({ exportDoc: { ...exportDoc, createdBy: "other" } }), "not-your-download");
  assert.equal(why({ exportDoc: { ...exportDoc, companyId: "charlie" } }), "not-your-download");
  assert.equal(why({ exportDoc: { ...exportDoc, used: true } }), "download-already-used");
  assert.equal(why({ exportDoc: { ...exportDoc, createdAtMs: NOW - EXPORT_MAX_AGE_MS - 1 } }), "download-too-old");
  assert.equal(why({ jobIds: ["j1", "j2", "j3"], typed: "DELETE 3 JOBS" }), "not-in-download");
  assert.equal(why({ jobIds: ["j1"], typed: "DELETE 1 JOBS" }), "not-in-download");
  assert.equal(why({ typed: "DELETE 1 JOBS" }), "confirm-text");
  assert.equal(why({ jobs: [job("j1"), job("j2", { status: "Scheduled" })] }), "not-eligible");
  assert.equal(why({ jobs: [job("j1"), job("j2", { companyId: "charlie" })] }), "not-eligible");
  assert.equal(why({ jobIds: ["j1", "../x"] }), "bad-job-list");
});

test("Heartwood's real data cannot be bulk-wiped by mistake", () => {
  assert.equal(LIVE_PROJECT_ID, "heartwood-9f37f");
  assert.equal(heartwoodLiveReason({ companyId: "bravo", projectId: LIVE_PROJECT_ID }), "");
  assert.equal(heartwoodLiveReason({ companyId: "heartwood", projectId: LIVE_PROJECT_ID }), "heartwood-live-locked");
  assert.equal(heartwoodLiveReason({ companyId: "heartwood", projectId: LIVE_PROJECT_ID, allowLiveHeartwood: true }), "");
  const legacy = { id: "legacy1", status: "Done", date: "2020-01-01", client: "Old site" };
  const tagged = job("hw1", { companyId: "heartwood", date: "2020-01-01", client: "Creek Rd" });
  const other = job("br1");
  assert.equal(cleanupBlocker(legacy, { companyId: "heartwood", now: NOW, days: 90 }), "no-company");
  assert.deepEqual(selectOldJobs([legacy, tagged, other], { companyId: "heartwood", now: NOW, days: 90 }).map(j => j.id), ["hw1"]);
  const exportDoc = { ...exportRecord({ companyId: "heartwood", uid: "alex", jobIds: ["legacy1", "hw1", "br1"], days: 90 }), createdAtMs: NOW - 1000 };
  const locked = checkCleanupRequest({
    uid: "alex", companyId: "heartwood", isAdmin: true, exportDoc, nowMs: NOW,
    jobIds: ["legacy1", "hw1", "br1"], jobs: [legacy, tagged, other], typed: "DELETE 3 HEARTWOOD JOBS",
    projectId: LIVE_PROJECT_ID, allowLiveHeartwood: false,
  });
  assert.equal(locked.ok, false);
  assert.equal(locked.reason, "heartwood-live-locked");
  const ordinaryPhrase = checkCleanupRequest({
    uid: "alex", companyId: "heartwood", isAdmin: true,
    exportDoc: { ...exportRecord({ companyId: "heartwood", uid: "alex", jobIds: ["hw1"], days: 90 }), createdAtMs: NOW - 1000 },
    nowMs: NOW, jobIds: ["hw1"], jobs: [tagged], typed: "DELETE 1 JOBS", projectId: "demo-heartwood",
  });
  assert.equal(ordinaryPhrase.reason, "confirm-text");
  const unscoped = checkCleanupRequest({
    uid: "alex", companyId: "heartwood", isAdmin: true,
    exportDoc: { ...exportRecord({ companyId: "heartwood", uid: "alex", jobIds: ["legacy1"], days: 90 }), createdAtMs: NOW - 1000 },
    nowMs: NOW, jobIds: ["legacy1"], jobs: [legacy], typed: "DELETE 1 HEARTWOOD JOBS", projectId: "demo-heartwood",
  });
  assert.equal(unscoped.reason, "not-eligible");
  assert.equal(unscoped.blocked[0].why, "no-company");
  const cross = checkCleanupRequest({
    uid: "b", companyId: "bravo", isAdmin: true,
    exportDoc: { ...exportRecord({ companyId: "bravo", uid: "b", jobIds: ["hw1"], days: 90 }), createdAtMs: NOW - 1000 },
    nowMs: NOW, jobIds: ["hw1"], jobs: [tagged], typed: "DELETE 1 JOBS", projectId: LIVE_PROJECT_ID,
  });
  assert.equal(cross.reason, "not-eligible");
  assert.equal(cross.blocked[0].why, "other-company");
  const staff = checkCleanupRequest({
    uid: "s", companyId: "heartwood", isAdmin: false,
    exportDoc: { ...exportRecord({ companyId: "heartwood", uid: "s", jobIds: ["hw1"], days: 90 }), createdAtMs: NOW - 1000 },
    nowMs: NOW, jobIds: ["hw1"], jobs: [tagged], typed: "DELETE 1 HEARTWOOD JOBS",
    projectId: LIVE_PROJECT_ID, allowLiveHeartwood: true,
  });
  assert.equal(staff.reason, "admins-only");
});

test("who may clean up: Heartwood by the admin uid list or a grant, other companies by an admin profile", () => {
  assert.deepEqual(callerScope("1JKLsoxkQNfkphBBO0vDz2ziEyj2", null), { companyId: "heartwood", isAdmin: true, name: "" });
  assert.equal(callerScope("hwFake", { role: "admin" }).isAdmin, false);
  assert.equal(callerScope("hwFake2", { role: "admin", companyId: "heartwood" }).isAdmin, false);
  assert.equal(callerScope(SYNC_UID, null).isAdmin, false);
  assert.equal(callerScope(SYNC_UID, { role: "admin", companyId: "heartwood", name: "Box" }, true).isAdmin, false);
  assert.deepEqual(callerScope("granted", { role: "admin", companyId: "heartwood", name: "Sam" }, true), { companyId: "heartwood", isAdmin: true, name: "Sam" });
  assert.deepEqual(callerScope("b", { role: "admin", companyId: "bravo", name: "Bea" }), { companyId: "bravo", isAdmin: true, name: "Bea" });
  assert.equal(callerScope("s", { role: "supervisor", companyId: "bravo" }).isAdmin, false);
  assert.equal(callerScope("o", { role: "operator", companyId: "bravo" }).isAdmin, false);
  assert.equal(callerScope("c", { role: "admin", companyId: "charlie" }).companyId, "charlie");
});

test("clean-up never runs on a schedule and the page hides it from non-admins", () => {
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  assert.match(index, /export const cleanupOldJobs = onCall\(/);
  assert.doesNotMatch(index, /cleanup[\s\S]{0,200}onSchedule|onSchedule[\s\S]{0,200}cleanup/i);
  assert.match(index, /JOB_CLEANUP_ALLOW_HEARTWOOD/);
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(app, /\(k === "invoices" \|\| k === "cleanup"\) && \(!me \|\| me\.role !== "admin"\)/);
  assert.match(app, /const canDelete = !!\(c\.exported && /);
  assert.match(app, /Find old jobs/);
  assert.match(app, /Type <b>/);
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v212-photo-restore-verify/);
  assert.match(sw, /features\/job-cleanup\.js/);
});

test("cleanup rules live only in the production rules file", () => {
  const prod = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
  const emu = readFileSync(new URL("../emulator/firestore.rules", import.meta.url), "utf8");
  assert.match(prod, /BEGIN JOB CLEANUP RULES/);
  assert.match(prod, /match \/cleanupExports\/\{id\}/);
  assert.match(prod, /match \/jobCleanupLog\/\{id\}/);
  assert.match(prod, /match \/jobCleanupArchive\/\{id\}/);
  assert.match(prod, /allow update, delete: if false/);
  assert.doesNotMatch(emu, /cleanupExports|jobCleanupLog|jobCleanupArchive|JOB CLEANUP/);
});

test("a job number only matches as a whole word", async () => {
  const { entryNamesJob } = await import("../../app/features/job-cleanup.js");
  const j = { id: "abcdefghijklmnopqrst", sm8JobNo: "B-101" };
  assert.equal(entryNamesJob({ job: "B-101 spoil" }, j), true);
  assert.equal(entryNamesJob({ job: "job b-101" }, j), true);
  assert.equal(entryNamesJob({ job: "B-1010" }, j), false);
  assert.equal(entryNamesJob({ job: "XB-101" }, j), false);
  assert.equal(entryNamesJob({ job: "id abcdefghijklmnopqrst" }, j), true);
});
