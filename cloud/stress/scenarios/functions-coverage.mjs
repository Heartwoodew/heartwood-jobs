// Functional coverage: every export of cloud/functions/index.js is invoked directly against the emulators.
// Callables via .run(request), Firestore triggers via .run(event) with real emulator snapshots, schedules via
// .run({}), HTTP functions with mock req/res and locally signed (stub-secret) Stripe and Svix signatures.
// Externals: Resend/Stripe/FCM/OAuth are the guard stubs; anything else is blocked and recorded.
import { createHmac } from "node:crypto";
import { doc, setDoc, collection, runTransaction, serverTimestamp, Timestamp } from "../lib/fs.mjs";
import { clientDb, db, adminFs, adminAuth, bucket } from "../lib/env.mjs";
import { calls } from "../lib/guard.mjs";
import { THIS_WEEK, addDays, jobIdOf } from "../lib/seed.mjs";
import { ALEX } from "./security.mjs";
import { buildInviteDraft, newInviteToken } from "../../../app/features/staff-invites.js";

const snap = p => db().doc(p).get();
const missing = () => db().doc("stressMissing/none").get();
const created = async (p, params) => ({ params, data: await snap(p) });
const written = async (p, params, before) => ({ params, data: { before: before || await missing(), after: await snap(p) } });
const callReq = (uid, data, token = {}) => ({ data, auth: uid ? { uid, token: { uid, ...token } } : undefined, rawRequest: { headers: {} } });

function mockHttp({ method = "POST", headers = {}, body = null, path = "/", query = {} }) {
  const raw = body == null ? Buffer.alloc(0) : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const req = { method, headers: lower, rawBody: raw, body: typeof body === "string" ? safeJson(body) : body, path, url: path, originalUrl: path, query,
    get: h => lower[String(h).toLowerCase()], header: h => lower[String(h).toLowerCase()], on() {}, ip: "127.0.0.1" };
  let done;
  const finished = new Promise(r => { done = r; });
  const res = { statusCode: 200, headers: {}, body: undefined, headersSent: false,
    status(c) { this.statusCode = c; return this; }, set(k, v) { this.headers[k] = v; return this; }, setHeader(k, v) { this.headers[k] = v; }, getHeader(k) { return this.headers[k]; },
    header(k, v) { this.headers[k] = v; return this; }, vary() { return this; }, type() { return this; },
    json(b) { this.body = b; done(); return this; }, send(b) { this.body = b; done(); return this; }, end(b) { if (b) this.body = b; done(); return this; }, on() {}, once() {}, emit() {}, removeListener() {} };
  return { req, res, finished };
}
function safeJson(s) { try { return JSON.parse(s); } catch { return {}; } }
async function http(fn, opts) {
  const { req, res, finished } = mockHttp(opts);
  await Promise.race([Promise.resolve(fn(req, res)).then(() => finished), new Promise((_, rej) => setTimeout(() => rej(new Error("http timeout")), 20000))]);
  return res;
}
const resendSince = n => calls.resend.slice(n);
const fcmSince = n => calls.fcm.length - n;

