import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { owedReceiptRows, jobReceiptsSectionHtml, isVeoliaSupplier } from "../../app/features/receipts.js";
import { claimsScreenHtml, mergeOwedWithJobReceipts, owedByPerson } from "../../app/features/claims.js";

const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");

const queued = {
  id: "faof3ab8mhaBccVJUWYI",
  workerName: "Patrick",
  supplier: "Garden city landscape centre - lawn starter",
  amountInc: 301,
  jobNo: "HW-JVDA",
  status: "queued",
  paidPersonally: true,
  createdAtIso: "2026-11-27T07:37:00.141Z",
};

test("owed receipt rows include queued paid-personally receipts and skip Veolia and already-paid ledger rows", () => {
  const led = [
    { id: "paid1", receiptId: "paid1", supplier: "Bunnings", paid: true, workerName: "Sam", amountInc: 12, date: "2026-11-01" },
    { id: "open1", receiptId: "open1", supplier: "Caltex", paid: false, workerName: "Sam", amountInc: 20, date: "2026-11-20" },
    { id: "veo1", supplier: "Veolia wattleglen - tip fees", paid: false, workerName: "Patrick", amountInc: 50, date: "2026-11-21" },
  ];
  const q = [
    queued,
    { id: "open1", status: "queued", supplier: "Caltex", paidPersonally: true }, // already on the ledger
    { id: "veo2", status: "queued", supplier: "VEOLIA Sunshine", paidPersonally: true, amountInc: 9 },
    { id: "filed", status: "filed", supplier: "Bunnings", paidPersonally: true, amountInc: 5 },
  ];
  const rows = owedReceiptRows(led, q);
  assert.deepEqual(rows.map(r => r.id), ["faof3ab8mhaBccVJUWYI", "open1"]);
  assert.equal(rows[0].pending, true);
  assert.equal(rows[0].date, queued.createdAtIso);
  assert.equal(rows[1].pending, undefined);
  assert.equal(isVeoliaSupplier("Veolia wattleglen - tip fees"), true);
});

test("the job-receipts section lists Mark paid and omits it when the amount is missing", () => {
  const html = jobReceiptsSectionHtml([queued]);
  assert.match(html, /Job receipts to pay back/);
  assert.match(html, /Patrick/);
  assert.match(html, /HW-JVDA/);
  assert.match(html, /data-rb-job-paid="faof3ab8mhaBccVJUWYI"/);
  assert.match(html, />Mark paid</);
  const need = jobReceiptsSectionHtml([{ ...queued, id: "need1", amountInc: null, tonnes: 1.2 }]);
  assert.match(need, /needs \$/i);
  assert.doesNotMatch(need, /data-rb-job-paid="need1"/);
  assert.match(jobReceiptsSectionHtml([]), /None waiting/);
});

test("the Reimbursements screen shows unpaid job receipts beside claims and folds them into owed totals", () => {
  const claims = [{ id: "rc1", uid: "op1", name: "Sam", status: "approved", amountCents: 1000, supplier: "Ampol", date: "2026-11-08", category: "fuel", paidWith: "cash" }];
  const merged = mergeOwedWithJobReceipts(owedByPerson(claims), [queued]);
  const pat = merged.find(o => o.name === "Patrick");
  const sam = merged.find(o => o.name === "Sam");
  assert.equal(pat.approvedCents, 30100);
  assert.equal(sam.approvedCents, 1000);
  const html = claimsScreenHtml({
    claims, uid: "adm", isAdmin: true, jobs: [], today: "2026-11-30",
    owedReceipts: [queued], canPayReceipts: true,
    jobReceiptsHtml: jobReceiptsSectionHtml([queued]),
  });
  assert.match(html, /Job receipts to pay back/);
  assert.match(html, /data-rb-job-paid="faof3ab8mhaBccVJUWYI"/);
  assert.match(html, /Patrick/);
  assert.match(html, /\$301\.00/);
  assert.match(html, /All claims/);
});

test("staff do not see the job-receipts payback list", () => {
  const html = claimsScreenHtml({
    claims: [], uid: "op1", isAdmin: false, jobs: [],
    owedReceipts: [queued], canPayReceipts: false,
    jobReceiptsHtml: jobReceiptsSectionHtml([queued]),
  });
  assert.doesNotMatch(html, /Job receipts to pay back/);
  assert.doesNotMatch(html, /data-rb-job-paid/);
});

test("admin boot starts the receipt-ledger listeners and donePill does not remove the shared wrapper", () => {
  assert.match(app, /leaveStart\(\);\s*claimsStart\(\);\s*reimbSubs\(\);/);
  assert.match(app, /function ensureFabwrap\(/);
  assert.match(app, /function pruneFabwrap\(/);
  assert.match(app, /Never remove #fabwrap here/);
  // donePill used to call fw.remove() when not on dispatch/jobs, which tore down the reimbursements pill.
  const done = app.slice(app.indexOf("function donePill()"), app.indexOf("function donePill()") + 800);
  assert.doesNotMatch(done, /if\s*\(!show\)\s*\{\s*if\s*\(fw\)\s*fw\.remove\(\)/);
  assert.match(done, /if \(!show\) \{ if \(el\) el\.remove\(\); pruneFabwrap\(\); return; \}/);
  assert.match(app, /function reimbRefreshViews\(/);
  assert.match(app, /ui\.view === "reimb" \|\| ui\.view === "home" \|\| ui\.view === "claims"/);
  assert.match(app, /data-rb-job-paid/);
  assert.match(sw, /const VERSION = "callup-shell-v212-photo-restore-verify"/);
  assert.match(app, /SHELL_VERSION = "callup-shell-v212-photo-restore-verify"/);
});
