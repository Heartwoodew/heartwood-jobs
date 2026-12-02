// Emails sent from a job. The diary (log) is free text that assigned crew can read,
// so it cannot hold PO, invoice or quote subjects. Non-money sends are emailsSent
// on the job. Money kinds (po, invoice, quote) and money subjects live on
// jobMoney/{jobId}.emailsSent, which crew cannot read.
//
// status sent|failed is written by the function after the provider accepts or rejects.
// status opened-in-mail-app is a mailto or share sheet: the app did not see a send.

export const EMAIL_LOG_LIMIT = 80;
export const EMAIL_STATUSES = Object.freeze(["sent", "failed", "opened-in-mail-app"]);
export const MONEY_KINDS = Object.freeze(["po", "invoice", "quote"]);
export const EMAIL_KINDS = Object.freeze([
  "photos", "job", "po", "invoice", "quote", "certificate", "swms",
  "supervisor", "incident", "completion", "other",
]);
const KIND_LABEL = Object.freeze({
  photos: "Photos",
  job: "Job",
  po: "PO",
  invoice: "Invoice",
  quote: "Quote",
  certificate: "Certificate",
  swms: "SWMS",
  supervisor: "Supervisor",
  incident: "Incident",
  completion: "Completion",
  other: "Email",
});
const MONEY_SUBJECT = /(?:\$\s?\d)|(?:\b(?:po exceeded|invoice amount|quote total|ex\s*gst|inc(?:l(?:uding)?)?\.?\s*gst)\b)/i;
const JOB_ID = /^[A-Za-z0-9_-]{1,128}$/;

