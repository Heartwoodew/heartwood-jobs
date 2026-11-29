// Builder email and hipages pickup for Heartwood. Pure rules, no Firebase calls.
// Alex's Gmail forwards the matching mail to the Heartwood Job email address.
// inboundEmailWebhook classifies it here, then saveInboundDecision writes it.
//   Builder mail (Orbit, Torsion, Silkwood) -> inbox/{id}, matched to jobs by PO or lot + street.
//   hipages -> lead emails are remembered, an accepted "Job Details" email
//   creates one unscheduled job (create only), a "has hired you" email adds a note.
// Portals are never touched. Nothing here sends mail. Crew never see prices, so
// every free text field a crew member can read goes through stripPrices.
import { candidateSenders, emailsIn, stripPrices } from "./inbound-forward.js";

export const HEARTWOOD_COMPANY = "heartwood";
export const BUILDERS = Object.freeze({
  "orbithomes.com.au": "Orbit",
  "torsionbuilt.au": "Torsion",
  "torsionhomes.au": "Torsion",
  "silkwoodhomes.com.au": "Silkwood",
});
export const HIPAGES_SENDER = "support@mg.hipages.com.au";
const BLOCK_SENDERS = new Set(["rebekah.h@torsionbuilt.au"]);
const JOB_RX = /call ?forward|call ?up|re-?book|cancel|purchase order|\bP\.?O\b|\border\b|work release|site (works|clean|instruction)|schedul|\bjob\b|\blot\s*\d/i;
const NONJOB_RX = /invoice|payment|remittance|statement|account|statutory|compliance|insurance|workers comp|fuel levy|newsletter|price (increase|rise)|unsubscribe/i;
const AP_RX = /^(accounts|ap|accountspayable|payables?)@|accounts payable/i;
const LOT_RX = /\bLot\s*(?:No\s*)?#?\s*(\d+)\b[^,\n]{0,40}?\b([A-Za-z]{4,})\s+(?:St|Street|Ave|Avenue|Lane|Cct|Circuit|Court|Ct|Cres|Crescent|Rd|Road|Dr|Drive|Mews|Pl|Place|Way)\b/i;

