import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  aggregateDumpedWeight, aggregateSignature, extractNetWeight, isDumpReceipt, isFlaggedDuplicate,
  isSiteCleanJob, isVeoliaDollarTest, storedWeightPatch, weightReading,
} from "../functions/shared/dump-weight.js";
import { applyDumpWeightChange } from "../functions/dump-weight.js";
import { dumpedHeadline, dumpedWeightChipHtml, dumpedWeightDetailHtml, isSiteCleanJob as appSiteClean, receiptShowsWeight } from "../../app/features/dump-weight.js";

const VEOLIA = `VEOLIA WATTLE GLEN
Gross Weight 21.40 t
Tare Weight 9.80 t
Net Weight 11.60 t
Total $184.50`;

test("net weight is read in tonnes, and kilograms and dollar amounts are not the weight", () => {
  assert.deepEqual(extractNetWeight(VEOLIA), { weightTonnes: 11.6, confidence: 0.93 });
  assert.deepEqual(extractNetWeight("NETT WT 9100 kg\nGROSS 18420 kg\nTARE 9320 kg"), { weightTonnes: 9.1, confidence: 0.93 });
  assert.deepEqual(extractNetWeight("Nett 3.250 tonnes"), { weightTonnes: 3.25, confidence: 0.93 });
  assert.deepEqual(extractNetWeight("Net 11,600 kg"), { weightTonnes: 11.6, confidence: 0.93 });
  assert.equal(extractNetWeight("Total $184.50"), null);
  assert.equal(extractNetWeight("Total $1.00"), null);
  assert.equal(extractNetWeight("Gross Weight 21.40 t"), null);
  const fromGross = extractNetWeight("Gross 12.50 t\nTare 8.20 t");
  assert.equal(fromGross.weightTonnes, 4.3);
  assert.equal(fromGross.confidence, 0.86);
  const inferred = extractNetWeight("Net 9100");
  assert.equal(inferred.weightTonnes, 9.1);
  assert.equal(inferred.confidence, 0.8);
});

test("a dump receipt stores weightTonnes, weightSource receipt, and confidence", () => {
  const read = weightReading({ supplier: "Veolia Wattle Glen", ocrText: VEOLIA, amountInc: 184.5 });
  assert.equal(read.applies, true);
  assert.equal(read.weightTonnes, 11.6);
  assert.equal(read.weightSource, "receipt");
  assert.equal(read.confidence, 0.93);
  assert.equal(read.unread, false);
  const typed = weightReading({ supplier: "Remondis", tonnes: 4.1 });
  assert.equal(typed.weightSource, "receipt");
  assert.equal(typed.weightTonnes, 4.1);
  assert.equal(typed.confidence, 0.8);
  const both = weightReading({ supplier: "BMI", tonnes: 11.6, text: "Net Weight 11.60 t" });
  assert.equal(both.weightTonnes, 11.6);
  assert.equal(both.confidence, 0.97);
  const unread = weightReading({ supplier: "Zilch", amountInc: 40 });
  assert.equal(unread.unread, true);
  assert.equal(unread.weightTonnes, null);
  assert.equal(unread.confidence, 0);
  const manual = weightReading({ supplier: "Flowrite", weightSource: "manual", weightTonnes: 6.5, tonnes: 1, text: "Net 9.000 t" });
  assert.equal(manual.weightSource, "manual");
  assert.equal(manual.weightTonnes, 6.5);
  assert.equal(manual.confidence, 1);
  assert.equal(storedWeightPatch({ supplier: "Bunnings", amountInc: 12 }), null);
  assert.deepEqual(storedWeightPatch({ supplier: "Remondis", tonnes: 2 }), {
    weightTonnes: 2, weightSource: "receipt", confidence: 0.8,
  });
  assert.equal(storedWeightPatch({ supplier: "Remondis", tonnes: 2, weightTonnes: 2, weightSource: "receipt", confidence: 0.8 }), null);
});