function cleanName(value) {
  return String(value || "").replace(/[\r\n<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

function cleanEmailAddr(value) {
  const email = String(value || "").replace(/[\r\n<>\s]/g, "").trim().toLowerCase().slice(0, 120);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

function cleanSubject(value) {
  return String(value || "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

export function emailKindLabel(kind) {
  return KIND_LABEL[kind] || "Email";
}

export function emailIsMoney(entry) {
  if (!entry || typeof entry !== "object") return false;
  if (MONEY_KINDS.includes(String(entry.kind || ""))) return true;
  return MONEY_SUBJECT.test(String(entry.subject || ""));
}

function partyText(item) {
  if (item && typeof item === "object") {
    const name = cleanName(item.name);
    const email = cleanEmailAddr(item.email);
    if (name && email) return `${name} <${email}>`;
    return email || name;
  }
  return String(item || "").replace(/[\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
}

export function partyList(value) {
  const raw = Array.isArray(value) ? value : (value ? [value] : []);
  const out = [];
  for (const item of raw) {
    const text = partyText(item);
    if (!text || out.includes(text)) continue;
    out.push(text);
    if (out.length >= 5) break;
  }
  return out;
}

function cleanAt(value) {
  const d = value instanceof Date ? value : new Date(value || "");
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString();
}

export function buildEmailEntry(input = {}) {
  const status = String(input.status || "");
  if (!EMAIL_STATUSES.includes(status)) return { ok: false, reason: "status" };
  const kind = EMAIL_KINDS.includes(input.kind) ? input.kind : "other";
  const at = cleanAt(input.at);
  if (!at) return { ok: false, reason: "at" };
  const sentBy = String(input.sentBy || "").replace(/[^\w-]/g, "").slice(0, 128);
  return {
    ok: true,
    entry: {
      type: "email",
      to: partyList(input.to),
      cc: partyList(input.cc),
      subject: cleanSubject(input.subject),
      kind,
      sentBy,
      sentByName: cleanName(input.sentByName),
      at,
      status,
    },
  };
}

export function jobIdsForQuote(quote) {
  const ids = [];
  const push = id => {
    const s = String(id || "").trim();
    if (!JOB_ID.test(s) || ids.includes(s)) return;
    ids.push(s);
  };
  if (!quote || typeof quote !== "object") return ids;
  push(quote.jobId);
  push(quote.sourceJobId);
  const extra = Array.isArray(quote.jobIds) ? quote.jobIds : [];
  for (const id of extra) push(id);
  return ids;
}

function oneParty(text) {
  const m = /^(.*?)\s*<([^>]+)>$/.exec(String(text || ""));
  if (!m) return String(text || "");
  const name = m[1].trim();
  const email = m[2].trim();
  return name ? `${name} (${email})` : email;
}

export function emailRecipientLabel(entry) {
  const to = partyList(entry && entry.to).map(oneParty);
  const cc = partyList(entry && entry.cc).map(oneParty);
  const who = to.join(", ");
  if (!cc.length) return who;
  return who ? `${who}, cc ${cc.join(", ")}` : `cc ${cc.join(", ")}`;
}

export function formatEmailWhen(at, timeZone = "Australia/Brisbane") {
  const d = new Date(at || "");
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true,
  }).formatToParts(d);
  const get = type => {
    const hit = parts.find(part => part.type === type);
    return hit ? hit.value : "";
  };
  const day = get("day");
  const month = get("month").replace(/\.$/, "");
  const hour = get("hour");
  const minute = get("minute");
  const period = get("dayPeriod").toLowerCase().replace(/\s+/g, "");
  if (!day || !month || !hour) return "";
  return `${day} ${month} ${hour}:${minute}${period}`;
}

export function emailActivityLine(entry) {
  if (!entry || entry.type !== "email") return "";
  const who = emailRecipientLabel(entry);
  const verb = entry.status === "failed" ? "Email failed" : entry.status === "opened-in-mail-app" ? "Opened email" : "Email sent";
  const when = formatEmailWhen(entry.at);
  const by = entry.sentByName ? ` by ${entry.sentByName}` : "";
  return `${verb}${who ? ` to ${who}` : ""} - ${emailKindLabel(entry.kind)} - ${when}${by}`;
}

function stamp(entry) {
  const t = Date.parse(entry && entry.at);
  return Number.isFinite(t) ? t : 0;
}

export function visibleJobEmails(job, moneyDoc, { showMoney = false } = {}) {
  const plain = Array.isArray(job && job.emailsSent) ? job.emailsSent : [];
  const money = showMoney && moneyDoc && Array.isArray(moneyDoc.emailsSent) ? moneyDoc.emailsSent : [];
  return [...plain, ...money]
    .filter(entry => entry && entry.type === "email" && (showMoney || !emailIsMoney(entry)))
    .sort((a, b) => stamp(a) - stamp(b) || String(a.subject || "").localeCompare(String(b.subject || "")));
}

export function latestJobEmail(job, moneyDoc, opts) {
  const rows = visibleJobEmails(job, moneyDoc, opts);
  return rows.length ? rows[rows.length - 1] : null;
}

function escHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

export function emailSummaryHtml(job, moneyDoc, { showMoney = false, esc = escHtml } = {}) {
  const latest = latestJobEmail(job, moneyDoc, { showMoney });
  if (!latest) return "";
  const line = emailActivityLine(latest);
  if (!line) return "";
  return `<div class="jemail-sum">${esc(line)}</div>`;
}

export function emailsSectionHtml(job, moneyDoc, { showMoney = false, esc = escHtml } = {}) {
  const rows = visibleJobEmails(job, moneyDoc, { showMoney });
  const body = rows.length
    ? rows.slice().reverse().map(entry => `<div class="jemail">${esc(emailActivityLine(entry))}</div>`).join("")
    : `<p class="muted sub">No emails from this job yet.</p>`;
  return `<section class="jemails" data-job-emails><h4>Emails</h4>${body}</section>`;
}

export async function rememberJobEmail(deps, { jobId, companyId, entry } = {}) {
  if (!deps || typeof deps.recordJobEmail !== "function" || !entry || !jobId) return;
  try {
    await deps.recordJobEmail({
      jobId: String(jobId),
      companyId: String(companyId || ""),
      entry,
      money: emailIsMoney(entry),
    });
  } catch {
    // The provider already accepted or rejected. A missed log must not send again.
  }
}

export async function rememberOnQuoteJobs(deps, quote, entry) {
  const companyId = (quote && (quote.companyId || quote.tenantId)) || "";
  for (const jobId of jobIdsForQuote(quote)) {
    await rememberJobEmail(deps, { jobId, companyId, entry });
  }
}
