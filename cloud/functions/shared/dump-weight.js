// Net weight on a dump / tip receipt, in tonnes.
// There is no image OCR in this repo. The read uses docket text already stored
// on the receipt (ocrText, text, rawText, and the same fields under extracted)
// and, when that text has no net weight, the tonnes typed with the photo.
// Kilograms are converted to tonnes. Dollar amounts are ignored.
// Weight is not money. The job total lives on the job, not in jobMoney.

import { isVeoliaSupplier } from "./receipts.js";

const TEXT_KEYS = ["ocrText", "text", "rawText", "extractedText", "receiptText", "body", "docketText"];
const DUMP_SUPPLIER = /\b(veolia|bmi|zilch|flowrite|remondis|weighbridge|wattle\s*glen)\b|\b(tip|dump|landfill)\b/i;
const MONEY_RE = /(?:\$\s?\d[\d,]*(?:\.\d+)?)|(?:\b(?:aud|usd)\s*\$?\s*\d[\d,]*(?:\.\d+)?\b)/gi;
const NUM = "([0-9][0-9\\s,]*(?:[.][0-9]+)?)";
const UNIT = "(t|tn|tonnes?|kg|kgs|kilograms?)";
const NET_RE = new RegExp(
  "\\b(?:nett?|n\\.?\\s*w\\.?)(?!\\w)(?:\\s*(?:weight|wt\\.?|wgt|mass))?\\s*[:=]?\\s*" + NUM + "\\s*" + UNIT + "?",
  "gi",
);
const GROSS_RE = new RegExp("\\bgross\\b(?:\\s*(?:weight|wt\\.?|wgt))?\\s*[:=]?\\s*" + NUM + "\\s*" + UNIT + "?", "gi");
const TARE_RE = new RegExp("\\btare\\b(?:\\s*(?:weight|wt\\.?|wgt))?\\s*[:=]?\\s*" + NUM + "\\s*" + UNIT + "?", "gi");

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

export function normalTonnes(value) {
  const n = typeof value === "string" ? Number(value.replace(/,/g, "")) : Number(value);
  if (!Number.isFinite(n) || !(n > 0) || n > 80) return null;
  return Math.round(n * 1000) / 1000;
}

export function companyOf(row) {
  const id = row && (row.companyId || row.tenantId);
  return typeof id === "string" && id.trim() ? id.trim() : "heartwood";
}

/** Supplier names a tip site, or the docket already carries a tonnes weight. */
export function isDumpReceipt(receipt) {
  if (!receipt || typeof receipt !== "object") return false;
  if (DUMP_SUPPLIER.test(String(receipt.supplier || ""))) return true;
  if (normalTonnes(receipt.tonnes) != null) return true;
  const text = receiptText(receipt);
  return !!(text && DUMP_SUPPLIER.test(text) && extractNetWeight(text));
}

/** $1 Veolia dockets are test uploads. They are not a real tip. */
export function isVeoliaDollarTest(receipt) {
  if (!isVeoliaSupplier(receipt && receipt.supplier)) return false;
  for (const raw of [receipt.amountInc, receipt.amount, receipt.total]) {
    const n = Number(raw);
    if (Number.isFinite(n) && Math.abs(n - 1) < 0.001) return true;
  }
  return Number(receipt && receipt.amountCents) === 100;
}

/** A receipt already marked as a duplicate. Possible-duplicate hints that were never stored are not flags. */
export function isFlaggedDuplicate(receipt) {
  if (!receipt || typeof receipt !== "object") return false;
  if (receipt.duplicate === true || receipt.flaggedDuplicate === true || receipt.isDuplicate === true) return true;
  if (String(receipt.status || "") === "duplicate") return true;
  if (typeof receipt.duplicateOf === "string" && receipt.duplicateOf.trim()) return true;
  if (Array.isArray(receipt.flags) && receipt.flags.some(flag => String(flag).toLowerCase() === "duplicate")) return true;
  return false;
}