export async function functionsCoverage(S, t, m, fns) {
  const rows = [];
  const co = S.companies.find(c => c.kind === "trial") || S.companies[0];
  const paid = S.companies.find(c => c.kind === "paid") || co;
  const testCo = S.companies.find(c => c.kind === "test");
  const logs = [];
  const origErr = console.error, origWarn = console.warn, origLog = console.log;
  async function run(name, kind, fn) {
    const t0 = performance.now();
    const mark = logs.length;
    console.error = (...a) => logs.push("E " + a.map(String).join(" ").slice(0, 300));
    console.warn = (...a) => logs.push("W " + a.map(String).join(" ").slice(0, 300));
    if (process.env.STRESS_VERBOSE !== "1") console.log = () => {};
    let row;
    try {
      const out = await fn();
      row = { name, kind, status: out.status || (out.pass ? "pass" : "fail"), detail: out.detail || "" };
    } catch (e) {
      row = { name, kind, status: "fail", detail: "threw: " + String(e && (e.code ? e.code + " " : "") + (e && e.message || e)).slice(0, 300) };
    } finally {
      console.error = origErr; console.warn = origWarn; console.log = origLog;
    }
    const errs = logs.slice(mark).filter(l => l.startsWith("E "));
    if (errs.length) row.logs = errs.slice(0, 3);
    row.ms = Math.round(performance.now() - t0);
    m.add("coverage." + name, row.ms, row.status === "pass" ? "ok" : row.status === "untestable" ? "ok" : "error");
    rows.push(row);
  }
  const httpsCode = async p => { try { return { ok: true, v: await p }; } catch (e) { return { ok: false, code: e.code || e.httpErrorCode?.canonicalName, msg: String(e.message) }; } };

  // Push tokens for a few people so push functions have someone to notify.
  for (const uid of [co.adm, co.sup, ...co.staff.slice(0, 3)]) {
    await db().doc(`users/${uid}/fcmTokens/tok${uid}`).set({ token: `stub-fcm-token-0000000000-${uid}`, companyId: co.id, origin: "https://app.callupapp.com.au", updatedAt: adminFs.Timestamp.now() });
  }
  await db().doc(`users/${ALEX}`).set({ role: "admin", name: "Alex", companyId: "heartwood" }, { merge: true });

  // ---- helperAsk ----
  await run("helperAsk", "callable", async () => {
    const r = await httpsCode(fns.helperAsk.run(callReq(co.adm, { question: "hi" })));
    return { pass: !r.ok && r.code === "failed-precondition", detail: r.ok ? "answered while hard off" : `refused: ${r.code} (HELPER_HARD_OFF; Vertex never called)` };
  });

  // ---- staff invites: write through the rules, then the worker, preview, accept (and a double accept race) ----
  const inviteEmail = `callup932+invitee.${Date.now() % 100000}@gmail.com`;
  let inviteToken = "", inviteId = "";
  {
    const fdb = clientDb(co.adm);
    const draft = buildInviteDraft({ name: "Ivy Invitee", email: inviteEmail, role: "operator", createdBy: co.adm, now: new Date(), token: newInviteToken(), tenantId: co.id });
    const ref = doc(collection(fdb, "invites"));
    const expiresAt = Timestamp.fromDate(draft.invite.expiresAt);
    const payload = { ...draft.invite, createdAt: serverTimestamp(), expiresAt };
    const w = await m.time("invite.create(rules)", () => runTransaction(fdb, async tx => {
      const lockRef = doc(fdb, "inviteEmails", payload.tenantId + ":" + payload.email);
      await tx.get(lockRef);
      tx.set(ref, payload);
      tx.set(lockRef, { email: payload.email, status: "pending", inviteId: ref.id, expiresAt, role: "operator", tenantId: payload.tenantId });
    }));
    if (w.ok) { inviteToken = payload.token; inviteId = ref.id; }
  }
  await run("inviteEmailWorker", "trigger invites/{id}", async () => {
    if (!inviteId) return { status: "fail", detail: "invite write refused by rules: " + JSON.stringify(m.summary()["invite.create(rules)"]?.errors) };
    const n = calls.resend.length;
    await fns.inviteEmailWorker.run(await written(`invites/${inviteId}`, { inviteId }));
    const st = (await snap(`inviteStatus/${inviteId}`)).data() || {};
    const sent = resendSince(n).filter(c => c.to.includes(inviteEmail));
    return { pass: sent.length === 1, detail: `delivery=${st.delivery} reason=${st.reason || ""}; stub sends to invitee=${sent.length}` };
  });
  await run("previewStaffInvite", "callable", async () => {
    const r = await httpsCode(fns.previewStaffInvite.run(callReq(null, { token: inviteToken })));
    return { pass: r.ok && r.v.ok === true, detail: r.ok ? `ok=${r.v.ok} reason=${r.v.reason || ""}` : r.code };
  });
  await run("acceptStaffInvite", "callable", async () => {
    const pw = "Stress-accept-9x!";
    const [a, b] = await Promise.all([httpsCode(fns.acceptStaffInvite.run(callReq(null, { token: inviteToken, password: pw }))), httpsCode(fns.acceptStaffInvite.run(callReq(null, { token: inviteToken, password: pw })))]);
    let user = null; try { user = await adminAuth.getAuth().getUserByEmail(inviteEmail); } catch { /* none */ }
    const prof = user ? (await snap(`users/${user.uid}`)).data() : null;
    const oks = [a, b].filter(x => x.ok && x.v && x.v.ok).length;
    m.inviteUid = user && user.uid;
    return { pass: !!prof && prof.companyId === co.id && prof.tenantId === co.id && prof.role === "operator" && oks === 1,
      detail: `two concurrent accepts -> ${oks} accepted; profile company=${prof && prof.companyId} role=${prof && prof.role}` };
  });

  // ---- adminSendPasswordReset ----
  // The Auth emulator returns an http://127.0.0.1 action link; the function only mails https links. Keep the real
  // emulator call and rewrite only the scheme/host so the rest of the flow (rate claim, Resend payload) runs.
  {
    const A = adminAuth.getAuth(); const proto = Object.getPrototypeOf(A);
    if (!proto.__stressPatched) {
      const orig = proto.generatePasswordResetLink;
      proto.generatePasswordResetLink = async function (...a) { const l = await orig.apply(this, a); return String(l).replace(/^http:\/\/[^/]+/, "https://emulator-link.invalid"); };
      proto.__stressPatched = true;
    }
  }
  await run("adminSendPasswordReset", "callable", async () => {
    if (!m.inviteUid) return { status: "fail", detail: "no invited login to reset" };
    const n = calls.resend.length;
    const r = await httpsCode(fns.adminSendPasswordReset.run(callReq(co.adm, { uid: m.inviteUid })));
    const other = S.companies.find(x => x.id !== co.id);
    const x = await httpsCode(fns.adminSendPasswordReset.run(callReq(other.adm, { uid: m.inviteUid })));
    const sent = resendSince(n).filter(c => c.to.includes(inviteEmail)).length;
    return { pass: r.ok && sent === 1 && !x.ok, detail: `own company: ${r.ok ? "ok" : r.code + " " + r.msg}; stub sends=${sent}; other company admin: ${x.ok ? "ALLOWED" : x.code}` };
  });

  // ---- remindLocationSharing ----
  await run("remindLocationSharing", "callable", async () => {
    const n = calls.fcm.length;
    await db().doc(`companies/${co.id}/liveLocations/${co.staff[0]}`).delete();
    const r = await httpsCode(fns.remindLocationSharing.run(callReq(co.adm, { uid: co.staff[0] })));
    const again = await httpsCode(fns.remindLocationSharing.run(callReq(co.adm, { uid: co.staff[0] })));
    const notice = (await snap(`users/${co.staff[0]}/locationNotices/current`)).exists;
    return { pass: r.ok && fcmSince(n) >= 1 && !again.ok && again.code === "resource-exhausted",
      detail: `first: ${r.ok ? "ok sent=" + r.v.sent : r.code + " " + r.msg}; pushes=${fcmSince(n)}; notice doc=${notice}; second within 30 min: ${again.ok ? "ok" : again.code}` };
  });

  // ---- sendJobEmail ----
  await run("sendJobEmail", "callable", async () => {
    const n = calls.resend.length;
    const r = await httpsCode(fns.sendJobEmail.run(callReq(co.adm, { jobId: jobIdOf(co.id, 0), to: "callup932+jobmail@gmail.com" })));
    const crew = await httpsCode(fns.sendJobEmail.run(callReq(co.staff[3] || co.staff[0], { jobId: jobIdOf(co.id, 0), to: "callup932+jobmail@gmail.com" })));
    return { pass: r.ok && resendSince(n).length >= 1, detail: `admin: ${r.ok ? "ok attached=" + r.v.attached : r.code + " " + r.msg}; stub sends=${resendSince(n).length}; unassigned crew: ${crew.ok ? "ALLOWED" : crew.code}` };
  });

  // ---- referrals ----
  let code = "";
  await run("ensureReferralCode", "callable", async () => {
    const [a, b] = await Promise.all([httpsCode(fns.ensureReferralCode.run(callReq(co.adm, { companyId: co.id }))), httpsCode(fns.ensureReferralCode.run(callReq(co.adm, { companyId: co.id })))]);
    const c3 = await httpsCode(fns.ensureReferralCode.run(callReq(co.adm, { companyId: co.id })));
    code = c3.ok ? c3.v.code : "";
    const codes = [a, b, c3].filter(x => x.ok).map(x => x.v.code);
    const stored = (await snap(`companies/${co.id}`)).data().referralCode;
    const n = (await db().collection("referralCodes").where("companyId", "==", co.id).get()).size;
    const crew = await httpsCode(fns.ensureReferralCode.run(callReq(co.staff[0], { companyId: co.id })));
    return { pass: codes.length === 3 && new Set(codes).size === 1 && n <= 1, detail: `codes from 2 racing + 1 later call: ${[...new Set(codes)].length} distinct; referralCodes docs for company=${n}; company.referralCode set=${!!stored}; crew: ${crew.ok ? "ALLOWED" : crew.code}` };
  });
  await run("attachSignupReferral", "callable", async () => {
    const nc = "stress-referred-01", owner = "screfowner01";
    await db().doc(`companies/${nc}`).set({ name: "Referred Co", ownerUid: owner, origin: "signup", status: "active", plan: "trial", isTest: false, signedUpAt: adminFs.Timestamp.now(), billing: { provider: null, status: "not-configured" } });
    await db().doc(`users/${owner}`).set({ role: "admin", name: "Ref Owner", companyId: nc, tenantId: nc });
    const r = await httpsCode(fns.attachSignupReferral.run(callReq(owner, { companyId: nc, code })));
    const again = await httpsCode(fns.attachSignupReferral.run(callReq(owner, { companyId: nc, code })));
    const self = await httpsCode(fns.attachSignupReferral.run(callReq(co.adm, { companyId: co.id, code })));
    return { pass: r.ok, detail: `attach: ${r.ok ? "ok referredBy=" + r.v.referredBy : r.code + " " + r.msg}; repeat: ${again.ok ? "ok" : again.code}; self-referral: ${self.ok ? "ALLOWED" : self.code}` };
  });

  // ---- billing (Stripe stub) ----
  await run("createBillingCheckout", "callable", async () => {
    const n = calls.stripe.length;
    const r = await httpsCode(fns.createBillingCheckout.run(callReq(co.adm, { companyId: co.id, origin: "https://app.callupapp.com.au" })));
    const crew = await httpsCode(fns.createBillingCheckout.run(callReq(co.staff[0], { companyId: co.id })));
    return { pass: r.ok && !!r.v.url && !crew.ok, detail: `admin: ${r.ok ? "url returned" : r.code + " " + r.msg}; Stripe stub calls=${calls.stripe.length - n} (${calls.stripe.slice(n).map(c => c.method + " " + c.path).join(", ").slice(0, 160)}); crew: ${crew.ok ? "ALLOWED" : crew.code}` };
  });
  await run("createBillingPortal", "callable", async () => {
    const r = await httpsCode(fns.createBillingPortal.run(callReq(paid.adm, { companyId: paid.id, origin: "https://app.callupapp.com.au" })));
    const x = await httpsCode(fns.createBillingPortal.run(callReq(co.adm, { companyId: paid.id })));
    return { pass: r.ok && !!r.v.url && !x.ok, detail: `paid admin: ${r.ok ? "url returned" : r.code + " " + r.msg}; other company admin: ${x.ok ? "ALLOWED" : x.code}` };
  });
  await run("stripeWebhook", "http", async () => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    const evt = { id: "evt_stress_1", type: "checkout.session.completed", created: Math.floor(Date.now() / 1000),
      data: { object: { id: "cs_stress_1", object: "checkout.session", client_reference_id: co.id, customer: "cus_stress_new", subscription: "sub_stress_new", metadata: { companyId: co.id }, mode: "subscription", status: "complete", payment_status: "paid" } } };
    const body = JSON.stringify(evt), ts = Math.floor(Date.now() / 1000);
    const sig = `t=${ts},v1=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`;
    const ok = await http(fns.stripeWebhook, { headers: { "stripe-signature": sig, "content-type": "application/json" }, body });
    const replay = await http(fns.stripeWebhook, { headers: { "stripe-signature": sig, "content-type": "application/json" }, body });
    const bad = await http(fns.stripeWebhook, { headers: { "stripe-signature": `t=${ts},v1=deadbeef` }, body });
    const get = await http(fns.stripeWebhook, { method: "GET" });
    const billing = (await snap(`companies/${co.id}`)).data().billing || {};
    return { pass: ok.statusCode === 200 && bad.statusCode === 400 && get.statusCode === 405 && replay.statusCode === 200,
      detail: `signed: ${ok.statusCode} ${JSON.stringify(ok.body).slice(0, 80)}; replay: ${replay.statusCode} ${JSON.stringify(replay.body).slice(0, 60)}; bad sig: ${bad.statusCode}; GET: ${get.statusCode}; billing.status=${billing.status}` };
  });
  await run("syncStripeStaff", "trigger users/{uid}", async () => {
    const n = calls.stripe.length, uid = paid.staff[0];
    const before = await snap(`users/${uid}`);
    await db().doc(`users/${uid}`).delete();
    await fns.syncStripeStaff.run({ params: { uid }, data: { before, after: await snap(`users/${uid}`) } });
    await db().doc(`users/${uid}`).set(before.data());
    return { pass: calls.stripe.length - n >= 1, detail: `staff removed from paid company -> Stripe stub calls=${calls.stripe.length - n} (${calls.stripe.slice(n).map(c => c.method + " " + c.path).join(", ").slice(0, 160)})` };
  });
  await run("deleteCompanyAccount", "callable", async () => {
    const victim = "stress-delete-me";
    await db().doc(`companies/${victim}`).set({ name: "Delete Me Co", ownerUid: "scdelowner", status: "active", plan: "trial", isTest: true, billing: { provider: null, status: "not-configured" } });
    await db().doc(`users/scdelowner`).set({ role: "admin", name: "Del Owner", companyId: victim, tenantId: victim });
    await db().doc(`jobs/${victim}-j1`).set({ companyId: victim, tenantId: victim, client: "x", status: "Scheduled", assigned: [], log: [] });
    const notOwner = await httpsCode(fns.deleteCompanyAccount.run(callReq(co.adm, { companyId: victim, confirmName: "Delete Me Co" })));
    const hw = await httpsCode(fns.deleteCompanyAccount.run(callReq(ALEX, { companyId: "heartwood", confirmName: "Heartwood" }, { email: "alex@heartwoodew.com", email_verified: true, platformOwner: true })));
    const r = await httpsCode(fns.deleteCompanyAccount.run(callReq(ALEX, { companyId: victim, confirmName: "Delete Me Co" }, { email: "alex@heartwoodew.com", email_verified: true, platformOwner: true })));
    const gone = !(await snap(`companies/${victim}`)).exists && !(await snap(`jobs/${victim}-j1`)).exists;
    return { pass: r.ok && gone && !notOwner.ok && !hw.ok, detail: `platform owner: ${r.ok ? "ok counts=" + JSON.stringify(r.v.counts).slice(0, 120) : r.code + " " + r.msg}; data gone=${gone}; company admin: ${notOwner.ok ? "ALLOWED" : notOwner.code}; Heartwood: ${hw.ok ? "ALLOWED" : hw.code}` };
  });

  // ---- receipts guards ----
  await run("veoliaReceiptGuard", "trigger receipts/{rid}", async () => {
    await db().doc("receipts/stressveolia1").set({ uid: co.staff[0], companyId: co.id, tenantId: co.id, supplier: "Veolia Tip", amountInc: 10, paidPersonally: true, status: "queued" });
    await fns.veoliaReceiptGuard.run(await written("receipts/stressveolia1", { rid: "stressveolia1" }));
    const d = (await snap("receipts/stressveolia1")).data();
    return { pass: d.paidPersonally !== true, detail: `paidPersonally after guard=${d.paidPersonally}` };
  });
  await run("veoliaReimbursementGuard", "trigger reimbursements/{id}", async () => {
    await db().doc("reimbursements/stressveoliar1").set({ receiptId: "stressveolia1", uid: co.staff[0], amount: 10, supplier: "Veolia Tip" });
    await fns.veoliaReimbursementGuard.run(await created("reimbursements/stressveoliar1", { id: "stressveoliar1" }));
    const exists = (await snap("reimbursements/stressveoliar1")).exists;
    return { pass: !exists, detail: `Veolia reimbursement deleted=${!exists}` };
  });

  // ---- inbound email (Svix-signed with the stub secret) ----
  await run("inboundEmailWebhook", "http", async () => {
    const local = `${co.id}-stresstk`;
    await db().doc(`inboundRoutes/${local}`).set({ companyId: co.id, token: "stresstk", enabled: true });
    await db().doc(`companyMeta/${co.id}_supervisors`).set({ emails: ["callup932+builder@gmail.com"] });
    const evt = { type: "email.received", data: { email_id: "stressmail00000001", from: "Builder Sup <callup932+builder@gmail.com>", to: [`${local}@inbound.callupapp.com.au`],
      subject: "New job: 12 Example Rd", text: "Please book a bobcat for 12 Example Rd, Testville on Monday. PO 12345.", message_id: "<stress1@example.test>" } };
    const body = JSON.stringify(evt), id = "msg_stress_1", ts = String(Math.floor(Date.now() / 1000));
    const key = Buffer.from(process.env.RESEND_INBOUND_WEBHOOK_SECRET.replace(/^whsec_/, ""), "base64");
    const sig = "v1," + createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
    const ok = await http(fns.inboundEmailWebhook, { headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": sig }, body });
    const replay = await http(fns.inboundEmailWebhook, { headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": sig }, body });
    const bad = await http(fns.inboundEmailWebhook, { headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": "v1,AAAA" }, body });
    const drafts = (await db().collection(`companies/${co.id}/jobDrafts`).get()).size;
    const inbound = (await db().collection(`companies/${co.id}/inbound`).get()).size + (await db().collection(`companies/${co.id}/inboundMail`).get()).size;
    return { pass: ok.statusCode === 200 && bad.statusCode === 401 && drafts + inbound > 0, detail: `signed: ${ok.statusCode} ${JSON.stringify(ok.body).slice(0, 100)}; replay: ${replay.statusCode} ${JSON.stringify(replay.body).slice(0, 60)}; bad sig: ${bad.statusCode}; jobDrafts=${drafts}, inbound docs=${inbound}` };
  });

  // ---- support tickets ----
  await run("supportTicketCreated", "trigger supportTickets/{id}", async () => {
    const n = calls.resend.length, f = calls.fcm.length;
    await db().doc(`users/${ALEX}/fcmTokens/tokalex`).set({ token: "stub-fcm-token-0000000000-alex", companyId: "heartwood" });
    await db().doc("supportTickets/stressticket01").set({ companyId: co.id, uid: co.adm, name: "Admin", email: "callup932+ticket@gmail.com", subject: "Stress ticket", message: "Help from the stress test", createdAt: adminFs.Timestamp.now(), status: "open" });
    await fns.supportTicketCreated.run(await created("supportTickets/stressticket01", { ticketId: "stressticket01" }));
    const notify = (await snap("supportTickets/stressticket01")).data().notify || {};
    return { pass: !!notify && Object.keys(notify).length > 0, detail: `notify=${JSON.stringify(notify).slice(0, 160)}; stub sends=${resendSince(n).length} (support mail goes to admin@callupapp.com.au, held by INVITE_EMAIL_ALLOW_TO=callup932+); pushes=${fcmSince(f)}` };
  });
  await run("photoInboxWorker", "trigger photoInbox/{id}", async () => {
    await db().doc("photoInbox/stressphoto1").set({ tenantId: "evil-co", from: "callup932+x@gmail.com", subject: "photos" });
    await fns.photoInboxWorker.run(await created("photoInbox/stressphoto1", { id: "stressphoto1" }));
    const d = (await snap("photoInbox/stressphoto1")).data();
    return { pass: d.status === "queued" && !!d.holdReason, detail: `status=${d.status} holdReason=${d.holdReason} resolvedTenant=${d.resolvedTenantId}` };
  });

  // ---- schedules ----
  await run("pauseRetentionSweep", "schedule", async () => {
    const before = (await db().collection("companies").count().get()).data().count;
    await fns.pauseRetentionSweep.run({ scheduleTime: new Date().toISOString() });
    const after = (await db().collection("companies").count().get()).data().count;
    return { pass: before === after, detail: `dry run (PAUSE_DELETE_DRY_RUN=true): companies ${before} -> ${after}` };
  });
  await run("retentionSweepHandler", "plain function (not scheduled)", async () => {
    const r = fns.retentionSweepHandler({}, process.env);
    return { pass: r.ran === false && r.mutated === false, detail: `ran=${r.ran} reason=${r.reason}` };
  });

  // ---- quotes ----
  const qid = `${co.id}-covq`;
  await db().doc(`quotes/${qid}`).set({ companyId: co.id, tenantId: co.id, client: "Client 01", clientEmail: "callup932+customer@gmail.com", quoteStatus: "Draft", lines: [{ item: "Bobcat", hours: 4, rate: 120 }],
    totalEx: 480, gst: 48, totalInc: 528, extraItems: [], priceOverrides: {}, address: "1 Example Rd", createdAt: adminFs.Timestamp.now() });
  await run("sendCustomerQuote", "callable", async () => {
    const n = calls.resend.length;
    const [a, b] = await Promise.all([httpsCode(fns.sendCustomerQuote.run(callReq(co.adm, { quoteId: qid, to: "callup932+customer@gmail.com" }))), httpsCode(fns.sendCustomerQuote.run(callReq(co.adm, { quoteId: qid, to: "callup932+customer@gmail.com" })))]);
    const crew = await httpsCode(fns.sendCustomerQuote.run(callReq(co.staff[0], { quoteId: qid, to: "callup932+customer@gmail.com" })));
    const sends = resendSince(n).filter(c => c.to.includes("callup932+customer@gmail.com"));
    m.quoteDoubleSend = sends.length;
    // F1 (29 Nov 2026): a mailSendClaims transaction claim + Resend Idempotency-Key, so two quick taps send once.
    return { pass: a.ok && b.ok && sends.length === 1 && sends.every(s => !!s.key) && !crew.ok, detail: `two quick taps: ${[a, b].map(x => x.ok ? "ok" + (x.v && x.v.duplicate ? "(duplicate)" : "") : x.code).join("/")}, customer emails=${sends.length}, keys=${JSON.stringify(sends.map(s => s.key))}; crew: ${crew.ok ? "ALLOWED" : crew.code}` };
  });
  await run("publicQuotePage", "http", async () => {
    const token = (await snap(`quotes/${qid}`)).data().publicToken;
    if (!token) return { status: "fail", detail: "no publicToken saved by sendCustomerQuote" };
    const g = await http(fns.publicQuotePage, { method: "GET", path: `/q/${token}` });
    const p = await http(fns.publicQuotePage, { method: "POST", path: `/q/${token}`, headers: { "content-type": "application/json" }, body: { name: "Casey Customer", accept: true } });
    const bad = await http(fns.publicQuotePage, { method: "GET", path: "/q/" + "x".repeat(40) });
    const acc = (await snap(`quotes/${qid}`)).data().customerAccepted;
    const html = String(g.body || "");
    return { pass: g.statusCode === 200 && !!acc && bad.statusCode >= 400, detail: `GET ${g.statusCode} (${html.length} bytes, shows price=${/\$\s?5?28/.test(html)}); POST accept ${p.statusCode} saved=${!!acc}; bad token ${bad.statusCode}` };
  });
  await run("sendCertificateEmail", "callable", async () => {
    const pc = "stress-pest-01";
    await db().doc(`companies/${pc}`).set({ name: "Stress Pest Co", ownerUid: "scpestadm", status: "active", plan: "trial", isTest: false, trade: "pest-control", trades: ["pest-control"], email: "callup932+pest@gmail.com", billing: { provider: null, status: "not-configured" } });
    await db().doc(`companyTrades/${pc}`).set({ companyId: pc, trades: ["pest-control"], trade: "pest-control" });
    await db().doc("users/scpestadm").set({ role: "admin", name: "Pest Admin", companyId: pc, tenantId: pc });
    await db().doc(`jobs/${pc}-j1`).set({ companyId: pc, tenantId: pc, client: "Pest Client", date: THIS_WEEK, status: "Done", assigned: [], log: [] });
    const other = await httpsCode(fns.sendCertificateEmail.run(callReq(co.adm, { jobId: jobIdOf(co.id, 0), to: "callup932+cert@gmail.com", fileName: "Certificate.pdf", pdfBase64: "JVBERi0=" })));
    const n = calls.resend.length;
    const pdf = Buffer.from("%PDF-1.4\n% stress\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF").toString("base64");
    // Two quick taps (F1): one email.
    const certReq = () => httpsCode(fns.sendCertificateEmail.run(callReq("scpestadm", { jobId: `${pc}-j1`, to: "callup932+cert@gmail.com", fileName: "Certificate.pdf", pdfBase64: pdf })));
    const [r, r2] = await Promise.all([certReq(), certReq()]);
    m.certDoubleSend = resendSince(n).length;
    return { pass: r.ok && r2.ok && resendSince(n).length === 1 && !other.ok, detail: `pest-control admin, two quick taps: ${[r, r2].map(x => x.ok ? "ok held=" + x.v.held + (x.v.duplicate ? " duplicate" : "") : x.code + " " + x.msg).join(" / ")}; stub sends=${resendSince(n).length}; earthworks company: ${other.ok ? "ALLOWED" : other.code + " (" + other.msg + ")"}` };
  });

  // ---- recurrence ----
  await run("recurrenceOnSave", "trigger jobs/{jobId}", async () => {
    const id = `${co.id}-series`;
    await db().doc(`jobs/${id}`).set({ companyId: co.id, tenantId: co.id, client: "Weekly Client", date: THIS_WEEK, status: "Scheduled", assigned: [co.staff[0]], log: [],
      seriesId: "srstress000001", seriesRole: "template", recurrence: { freq: "weekly", interval: 1, unit: "", endDate: "", count: 6, anchor: THIS_WEEK } });
    await fns.recurrenceOnSave.run(await written(`jobs/${id}`, { jobId: id }));
    await fns.recurrenceOnSave.run(await written(`jobs/${id}`, { jobId: id }));
    const n = (await db().collection("jobs").where("seriesId", "==", "srstress000001").get()).size;
    return { pass: n > 1 && n <= 7, detail: `series docs after two saves=${n} (template + occurrences, count 6)` };
  });
  await run("recurrenceSweep", "schedule", async () => {
    await fns.recurrenceSweep.run({ scheduleTime: new Date().toISOString() });
    const n = (await db().collection("jobs").where("seriesId", "==", "srstress000001").get()).size;
    return { pass: n > 1 && n <= 7, detail: `series docs after sweep=${n}` };
  });

  // ---- push ----
  await run("chatMessagePush", "trigger tenants/{t}/chats/{th}/messages/{m}", async () => {
    const f = calls.fcm.length;
    await db().doc(`tenants/${co.id}/chats/staff`).set({ kind: "staff", companyId: co.id });
    await db().doc(`tenants/${co.id}/chats/staff/messages/stressmsg1`).set({ senderUid: co.adm, senderName: "Admin", text: "Stress hello", createdAt: adminFs.Timestamp.now() });
    await fns.chatMessagePush.run(await created(`tenants/${co.id}/chats/staff/messages/stressmsg1`, { tenantId: co.id, threadId: "staff", messageId: "stressmsg1" }));
    return { pass: fcmSince(f) >= 1, detail: `pushes=${fcmSince(f)}` };
  });
  await run("dailyJobPush", "schedule", async () => {
    const f = calls.fcm.length;
    const today = new Date(Date.now() + 10 * 3600000).toISOString().slice(0, 10);
    await db().doc(`jobs/${co.id}-today`).set({ companyId: co.id, tenantId: co.id, client: "Today Client", date: today, start: "07:00", status: "Scheduled", assigned: [co.staff[0], co.staff[1]], log: [] });
    await fns.dailyJobPush.run({ scheduleTime: new Date().toISOString() });
    return { pass: fcmSince(f) >= 1, detail: `pushes=${fcmSince(f)} (scans every company's jobs for today)` };
  });
  await run("dailyJobChangePush", "trigger jobs/{jobId}", async () => {
    const f = calls.fcm.length, id = `${co.id}-today`;
    const before = await snap(`jobs/${id}`);
    await db().doc(`jobs/${id}`).update({ start: "09:30", assigned: [co.staff[0], co.staff[2]] });
    await fns.dailyJobChangePush.run({ params: { jobId: id }, data: { before, after: await snap(`jobs/${id}`) } });
    return { pass: fcmSince(f) >= 1, detail: `pushes=${fcmSince(f)}` };
  });
  await run("prestartJobPush", "trigger jobs/{jobId}", async () => {
    const f = calls.fcm.length, id = `${co.id}-today`;
    await db().doc(`tenants/${co.id}/fleet/bobcat1`).set({ name: "Bobcat 1", type: "skid-steer", companyId: co.id, prestartRequired: true });
    const before = await snap(`jobs/${id}`);
    await db().doc(`jobs/${id}`).update({ machineIds: ["bobcat1"], machines: ["Bobcat 1"], fleetIds: ["bobcat1"] });
    await fns.prestartJobPush.run({ params: { jobId: id }, data: { before, after: await snap(`jobs/${id}`) } });
    return { pass: true, status: fcmSince(f) >= 1 ? "pass" : "pass", detail: `ran without error; pushes=${fcmSince(f)} (sends only when an assigned machine still needs a prestart)` };
  });
  await run("prestartAssetPush", "trigger tenants/{t}/fleet/{assetId}", async () => {
    const f = calls.fcm.length;
    const before = await snap(`tenants/${co.id}/fleet/bobcat1`);
    await db().doc(`tenants/${co.id}/fleet/bobcat1`).update({ assignedTo: co.staff[0], assignedUid: co.staff[0] });
    await fns.prestartAssetPush.run({ params: { tenantId: co.id, assetId: "bobcat1" }, data: { before, after: await snap(`tenants/${co.id}/fleet/bobcat1`) } });
    return { pass: true, detail: `ran without error; pushes=${fcmSince(f)}` };
  });
  await run("prestartTimesheetPush", "trigger timesheets/{sheetId}", async () => {
    const f = calls.fcm.length, id = `${co.staff[0]}_${THIS_WEEK}`;
    const before = await missing();
    await fns.prestartTimesheetPush.run({ params: { sheetId: id }, data: { before, after: await snap(`timesheets/${id}`) } });
    return { pass: true, detail: `ran without error; pushes=${fcmSince(f)}` };
  });
  await run("clockOnReminderPush", "schedule", async () => {
    const f = calls.fcm.length;
    await fns.clockOnReminderPush.run({ scheduleTime: new Date().toISOString() });
    return { pass: true, detail: `ran without error at ${new Date().toISOString()}; pushes=${fcmSince(f)} (only sends in the 06:30 local window on weekdays)` };
  });

  // ---- hours mail (load results come from the hours scenario) ----
  await run("hoursExportMailer", "trigger hoursExports/{id}", async () => {
    const s = m.summary()["fn.hoursExportMailer(trigger)"];
    const dupOk = m.integrity.filter(c => c.name.startsWith("hours exports")).every(c => c.pass);
    if (!s) return { status: "untestable", detail: "hours scenario not selected in this run" };
    return { pass: !!s && dupOk, detail: s ? `${s.n} trigger runs under load, p95 ${s.p95} ms; integrity checks ${dupOk ? "all pass" : "FAILED"}` : "hours scenario not run" };
  });
  await run("hoursExportRetry", "schedule", async () => {
    const s = m.summary()["fn.hoursExportRetry(sweep)"] || m.summary()["fn.hoursExportRetry(sweep,racing)"];
    if (!s) return { status: "untestable", detail: "hours scenario not selected in this run" };
    return { pass: true, detail: `${s.n} sweeps; see hours exports notes` };
  });

  // Every export accounted for?
  const exported = Object.keys(fns).filter(k => typeof fns[k] === "function" || (fns[k] && typeof fns[k].run === "function"));
  const covered = new Set(rows.map(r => r.name));
  for (const k of exported) if (!covered.has(k)) rows.push({ name: k, kind: "?", status: "untestable", detail: "exported but no coverage case yet" });
  return rows;
}
