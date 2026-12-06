// Home-screen job search. Matches address, suburb, job number, PO, builder/client
// and Jobber number. It does not read prices. Dollar amounts stay in jobMoney
// and are never searched or shown.
//
// Invoiced means the job has an invoiceNo. Excluded means invoiceExcluded or
// doNotInvoice and no invoice number: those jobs are not "not invoiced".
// The invoiced filter and any invoice label are office-only. Callers pass
// showInvoice from the same admin gate as the Invoices screen.

import { suburbOf } from "./suburb.js";
import { jobberRef } from "./jobber-complete.js";

export const HOME_SEARCH_LIMIT = 40;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function norm(value) {
  return String(value ?? "").toLowerCase().replace(/#/g, " ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function compact(value) {
  return norm(value).replace(/ /g, "");
}

/** Strip a typed price so crew search results never show money. */
export function homeSearchText(value, showMoney) {
  const raw = String(value ?? "");
  if (showMoney) return raw;
  return raw.replace(/(?:A|AU)?\$\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:ex|inc|incl)\.?\s?GST)?/gi, "").replace(/\$/g, "");
}

export function homeSearchTokens(query) {
  const text = norm(query);
  return text ? text.split(" ").filter(Boolean) : [];
}

/**
 * invoiced: has an invoice number.
 * excluded: flagged invoiceExcluded or doNotInvoice, and no invoice number.
 * open: not invoiced and not excluded (the "not invoiced" filter).
 */
export function homeInvoiceBucket(job) {
  if (!job || typeof job !== "object") return "open";
  if (String(job.invoiceNo || "").trim()) return "invoiced";
  if (job.invoiceExcluded === true || !!job.doNotInvoice) return "excluded";
  return "open";
}

export function homeSearchActive({ query = "", status = "all", invoiced = "all", showInvoice = false } = {}) {
  if (String(query || "").trim()) return true;
  if (status === "completed" || status === "open") return true;
  if (showInvoice && (invoiced === "invoiced" || invoiced === "not")) return true;
  return false;
}

function completedOf(job, opts) {
  if (opts.isCompleted) return !!opts.isCompleted(job);
  return job.status === "Done" || job.sm8Status === "Completed";
}

function hiddenOf(job, opts) {
  if (opts.isHidden) return !!opts.isHidden(job);
  return job.status === "Cancelled" || job.sm8Status === "Unsuccessful";
}

function jobNumberOf(job, opts) {
  if (opts.jobNo) return String(opts.jobNo(job) || "");
  if (job.sm8JobNo) return String(job.sm8JobNo);
  return "";
}

function jobberNumberOf(job, opts) {
  if (opts.jobberNumber) return String(opts.jobberNumber(job) || "");
  return String(jobberRef(job).number || "");
}

export function homeSearchHay(job, jobNoFn) {
  return haystack(job || {}, { jobNo: jobNoFn });
}

function haystack(job, opts) {
  const address = String(job.address || "");
  return [
    jobNumberOf(job, opts),
    job.sm8JobNo,
    job.id,
    job.po,
    address,
    job.suburb,
    job.locality,
    suburbOf(address),
    job.client,
    job.builder,
    job.builderName,
    jobberNumberOf(job, opts),
  ].map(norm).filter(Boolean).join(" ");
}

function exactHit(job, query, opts) {
  const want = compact(query);
  if (!want) return false;
  return [jobNumberOf(job, opts), job.po, job.sm8JobNo, jobberNumberOf(job, opts), job.id]
    .some(value => compact(value) === want);
}

function dateKey(job) {
  return DAY.test(String(job && job.date || "")) ? job.date : "";
}

/**
 * Filter jobs already loaded for this person. Does not query Firestore.
 * showInvoice false ignores the invoiced filter, so crew cannot apply it.
 */
export function searchHomeJobs(list, opts = {}) {
  const query = String(opts.query || "");
  const tokens = homeSearchTokens(query);
  const status = opts.status === "completed" || opts.status === "open" ? opts.status : "all";
  const invoiced = opts.showInvoice && (opts.invoiced === "invoiced" || opts.invoiced === "not") ? opts.invoiced : "all";
  const seen = new Set();
  const matched = [];
  for (const job of list || []) {
    if (!job || !job.id || seen.has(job.id)) continue;
    seen.add(job.id);
    if (hiddenOf(job, opts)) continue;
    if (tokens.length && !tokens.every(token => haystack(job, opts).includes(token))) continue;
    const done = completedOf(job, opts);
    if (status === "completed" && !done) continue;
    if (status === "open" && done) continue;
    const bucket = homeInvoiceBucket(job);
    if (invoiced === "invoiced" && bucket !== "invoiced") continue;
    if (invoiced === "not" && bucket !== "open") continue;
    matched.push({ job, exact: exactHit(job, query, opts) ? 0 : 1, date: dateKey(job) });
  }
  matched.sort((a, b) => a.exact - b.exact || (b.date || "").localeCompare(a.date || "") || String(a.job.id).localeCompare(String(b.job.id)));
  const limit = Number.isInteger(opts.limit) && opts.limit > 0 ? opts.limit : HOME_SEARCH_LIMIT;
  return {
    jobs: matched.slice(0, limit).map(row => row.job),
    total: matched.length,
    truncated: matched.length > limit,
  };
}

