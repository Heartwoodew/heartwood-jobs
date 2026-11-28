// Independence check: does every automatic app flow finish with NO bot, NO box cron and NO box script running?
// Nothing in this harness starts tools/*.py, hubdoc_filer, hours_export_mailer, xero_queue, the hipages or builder-inbox
// sync, or the PO lookup. Only the app's own client writes (through the production rules) and the Cloud Functions that
// would fire on their own in production (triggers and schedules) run here. Each flow is then classed:
//   independent     the flow completes by itself (client and/or Cloud Functions)
//   degraded        the flow does not complete, but the app tells the user to do it by hand ("needs doing by hand")
//   grok-dependent  the flow only completes when a bot/box worker runs, and the app shows no by-hand warning
// Plus two static checks: which queue collections the app writes have a Cloud Function consumer, and which hosts the
// app and functions talk to (anything that is not Firebase/Google, Resend, Stripe or the map lookup is flagged).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { doc, setDoc, addDoc, collection, serverTimestamp } from "../lib/fs.mjs";
import { ref as sref, uploadBytes } from "../lib/storage.mjs";
import { clientDb, clientStorage, db } from "../lib/env.mjs";
import { calls } from "../lib/guard.mjs";
import { THIS_WEEK, addDays, jobIdOf } from "../lib/seed.mjs";
import { ALEX } from "./security.mjs";
import { healthItems, hoursExportState, xeroSendState, xeroCheckState, poLookupState, hubdocStale, PO_LOOKUP_AUTOMATIC } from "../../../app/features/queue-health.js";
import { hubdocLabel } from "../../../app/features/claims.js";

const ROOT = new URL("../../../", import.meta.url).pathname;
const XLSX = new Uint8Array([0x50, 0x4b, 3, 4, ...new Array(2048).fill(1)]);
const MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const rid = () => Array.from({ length: 16 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");
const MIN = 60000;

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n.startsWith(".") || n === "test" || n === "tests" || n === "stress") continue;
    const p = join(dir, n), s = statSync(p);
    if (s.isDirectory()) walk(p, out); else if (/\.(m?js)$/.test(n) && !/\.test\.m?js$/.test(n)) out.push(p);
  }
  return out;
}
const rel = p => p.slice(ROOT.length);

// Firestore trigger documents declared anywhere in cloud/functions (document: "coll/{id}").
function functionTriggers() {
  const out = [];
  for (const f of walk(join(ROOT, "cloud/functions"))) {
    const src = readFileSync(f, "utf8");
    for (const mm of src.matchAll(/export const (\w+)\s*=\s*onDocument\w+\(\s*\{[^}]*?document:\s*"([^"]+)"/g)) out.push({ name: mm[1], doc: mm[2], file: rel(f) });
    for (const mm of src.matchAll(/export const (\w+)\s*=\s*onDocument\w+\(\s*"([^"]+)"/g)) out.push({ name: mm[1], doc: mm[2], file: rel(f) });
  }
  return out;
}

// Hosts the shipped code can talk to. Comments are stripped first so a doc link doesn't count.
const HOST_OK = [/(^|\.)googleapis\.com$/, /(^|\.)cloudfunctions\.net$/, /(^|\.)firebaseapp\.com$/, /(^|\.)firebasestorage\.app$/, /(^|\.)gstatic\.com$/, /(^|\.)google\.com$/,
  /(^|\.)resend\.(com|dev)$/, /(^|\.)stripe\.com$/, /(^|\.)openstreetmap\.org$/, /(^|\.)callupapp\.com\.au$/, /(^|\.)heartwoodew\.com$/, /^127\.0\.0\.1$/, /^localhost$/,
  /(^|\.)w3\.org$/, /(^|\.)apple\.com$/, /(^|\.)youtube(-nocookie)?\.com$/, /(^|\.)youtu\.be$/, /(^|\.)run\.app$/, /(^|\.)hipages\.com\.au$/, /(^|\.)xero\.com$/, /(^|\.)hubdoc\.com$/, /(^|\.)svix\.com$/, /(^|\.)schema\.org$/,
  /(^|\.)web\.app$/, /(^|\.)openxmlformats\.org$/, /(^|\.)github\.com$/, /(^|\.)goo\.gl$/, /(^|\.)project-osrm\.org$/, /(^|\.)openrouteservice\.org$/, /(^|\.)unpkg\.com$/, /^australia-southeast1-$/];
function hostScan() {
  const seen = new Map();
  const files = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "cloud/functions"))].filter(f => !/\/sw\.js$|vendor|\.min\.js$/.test(f));
  for (const f of files) {
    const src = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
    for (const mm of src.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
      const h = mm[1].toLowerCase();
      if (!seen.has(h)) seen.set(h, new Set());
      seen.get(h).add(rel(f));
    }
  }
  const unknown = [...seen].filter(([h]) => !HOST_OK.some(r => r.test(h))).map(([h, fs]) => `${h} (${[...fs].slice(0, 3).join(", ")})`);
  const botish = [...seen].filter(([h]) => /x\.ai|grok|cursor|ngrok|trycloudflare/.test(h)).map(([h]) => h);
  return { hosts: [...seen.keys()].sort(), unknown, botish };
}

