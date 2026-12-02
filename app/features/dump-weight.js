// Site clean dumped weight, shown on the job. Weight is not a price.
// The number comes from job.dumpedWeight, written by dumpWeightOnReceipt.
// This file does not read receipt amounts.

const DUMP_SUPPLIER = /\b(veolia|bmi|zilch|flowrite|remondis|weighbridge|wattle\s*glen)\b|\b(tip|dump|landfill)\b/i;

export function isSiteCleanJob(job) {
  if (!job || typeof job !== "object") return false;
  const ids = [];
  if (Array.isArray(job.types)) ids.push(...job.types);
  if (job.type) ids.push(job.type);
  for (const raw of ids) {
    const id = String(raw || "").trim().toLowerCase();
    if (id === "clean" || id === "site-clean" || id === "site_clean" || id === "siteclean") return true;
  }
  const kind = String(job.kind || job.typeLabel || "").trim();
  return /^site\s*clean$/i.test(kind);
}

/** A receipt the weight form should offer. Matches the server dump-receipt check. */
export function receiptShowsWeight(receipt) {
  if (!receipt || typeof receipt !== "object") return false;
  if (DUMP_SUPPLIER.test(String(receipt.supplier || ""))) return true;
  const tonnes = Number(receipt.tonnes);
  if (Number.isFinite(tonnes) && tonnes > 0 && tonnes <= 80) return true;
  const read = Number(receipt.weightTonnes);
  return Number.isFinite(read) && read > 0;
}

export function dumpedHeadline(weight) {
  if (!weight || typeof weight !== "object") return "";
  const count = Number(weight.receiptCount);
  const unread = Number(weight.unreadCount) || 0;
  const tonnes = Number(weight.tonnes);
  if (!Number.isFinite(count) || count < 0 || !Number.isFinite(tonnes)) return "";
  if (!count && !unread) return "";
  const noun = count === 1 ? "receipt" : "receipts";
  let line = `Dumped: ${tonnes.toFixed(2)} t from ${count} ${noun}`;
  if (unread === 1) line += " · 1 not read";
  else if (unread > 1) line += ` · ${unread} not read`;
  return line;
}

export function dumpedWeightChipHtml(job, esc) {
  if (!isSiteCleanJob(job)) return "";
  const line = dumpedHeadline(job && job.dumpedWeight);
  if (!line) return "";
  const e = typeof esc === "function" ? esc : (value => String(value ?? ""));
  const count = Number(job.dumpedWeight.receiptCount) || 0;
  const label = count ? `${Number(job.dumpedWeight.tonnes).toFixed(2)} t` : "Weight not read";
  const cls = count ? "dump-wt" : "dump-wt unread";
  return `<span class="${cls}" title="${e(line)}">${e(label)}</span>`;
}

export function dumpedWeightDetailHtml(job, esc) {
  if (!isSiteCleanJob(job)) return "";
  const weight = job && job.dumpedWeight;
  const line = dumpedHeadline(weight);
  if (!line) return "";
  const e = typeof esc === "function" ? esc : (value => String(value ?? ""));
  const lines = Array.isArray(weight.lines) ? weight.lines : [];
  const items = lines.map(row => {
    const name = e(row && row.supplier ? row.supplier : "Receipt");
    if (!row || row.unread || row.weightTonnes == null || !(Number(row.weightTonnes) > 0)) {
      return `<li class="dump-unread">${name} — weight not read</li>`;
    }
    return `<li>${name} — ${e(Number(row.weightTonnes).toFixed(2))} t</li>`;
  }).join("");
  const list = items ? `<ul class="dump-lines">${items}</ul>` : "";
  return `<div class="dump-weight" data-dump-weight="1"><b>${e(line)}</b>${list}</div>`;
}

export function receiptWeightUnread(receipt) {
  if (!receiptShowsWeight(receipt)) return false;
  if (receipt.weightSource === "manual" && Number(receipt.weightTonnes) > 0) return false;
  if (Number(receipt.weightTonnes) > 0) return false;
  return Object.prototype.hasOwnProperty.call(receipt, "weightTonnes") && receipt.weightTonnes == null;
}
