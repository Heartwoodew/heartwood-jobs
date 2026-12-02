// Writes the receipt weight, then the site-clean total on the job.
// A second run with the same numbers does not write again.

import { aggregateDumpedWeight, aggregateSignature, storedWeightPatch } from "./shared/dump-weight.js";

export async function applyDumpWeightChange({
  receiptId,
  before,
  after,
  loadJob,
  loadReceipts,
  saveReceipt,
  saveJob,
  now,
} = {}) {
  const id = String(receiptId || "");
  const jobs = new Set();
  if (before && before.jobId) jobs.add(String(before.jobId));
  if (after && after.jobId) jobs.add(String(after.jobId));

  let current = after ? { ...after, id: after.id || id } : null;
  if (current && id) {
    // Ignore a manual weight stuffed into the original upload. An update may correct it.
    const trustManual = !!(before && current.weightSource === "manual");
    const patch = storedWeightPatch(current, { trustManual });
    if (patch && typeof saveReceipt === "function") {
      await saveReceipt(id, patch);
      current = { ...current, ...patch };
    }
  }

  const stamp = now || new Date().toISOString();
  for (const jobId of jobs) {
    if (!jobId || typeof loadJob !== "function" || typeof loadReceipts !== "function") continue;
    const job = await loadJob(jobId);
    if (!job) continue;
    let rows = await loadReceipts(jobId);
    if (!Array.isArray(rows)) rows = [];
    rows = rows.map(row => ({ ...row, id: row.id }));
    if (!current) rows = rows.filter(row => row.id !== id);
    else if (String(current.jobId || "") === jobId) {
      const idx = rows.findIndex(row => row.id === id);
      if (idx >= 0) rows[idx] = { ...rows[idx], ...current, id };
      else rows.push(current);
    } else {
      rows = rows.filter(row => row.id !== id);
    }
    const next = aggregateDumpedWeight({ ...job, id: job.id || jobId }, rows, stamp);
    const prev = job.dumpedWeight && typeof job.dumpedWeight === "object" ? job.dumpedWeight : null;
    if (aggregateSignature(prev) === aggregateSignature(next)) continue;
    if (typeof saveJob === "function") await saveJob(jobId, next);
  }
}