const LIM = Number(process.env.STRESS_OP_TIMEOUT_MS || 30000);
const step = (name, p) => { let tm; return Promise.race([Promise.resolve(p).finally(() => clearTimeout(tm)), new Promise((_, rej) => { tm = setTimeout(() => rej(new Error(`${name} timed out after ${LIM} ms`)), LIM); })]); };

export async function independence(S, t, m, fns, coverage = []) {
  const rows = [];
  const cov = Object.fromEntries(coverage.map(r => [r.name, r]));
  const covPass = names => names.every(n => cov[n] && cov[n].status === "pass");
  const untested = names => !names.length || names.some(n => !cov[n]);
  const covText = names => names.map(n => `${n}=${cov[n] ? cov[n].status : "not run"}`).join(", ");
  const add = (flow, status, evidence, fix, area = "") => rows.push({ flow, status, evidence, fix, area });
  const co = S.companies.find(c => c.kind === "paid") || S.companies[0];
  const now = Date.now();
  const triggers = functionTriggers();
  const consumer = coll => triggers.filter(x => x.doc.split("/")[0] === coll || x.doc.includes(`/${coll}/`));

  // 1. Hours spreadsheet email: client upload + export doc, then ONLY the trigger (no sweep, no box mailer).
  {
    const id = "hx" + rid(), name = "Independence_hours.xlsx", path = `hoursExports/${id}/${name}`;
    let detail = "", ok = false;
    try {
      const up = () => step("hours upload", uploadBytes(sref(clientStorage(co.adm), path), XLSX, { contentType: MIME, customMetadata: { purpose: "hours-export", uploaderUid: co.adm, exportId: id, companyId: co.id } }));
      try { await up(); } catch (e) { m.note("independence: hours upload stalled once in the Storage emulator, retried: " + String(e.message).slice(0, 80)); await up(); }
      console.log("stress: independence hours uploaded");
      await step("hours export doc", setDoc(doc(clientDb(co.adm), "hoursExports", id), { weekStart: addDays(THIS_WEEK, -7), weekEnd: addDays(THIS_WEEK, -1), to: "callup932+indep-hours@gmail.com", fileName: name, storagePath: path,
        people: co.staff.length, totalHours: 38, status: "queued", attempts: 0, createdBy: co.adm, createdByName: "Admin", createdAt: serverTimestamp(), companyId: co.id, companyName: "Stress Co" }));
      const n = calls.resend.length;
      await step("hoursExportMailer", fns.hoursExportMailer.run({ params: { id }, data: await db().doc(`hoursExports/${id}`).get() }));
      const x = (await db().doc(`hoursExports/${id}`).get()).data() || {};
      const sends = calls.resend.slice(n).filter(c => c.to.includes("callup932+indep-hours@gmail.com")).length;
      ok = x.status === "sent" && sends === 1;
      detail = `client upload + export doc, then hoursExportMailer trigger only: status=${x.status}, Resend sends=${sends}, app label "${hoursExportState(x).label}"`;
    } catch (e) { detail = "threw: " + String(e && e.message || e).slice(0, 200); }
    // Mailer down for 31 minutes: the app must say so.
    const stale = { status: "queued", attempts: 0, createdAt: new Date(now - 31 * MIN).toISOString() };
    const h = healthItems({ exports: [stale], now });
    detail += `; with the mailer down 31 min the export reads "${hoursExportState(stale, now).label}" and the home strip says "${(h.find(i => i.id === "hours") || {}).text || "nothing"}"`;
    detail += `; retry sweep: ${covText(["hoursExportRetry"])}`;
    m.check("independence: hours export emails with only Cloud Functions running", ok, detail);
    add("Hours spreadsheet email (Send to accounts)", ok ? "independent" : "grok-dependent", detail,
      ok ? "None in code. Production needs hoursExportMailer/hoursExportRetry deployed with RESEND_API_KEY and INVITE_EMAIL_ENABLED=true (the same switch as invites). Test-kind companies never send by design." : "hoursExportMailer did not send; see the coverage row.", "hours");
  }

  // 2. Queue-health warnings: the app's own pure functions on real stalled documents.
  {
    const job = await db().doc(`jobs/${jobIdOf(co.id, 1)}`).get();
    const j = { id: job.id, ...(job.data() || {}), xeroStatus: "queued", xeroQueuedAt: new Date(now - 45 * MIN).toISOString(), xeroCheckPending: true, xeroCheckQueuedAt: new Date(now - 45 * MIN).toISOString(),
      poLookupStatus: "pending", poLookupAt: new Date(now - 20 * MIN).toISOString() };
    const items = healthItems({ exports: [{ status: "failed", attempts: 5, createdAt: new Date(now - 60 * MIN).toISOString() }], jobs: [j], xero: true, po: true, now });
    const ids = items.map(i => i.id);
    const want = ["hours", "xero", "xerocheck", "po"];
    const ok = want.every(w => ids.includes(w));
    const claimRow = { status: "paid", hubdocStatus: "queued", receiptPath: "x", paidAt: new Date(now - 25 * 3600000).toISOString() };
    const hubdocInStrip = items.some(i => /hubdoc/i.test(i.text));
    const detail = `healthItems lines=${JSON.stringify(ids)} (wanted ${JSON.stringify(want)}); hubdoc: claim pill reads "${hubdocLabel(claimRow, now)}", hubdocStale=${hubdocStale(claimRow, now)}, but the home "Needs doing by hand" strip has ${hubdocInStrip ? "a" : "no"} Hubdoc line`;
    m.check("independence: queue-health warns for every stalled worker", ok, detail);
    add("Queue-health warnings (\"Needs doing by hand\")", ok ? "independent" : "grok-dependent", detail,
      hubdocInStrip ? "None." : "Add a Hubdoc line to healthItems() using hubdocStale() (app/features/queue-health.js:93-108; hubdocStale is defined at :81 but never used), and a stale label for legacy ledger rows (app/app.js:3319 shows \"Queued\" forever).", "health");
  }

  // 3. Invites.
  {
    const names = ["inviteEmailWorker", "previewStaffInvite", "acceptStaffInvite", "acceptStaffInvite(doubleAccept)"].filter(n => cov[n]);
    const ok = names.length >= 3 && covPass(names);
    add("Staff invites (email, preview, accept)", untested(names) ? "untested" : ok ? "independent" : "degraded", `client writes invites/{id}; inviteEmailWorker trigger sends through Resend; ${covText(names)}`,
      "None in code. Invite emails only go out while INVITE_EMAIL_ENABLED is on (Alex's switch); with it off the inviter shares the link by hand, which the app offers.", "invites");
  }

  // 4. Leave.
  {
    const s = m.summary();
    const okOps = ["leave.request", "leave.decide", "leave.adminList"].every(k => s[k] && s[k].n && (s[k].outcomes.ok || 0) === s[k].n);
    const leaveFns = triggers.filter(x => /leave/i.test(x.doc));
    add("Leave requests and approvals", !s["leave.request"] ? "untested" : okOps ? "independent" : "degraded", `client-only through the rules: ${["leave.request", "leave.decide", "leave.adminList"].map(k => `${k} ${s[k] ? `${s[k].outcomes.ok || 0}/${s[k].n} ok` : "not run"}`).join(", ")}; Cloud Function triggers on leave: ${leaveFns.length} (none needed)`,
      leaveFns.length ? "None." : "None needed. Optional: a push to the approver when leave is requested (no function exists, so approvers only see it when they open Leave).", "leave");
  }

  // 5. Reminders and scheduled functions.
  {
    const names = ["clockOnReminderPush", "dailyJobPush", "recurrenceSweep", "pauseRetentionSweep", "retentionSweepHandler", "hoursExportRetry", "remindLocationSharing"].filter(n => cov[n]);
    const ok = names.length >= 5 && covPass(names);
    add("Reminders and scheduled jobs (clock-on reminder, morning job push, recurring jobs, pause/retention sweeps, hours retry)", untested(names) ? "untested" : ok ? "independent" : "degraded", covText(names),
      "None in code. All are Cloud Scheduler functions (onSchedule) or callables; nothing on the box runs them.", "schedules");
  }

  // 6. Receipts (job receipts and the reimbursement ledger).
  {
    const rid1 = "rcindep" + rid().slice(0, 8);
    await db().doc(`receipts/${rid1}`).set({ uid: co.staff[0], companyId: co.id, tenantId: co.id, supplier: "Bunnings", amountInc: 42.5, paidPersonally: true, status: "queued", createdAtIso: new Date(now - 3 * 3600000).toISOString() });
    await step("veoliaReceiptGuard", fns.veoliaReceiptGuard.run({ params: { rid: rid1 }, data: { before: await db().doc("stressMissing/none").get(), after: await db().doc(`receipts/${rid1}`).get() } }));
    const r = (await db().doc(`receipts/${rid1}`).get()).data() || {};
    const led = await db().doc(`reimbursements/${rid1}`).get();
    const receiptConsumers = consumer("receipts").map(x => x.name);
    const detail = `receipt queued 3 h ago with only Cloud Functions running: status=${r.status}, ledger row exists=${led.exists}; functions on receipts/: ${receiptConsumers.join(", ") || "none"} (Veolia guard only). The owner's "to reimburse" list still shows queued receipts as pending (app/app.js:5055-5058) and "Done" writes the ledger in the app (app/app.js:5063-5072), so pay-back works; the receipt status never leaves "queued" and Alex gets no new-receipt notice (that was tools receipts_worker.py).`;
    add("Receipts and reimbursement pay-back", r.status === "queued" && !led.exists ? "degraded" : "independent", detail,
      "Add onDocumentCreated(receipts/{id}) that writes reimbursements/{id} via reimbursementFromReceipt (never Veolia) and pushes the owner, replacing receipts_worker.py. Until then pay-back works from the pending row.", "receipts");
  }

  // 7. Hubdoc filing of paid claims and ledger rows.
  {
    const hub = [...consumer("reimbursementClaims"), ...consumer("reimbursements")].filter(x => !/veolia/i.test(x.name)).map(x => `${x.name} on ${x.doc} (${x.file})`);
    const claimRow = { status: "paid", hubdocStatus: "queued", receiptPath: "x", paidAt: new Date(now - 25 * 3600000).toISOString() };
    const detail = `Cloud Function consumers for Hubdoc filing: ${hub.join(", ") || "none"} (veoliaReimbursementGuard only blocks Veolia). Paid claims: pill turns to "${hubdocLabel(claimRow, now)}" after 24 h (degraded). Legacy ledger rows (reimbursements/) show "Queued" forever (app/app.js:3319) and the home strip has no Hubdoc line, so those are silent. Filing was tools/hubdoc_filer.py + a bot Gmail send.`;
    add("Hubdoc filing of paid receipts", hub.length ? "independent" : "grok-dependent", detail,
      "Add a Cloud Function on reimbursementClaims (and companies/*/reimbursementClaims, reimbursements) status paid that emails the receipt through Resend to the *@app.hubdoc.com address once (Idempotency-Key, attempts<=5), plus the health-strip line above. Confirm Hubdoc accepts the Resend sender first.", "receipts");
  }

  // 8. Xero queue (Send to Xero, Check Xero).
  {
    const q = await step("xeroQueue write", addDoc(collection(clientDb(ALEX), "xeroQueue"), { type: "check", jobId: "hw-indep-xero", status: "queued", by: ALEX, at: serverTimestamp() }).then(r => r.id)).catch(e => "refused:" + (e.code || e.message));
    const qd = q.startsWith("refused") ? null : (await db().doc(`xeroQueue/${q}`).get()).data();
    const c = consumer("xeroQueue");
    const j = { xeroStatus: "queued", xeroQueuedAt: new Date(now - 45 * MIN).toISOString(), xeroCheckPending: true, xeroCheckQueuedAt: new Date(now - 45 * MIN).toISOString() };
    const detail = `app write xeroQueue/${q.startsWith("refused") ? q : "<id>"}: status after the run=${qd ? qd.status : "n/a"}; Cloud Function consumers of xeroQueue: ${c.length}. After 30 min the job reads "${xeroSendState(j, now).label}" / "${xeroCheckState(j, now).label}" with "${xeroSendState(j, now).hint}". The worker was the box cron xero_queue.py (Xero client credentials on the box).`;
    add("Xero queue (Send to Xero, Check Xero)", c.length ? "independent" : "degraded", detail,
      "Port xero_queue.py to onDocumentCreated(xeroQueue/{id}) with the Xero connection credentials in Secret Manager (DRAFT only, never approve or email, GET-only checks), plus a watchdog that marks items older than 1 h as not processed so xeroCheckPending clears. Heartwood only.", "xero");
  }

  // 9-11. Inbox import.
  {
    const inboxC = consumer("inbox");
    const covIn = ["inboundEmailWebhook", "inboundEmailWebhook(replay)"].filter(n => cov[n]);
    add("Builder inbox import (Orbit, Torsion, Silkwood emails into the Inbox screen)", inboxC.length ? "independent" : "grok-dependent",
      `The Inbox screen reads collection inbox/ (app/app.js:6931). No Cloud Function writes inbox/ (${inboxC.length} consumers/writers in cloud/functions); it was filled by a bot routine reading Gmail + sync_inbox.py on the box. With the box stopped the Inbox and the home "unread builder emails" count just stop changing, with no warning.`,
      "Route builder mail through the per-company forwarding address: Gmail filters forward Orbit/Torsion/Silkwood mail to heartwood-<token>@inbound.callupapp.com.au, inboundEmailWebhook stores drafts (it already passes here), and the Inbox reads those drafts. Needs the inbound MX/TXT in Resend, RESEND_INBOUND_WEBHOOK_SECRET set, and inboundEmailWebhook deployed. Add a \"last synced\" age to the Inbox so a stalled import shows.", "inbox");
    add("hipages leads into unscheduled jobs", "grok-dependent",
      "Jobs hp<JobID> were created by a bot routine (30 min) reading hipages mail + sync_hipages.py on the box. No Cloud Function handles hipages mail; nothing in the app warns when it stops.",
      "Same forwarding route as builder mail (support@mg.hipages.com.au forwarded to the inbound address), with a JS port of sync_hipages (create-only, doc hp<JobID>) inside inboundEmailWebhook.", "inbox");
    add("Forwarded-email job drafts (per-company inbound address)", untested(covIn) ? "untested" : covPass(covIn) ? "degraded" : "grok-dependent",
      `Works with no bot in the emulator: ${covText(covIn)}. Not live: inboundEmailWebhook is not deployed and RESEND_INBOUND_WEBHOOK_SECRET is missing, so in production nothing arrives (no warning on the Forwarding screen).`,
      "Set RESEND_INBOUND_WEBHOOK_SECRET in Secret Manager, add the inbound MX/TXT for inbound.callupapp.com.au, deploy inboundEmailWebhook (needs Alex's merge/deploy go-ahead). No code change needed.", "inbox");
  }

  // 12. Find PO.
  {
    const j = { poLookupStatus: "pending", poLookupAt: new Date(now).toISOString() };
    const st = poLookupState(j, now);
    add("Find PO", PO_LOOKUP_AUTOMATIC ? "grok-dependent" : "degraded",
      `PO_LOOKUP_AUTOMATIC=${PO_LOOKUP_AUTOMATIC} (app/features/queue-health.js:16): a pending lookup reads "${st && st.label}" / "${st && st.hint}" immediately; poLookups/ has ${consumer("poLookups").length} Cloud Function consumers (was tools/po_lookup.py over local PDFs and a portal).`,
      "None required; it is honestly manual. Later, match POs from the forwarded builder mail drafts.", "po");
  }

  // 13. Helper, photo-email intake, job/quote/certificate email, support, billing.
  add("Helper (in-app assistant)", "independent", "helperAsk is HELPER_HARD_OFF (cloud/functions/helper/provider.js:9) and throws \"Helper is switched off\" before any model call; Help answers from the bundled help.js. No bot involved.", "None.", "other");
  {
    const names = ["sendJobEmail", "sendCustomerQuote", "publicQuotePage", "sendCertificateEmail", "supportTicketCreated", "chatMessagePush", "createBillingCheckout", "stripeWebhook", "syncStripeStaff", "adminSendPasswordReset", "ensureReferralCode"].filter(n => cov[n]);
    add("Customer email, quotes, certificates, support tickets, chat push, billing", untested(names) ? "untested" : covPass(names) ? "independent" : "degraded", covText(names), "None for independence (see F1 for the double-send finding on quotes and certificates).", "other");
  }
  {
    const c = cov.photoInboxWorker;
    add("Photo-email intake (photoInbox)", "degraded", `photoInboxWorker ${c ? c.status : "not run"}: it only marks the doc queued/held (GMAIL_INTAKE_ENABLED off, no mailbox client). Nothing in the app depends on it; job photos upload directly from the app.`, "None needed unless emailed photos are wanted again; then add a processor behind the same forwarding route.", "other");
  }
  add("\"Check for jobs\" button (PR36, unmerged)", "grok-dependent", "requestJobCheck calls a Grok Bot routine webhook (JOB_CHECK_WEBHOOK_URL/KEY) by design and is not deployed. Not on main, so the app does not depend on it today.", "Don't merge PR36 as is. Replace it with a callable that runs the forwarded-mail import on demand, or drop it once the import is automatic.", "other");

  // Static: every queue collection the app writes, and whether a Cloud Function consumes it.
  const QUEUES = ["hoursExports", "invites", "supportTickets", "inbound", "xeroQueue", "poLookups", "receipts", "reimbursementClaims", "reimbursements", "inbox", "photoInbox", "jobs", "timesheets"];
  const queueTable = QUEUES.map(q => ({ collection: q, consumers: consumer(q).map(x => `${x.name} (${x.doc}, ${x.file})`) }));
  const hs = hostScan();
  m.check("independence: app and functions call no bot/tunnel hosts", hs.botish.length === 0, hs.botish.join(", ") || "none");
  m.note(`independence: hosts referenced by app/ and cloud/functions: ${hs.hosts.length}; not on the allowlist: ${hs.unknown.join("; ") || "none"}.`);
  m.note(`independence: ${rows.filter(r => r.status === "independent").length} independent, ${rows.filter(r => r.status === "degraded").length} degraded, ${rows.filter(r => r.status === "grok-dependent").length} still need a bot/box worker. Harness ran no box tool and no python; every outside call is stubbed or blocked (blocked: ${calls.blocked.length}).`);
  return { rows, queueTable, hosts: hs };
}