export function receiptText(receipt) {
  if (!receipt || typeof receipt !== "object") return "";
  const parts = [];
  for (const key of TEXT_KEYS) {
    if (typeof receipt[key] === "string" && receipt[key].trim()) parts.push(receipt[key]);
  }
  const extracted = receipt.extracted;
  if (extracted && typeof extracted === "object") {
    if (typeof extracted.text === "string" && extracted.text.trim()) parts.push(extracted.text);
    if (extracted.netKg != null) parts.push(`Net ${extracted.netKg} kg`);
    if (extracted.netTonnes != null) parts.push(`Net ${extracted.netTonnes} t`);
  }
  return parts.join("\n");
}

function stripMoney(text) {
  return String(text || "").replace(MONEY_RE, " ");
}

function parseNum(raw) {
  let s = String(raw || "").trim().replace(/\s/g, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function toTonnes(value, unit) {
  if (!(value > 0)) return null;
  const u = String(unit || "").toLowerCase();
  const inferred = !u;
  const tonnesRaw = !u ? (value >= 100 ? value / 1000 : value) : (u.startsWith("k") ? value / 1000 : value);
  const tonnes = Math.round(tonnesRaw * 1000) / 1000;
  if (!(tonnes > 0) || tonnes > 80) return null;
  return { tonnes, inferred };
}

function collect(text, re, explicitConfidence, inferredConfidence) {
  const out = [];
  re.lastIndex = 0;
  for (const match of text.matchAll(re)) {
    const parsed = toTonnes(parseNum(match[1]), match[2]);
    if (!parsed) continue;
    out.push({
      tonnes: parsed.tonnes,
      inferred: parsed.inferred,
      confidence: parsed.inferred ? inferredConfidence : explicitConfidence,
      index: match.index,
    });
  }
  return out;
}

function pick(rows) {
  return rows.reduce((best, row) => {
    if (!best) return row;
    if (row.confidence > best.confidence) return row;
    if (row.confidence === best.confidence && row.index > best.index) return row;
    return best;
  }, null);
}

/**
 * Net weight from weighbridge / tip text. Gross alone is not used.
 * Returns { weightTonnes, confidence } or null.
 */
export function extractNetWeight(text) {
  const clean = stripMoney(text);
  if (!clean.trim()) return null;
  const nets = collect(clean, NET_RE, 0.93, 0.8);
  const net = pick(nets);
  if (net) return { weightTonnes: net.tonnes, confidence: net.confidence };
  const gross = pick(collect(clean, GROSS_RE, 0.86, 0.72));
  const tare = pick(collect(clean, TARE_RE, 0.86, 0.72));
  if (!gross || !tare) return null;
  const tonnes = Math.round((gross.tonnes - tare.tonnes) * 1000) / 1000;
  if (!(tonnes > 0) || tonnes > 80 || !(tonnes < gross.tonnes)) return null;
  const inferred = gross.inferred || tare.inferred;
  return { weightTonnes: tonnes, confidence: inferred ? 0.72 : 0.86 };
}

function roundConfidence(n) {
  return Math.round(Number(n) * 100) / 100;
}

/**
 * Weight fields for one receipt.
 * applies is false when this is not a dump receipt.
 * Manual admin corrections are kept.
 */
export function weightReading(receipt, { trustManual = true } = {}) {
  if (!isDumpReceipt(receipt)) return { applies: false };
  // A create can carry any extra field. Manual weight is trusted only after an update
  // (the rules let an admin patch it; crew cannot update a receipt).
  if (trustManual && receipt.weightSource === "manual") {
    const typed = normalTonnes(receipt.weightTonnes);
    if (typed != null) {
      return { applies: true, weightTonnes: typed, weightSource: "manual", confidence: 1, unread: false };
    }
  }
  const parsed = extractNetWeight(receiptText(receipt));
  const typed = normalTonnes(receipt.tonnes);
  let chosen = null;
  if (parsed && parsed.confidence >= 0.7) chosen = { ...parsed, from: "text" };
  else if (typed != null) chosen = { weightTonnes: typed, confidence: 0.8, from: "typed" };
  else if (parsed) chosen = { ...parsed, from: "text" };
  if (!chosen) {
    return { applies: true, weightTonnes: null, weightSource: null, confidence: 0, unread: true };
  }
  let confidence = chosen.confidence;
  if (chosen.from === "text" && typed != null) {
    const gap = Math.abs(chosen.weightTonnes - typed);
    if (gap <= Math.max(0.05, chosen.weightTonnes * 0.02)) confidence = 0.97;
  }
  return {
    applies: true,
    weightTonnes: chosen.weightTonnes,
    weightSource: "receipt",
    confidence: roundConfidence(confidence),
    unread: false,
  };
}

function sameNumber(a, b) {
  if (a == null && b == null) return true;
  return Number(a) === Number(b);
}

/** Patch to store on the receipt, or null when the stored fields already match. */
export function storedWeightPatch(receipt, options) {
  const reading = weightReading(receipt, options);
  if (!reading.applies) return null;
  const next = {
    weightTonnes: reading.weightTonnes,
    weightSource: reading.weightSource,
    confidence: reading.confidence,
  };
  const storedSource = receipt.weightSource == null ? null : receipt.weightSource;
  const nextSource = next.weightSource == null ? null : next.weightSource;
  if (sameNumber(receipt.weightTonnes, next.weightTonnes)
    && storedSource === nextSource
    && sameNumber(receipt.confidence, next.confidence)) return null;
  return next;
}

function publicSupplier(value) {
  return String(value || "")
    .replace(MONEY_RE, " ")
    .replace(/\b\d[\d,]*(?:\.\d+)?\s*(?:dollars|ex\s*gst|inc(?:l(?:uding)?)?\.?\s*gst)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function countsTowardDump(job, receipt) {
  if (!receipt || companyOf(receipt) !== companyOf(job)) return false;
  if (!isDumpReceipt(receipt)) return false;
  if (isFlaggedDuplicate(receipt) || isVeoliaDollarTest(receipt)) return false;
  return true;
}

/**
 * Job field for a site clean. Null when this job should not show a dumped total.
 * Lines carry weight only: no amount, price, or dollar figure.
 */
export function aggregateDumpedWeight(job, receipts, now) {
  if (!isSiteCleanJob(job)) return null;
  const rows = (receipts || []).filter(row => countsTowardDump(job, row));
  rows.sort((a, b) => String(a.createdAtIso || a.date || "").localeCompare(String(b.createdAtIso || b.date || ""))
    || String(a.id || "").localeCompare(String(b.id || "")));
  const lines = [];
  let tonnes = 0;
  let receiptCount = 0;
  let unreadCount = 0;
  for (const row of rows.slice(0, 40)) {
    const reading = weightReading(row);
    const supplier = publicSupplier(row.supplier) || "Receipt";
    if (!reading.applies || reading.unread || reading.weightTonnes == null) {
      unreadCount += 1;
      lines.push({ id: String(row.id || ""), supplier, weightTonnes: null, confidence: 0, unread: true });
      continue;
    }
    receiptCount += 1;
    tonnes += reading.weightTonnes;
    lines.push({
      id: String(row.id || ""),
      supplier,
      weightTonnes: reading.weightTonnes,
      confidence: reading.confidence,
      unread: false,
    });
  }
  if (!receiptCount && !unreadCount) return null;
  return {
    tonnes: Math.round(tonnes * 1000) / 1000,
    receiptCount,
    unreadCount,
    updatedAt: now || new Date().toISOString(),
    lines,
  };
}

export function aggregateSignature(weight) {
  if (!weight) return "";
  return JSON.stringify({
    tonnes: weight.tonnes ?? null,
    receiptCount: weight.receiptCount ?? 0,
    unreadCount: weight.unreadCount ?? 0,
    lines: Array.isArray(weight.lines) ? weight.lines : [],
  });
}