test("site clean totals skip duplicate flags, $1 Veolia tests, and other people's companies", () => {
  assert.equal(isDumpReceipt({ supplier: "BMI Resource Recovery" }), true);
  assert.equal(isDumpReceipt({ supplier: "Zilch" }), true);
  assert.equal(isDumpReceipt({ supplier: "Flowrite" }), true);
  assert.equal(isDumpReceipt({ supplier: "Remondis" }), true);
  assert.equal(isDumpReceipt({ supplier: "Veolia Wattleglen" }), true);
  assert.equal(isDumpReceipt({ supplier: "Bunnings - silt fence", amountInc: 18 }), false);
  assert.equal(isVeoliaDollarTest({ supplier: "Veolia Wattle Glen", amountInc: 1, tonnes: 5 }), true);
  assert.equal(isVeoliaDollarTest({ supplier: "Veolia", amountInc: 1.0 }), true);
  assert.equal(isVeoliaDollarTest({ supplier: "VEOLIA", amountCents: 100 }), true);
  assert.equal(isVeoliaDollarTest({ supplier: "Veolia", amountInc: 184.5 }), false);
  assert.equal(isVeoliaDollarTest({ supplier: "Remondis", amountInc: 1 }), false);
  assert.equal(isFlaggedDuplicate({ duplicate: true }), true);
  assert.equal(isFlaggedDuplicate({ flaggedDuplicate: true }), true);
  assert.equal(isFlaggedDuplicate({ status: "duplicate" }), true);
  assert.equal(isFlaggedDuplicate({ duplicateOf: "abc" }), true);
  assert.equal(isFlaggedDuplicate({ flags: ["duplicate"] }), true);
  assert.equal(isFlaggedDuplicate({ supplier: "Remondis", tonnes: 2 }), false);

  const job = { id: "j1", type: "clean", companyId: "heartwood" };
  const total = aggregateDumpedWeight(job, [
    { id: "a", supplier: "Veolia Wattle Glen", ocrText: VEOLIA, amountInc: 184.5, createdAtIso: "2026-12-01" },
    { id: "b", supplier: "Remondis", tonnes: 4.25, createdAtIso: "2026-12-02" },
    { id: "c", supplier: "BMI", amountInc: 90, createdAtIso: "2026-12-03" },
    { id: "d", supplier: "Veolia", amountInc: 1, tonnes: 9, createdAtIso: "2026-12-04" },
    { id: "e", supplier: "Zilch", tonnes: 3, duplicate: true, createdAtIso: "2026-12-05" },
    { id: "f", supplier: "Bunnings", amountInc: 22, createdAtIso: "2026-12-06" },
    { id: "g", supplier: "Flowrite", tonnes: 8, companyId: "bravo", createdAtIso: "2026-12-07" },
  ], "2026-12-02T00:00:00.000Z");
  assert.equal(total.tonnes, 15.85);
  assert.equal(total.receiptCount, 2);
  assert.equal(total.unreadCount, 1);
  assert.equal(total.updatedAt, "2026-12-02T00:00:00.000Z");
  assert.deepEqual(total.lines.map(row => row.id), ["a", "b", "c"]);
  assert.equal(total.lines[2].unread, true);
  assert.equal(total.lines[2].weightTonnes, null);
  const packed = JSON.stringify(total);
  assert.doesNotMatch(packed, /amountInc|price|\$|gst/i);
  assert.equal(aggregateDumpedWeight({ type: "spoil", companyId: "heartwood" }, [
    { id: "a", supplier: "Remondis", tonnes: 4 },
  ]), null);
  assert.equal(isSiteCleanJob({ type: "clean" }), true);
  assert.equal(isSiteCleanJob({ type: "site-clean" }), true);
  assert.equal(isSiteCleanJob({ types: ["spoil", "clean"] }), true);
  assert.equal(isSiteCleanJob({ type: "spoil", description: "then a site clean" }), false);
  assert.equal(appSiteClean({ type: "clean" }), isSiteCleanJob({ type: "clean" }));
  assert.equal(appSiteClean({ type: "spoil" }), false);
  assert.equal(receiptShowsWeight({ supplier: "Flowrite" }), true);
  assert.equal(receiptShowsWeight({ supplier: "Bunnings", amountInc: 10 }), false);
});

test("the job total is not rewritten when the weight is already stored", async () => {
  const receipt = { id: "r1", jobId: "j1", supplier: "Remondis", tonnes: 2, uid: "op1" };
  const writes = { receipts: [], jobs: [] };
  const job = { id: "j1", type: "clean", companyId: "heartwood" };
  await applyDumpWeightChange({
    receiptId: "r1",
    before: null,
    after: receipt,
    loadJob: async () => job,
    loadReceipts: async () => [receipt],
    saveReceipt: async (id, patch) => writes.receipts.push({ id, patch }),
    saveJob: async (id, weight) => writes.jobs.push({ id, weight }),
    now: "2026-12-02T01:00:00.000Z",
  });
  assert.equal(writes.receipts.length, 1);
  assert.equal(writes.receipts[0].patch.weightSource, "receipt");
  assert.equal(writes.jobs.length, 1);
  assert.equal(writes.jobs[0].weight.tonnes, 2);
  assert.equal(writes.jobs[0].weight.receiptCount, 1);
  assert.doesNotMatch(JSON.stringify(writes.jobs[0].weight), /amount|\$/);

  const stored = { ...receipt, ...writes.receipts[0].patch };
  const again = { receipts: [], jobs: [] };
  await applyDumpWeightChange({
    receiptId: "r1",
    before: stored,
    after: stored,
    loadJob: async () => ({ ...job, dumpedWeight: writes.jobs[0].weight }),
    loadReceipts: async () => [stored],
    saveReceipt: async () => { throw new Error("receipt rewritten"); },
    saveJob: async () => { throw new Error("job rewritten"); },
    now: "2026-12-02T02:00:00.000Z",
  });
  assert.equal(again.receipts.length, 0);
  assert.equal(aggregateSignature(writes.jobs[0].weight), aggregateSignature({
    ...writes.jobs[0].weight,
    updatedAt: "somewhere-else",
  }));
});

