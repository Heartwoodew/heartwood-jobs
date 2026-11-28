// F4: bounded job lists. Pure helpers in app/features/job-lists.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DONE_WINDOW_DAYS, doneCutoff, crewCutoff, mergeById, isFallbackError, olderDoneDecision, doneSinceFor, crewJobs, olderDoneNote } from "../../app/features/job-lists.js";

test("cutoffs", () => {
  assert.equal(doneCutoff("2026-11-29"), "2026-08-31");
  assert.equal(crewCutoff("2026-11-29"), "2026-10-15");
  assert.equal(DONE_WINDOW_DAYS, 90);
});

test("olderDoneDecision never hides work that may still need invoicing", () => {
  assert.deepEqual(olderDoneDecision({ total: 10, recent: 4, older: 6, olderInvoiced: 6, olderRemoved: 0 }), { load: false, reason: "all-older-invoiced" });
  assert.equal(olderDoneDecision({ total: 10, recent: 4, older: 6, olderInvoiced: 5, olderRemoved: 0 }).mode, "older");
  assert.equal(olderDoneDecision({ total: 10, recent: 4, older: 6, olderInvoiced: 4, olderRemoved: 2 }).load, false);
  assert.equal(olderDoneDecision({ total: 11, recent: 4, older: 6, olderInvoiced: 6, olderRemoved: 0 }).mode, "all", "a Done job with no date string: old full list");
  assert.equal(olderDoneDecision({ total: 10, recent: null, older: 6, olderInvoiced: 6, olderRemoved: 0 }).mode, "all", "a failed count: old full list");
  assert.equal(olderDoneDecision(null).mode, "all");
});

test("doneSinceFor widens only for an older performance period", () => {
  assert.equal(doneSinceFor("2026-11-01", "2026-11-29"), "2026-08-31");
  assert.equal(doneSinceFor("2026-01-01", "2026-11-29"), "2026-01-01");
  assert.equal(doneSinceFor("", "2026-11-29"), "2026-08-31");
});

test("mergeById and crewJobs keep one copy and only open stale jobs", () => {
  assert.deepEqual(mergeById([{ id: "a", v: 1 }], [{ id: "a", v: 2 }, { id: "b" }]).map(j => j.id + (j.v || "")), ["a1", "b"]);
  const r = crewJobs([{ id: "w" }], [{ id: "u", date: "" }], [{ id: "o", status: "Scheduled" }, { id: "d", status: "Done" }, { id: "w", status: "In progress" }]);
  assert.deepEqual(r.map(j => j.id), ["w", "u", "o"]);
});

test("fallback errors", () => {
  assert.equal(isFallbackError({ code: "failed-precondition", message: "The query requires an index" }), true);
  assert.equal(isFallbackError({ code: "unavailable" }), true);
  assert.equal(isFallbackError({ code: "permission-denied" }), false);
  assert.match(olderDoneNote("idle"), /last 90 days/);
  assert.equal(olderDoneNote("all"), "");
});

test("the new job-list queries have composite indexes", () => {
  const idx = JSON.parse(readFileSync(new URL("../firestore.indexes.json", import.meta.url), "utf8")).indexes;
  const has = (...f) => idx.some(i => i.collectionGroup === "jobs" && i.fields.length === f.length && f.every(([p, o], k) => i.fields[k].fieldPath === p && (i.fields[k].order === o || i.fields[k].arrayConfig === o)));
  assert.ok(has(["companyId", "ASCENDING"], ["status", "ASCENDING"], ["date", "ASCENDING"]), "jobs companyId + status + date");
  assert.ok(has(["companyId", "ASCENDING"], ["status", "ASCENDING"], ["invoiced", "ASCENDING"], ["date", "ASCENDING"]), "jobs companyId + status + invoiced + date");
  assert.ok(has(["companyId", "ASCENDING"], ["status", "ASCENDING"], ["invoiceExcluded", "ASCENDING"], ["date", "ASCENDING"]), "jobs companyId + status + invoiceExcluded + date");
  assert.ok(has(["companyId", "ASCENDING"], ["assigned", "CONTAINS"], ["date", "ASCENDING"]), "jobs companyId + assigned + date");
  assert.ok(has(["companyId", "ASCENDING"], ["assigned", "CONTAINS"], ["status", "ASCENDING"]), "jobs companyId + assigned + status");
  assert.ok(idx.some(i => i.collectionGroup === "hoursExports"), "hoursExports companyId + createdAt (limit 20)");
});
