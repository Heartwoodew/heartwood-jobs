// Send to Xero decisions for the Invoices screen.
// Prices stay ex GST. A missing invoice price can be shown from the PO, and is
// only queued after the office confirms that figure. Nothing here writes Firestore.

import { formatAud } from "./gst-display.js";
import { xeroSendState } from "./queue-health.js";

/** A dollar amount in cents, or null when blank or not a number. Zero is kept. */
export function moneyAmount(value) {
  if (value == null || value === "") return null;
  const raw = typeof value === "number" ? String(value) : String(value).trim().replace(/[$,]/g, "");
  if (raw === "" || raw === "-" || raw === "." || raw === "-.") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

/**
 * Amount to show in the invoice price box.
 * A saved invoiceAmount wins. When that is missing, the PO amount (ex GST) is the default
 * the office must confirm or edit. Nothing is stored by showing it.
 */
export function invoicePriceDefault(job) {
  const invoice = moneyAmount(job && job.invoiceAmount);
  if (invoice != null) return { amount: invoice, source: "invoice" };
  const po = moneyAmount(job && job.poAmount);
  if (po != null && po > 0) return { amount: po, source: "po" };
  return { amount: null, source: "none" };
}

/**
 * Price read from the amount box. An empty box is not a price, even when a PO amount exists:
 * the screen shows that PO amount, and sending uses only what is still in the box after a confirm.
 * `typed` undefined means the box was not on screen, so a PO amount is not guessed.
 */
export function priceFromInvoiceRow(job, typed) {
  if (typed === undefined) {
    const saved = moneyAmount(job && job.invoiceAmount);
    return { amount: saved != null && saved > 0 ? saved : null, source: saved != null ? "invoice" : "none", fromPo: false };
  }
  const amount = moneyAmount(typed);
  if (amount == null || !(amount > 0)) return { amount: null, source: "none", fromPo: false };
  const saved = moneyAmount(job && job.invoiceAmount);
  const po = moneyAmount(job && job.poAmount);
  const fromPo = saved == null && po != null && amount === po;
  return { amount, source: fromPo ? "po" : (saved != null && amount === saved ? "invoice" : "typed"), fromPo };
}

/**
 * A tap on an invoice row opens the job, except on the controls that have their own job.
 * The tick, the price boxes, the invoice description, and Remove / Restore / Email stay put.
 * The job name, address, date, PO and invoice number open the job.
 */
export function invoiceClickOpensJob(node) {
  let el = node && node.nodeType === 3 ? node.parentElement : node;
  while (el) {
    const tag = String(el.tagName || "").toLowerCase();
    const cls = typeof el.className === "string" ? el.className : "";
    if (tag === "button" || tag === "a" || tag === "textarea" || tag === "select" || tag === "label") return false;
    if (tag === "input") return false;
    if (tag === "tr" && /(^|\s)jr(\s|$)/.test(cls)) return true;
    el = el.parentElement || null;
  }
  return false;
}

export function jobLabel(job) {
  const addr = String(job && job.address || "").trim();
  if (addr) return addr;
  const no = String(job && (job.invoiceNo || job.jobNo || job.id) || "").trim();
  return no || "this job";
}

function block(code, button, message) {
  return { code, button, message };
}

/** Why Send to Xero must not run. Null when the office may continue. */
export function xeroSendBlock({ role, companyId, uid, xeroUids, civil, testCompany, selected } = {}) {
  if (role !== "admin") return block("not-admin", "Invoices are admin only.", "Invoices are admin only. Nothing was sent to Xero.");
  if (civil) return block("civil", "Civil Foreman mode is on. Invoices are not sent to Xero.", "Civil Foreman mode is on. Invoices are not sent to Xero.");
  if (testCompany) return block("test", "This is a test company. Nothing is sent to Xero.", "This is a test company. The Xero draft was not queued.");
  if (companyId !== "heartwood") return block("wrong-company", "Send to Xero is only for Heartwood.", "Send to Xero is only for Heartwood. Nothing was sent.");
  if (!uid || !(xeroUids || []).includes(uid)) return block("not-xero", "This login cannot send to Xero.", "This login cannot send to Xero. Nothing was sent.");
  if (!selected) return block("none", "Tick a job first.", "Tick a job first. Nothing was sent to Xero.");
  return null;
}

/** Ready-to-invoice button. Xero offices use the Xero gate. Other offices only need an admin and a ticked job. */
export function assignBlock(ctx = {}) {
  if (ctx.xero) return xeroSendBlock(ctx);
  if (ctx.role !== "admin") return block("not-admin", "Invoices are admin only.", "Invoices are admin only. Nothing was numbered.");
  if (ctx.civil) return block("civil", "Civil Foreman mode is on. Invoices are not numbered here.", "Civil Foreman mode is on. Invoices are not numbered here.");
  if (!ctx.selected) return block("none", "Tick a job first.", "Tick a job first. Nothing was numbered.");
  return null;
}

/** Short reason while the button is disabled. Empty when it can be pressed. */
export function xeroButtonReason(ctx = {}) {
  const stopped = ctx.xero === false ? assignBlock(ctx) : (ctx.assign ? assignBlock({ ...ctx, xero: true }) : xeroSendBlock(ctx));
  return stopped ? stopped.button : "";
}

export function planXeroQueue(jobs, { skipConfirm = false, now = Date.now() } = {}) {
  const needNumber = [];
  const needPrice = [];
  const already = [];
  const queued = [];
  const stalled = [];
  const ready = [];
  for (const job of jobs || []) {
    const label = jobLabel(job);
    const invoice = moneyAmount(job && job.invoiceAmount);
    const po = moneyAmount(job && job.poAmount);
    if (!job || !job.invoiceNo) { needNumber.push({ job, label }); continue; }
    if (!(invoice > 0)) {
      needPrice.push({ job, label, po: po > 0 ? po : null });
      continue;
    }
    if (skipConfirm && job.priceConfirmed !== true) {
      needPrice.push({ job, label, po: po > 0 ? po : null, unconfirmed: true });
      continue;
    }
    if (job.xeroStatus === "draft") { already.push({ job, label }); continue; }
    if (job.xeroStatus === "queued") {
      const state = xeroSendState(job, now);
      if (state && state.stalled) stalled.push({ job, label });
      else queued.push({ job, label });
      continue;
    }
    ready.push({ job, label, amount: invoice, fromPo: job.invoiceAmountFromPo === true });
  }
  return { needNumber, needPrice, already, queued, stalled, ready };
}

export function priceGapMessage(rows) {
  const list = rows || [];
  const withPo = list.filter(row => row.po > 0 && !row.unconfirmed);
  const unconfirmed = list.filter(row => row.unconfirmed);
  const without = list.filter(row => !(row.po > 0) && !row.unconfirmed);
  const parts = [];
  if (withPo.length) {
    const bits = withPo.map(row => `${row.label} (${formatAud(row.po)} ex GST)`);
    parts.push(`No invoice price is saved for ${bits.join(", ")}. The PO price is shown so you can confirm or edit it. Nothing was sent.`);
  }
  if (unconfirmed.length) {
    parts.push(`Confirm the price before sending: ${unconfirmed.map(row => row.label).join(", ")}. Nothing was sent.`);
  }
  if (without.length) {
    parts.push(`Set a price (ex GST) first for: ${without.map(row => row.label).join(", ")}. Nothing was sent.`);
  }
  return parts.join(" ");
}

/** One visible reason when nothing (or only part of the selection) can be queued. */
export function xeroHoldMessage(plan) {
  const parts = [];
  if (plan.needPrice && plan.needPrice.length) parts.push(priceGapMessage(plan.needPrice));
  if (plan.needNumber && plan.needNumber.length) parts.push(`These jobs need an invoice number first: ${plan.needNumber.map(row => row.label).join(", ")}. Nothing was sent.`);
  if (plan.already && plan.already.length) parts.push(plan.ready && plan.ready.length ? `${plan.already.length} already sent to Xero.` : "Already sent to Xero. Nothing new was queued.");
  if (plan.stalled && plan.stalled.length) parts.push("Still waiting to go to Xero. Use Download Xero CSV instead.");
  if (plan.queued && plan.queued.length) parts.push("Still queued for Xero. Nothing new was sent.");
  return parts.filter(Boolean).join(" ");
}

export function assignGapMessage(rows) {
  const price = (rows || []).filter(row => !(row.amount > 0));
  const dated = (rows || []).filter(row => row.amount > 0 && !row.date);
  const contact = (rows || []).filter(row => row.amount > 0 && row.date && !row.contact);
  const parts = [];
  if (price.length) parts.push(priceGapMessage(price.map(row => ({ label: row.label, po: row.po }))));
  if (dated.length) parts.push(`These jobs need a date: ${dated.map(row => row.label).join(", ")}. Nothing was numbered.`);
  if (contact.length) parts.push(`These jobs need a contact: ${contact.map(row => row.label).join(", ")}. Nothing was numbered.`);
  return parts.filter(Boolean).join(" ");
}

/** Confirm text. The dollar amount is always named. A PO default says so. Cancelling sends nothing. */
export function xeroDraftConfirm(rows, { assigning = false } = {}) {
  const list = rows || [];
  const n = list.length;
  const lines = list.map(row => `• ${row.label}: ${formatAud(row.amount)} ex GST${row.fromPo ? " (PO price — edit the amount if this is wrong)" : ""}`);
  const head = assigning
    ? `Assign invoice numbers and create ${n} DRAFT invoice${n === 1 ? "" : "s"} in Xero?`
    : `Create ${n} DRAFT invoice${n === 1 ? "" : "s"} in Xero?`;
  return `${head}\n\n${lines.join("\n")}\n\nThey are not approved or emailed. Line amounts are exclusive of GST. Check and approve them in Xero.`;
}

export function numbersFailedMessage(detail) {
  const text = String(detail || "Not saved").trim() || "Not saved";
  return `Numbers were not assigned. Nothing was sent to Xero. ${text}`;
}
