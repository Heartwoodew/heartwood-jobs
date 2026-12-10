// Heartwood Xero drafts. Replaces the box script xero_queue.py.
//
// The Invoices screen writes xeroQueue/{id} with status "queued". This trigger
// creates one DRAFT sales invoice, or (type "check") reads Xero and stores the
// match on jobMoney/{jobId}.xeroCheck. It never approves, emails, updates or
// deletes an invoice. Crew never see prices: amounts stay off the job document.
//
// pro/xero-queue.js is a stub and is not used here. Jobber imports do not write
// xeroQueue; this file only consumes a document the office already queued.
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { defineSecret, defineString } from "firebase-functions/params";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

// Same shape as app/features/job-money.js. Inlined so an isolated copy of
// cloud/functions still deploys. Only xeroCheck is written; other money keys are left alone.
function xeroCheckDoc(jobId, companyId, xeroCheck) {
  return {
    jobId: String(jobId),
    companyId: String(companyId || "heartwood"),
    xeroCheck,
    updatedBy: "xero-queue",
  };
}

const XERO_CLIENT_SECRET = defineSecret("XERO_CLIENT_SECRET");
export const XERO_CLIENT_ID = defineString("XERO_CLIENT_ID", {
  default: "730DD6D7B19C40AE8705B816885A1671",
  description: "Heartwood Xero custom-connection client id. Not a secret.",
});

const REGION = "australia-southeast1";
const TOKEN_URL = "https://identity.xero.com/connect/token";
const API = "https://api.xero.com/api.xro/2.0";

// ContactIDs read from Xero 3 Nov 2026 (the box script's map).
export const XERO_CONTACTS = Object.freeze({
  "Orbit Homes (Qld) Pty Ltd": "6bea43f5-ad92-4cea-80e5-ca4186cda3d7",
  "Torsion Built Pty Ltd": "e8f53030-3508-44a6-b797-5d0e1cf11664",
  "Silkwood Homes": "618ef619-04ea-4eef-aaba-465cc9525d47",
});

// Alex invoices Coral Homes, Dixon Homes and Joyful Drops through Oliver Frank.
// There is no ContactID in the box script; the name is an exact Xero lookup.
export const OLIVER_FRANK_NAME = "Oliver Frank";

export const NO_BUILDER_NOTE = "no builder contact (not Orbit/Torsion/Silkwood/Oliver Frank) - searched by invoice number only";

const STREET = "(street|st|court|crt|ct|circuit|cct|crescent|cres|avenue|ave|road|rd|drive|dr|place|pl|lane|ln|parade|pde|terrace|tce|way|close|cl|boulevard|blvd)";
const TASK = { spoil: /spoil/, backslab: /back ?slab/, clean: /clean/ };

export class XeroErr extends Error {
  constructor(message) {
    super(message);
    this.name = "XeroErr";
  }
}

export function brisbaneParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Brisbane",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]));
  if (parts.hour === "24") parts.hour = "00";
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  return { date: day, year: Number(parts.year), iso: `${day}T${parts.hour}:${parts.minute}:${parts.second}+10:00` };
}

function pyQuote(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, ch => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
}

function pyEncode(params) {
  return Object.entries(params).map(([k, v]) => pyQuote(k) + "=" + pyQuote(v).replace(/%20/g, "+")).join("&");
}

export function isHeartwoodJob(job) {
  if (!job || typeof job !== "object") return false;
  const company = String(job.companyId || "").trim();
  const tenant = String(job.tenantId || "").trim();
  if (company && company !== "heartwood") return false;
  if (tenant && tenant !== "heartwood") return false;
  return true;
}

