import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import {
  formatJobberWhen, isJobberJob, jobberChipHtml, jobberChipText, jobberPo, jobberQueueItem, jobberRef, jobberStatusPatch,
} from "../app/features/jobber-complete.js";

const SHELL = "callup-shell-v212-photo-restore-verify";
const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
const ticket = readFileSync(new URL("../app/features/support-ticket.js", import.meta.url), "utf8");
const migration = readFileSync(new URL("../cloud/MIGRATION.md", import.meta.url), "utf8");
const feature = readFileSync(new URL("../app/features/jobber-complete.js", import.meta.url), "utf8");
const shared = readFileSync(new URL("../cloud/functions/shared/jobber-complete.js", import.meta.url), "utf8");

const chip = app.slice(app.indexOf("function dispatchChip"), app.indexOf("function inviteDisplayNow"));
const mobile = app.slice(app.indexOf("function mobileDispatch"), app.indexOf("function bindMobileDispatch"));
const card = app.slice(app.indexOf("function editJob"), app.indexOf("function jobFactWhenInner"));
const detail = app.slice(app.indexOf("function renderOpDetail"), app.indexOf("const logEntry"));
const opCard = app.slice(app.indexOf("function opCard"), app.indexOf("function bindOp"));
const op = app.slice(app.indexOf("async function opAction"), app.indexOf("function emailActorRole"));
const start = app.slice(app.indexOf("async function startJobDoc"), app.indexOf("function staffPageHtml"));
const save = app.slice(app.indexOf("if (data.status === \"Done\" && j.status !== \"Done\")"), app.indexOf("const qldPick"));

function imported(extra = {}) {
  return {
    id: "j_jobber_909_royal",
    source: "app",
    status: "Scheduled",
    notes: "From Jobber #909",
    address: "1 Royal St, Brisbane",
    date: "2026-12-02",
    description: "Site Clean 1 - PO LKY211371-144SIT-O04 Assessment",
    client: "Joyful Drops",
    poAmount: 900,
    invoiceAmount: 1200,
    quoteAmount: 800,
    ...extra,
  };
}

test("an imported Jobber job is recognised from the id or from the notes", () => {
  assert.equal(isJobberJob(imported()), true);
  assert.equal(isJobberJob({ id: "j_jobber_966_cma", notes: "" }), true);
  assert.equal(isJobberJob({ id: "abc", notes: "Jobber job #966" }), true);
  assert.equal(isJobberJob({ id: "abc", notes: "From Jobber #12" }), true);
  assert.equal(isJobberJob({ id: "abc", notes: "Ordinary site clean" }), false);
  assert.equal(isJobberJob({ id: "abc", jobber: { number: "42", kind: "visit" } }), true);
  assert.equal(isJobberJob(null), false);
  const fromId = jobberRef(imported());
  assert.equal(fromId.number, "909");
  assert.equal(fromId.kind, "assessment");
  assert.equal(fromId.scheduledDate, "2026-12-02");
  assert.match(fromId.title, /PO LKY211371-144SIT-O04/);
  assert.equal(jobberPo(imported()), "LKY211371-144SIT-O04");
  const fromNotes = jobberRef({ id: "abc", notes: "Jobber job #966", client: "CMA", date: "2026-12-03" });
  assert.equal(fromNotes.number, "966");
  assert.equal(fromNotes.title, "CMA");
  assert.equal(fromNotes.scheduledDate, "2026-12-03");
  const stored = jobberRef({
    id: "custom",
    jobber: { number: "42", kind: "visit", url: "https://secure.getjobber.com/jobs/42", title: "Tap visit", scheduledDate: "2026-12-04" },
    po: "PO-9",
  });
  assert.deepEqual(stored, {
    number: "42", kind: "visit", url: "https://secure.getjobber.com/jobs/42", title: "Tap visit", scheduledDate: "2026-12-04",
  });
  assert.equal(jobberPo({ po: "PO-9", description: "PO SHOULD-NOT-WIN" }), "PO-9");
});

test("Done queues a pending tick and reopening a pending tick cancels it, without prices", () => {
  const job = imported();
  const pending = jobberStatusPatch(job, "Done", { uid: "crew1", name: "Sam", requestedAt: "stamp" });
  assert.deepEqual(Object.keys(pending), ["jobberComplete"]);
  assert.deepEqual(pending.jobberComplete, {
    state: "pending", requestedAt: "stamp", requestedBy: "crew1", requestedByName: "Sam",
  });
  assert.equal(JSON.stringify(pending).includes("poAmount"), false);
  assert.equal(JSON.stringify(pending).includes("900"), false);
  assert.deepEqual(jobberStatusPatch(job, "In progress", { uid: "crew1" }), {});
  assert.deepEqual(jobberStatusPatch({ ...job, status: "Done", jobberComplete: pending.jobberComplete }, "Done", { uid: "crew1" }), {});
  const doneAlready = jobberStatusPatch({ ...job, status: "Scheduled", jobberComplete: { state: "done" } }, "Done", { uid: "crew1" });
  assert.deepEqual(doneAlready, {});
  const retry = jobberStatusPatch({ ...job, status: "Scheduled", jobberComplete: { state: "failed", note: "popup" } }, "Done", { uid: "crew1", name: "Sam", requestedAt: "again" });
  assert.equal(retry.jobberComplete.state, "pending");
  const opened = { ...job, status: "Done", jobberComplete: { state: "pending", requestedAt: "stamp", requestedBy: "crew1", requestedByName: "Sam" } };
  const cancelled = jobberStatusPatch(opened, "Scheduled", { uid: "office" });
  assert.equal(cancelled.jobberComplete.state, "cancelled");
  assert.equal(cancelled.jobberComplete.requestedAt, "stamp");
  assert.equal(cancelled.jobberComplete.requestedBy, "crew1");
  assert.equal(jobberStatusPatch({ ...opened, jobberComplete: { state: "done", requestedAt: "stamp", requestedBy: "crew1", requestedByName: "Sam" } }, "Scheduled").jobberComplete, undefined);
  assert.deepEqual(jobberStatusPatch({ id: "plain", status: "Scheduled", notes: "no" }, "Done", { uid: "crew1" }), {});
});