test("a manual correction is kept and a removed receipt drops out of the total", async () => {
  const manual = {
    id: "r1", jobId: "j1", supplier: "Veolia Wattle Glen", tonnes: 1, weightTonnes: 7.25,
    weightSource: "manual", confidence: 1, text: "Net 11.60 t",
  };
  const writes = [];
  await applyDumpWeightChange({
    receiptId: "r1",
    before: { jobId: "j1", supplier: "Veolia Wattle Glen", tonnes: 1 },
    after: manual,
    loadJob: async () => ({ id: "j1", type: "clean" }),
    loadReceipts: async () => [manual],
    saveReceipt: async () => { throw new Error("manual weight overwritten"); },
    saveJob: async (_id, weight) => writes.push(weight),
    now: "2026-12-02T03:00:00.000Z",
  });
  assert.equal(writes[0].tonnes, 7.25);
  assert.equal(writes[0].lines[0].weightTonnes, 7.25);

  const seeded = [];
  await applyDumpWeightChange({
    receiptId: "r2",
    before: null,
    after: { ...manual, id: "r2", weightSource: "manual", weightTonnes: 7.25 },
    loadJob: async () => ({ id: "j1", type: "clean" }),
    loadReceipts: async () => [],
    saveReceipt: async (_id, patch) => seeded.push(patch),
    saveJob: async () => {},
    now: "2026-12-02T03:00:00.000Z",
  });
  assert.equal(seeded[0].weightSource, "receipt");
  assert.equal(seeded[0].weightTonnes, 11.6);

  const cleared = [];
  await applyDumpWeightChange({
    receiptId: "r1",
    before: { jobId: "j1" },
    after: null,
    loadJob: async () => ({ id: "j1", type: "clean", dumpedWeight: writes[0] }),
    loadReceipts: async () => [],
    saveJob: async (_id, weight) => cleared.push(weight),
  });
  assert.equal(cleared[0], null);
});

test("the screen says Dumped: X.XX t from N receipts and does not print money", () => {
  const job = {
    type: "clean",
    dumpedWeight: {
      tonnes: 15.85,
      receiptCount: 2,
      unreadCount: 1,
      lines: [
        { id: "a", supplier: "Veolia Wattle Glen", weightTonnes: 11.6, unread: false },
        { id: "b", supplier: "Remondis", weightTonnes: 4.25, unread: false },
        { id: "c", supplier: "BMI", weightTonnes: null, unread: true },
      ],
    },
  };
  assert.equal(dumpedHeadline(job.dumpedWeight), "Dumped: 15.85 t from 2 receipts · 1 not read");
  const chip = dumpedWeightChipHtml(job, value => String(value));
  assert.match(chip, /15\.85 t/);
  assert.match(chip, /dump-wt/);
  const detail = dumpedWeightDetailHtml(job, value => String(value).replace(/</g, "&lt;"));
  assert.match(detail, /Dumped: 15\.85 t from 2 receipts/);
  assert.match(detail, /Veolia Wattle Glen — 11\.60 t/);
  assert.match(detail, /Remondis — 4\.25 t/);
  assert.match(detail, /BMI — weight not read/);
  assert.doesNotMatch(detail, /\$|amountInc|price/);
  assert.equal(dumpedWeightChipHtml({ type: "spoil", dumpedWeight: job.dumpedWeight }), "");
  assert.equal(dumpedHeadline({ tonnes: 1, receiptCount: 1, unreadCount: 0 }), "Dumped: 1.00 t from 1 receipt");
});

test("the shell, rules and function name this change", () => {
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const rules = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../MIGRATION.md", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v212-photo-restore-verify/);
  assert.match(sw, /features\/dump-weight\.js/);
  assert.match(app, /dumpedWeightDetailHtml/);
  assert.match(app, /dumpedWeightChipHtml/);
  assert.match(app, /weightSource: "manual"/);
  assert.match(rules, /dumpedWeight/);
  assert.match(rules, /receiptWeightAdminPatch/);
  assert.match(rules, /function jobMoneyKeys\(\) \{ return \["poAmount", "poAmountBasis", "poAmountSource", "quoteAmount", "poLookupCandidates", "invoiceAmount", "xeroCheck"\]; \}/);
  assert.match(index, /export const dumpWeightOnReceipt = onDocumentWritten/);
  assert.match(index, /document: "receipts\/\{rid\}"/);
  assert.match(migration, /callup-shell-v212-photo-restore-verify/);
  assert.match(migration, /dumpWeightOnReceipt/);
  assert.match(migration, /No new index/);
});