export function parseFrom(value) {
  const m = String(value || "").match(/\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  return m ? { name: m[1].trim(), email: m[2].trim().toLowerCase() } : { name: "", email: emailsIn(value)[0] || String(value || "").trim().toLowerCase() };
}

export function builderOfEmail(email) {
  const dom = String(email || "").toLowerCase().split("@").pop();
  for (const [domain, builder] of Object.entries(BUILDERS)) {
    if (dom === domain || dom.endsWith("." + domain)) return builder;
  }
  return "";
}

export function keysOf(text) {
  const t = String(text || "");
  const keys = new Set();
  for (const m of t.matchAll(/\bJ\s?(\d{6})\b/g)) keys.add(m[1]);
  for (const m of t.matchAll(/PO\s*#?\s*(\d{6,7})\b/gi)) keys.add(m[1]);
  for (const m of t.matchAll(/\b(SILK\d{3,5})\b/gi)) keys.add(m[1].toUpperCase());
  return [...keys].sort();
}

export function lotStreet(text) {
  const m = String(text || "").match(LOT_RX);
  return m ? [m[1], m[2].toLowerCase()] : null;
}

export function poBase(po) {
  return String(po || "").split("/")[0].trim().toUpperCase();
}

export function isJob(doc) {
  const email = String(doc.fromEmail || "").toLowerCase();
  const subject = String(doc.subject || "");
  const text = subject + " " + String(doc.snippet || "");
  if (BLOCK_SENDERS.has(email)) return false;
  const specific = Boolean(doc.jobIds && doc.jobIds.length) || keysOf(text).length > 0 || Boolean(lotStreet(text));
  if (AP_RX.test(email) || AP_RX.test(doc.fromName || "") || NONJOB_RX.test(subject)) return specific && !NONJOB_RX.test(subject);
  return specific || JOB_RX.test(text);
}

// Picks the job rows a message is about. Same order as the old box sync:
// a PO or job number wins, else lot + street.
export function matchJobs(text, byKey, byLot) {
  const keys = keysOf(text);
  for (const key of keys) {
    if (byKey.get(key) && byKey.get(key).length) return { key, jobs: byKey.get(key) };
  }
  const ls = lotStreet(text);
  if (ls) {
    const hit = byLot.get(ls.join("|"));
    if (hit && hit.length) return { key: `Lot ${ls[0]} ${ls[1]}`, jobs: hit };
  }
  return { key: keys[0] || (ls ? `Lot ${ls[0]} ${ls[1]}` : ""), jobs: [] };
}

export function indexJobs(rows) {
  const byKey = new Map();
  const byLot = new Map();
  for (const row of rows || []) {
    const base = poBase(row.data && row.data.po);
    if (base) byKey.set(base, [...(byKey.get(base) || []), row]);
    const ls = lotStreet((row.data && row.data.address) || "");
    if (ls) byLot.set(ls.join("|"), [...(byLot.get(ls.join("|")) || []), row]);
  }
  return { byKey, byLot };
}

export function isoSeconds(value, fallback = "") {
  const raw = String(value || "").trim();
  if (!raw) return fallback;
  let ms = Date.parse(raw);
  if (!Number.isFinite(ms)) ms = Date.parse(raw.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
  if (!Number.isFinite(ms)) return fallback;
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function snippetOf(text, max = 280) {
  return stripPrices(String(text || "")).replace(/\s+/g, " ").trim().slice(0, max);
}

export function unent(value) {
  return String(value || "").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}

export function normPhone(value) {
  const p = String(value || "").replace(/\D/g, "");
  return p.startsWith("61") && p.length === 11 ? "0" + p.slice(2) : p;
}

function aest(iso) {
  const d = new Date(Date.parse(iso) + 10 * 3600 * 1000);
  const p = n => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export function hipagesKind(subject) {
  const s = unent(subject);
  if (s.startsWith("hipages Job Details - ")) return "details";
  if (/^(?:New Job|Reminder|Be the first to accept):\s*.+ job in .+ \d{4}$/.test(s)) return "lead";
  if (/^New message from .+ \(Job ID: \d+\)/.test(s)) return "message";
  if (s.includes("has hired you for their job")) return "hired";
  return "";
}

export function parseDetails({ subject, body, acceptedAt, messageId }) {
  const text = unent(body).replace(/\r/g, "");
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
  const first = unent(subject).replace(/^hipages Job Details - /, "").trim();
  const d = { messageId, acceptedAt, firstName: first, name: "", suburb: "", postcode: "", phone: "", email: "", category: "", description: "", qa: [] };
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(.*?),\s*(\d{4})$/);
    if (m && i + 1 < lines.length && /\d{8,}/.test(lines[i + 1].replace(/ /g, ""))) {
      const parts = m[1].split(/\s{2,}/);
      if (parts.length >= 2) {
        d.name = parts.slice(0, -1).join(" ").trim();
        d.suburb = parts[parts.length - 1].trim();
      } else {
        d.name = m[1];
        d.suburb = "";
      }
      d.postcode = m[2];
      d.phone = normPhone(lines[i + 1]);
      if (i + 2 < lines.length && lines[i + 2].includes("@")) d.email = lines[i + 2];
      break;
    }
  }
  const cat = text.match(/^\s*Category:\s*(.+?)\s*$/m);
  d.category = cat ? cat[1].trim() : "";
  const desc = text.match(/Description:\s*([\s\S]*?)(?=\n\s*[A-Z][^\n:]{3,80}\?*:\s|\n\s*Australia's # 1|$)/);
  d.description = desc ? desc[1].replace(/\n\s*\n+/g, "\n").replace(/[ \t]+/g, " ").trim() : "";
  for (const m of text.matchAll(/^\s*([^\n:]{4,80}\??):\s*(.+)$/gm)) {
    const q = m[1].trim();
    if (q === "Category" || q === "Description") continue;
    d.qa.push(`${q}: ${m[2].trim()}`);
  }
  return d;
}

export function parseLead({ subject, snippet, date }) {
  const s = unent(subject);
  const sn = unent(snippet);
  const lm = s.match(/^(?:New Job|Reminder|Be the first to accept):\s*(.+?) job in (.+?) (\d{4})$/);
  if (!lm) return null;
  const jid = sn.match(/Job ID:\s*(\d{6,9})/);
  const suburb = lm[2].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const who = sn.match(new RegExp("(?:help|job)\\s+(\\S+) from " + suburb));
  return {
    type: "lead",
    date,
    jobId: jid ? jid[1] : "",
    first: who ? who[1].toLowerCase() : "",
    suburb: lm[2],
    postcode: lm[3],
    category: lm[1],
  };
}

export function parseMessageLead({ subject, date }) {
  const mm = unent(subject).match(/^New message from (.+?) \(Job ID: (\d+)\)/);
  return mm ? { type: "message", date, first: mm[1].split(/\s+/)[0].toLowerCase(), jobId: mm[2] } : null;
}

// leads: stored lead rows ({date, jobId, first, suburb, postcode}); messages: stored message rows.
export function findJobId(d, leads, messages) {
  const t = d.acceptedAt;
  const lo = new Date(Date.parse(t) - 14 * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const f = d.firstName.toLowerCase();
  const c = (leads || []).filter(l => l.postcode === d.postcode && l.first === f && l.date >= lo && l.date <= t && l.jobId);
  if (c.length) {
    const ids = new Set(c.map(l => l.jobId));
    if (ids.size === 1) return { jobId: c[0].jobId, suburb: c[0].suburb };
    return { jobId: "", suburb: c[c.length - 1].suburb };
  }
  const mi = new Set((messages || []).filter(x => x.first === f && x.date >= lo).map(x => x.jobId));
  return { jobId: mi.size === 1 ? [...mi][0] : "", suburb: "" };
}

export function buildHipagesJob(d, jobId, now = new Date()) {
  const clean = v => stripPrices(v).trim();
  const name = clean(d.name || d.firstName);
  const address = [d.suburb, d.postcode ? "QLD " + d.postcode : ""].filter(Boolean).join(" ");
  const notes = [
    `From hipages (accepted lead, ${aest(d.acceptedAt)} AEST)`,
    jobId ? "Job ID: " + jobId : "Job ID: not found (matched by email)",
    d.phone ? "Phone: " + d.phone : "",
    d.email ? "Email: " + d.email : "",
    ...(d.qa || []).map(clean),
  ].filter(Boolean).join("\n");
  return {
    client: "hipages – " + name,
    address,
    description: ((d.category ? d.category + ": " : "") + clean(d.description || "")).slice(0, 800),
    notes: notes.slice(0, 2000),
    status: "Scheduled",
    date: "",
    source: "hipages",
    type: "hipages",
    hipagesJobId: jobId || "",
    hipagesGmailId: d.messageId,
    contactName: name,
    contactPhone: d.phone || "",
    contactEmail: d.email || "",
    acceptedAt: d.acceptedAt,
    assigned: [],
    assignedNames: [],
    createdAt: now,
    updatedBy: "inbound-hipages",
    companyId: HEARTWOOD_COMPANY,
  };
}

export function parseHired(snippet) {
  const hm = unent(snippet).match(/Great news!\s*(.+?) from (?:(.+?) )?(\d{4}) has hired you/);
  return hm ? { first: hm[1].split(/\s+/)[0].toLowerCase(), name: hm[1], postcode: hm[3] } : null;
}

// Candidate hipages jobs for a "hired you" email. Exactly one is needed.
export function hiredCandidates(hired, jobs) {
  return (jobs || []).filter(j => j.data && j.data.source === "hipages"
    && String(j.data.contactName || "").toLowerCase().split(/\s+/)[0] === hired.first
    && String(j.data.address || "").includes(hired.postcode));
}

export function hiredNote(existingNotes, when) {
  return `${existingNotes || ""}\nHired on hipages ${aest(when)} AEST`.trim();
}

// Step 1, no database. Returns null when the mail is not builder or hipages mail,
// so the normal supervisor forward path carries on.
export function classifyBuilderMail({ companyId, from = "", replyTo = "", headers = {}, subject = "", body = "", attachments = [], messageId, receivedAt = "", rfcDate = "" }) {
  if (companyId !== HEARTWOOD_COMPANY) return null;
  const senders = candidateSenders({ from, replyTo, headers, text: body });
  const date = isoSeconds(rfcDate, "") || isoSeconds(receivedAt, new Date().toISOString().replace(/\.\d{3}Z$/, "Z"));
  const hip = senders.find(e => e === HIPAGES_SENDER);
  if (hip) {
    const kind = hipagesKind(subject);
    return { channel: "hipages", sender: hip, kind, subject, body, date, messageId };
  }
  const sender = senders.find(e => builderOfEmail(e));
  if (!sender) return null;
  const parsed = parseFrom(from);
  return {
    channel: "builder",
    builder: builderOfEmail(sender),
    sender,
    fromName: parsed.email === sender ? parsed.name : "",
    subject,
    snippet: snippetOf(body, 280),
    date,
    messageId,
    attachments: (attachments || []).map(a => typeof a === "string" ? a : (a && a.filename) || "").filter(Boolean).slice(0, 10),
  };
}

function jobLabelOf(rows) {
  const labels = new Set(rows.map(({ data }) => data.sm8JobNo ? "#" + data.sm8JobNo : String(data.address || "").slice(0, 40)));
  return [...labels].sort().join(", ").slice(0, 120);
}

// Step 2. store reads Heartwood data. It returns what to write, nothing is written here.
// store.jobsByPo(keys) -> [{id, data}]   jobs whose PO base is in keys
// store.recentJobs()   -> [{id, data}]   jobs near today, for the lot + street match and phone check
// store.hipagesLeads({postcode}) / store.hipagesMessages({first}) -> stored rows
// store.hipagesJobs()  -> [{id, data}]
export async function planBuilderMail(info, store, now = new Date()) {
  if (info.channel === "builder") {
    const text = info.subject + "\n" + info.snippet;
    const keys = keysOf(text);
    const rows = keys.length ? await store.jobsByPo(keys) : [];
    let idx = indexJobs(rows);
    let hit = matchJobs(text, idx.byKey, idx.byLot);
    if (!hit.jobs.length && lotStreet(text)) {
      idx = indexJobs([...rows, ...(await store.recentJobs())]);
      hit = matchJobs(text, idx.byKey, idx.byLot);
    }
    const doc = {
      builder: info.builder,
      fromName: info.fromName,
      fromEmail: info.sender,
      subject: snippetOf(info.subject, 300),
      date: info.date,
      snippet: info.snippet,
      threadId: info.messageId,
      messageId: info.messageId,
      link: "",
      matchKey: hit.key,
      jobIds: hit.jobs.map(j => j.id).slice(0, 5),
      jobLabel: jobLabelOf(hit.jobs),
      attachments: info.attachments,
      read: false,
    };
    if (!isJob(doc)) return { kind: "skipped", reason: "not-a-job-email", mailExtra: { builder: info.builder } };
    return { kind: "builder-inbox", reason: "builder-mail", inbox: { id: info.messageId, data: doc }, mailExtra: { builder: info.builder, matchKey: hit.key } };
  }
  const kind = info.kind;
  if (!kind) return { kind: "skipped", reason: "not-a-hipages-job-email", mailExtra: {} };
  const snippet = info.body.replace(/\s+/g, " ").trim().slice(0, 600);
  if (kind === "lead") {
    const lead = parseLead({ subject: info.subject, snippet, date: info.date });
    if (!lead) return { kind: "skipped", reason: "hipages-lead-unparsed", mailExtra: {} };
    return { kind: "hipages-lead", reason: "hipages-lead", mailExtra: hpFields(lead) };
  }
  if (kind === "message") {
    const lead = parseMessageLead({ subject: info.subject, date: info.date });
    return lead ? { kind: "hipages-lead", reason: "hipages-message", mailExtra: hpFields(lead) } : { kind: "skipped", reason: "hipages-lead-unparsed", mailExtra: {} };
  }
  if (kind === "hired") {
    const hired = parseHired(snippet);
    if (!hired) return { kind: "skipped", reason: "hipages-hired-unparsed", mailExtra: {} };
    const cand = hiredCandidates(hired, await store.hipagesJobs());
    if (cand.length !== 1) return { kind: "skipped", reason: `hipages-hired-${cand.length}-matches`, mailExtra: {} };
    const job = cand[0];
    if (String(job.data.notes || "").includes("Hired on hipages")) return { kind: "skipped", reason: "hipages-hired-already-noted", mailExtra: {} };
    return {
      kind: "hipages-note",
      reason: "hipages-hired",
      jobNote: { id: job.id, patch: { notes: hiredNote(job.data.notes, info.date), hipagesHiredAt: info.date } },
      mailExtra: { jobId: job.id },
    };
  }
  // details: the accepted marker. The full body is needed.
  if (!info.body.trim()) return { kind: "skipped", reason: "hipages-details-empty", mailExtra: {} };
  const d = parseDetails({ subject: info.subject, body: info.body, acceptedAt: info.date, messageId: info.messageId });
  const leads = d.postcode ? await store.hipagesLeads({ postcode: d.postcode }) : [];
  const messages = await store.hipagesMessages({ first: d.firstName.toLowerCase() });
  const found = findJobId(d, leads, messages);
  if (found.suburb && !d.suburb) {
    d.suburb = found.suburb;
    d.name = d.name.replace(new RegExp("\\s*" + found.suburb.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"), "");
  }
  const docId = found.jobId ? "hp" + found.jobId : "hpm" + info.messageId.replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
  if (d.phone) {
    const taken = await store.phoneJob(d.phone);
    if (taken) return { kind: "skipped", reason: "hipages-phone-already-on-job", mailExtra: { jobId: taken } };
  }
  return { kind: "hipages-job", reason: "hipages-accepted", job: { id: docId, data: buildHipagesJob(d, found.jobId, now) }, mailExtra: { jobId: docId } };
}

function hpFields(lead) {
  return {
    hpType: lead.type,
    hpJobId: lead.jobId || "",
    hpFirst: lead.first || "",
    hpSuburb: lead.suburb || "",
    hpPostcode: lead.postcode || "",
    hpDate: lead.date || "",
  };
}

export function leadRowOf(mail) {
  return { date: mail.hpDate || "", jobId: mail.hpJobId || "", first: mail.hpFirst || "", suburb: mail.hpSuburb || "", postcode: mail.hpPostcode || "" };
}

const KIND_OF_PLAN = { skipped: "builder-skipped" };

// Turns a plan into the decision object saveInboundDecision writes. The record of
// each message goes to companies/heartwood/builderMail (Admin SDK only, so the
// Job email screen never loads it). No body text is stored.
export async function builderDecision({ info, store, companyId, subject = "", rfcMessageId = "", now = new Date() }) {
  const plan = await planBuilderMail(info, store, now);
  const rfc = String(rfcMessageId || "").trim().slice(0, 200);
  const kind = KIND_OF_PLAN[plan.kind] || plan.kind;
  const preview = info.channel === "builder" ? info.snippet.slice(0, 180) : snippetOf(subject, 180);
  return {
    kind,
    reason: plan.reason,
    matchedEmail: info.sender,
    rfcMaterial: rfc ? `${companyId}\n${rfc.toLowerCase()}` : "",
    bodyText: "",
    draft: null,
    draftId: "",
    mailCollection: "builderMail",
    inbox: plan.inbox || null,
    job: plan.job || null,
    jobNote: plan.jobNote || null,
    mail: {
      companyId,
      messageId: info.messageId,
      fromEmail: info.sender,
      subject: snippetOf(subject, 200),
      rfcMessageId: rfc,
      provider: "resend",
      kind,
      reason: plan.reason,
      textPreview: preview,
      ...plan.mailExtra,
    },
  };
}