export function round2(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new XeroErr("amount is not a number");
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function addDays(iso, days) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y || !m || !d) throw new XeroErr("bad date");
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function foldName(name) {
  return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** Coral / Dixon / Joyful Drops, and any Oliver Frank name, are sent to Oliver Frank. Everyone else keeps their own name. */
export function contactLookupName(name) {
  const raw = String(name || "").trim();
  const fold = foldName(raw);
  if (fold === foldName(OLIVER_FRANK_NAME) || fold.includes("oliver frank")) return OLIVER_FRANK_NAME;
  if (fold.startsWith("coral homes") || fold.startsWith("dixon homes") || fold.startsWith("joyful drops")) return OLIVER_FRANK_NAME;
  return raw;
}

/**
 * Check Xero only searches a known builder. Unknown names are not looked up
 * (same as the box script, which returned "not found" without a contact id).
 * Oliver Frank and the three builders Alex sends through him are included.
 */
export function checkContact(name) {
  const raw = String(name || "").trim();
  if (XERO_CONTACTS[raw]) return { kind: "id", id: XERO_CONTACTS[raw], name: raw };
  const lookup = contactLookupName(raw);
  if (lookup === OLIVER_FRANK_NAME) return { kind: "lookup", name: OLIVER_FRANK_NAME };
  return { kind: "none" };
}

export function draftInvoiceBody(q, contactId, today) {
  const rawDate = String(q.date || "").slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today;
  if (!q.invoiceNo && q.invoiceNo !== 0) throw new XeroErr("missing invoice number");
  if (!q.description) throw new XeroErr("missing description");
  const inv = {
    Type: "ACCREC",
    Status: "DRAFT",
    InvoiceNumber: String(q.invoiceNo),
    Contact: { ContactID: contactId },
    Reference: q.reference || "",
    Date: date,
    DueDate: addDays(date, 7),
    LineAmountTypes: "Exclusive",
    LineItems: [{
      Description: String(q.description),
      Quantity: 1,
      UnitAmount: round2(q.amountEx),
      AccountCode: q.accountCode || "200",
      TaxType: q.taxType || "OUTPUT",
    }],
  };
  if (inv.Status !== "DRAFT") throw new XeroErr("status must be DRAFT");
  return { Invoices: [inv] };
}

function lstripSet(value, chars) {
  let i = 0;
  const s = String(value || "");
  while (i < s.length && chars.includes(s[i])) i += 1;
  return s.slice(i);
}

function sameInvoiceNo(xeroNo, appNo) {
  const wanted = String(appNo || "").trim();
  if (!wanted) return false;
  return lstripSet(lstripSet(String(xeroNo || "").trim(), "INV-"), "0") === lstripSet(wanted, "0");
}

function norm(s) {
  return String(s || "").toLowerCase().replace(/\s+/g, " ");
}

export function addrKeys(address) {
  const head = String(address || "").toLowerCase().split(",")[0];
  const lot = /lot\s*#?\s*(\d+)/.exec(head);
  const num = /(?:\(|st\s*#\s*|^|\s)(\d+)\)?\s+[a-z]/.exec(head.replace(/lot\s*#?\s*\d+/g, " "));
  const street = new RegExp("([a-z][a-z'\\-]{2,})\\s+" + STREET + "\\b").exec(head.replace(/\bst\s*#/g, " "));
  return [lot ? lot[1] : null, num ? num[1] : null, street ? street[1] : null];
}

export function xeroDate(value) {
  const m = /\/Date\((\d+)/.exec(String(value || ""));
  if (!m) return String(value || "").slice(0, 10);
  const dt = new Date(Number(m[1]));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

function wordHit(hay, word) {
  return new RegExp("\\b" + String(word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(hay);
}

/** Same scoring as the box script. invoices are already limited to one builder. */
export function scoreJob(job, invoices) {
  const po = String(job.po || "").trim();
  const invNo = String(job.invoiceNo || "").trim();
  const jobNo = String(job.sm8JobNo || "").trim();
  const [lot, num, street] = addrKeys(job.address);
  const hits = [];
  for (const inv of invoices || []) {
    const ref = norm(inv.Reference);
    const desc = norm((inv.LineItems || []).map(line => line.Description || "").join(" "));
    const txt = ref + " | " + desc;
    const why = [];
    if (invNo && sameInvoiceNo(inv.InvoiceNumber, invNo)) why.push("invoice no");
    if (po && po.length >= 4 && ref.includes(norm(po))) why.push("PO in reference");
    if (jobNo && wordHit(txt, jobNo.toLowerCase())) why.push("job no");
    if (street && txt.includes(street) && (
      (lot && new RegExp("lot\\s*(?:no\\.?|#)?\\s*" + lot + "\\b").test(txt))
      || (num && new RegExp("\\b" + num + "\\b").test(txt))
      || (!lot && !num)
    )) why.push("address");
    if (why.length) hits.push([inv, why]);
  }
  let strong = hits.filter(h => h[1].includes("invoice no"));
  if (!strong.length) strong = hits.filter(h => h[1].includes("PO in reference"));
  if (!strong.length) strong = hits;
  const task = TASK[job.type];
  if (strong.length > 1 && task) {
    const narrowed = strong.filter(h => task.test(norm((h[0].LineItems || []).map(line => line.Description || "").join(" "))));
    if (narrowed.length) strong = narrowed.map(([inv, why]) => [inv, why.concat(["task"])]);
  }
  const matches = strong.map(([inv, why]) => ({
    invoiceNumber: inv.InvoiceNumber,
    status: inv.Status,
    totalEx: inv.SubTotal,
    date: xeroDate(inv.DateString || inv.Date),
    amountDue: inv.AmountDue,
    reference: String(inv.Reference || "").slice(0, 80),
    matchedOn: why,
  }));
  let status;
  if (!matches.length) status = "not found";
  else if (matches.length > 1) status = "multiple";
  else if (matches[0].status === "AUTHORISED" || matches[0].status === "PAID") status = "invoiced";
  else status = "draft";
  return { status, matches };
}

function scrub(err, secret) {
  let text = String((err && err.message) || err || "xero error").slice(0, 300);
  if (secret && secret.length > 4) text = text.split(secret).join("[secret]");
  return text;
}

/** Drop tokens and secrets before a log line. The queue error is already scrubbed of the client secret. */
export function redactLogText(text) {
  return String(text || "")
    .replace(/Bearer\s+\S+/gi, "Bearer [token]")
    .replace(/(access_token|refresh_token|id_token|client_secret)(["']?\s*[:=]\s*["']?)[^"',\s}&]+/gi, "$1$2[secret]")
    .slice(0, 300);
}

/** Fields after the queue id. Failures include the error text; successes do not. */
export function workerLogFields(result) {
  const row = result || {};
  const head = row.reason || row.status || row.invoiceNo || "";
  if (row.action !== "error") return [row.action || "", head];
  const err = redactLogText(row.error || "");
  return head ? [row.action, head, err] : [row.action, err];
}

function assertDraftBody(body) {
  const invoices = body && body.Invoices;
  if (!Array.isArray(invoices) || !invoices.length || invoices.some(inv => !inv || inv.Status !== "DRAFT")) {
    throw new XeroErr("refusing to send a non-DRAFT invoice");
  }
  if (invoices.some(inv => inv.InvoiceID)) throw new XeroErr("refusing to update an existing invoice");
}

/**
 * Xero HTTP. GET for reads. PUT /Invoices only, and only with Status DRAFT.
 * No tenant header (custom connection, same as the box script). No POST, no email, no delete.
 */
export function createXeroClient({ clientId, clientSecret, fetchImpl, now = () => new Date() }) {
  if (!clientSecret) throw new XeroErr("XERO_CLIENT_SECRET not set");
  const cache = new Map();
  let accessToken = "";

  async function call(method, path, body, timeoutMs) {
    const upper = String(method || "").toUpperCase();
    if (upper === "PUT") {
      if (!path.startsWith("/Invoices")) throw new XeroErr("refusing PUT " + path);
      assertDraftBody(body);
    } else if (upper !== "GET") {
      throw new XeroErr("refusing " + upper);
    }
    if (/email|approve|payment/i.test(path)) throw new XeroErr("refusing " + path);
    const headers = { Authorization: "Bearer " + accessToken, Accept: "application/json" };
    const init = { method: upper, headers, redirect: "error" };
    if (upper === "PUT") {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const timer = AbortSignal.timeout(timeoutMs);
    init.signal = timer;
    let res;
    try {
      res = await fetchImpl(API + path, init);
    } catch (err) {
      throw new XeroErr(upper.toLowerCase() + " failed: " + String(err && err.message || err).slice(0, 180));
    }
    const text = await res.text();
    if (!res.ok) throw new XeroErr(`${upper === "PUT" ? "create" : "get"} HTTP ${res.status}: ${text.slice(0, 300)}`);
    try {
      return JSON.parse(text);
    } catch {
      throw new XeroErr("xero response was not json");
    }
  }

  async function token() {
    if (accessToken) return accessToken;
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    let res;
    try {
      res = await fetchImpl(TOKEN_URL, {
        method: "POST",
        redirect: "error",
        headers: { Authorization: "Basic " + basic, "Content-Type": "application/x-www-form-urlencoded" },
        body: "grant_type=client_credentials",
        signal: AbortSignal.timeout(30000),
      });
    } catch (err) {
      throw new XeroErr("token failed: " + String(err && err.message || err).slice(0, 180));
    }
    const text = await res.text();
    if (!res.ok) throw new XeroErr(`token HTTP ${res.status}: ${text.slice(0, 200)}`);
    let json;
    try { json = JSON.parse(text); } catch { throw new XeroErr("token response was not json"); }
    if (!json.access_token) throw new XeroErr("token response had no access_token");
    accessToken = json.access_token;
    return accessToken;
  }

  async function contactId(name) {
    const raw = String(name || "").trim();
    if (XERO_CONTACTS[raw]) return XERO_CONTACTS[raw];
    if (!raw || /["\\]/.test(raw)) throw new XeroErr("bad contact name");
    await token();
    const where = pyQuote(`Name=="${raw}"`);
    const json = await call("GET", `/Contacts?where=${where}`, null, 30000);
    const rows = json.Contacts || [];
    if (rows.length !== 1) throw new XeroErr(`Xero contact '${raw}': ${rows.length} matches (need exactly 1)`);
    return rows[0].ContactID;
  }

  async function invoiceNumberExists(invoiceNo) {
    await token();
    const json = await call("GET", "/Invoices?InvoiceNumbers=" + pyQuote(String(invoiceNo)), null, 30000);
    return Array.isArray(json.Invoices) && json.Invoices.length > 0;
  }

  async function createDraft(body) {
    assertDraftBody(body);
    await token();
    const json = await call("PUT", "/Invoices?summarizeErrors=true", body, 60000);
    const inv = json.Invoices && json.Invoices[0];
    if (!inv) throw new XeroErr("create returned no invoice");
    if (inv.HasErrors) throw new XeroErr(`create rejected ${inv.InvoiceNumber || ""}`.trim());
    if (inv.Status !== "DRAFT") throw new XeroErr(`unexpected status ${inv.Status} on ${inv.InvoiceID || ""}`.trim());
    return inv;
  }

  async function builderInvoices(contactIdValue) {
    if (cache.has(contactIdValue)) return cache.get(contactIdValue);
    await token();
    const year = brisbaneParts(now()).year - 1;
    const out = [];
    let page = 1;
    while (page <= 20) {
      const query = pyEncode({
        ContactIDs: contactIdValue,
        where: `Type=="ACCREC" AND Date>=DateTime(${year},1,1)`,
        page,
        order: "Date DESC",
      });
      const json = await call("GET", "/Invoices?" + query, null, 30000);
      const got = json.Invoices || [];
      out.push(...got);
      if (got.length < 100) break;
      page += 1;
    }
    cache.set(contactIdValue, out);
    return out;
  }

  return { token, contactId, invoiceNumberExists, createDraft, builderInvoices };
}

function queueError(id, message, now) {
  return { path: `xeroQueue/${id}`, data: { status: "error", error: String(message).slice(0, 300), doneAt: now } };
}

function jobError(jobId, message) {
  return { path: `jobs/${jobId}`, data: { xeroStatus: "error", xeroError: String(message).slice(0, 300) } };
}

export async function handleXeroQueueItem(id, deps) {
  const claimed = await deps.claim(id);
  if (!claimed) return { action: "skipped", reason: "not-queued" };
  const now = deps.now();
  const secret = deps.secret || "";
  const jobId = String(claimed.jobId || "");
  let job = null;
  try {
    if (!jobId) throw new XeroErr("missing job");
    job = await deps.loadJob(jobId);
    if (!job) throw new XeroErr("job not found");
    if (!isHeartwoodJob(job)) throw new XeroErr("not a Heartwood job");
    if (claimed.type === "check") {
      const result = await runCheck(job, deps);
      const xc = { checkedAt: now, status: result.status, matches: (result.matches || []).slice(0, 5) };
      if (result.note) xc.note = result.note;
      const jobPatch = { xeroCheckPending: false };
      if (Object.prototype.hasOwnProperty.call(job, "xeroCheck")) jobPatch.xeroCheck = FieldValue.delete();
      await deps.commit([
        { path: `jobMoney/${jobId}`, merge: true, data: xeroCheckDoc(jobId, job.companyId || "heartwood", xc) },
        { path: `jobs/${jobId}`, data: jobPatch },
        { path: `xeroQueue/${id}`, data: { status: "done", result: result.status, doneAt: now } },
      ]);
      return { action: "checked", status: result.status };
    }
    const xero = deps.xero();
    const contactName = contactLookupName(claimed.contact);
    const contactId = await xero.contactId(contactName);
    const body = draftInvoiceBody(claimed, contactId, brisbaneParts(deps.clock ? deps.clock() : new Date()).date);
    if (await xero.invoiceNumberExists(claimed.invoiceNo)) {
      throw new XeroErr(`invoice number ${claimed.invoiceNo} already exists in Xero; not sent`);
    }
    const inv = await xero.createDraft(body);
    await deps.commit([
      { path: `xeroQueue/${id}`, data: { status: "draft", xeroInvoiceId: inv.InvoiceID, xeroInvoiceNo: inv.InvoiceNumber || "", doneAt: now } },
      {
        path: `jobs/${jobId}`,
        data: {
          xeroStatus: "draft",
          xeroInvoiceId: inv.InvoiceID,
          xeroInvoiceNo: inv.InvoiceNumber || "",
          invoiced: true,
          invoicedAt: now,
          invoicedBy: "xero-queue",
        },
      },
    ]);
    return { action: "draft", invoiceNo: inv.InvoiceNumber || "", invoiceId: inv.InvoiceID };
  } catch (err) {
    const message = scrub(err, secret);
    const heartwood = !!(job && isHeartwoodJob(job));
    const writes = [queueError(id, message, now)];
    if (heartwood && claimed.type === "check") {
      const xc = { checkedAt: now, status: "error", error: message, matches: [] };
      const jobPatch = { xeroCheckPending: false };
      if (Object.prototype.hasOwnProperty.call(job, "xeroCheck")) jobPatch.xeroCheck = FieldValue.delete();
      writes.push(
        { path: `jobMoney/${jobId}`, merge: true, data: xeroCheckDoc(jobId, job.companyId || "heartwood", xc) },
        { path: `jobs/${jobId}`, data: jobPatch },
      );
    } else if (heartwood && claimed.type !== "check") {
      writes.push(jobError(jobId, message));
    }
    try { await deps.commit(writes); } catch { /* leave the queue on working; the office warning still shows */ }
    return { action: "error", error: message };
  }
}

async function runCheck(job, deps) {
  const contact = checkContact(job.invoiceContact || job.client || "");
  if (contact.kind === "none") return { status: "not found", matches: [], note: NO_BUILDER_NOTE };
  const xero = deps.xero();
  const cid = contact.kind === "id" ? contact.id : await xero.contactId(contact.name);
  const invoices = (await xero.builderInvoices(cid)).filter(inv => inv.Status !== "VOIDED" && inv.Status !== "DELETED");
  return scoreJob(job, invoices);
}

function ensureAdmin() {
  if (!getApps().some(app => app.name === "[DEFAULT]")) initializeApp();
}

export function xeroLiveDeps(db, over = {}) {
  const clock = over.clock || (() => new Date());
  const secret = XERO_CLIENT_SECRET.value();
  return {
    now: () => brisbaneParts(clock()).iso,
    clock,
    secret,
    loadJob: async jobId => {
      const snap = await db.collection("jobs").doc(jobId).get();
      return snap.exists ? snap.data() : null;
    },
    claim: id => db.runTransaction(async tx => {
      const ref = db.collection("xeroQueue").doc(id);
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const data = snap.data() || {};
      if (data.status !== "queued") return null;
      tx.update(ref, { status: "working", claimedAt: brisbaneParts(clock()).iso });
      return data;
    }),
    xero: () => createXeroClient({
      clientId: XERO_CLIENT_ID.value() || "730DD6D7B19C40AE8705B816885A1671",
      clientSecret: secret,
      fetchImpl: globalThis.fetch,
      now: clock,
    }),
    commit: async writes => {
      const batch = db.batch();
      for (const write of writes) {
        const ref = db.doc(write.path);
        if (write.merge) batch.set(ref, write.data, { merge: true });
        else batch.update(ref, write.data);
      }
      await batch.commit();
    },
    ...over,
  };
}

export const xeroQueueWorker = onDocumentCreated(
  {
    document: "xeroQueue/{id}",
    region: REGION,
    concurrency: 1,
    maxInstances: 1,
    secrets: [XERO_CLIENT_SECRET],
    timeoutSeconds: 300,
    memory: "256MiB",
  },
  async event => {
    if (process.env.NODE_TEST_CONTEXT) return;
    ensureAdmin();
    const result = await handleXeroQueueItem(event.params.id, xeroLiveDeps(getFirestore()));
    console.log("xeroQueueWorker", event.params.id, ...workerLogFields(result));
  },
);