function dayText(iso) {
  if (!DAY.test(String(iso || ""))) return "No date";
  const [year, month, day] = iso.split("-");
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
}

function statusText(job, done) {
  if (done) return "Completed";
  if (job.status === "In progress") return "In progress";
  return "Not completed";
}

function statusClass(job, done) {
  if (done) return "q-comp";
  if (job.status === "In progress") return "ip";
  return "q-wo";
}

function invoiceLabel(job, showInvoice) {
  if (!showInvoice) return "";
  const bucket = homeInvoiceBucket(job);
  if (bucket === "invoiced") return `Invoiced ${String(job.invoiceNo).trim()}`;
  if (bucket === "excluded") return "Excluded";
  return "";
}

function resultRow(job, opts) {
  const showMoney = !!opts.showMoney;
  const showInvoice = !!opts.showInvoice;
  const done = completedOf(job, opts);
  const number = jobNumberOf(job, opts);
  const client = homeSearchText(job.client || "", showMoney);
  const address = homeSearchText(job.address || "", showMoney);
  const poRaw = homeSearchText(job.po || "", showMoney).trim();
  const po = poRaw ? (/^po\b/i.test(poRaw) ? poRaw : `PO ${poRaw}`) : "";
  const jobber = homeSearchText(jobberNumberOf(job, opts), showMoney).trim();
  const meta = [po, jobber ? `Jobber #${jobber}` : ""].filter(Boolean).join(" · ");
  const invoice = invoiceLabel(job, showInvoice);
  const when = dayText(job.date);
  const time = String(job.time || "").trim();
  return `<div class="hrow hs-row ${statusClass(job, done)}" data-id="${esc(job.id)}" role="button" tabindex="0">
    <div class="htime"><b>${esc(when)}</b>${time ? `<small>${esc(time)}</small>` : ""}</div>
    <div class="hbody"><div class="hcl">${esc(client || "Job")} ${number ? `<span class="jn">#${esc(number)}</span>` : ""}</div>
      <div class="sub">${esc(address || "No address")}</div>
      ${meta ? `<div class="sub">${esc(meta)}</div>` : ""}</div>
    <span class="pstack"><span class="qpill ${statusClass(job, done)}">${esc(statusText(job, done))}</span>${invoice ? `<span class="qpill hs-inv">${esc(invoice)}</span>` : ""}</span>
  </div>`;
}

export function homeSearchBarHtml({ query = "", status = "all", invoiced = "all", showInvoice = false, hideQuery = false } = {}) {
  const currentStatus = status === "completed" || status === "open" ? status : "all";
  const currentInvoice = invoiced === "invoiced" || invoiced === "not" ? invoiced : "all";
  const opt = (value, label, current) => `<option value="${esc(value)}"${current === value ? " selected" : ""}>${esc(label)}</option>`;
  const invoice = showInvoice ? `<label>Invoiced<select id="hsinv" aria-label="Invoiced">${opt("all", "All", currentInvoice)}${opt("invoiced", "Invoiced", currentInvoice)}${opt("not", "Not invoiced", currentInvoice)}</select></label>` : "";
  const clear = String(query || "").trim()
    ? `<button type="button" id="hsqx" class="sbar-x" title="Clear search" aria-label="Clear search">✕</button>`
    : "";
  const field = hideQuery ? "" : `<div class="sbar"><span class="sbar-ic" aria-hidden="true">🔍</span><input id="hsq" type="search" inputmode="search" autocomplete="off" enterkeyhint="search" placeholder="Address, job #, PO, builder…" value="${esc(query)}" aria-label="Search jobs">${clear}</div>`;
  return `<section class="home-find" aria-label="Find jobs"><div class="home-find-row">${field}<div class="home-find-filters"><label>Status<select id="hsstatus" aria-label="Status">${opt("all", "All", currentStatus)}${opt("completed", "Completed", currentStatus)}${opt("open", "Not completed", currentStatus)}</select></label>${invoice}</div></div></section>`;
}

export function homeSearchResultsHtml(found, opts = {}) {
  const rows = (found && found.jobs) || [];
  const total = found && Number.isInteger(found.total) ? found.total : rows.length;
  const count = found && found.truncated ? `<span class="hs-meta">Showing ${rows.length} of ${total}</span>` : `<span class="cnt">${total}</span>`;
  const note = opts.olderNote ? `<p class="sub home-find-note">${esc(opts.olderNote)}</p>` : "";
  const query = String(opts.query || "").trim();
  const empty = query ? `No jobs match “${esc(query)}”.` : "No jobs in this filter.";
  const body = rows.length ? rows.map(job => resultRow(job, opts)).join("") : `<p class="muted pad">${empty}</p>`;
  return `<div class="hsec home-results" aria-live="polite"><div class="hsec-h">Results ${count}</div>${note}${body}</div>`;
}