test("the queue row is the pending Jobber fields only", () => {
  const row = jobberQueueItem("j_jobber_909_royal", { ...imported(), jobberComplete: { state: "pending" } });
  assert.deepEqual(Object.keys(row).sort(), ["address", "date", "jobId", "kind", "number", "po", "title"]);
  assert.equal(row.number, "909");
  assert.equal(row.kind, "assessment");
  assert.equal(row.po, "LKY211371-144SIT-O04");
  assert.equal(jobberQueueItem("j_jobber_909_royal", imported()), null);
  assert.equal(jobberQueueItem("plain", { id: "plain", notes: "no", jobberComplete: { state: "pending" } }), null);
});

test("office sees the Jobber chip and crew see nothing, including prices in a note", () => {
  const waiting = { ...imported(), status: "Done", jobberComplete: { state: "pending" } };
  assert.equal(jobberChipText(waiting, { office: true }), "Jobber: waiting to tick");
  assert.equal(jobberChipText(waiting, { office: false }), "");
  assert.equal(jobberChipHtml(waiting, { office: false }), "");
  const when = "2026-12-02T05:24:00Z";
  const done = { ...imported(), jobberComplete: { state: "done", doneAt: when } };
  const doneText = jobberChipText(done, { office: true });
  assert.match(doneText, /^Jobber: ticked complete /);
  assert.equal(formatJobberWhen(when).includes("Dec"), true);
  assert.match(doneText, /3:24/);
  const failed = { ...imported(), jobberComplete: { state: "failed", note: "Completed box missing. $450 ex GST" } };
  assert.equal(jobberChipText(failed, { office: true }), "Jobber: needs attention - Completed box missing. $450 ex GST");
  assert.equal(jobberChipHtml(failed, { office: false }), "");
  assert.match(jobberChipHtml(failed, { office: true }), /class="qpill jobber-chip jobber-failed"/);
  assert.equal(jobberChipText({ ...imported(), jobberComplete: { state: "cancelled" } }, { office: true }), "");
  assert.equal(jobberChipText({ id: "plain", jobberComplete: { state: "pending" } }, { office: true }), "Jobber: waiting to tick");
});

test("Complete job, the office form, and the offline queue all attach the tick", () => {
  assert.match(sw, new RegExp(`const VERSION = "${SHELL}"`));
  assert.match(sw, /features\/jobber-complete\.js/);
  assert.match(app, new RegExp(`let SHELL_VERSION = "${SHELL}"`));
  assert.match(ticket, new RegExp(`export const SHELL_VERSION = "${SHELL}"`));
  assert.match(migration, /callup-shell-v212-photo-restore-verify/);
  assert.equal(feature, shared);
  assert.match(op, /jobberStatusPatch\(j, "Done"/);
  assert.match(op, /queueWrite\(updateDoc\(ref, u\)/);
  const doneAt = op.indexOf('jobberStatusPatch(j, "Done"');
  assert.ok(doneAt > 0 && doneAt < op.indexOf("queueWrite(updateDoc(ref, u)"));
  assert.match(start, /jobberStatusPatch\(job, "In progress"/);
  assert.match(start, /queueWrite\(/);
  assert.match(save, /jobberStatusPatch\(\{ \.\.\.j, notes: data\.notes, description: data\.description \}/);
  assert.match(chip, /jobberChipHtml\(j, \{ office: canSeeMoney\(\) \}\)/);
  assert.match(mobile, /jobberChipHtml\(j, \{ office: canSeeMoney\(\) \}\)/);
  assert.match(card, /jobberChipHtml\(j, \{ office: canSeeMoney\(\) \}\)/);
  assert.match(detail, /jobberChipHtml\(j, \{ office: canSeeMoney\(\) \}\)/);
  assert.doesNotMatch(opCard, /jobberChipHtml/);
  assert.match(css, /\.jobber-chip\{/);
  assert.match(css, /\.jobber-chip\.jobber-pending\{background:#b45309\}/);
  assert.doesNotMatch(op + start + save, /poAmount|invoiceAmount|quoteAmount/);
});

test("the queue tool self-test lists and marks without other writes", () => {
  const run = spawnSync("python3", ["tools/jobber_complete_queue.py", "self-test"], {
    cwd: new URL("..", import.meta.url),
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /^ok\s*$/);
  const tool = readFileSync(new URL("../tools/jobber_complete_queue.py", import.meta.url), "utf8");
  assert.match(tool, /credentials\.ApplicationDefault/);
  assert.match(tool, /firebase_admin/);
  assert.match(tool, /jobberComplete\.state/);
  assert.match(tool, /jobberComplete\.doneAt/);
  assert.match(tool, /jobberComplete\.note/);
  assert.doesNotMatch(tool, /ref\.delete|\.delete\(/);
});
