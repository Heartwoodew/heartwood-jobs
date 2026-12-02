// sendJobEmail: permissions, dump-receipt filtering, crew prices, recipients, rate limit.
// Mail is a fake Resend call. Nothing leaves the test.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALEX_UID } from "../../app/features/cloud-storage.js";
import {
  DEFAULT_JOB_EMAIL_VERIFIED_DOMAINS,
  JOB_EMAIL_HOURLY_LIMIT,
  jobEmailAppUrl,
  jobEmailFailureText,
  jobEmailFrom,
  jobEmailRateDecision,
  jobEmailReplyTo,
  jobEmailVerifiedDomains,
  parseJobEmailFromOverrides,
  queueJobEmail,
  resolveJobEmailSender,
  sendJobEmail,
} from "../functions/job-email.js";
import { buildPasswordResetEmail } from "../functions/password-reset.js";
import {
  CALLUP_INVITE_FROM,
  HEARTWOOD_RESEND_FROM,
  HEARTWOOD_TENANT,
  buildInviteDraft,
  buildInviteEmail,
  inviteEmailConfig,
  planInviteDelivery,
} from "../functions/shared/staff-invites.js";

const NOW = new Date("2026-11-16T01:00:00.000Z");
const PHOTO = Uint8Array.from([1, 2, 3]);
const DOCKET = Uint8Array.from([9, 9, 9]);

function job(extra = {}) {
  return {
    id: "job1",
    companyId: "heartwood",
    tenantId: "heartwood",
    client: "Orbit Homes",
    address: "14 Brightvale Street",
    type: "spoil",
    title: "Spoil removal",
    date: "2026-11-16",
    time: "07:00",
    assigned: ["crew1"],
    assignedNames: ["Sam"],
    po: "HW-44921",
    description: "Remove spoil $1,840.50 ex GST",
    notes: "Customer offered $40 cash",
    status: "Scheduled",
    poAmount: 1790,
    quoteAmount: 1840.5,
    quoteId: "q1",
    workAmounts: ["Cash job $40"],
    ...extra,
  };
}

const dump = {
  id: "dump1", uid: "crew1", jobId: "job1", tenantId: "heartwood", companyId: "heartwood",
  paidPersonally: false, supplier: "Remondis", tonnes: 8.2, amountInc: 88.4,
  path: "tenants/heartwood/jobs/job1/photos/not-a-receipt",
};
const personal = {
  id: "re1", uid: "crew1", jobId: "job1", tenantId: "heartwood", companyId: "heartwood",
  paidPersonally: true, supplier: "Caltex", amountInc: 62.5,
};
const claim = {
  id: "rcabc", uid: "crew1", jobId: "job1", tenantId: "heartwood", companyId: "heartwood",
  category: "tip-fees", paidWith: "personal-card", supplier: "Tip claim shop", amountCents: 5000,
  receiptPath: "reimbursements/crew1/rcabc/receipt.jpg",
};
const ambiguous = {
  id: "amb1", uid: "crew1", jobId: "job1", tenantId: "heartwood", companyId: "heartwood",
  supplier: "Mystery Dump", tonnes: 2, amountInc: 15,
};
const quote = {
  companyId: "heartwood", tenantId: "heartwood", totalEx: 1840.5,
  lines: [{ label: "Excavator", qty: 4, unit: "hour", rate: 186.25, amount: 745 }],
};

function world(extra = {}) {
  const calls = { jobs: [], photos: [], receipts: [], reads: [], stats: [], send: [], mail: [], rate: [] };
  const stamps = new Map();
  const users = {
    [ALEX_UID]: { profile: null, heartwoodGrant: false, email: "alex@heartwoodew.com", name: "Alex" },
    crew1: { profile: { role: "operator", companyId: "heartwood", tenantId: "heartwood", name: "Sam" }, email: "sam@heartwoodew.com" },
    lab1: { profile: { role: "labourer", companyId: "heartwood", tenantId: "heartwood", name: "Lee" }, email: "lee@heartwoodew.com" },
    sup1: { profile: { role: "supervisor", companyId: "heartwood", tenantId: "heartwood", name: "Sue" }, email: "sue@heartwoodew.com" },
    bare: { profile: { role: "admin", companyId: "heartwood", tenantId: "heartwood", name: "Nora" }, heartwoodGrant: false, email: "nora@heartwoodew.com" },
    bravoAdmin: { profile: { role: "admin", companyId: "bravo", tenantId: "bravo", name: "Bea" }, email: "bea@bravo.test" },
    bravoOp: { profile: { role: "operator", companyId: "bravo", tenantId: "bravo", name: "Riley" }, email: "riley@bravo.test" },
  };
  const jobs = { job1: job(), ...(extra.jobs || {}) };
  const photos = extra.photos || [{
    path: "tenants/heartwood/jobs/job1/photos/pSite01",
    contentType: "image/jpeg",
    size: 80,
    customMetadata: { purpose: "job-photo" },
  }, {
    path: "tenants/heartwood/jobs/job1/photos/pReceipt",
    contentType: "image/jpeg",
    size: 4,
    customMetadata: { purpose: "receipt", receiptId: "hid" },
  }];
  const receipts = extra.receipts || [dump, personal, claim, ambiguous, { ...dump, id: "other", jobId: "job9", supplier: "Other tip" }];
  const deps = {
    now: () => NOW,
    env: { INVITE_EMAIL_ENABLED: "true" },
    allowLiveMail: true,
    attachmentBudget: extra.budget,
    async getCaller(uid) { return users[uid] || { profile: null, heartwoodGrant: false, email: "" }; },
    async getJob(id) { calls.jobs.push(id); return jobs[id] ? { ...jobs[id] } : null; },
    async getCompany(id) {
      if (id === "bravo") return { name: "Bravo Civil", email: extra.companyEmail === undefined ? "office@bravo.test" : extra.companyEmail };
      return { name: "Heartwood Earthworx", email: "alex@heartwoodew.com" };
    },
    async listPhotos(row) { calls.photos.push(row.id); return photos.filter(item => item.path.includes(`/jobs/${row.id}/`)); },
    async listReceipts() { calls.receipts.push(true); return receipts; },
    async listDocuments() { return [{ id: "plan", name: "Site plan", visibility: "crew", companyId: "heartwood" }, { id: "inv", name: "Invoice $1840.pdf", visibility: "office", companyId: "heartwood" }]; },
    async getQuote() { return quote; },
    async statObject(path) {
      calls.stats.push(path);
      if (path.endsWith("/original")) return { size: extra.receiptSize || 3, contentType: "image/jpeg" };
      const row = photos.find(item => item.path === path);
      return { size: row ? row.size : 0, contentType: "image/jpeg" };
    },
    async readObject(path) {
      calls.reads.push(path);
      const bytes = path.endsWith("/original") ? DOCKET : PHOTO;
      return { bytes, contentType: "image/jpeg", size: bytes.length };
    },
    async claimRate({ uid, now }) {
      calls.rate.push(uid);
      const decision = jobEmailRateDecision(stamps.get(uid) || [], now);
      if (!decision.ok) return { ok: false };
      stamps.set(uid, decision.stamps);
      return { ok: true };
    },
    async sendResend(payload, key) {
      calls.send.push({ payload, key });
      return { ok: true, id: "em_job" };
    },
    async writeMail(col, doc) { calls.mail.push({ col, doc }); },
  };
  return { deps, calls, users, jobs };
}

function payloadOf(calls) {
  assert.equal(calls.send.length, 1);
  return calls.send[0].payload;
}

// Heartwood's company id is "heartwood" (HEARTWOOD_TENANT). Same id on companies/heartwood.
const HEARTWOOD_FROM = { from: "alex@heartwoodew.com", name: "Alex Daly - Heartwood Earthworx" };

function overrideEnv(extra = {}, domains = "callupapp.com.au,heartwoodew.com") {
  return {
    INVITE_EMAIL_ENABLED: "true",
    JOB_EMAIL_FROM_OVERRIDES: JSON.stringify({ [HEARTWOOD_TENANT]: HEARTWOOD_FROM, ...extra }),
    JOB_EMAIL_VERIFIED_DOMAINS: domains,
  };
}

test("from name is the company via CallUp, and reply-to is the company then the sender", () => {
  assert.equal(jobEmailFrom("Bravo Civil"), "Bravo Civil via CallUp <noreply@callupapp.com.au>");
  assert.equal(jobEmailFrom("Heartwood Earthworx"), "Heartwood Earthworx via CallUp <noreply@callupapp.com.au>");
  assert.equal(jobEmailFrom("Bad\r\nBcc: x <y>"), "Bad Bcc: x y via CallUp <noreply@callupapp.com.au>");
  assert.equal(jobEmailReplyTo({ companyEmail: "Office@Bravo.test", senderEmail: "bea@bravo.test" }), "office@bravo.test");
  assert.equal(jobEmailReplyTo({ companyEmail: "", senderEmail: "Bea@Bravo.test" }), "bea@bravo.test");
  assert.equal(jobEmailReplyTo({ companyEmail: "not-an-email", senderEmail: "bea@bravo.test" }), "bea@bravo.test");
  assert.equal(jobEmailAppUrl("heartwood"), "https://jobs.heartwoodew.com/app/");
  assert.equal(jobEmailAppUrl("bravo"), "https://app.callupapp.com.au/app/");
  assert.match(jobEmailFailureText("rate-limited"), /Wait an hour/);
  assert.equal(JOB_EMAIL_HOURLY_LIMIT, 20);
  assert.equal(HEARTWOOD_TENANT, "heartwood");
  assert.equal(DEFAULT_JOB_EMAIL_VERIFIED_DOMAINS, "callupapp.com.au");
  assert.deepEqual(jobEmailVerifiedDomains({}), ["callupapp.com.au"]);
  assert.deepEqual(jobEmailVerifiedDomains({ JOB_EMAIL_VERIFIED_DOMAINS: " callupapp.com.au, HeartwoodEW.com " }), ["callupapp.com.au", "heartwoodew.com"]);
});

test("a verified job-email override uses that from address, and reply-to unless one is set", async () => {
  const applied = world();
  applied.deps.env = overrideEnv();
  const sent = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, applied.deps);
  assert.equal(sent.ok, true);
  const payload = payloadOf(applied.calls);
  assert.equal(payload.from, "Alex Daly - Heartwood Earthworx <alex@heartwoodew.com>");
  assert.equal(payload.reply_to, "alex@heartwoodew.com");

  const named = resolveJobEmailSender({
    companyId: "heartwood",
    companyName: "Heartwood Earthworx",
    companyEmail: "accounts@heartwoodew.com",
    senderEmail: "sam@heartwoodew.com",
    env: overrideEnv({
      heartwood: {
        from: "Alex@HeartwoodEW.com",
        name: "Alex\r\nBcc: <evil@x.com>",
        replyTo: "Office@HeartwoodEW.com",
      },
    }),
  });
  assert.equal(named.from, "Alex Bcc: evil@x.com <alex@heartwoodew.com>");
  assert.equal(named.replyTo, "office@heartwoodew.com");
  const display = named.from.slice(0, named.from.lastIndexOf("<")).trim();
  assert.equal(display, "Alex Bcc: evil@x.com");
  assert.doesNotMatch(display, /[\r\n<>"]/);
});

test("an override whose domain is not verified falls back to the CallUp sender", async () => {
  const held = world();
  held.deps.env = {
    INVITE_EMAIL_ENABLED: "true",
    JOB_EMAIL_FROM_OVERRIDES: JSON.stringify({
      heartwood: { ...HEARTWOOD_FROM, replyTo: "office@heartwoodew.com" },
    }),
  };
  const sent = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, held.deps);
  assert.equal(sent.ok, true);
  const payload = payloadOf(held.calls);
  assert.equal(payload.from, "Heartwood Earthworx via CallUp <noreply@callupapp.com.au>");
  assert.equal(payload.reply_to, "alex@heartwoodew.com");
  assert.notEqual(payload.reply_to, "office@heartwoodew.com");

  const garbage = resolveJobEmailSender({
    companyId: "heartwood",
    companyName: "Heartwood Earthworx",
    companyEmail: "alex@heartwoodew.com",
    env: { JOB_EMAIL_FROM_OVERRIDES: "{not json", JOB_EMAIL_VERIFIED_DOMAINS: "heartwoodew.com" },
  });
  assert.equal(garbage.from, jobEmailFrom("Heartwood Earthworx"));
  assert.equal(parseJobEmailFromOverrides({ JOB_EMAIL_FROM_OVERRIDES: JSON.stringify({
    heartwood: { from: "not-an-email", name: "Alex Daly - Heartwood Earthworx" },
    bravo: { from: "boss@bravo.test", name: "" },
  }) }).heartwood, undefined);

  const subdomain = resolveJobEmailSender({
    companyId: "heartwood",
    companyName: "Heartwood Earthworx",
    env: overrideEnv({
      heartwood: { from: "alex@mail.heartwoodew.com", name: "Alex Daly - Heartwood Earthworx" },
    }),
  });
  assert.equal(subdomain.from, jobEmailFrom("Heartwood Earthworx"));
});

test("other companies stay on the CallUp sender when only Heartwood is overridden", async () => {
  const bravo = world({ photos: [], receipts: [] });
  bravo.jobs.job1 = job({ companyId: "bravo", tenantId: "bravo", quoteId: "" });
  bravo.deps.env = overrideEnv();
  const sent = await sendJobEmail({ callerUid: "bravoAdmin", jobId: "job1", to: "jo@orbit.example" }, bravo.deps);
  assert.equal(sent.ok, true);
  const payload = payloadOf(bravo.calls);
  assert.equal(payload.from, "Bravo Civil via CallUp <noreply@callupapp.com.au>");
  assert.equal(payload.reply_to, "office@bravo.test");

  const unverifiedBravo = resolveJobEmailSender({
    companyId: "bravo",
    companyName: "Bravo Civil",
    companyEmail: "office@bravo.test",
    env: overrideEnv({ bravo: { from: "boss@bravo.test", name: "Bravo Desk" } }),
  });
  assert.equal(unverifiedBravo.from, "Bravo Civil via CallUp <noreply@callupapp.com.au>");
  assert.equal(unverifiedBravo.replyTo, "office@bravo.test");
});

test("invites and password resets ignore the job email sender override", () => {
  const env = overrideEnv();
  const config = inviteEmailConfig({ ...env, INVITE_EMAIL_HEARTWOOD: "true" });
  const invite = buildInviteDraft({
    name: "Casey Nguyen",
    email: "casey.nguyen@example.com",
    role: "operator",
    createdBy: "admin-1",
    now: NOW,
    token: "a".repeat(43),
    tenantId: "heartwood",
  }).invite;
  const heartwoodInvite = buildInviteEmail(invite, config);
  assert.equal(heartwoodInvite.from, HEARTWOOD_RESEND_FROM);
  assert.equal(heartwoodInvite.from, "Heartwood Jobs <noreply@callupapp.com.au>");
  assert.equal(planInviteDelivery(invite, config).resend.from, HEARTWOOD_RESEND_FROM);

  const other = buildInviteEmail(
    buildInviteDraft({
      name: "Casey Nguyen",
      email: "casey.nguyen@example.com",
      role: "operator",
      createdBy: "admin-1",
      now: NOW,
      token: "b".repeat(43),
      tenantId: "bravo",
    }).invite,
    { ...config, companyName: "Bravo Civil", companyEmail: "office@bravo.test" },
  );
  assert.equal(other.from, CALLUP_INVITE_FROM);

  const reset = buildPasswordResetEmail({
    name: "Sam",
    email: "sam@heartwoodew.com",
    link: "https://jobs.heartwoodew.com/app/?oobCode=reset",
    companyId: "heartwood",
    companyName: "Heartwood Earthworx",
    config,
  });
  assert.equal(reset.from, "Heartwood Jobs <noreply@callupapp.com.au>");
  assert.doesNotMatch(reset.from, /alex@heartwoodew\.com/);

  const invites = readFileSync(new URL("../functions/shared/staff-invites.js", import.meta.url), "utf8");
  const resets = readFileSync(new URL("../functions/password-reset.js", import.meta.url), "utf8");
  assert.doesNotMatch(invites, /JOB_EMAIL_FROM_OVERRIDES|JOB_EMAIL_VERIFIED_DOMAINS/);
  assert.doesNotMatch(resets, /JOB_EMAIL_FROM_OVERRIDES|JOB_EMAIL_VERIFIED_DOMAINS/);
});

test("an admin sends photos and the dump receipt, never a reimbursement or an unclear docket", async () => {
  const { deps, calls } = world();
  const result = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "Jo@Orbit.example", cc: "accounts@orbit.example" }, deps);
  assert.equal(result.ok, true);
  assert.equal(result.attached, 2);
  const payload = payloadOf(calls);
  assert.equal(payload.from, "Heartwood Earthworx via CallUp <noreply@callupapp.com.au>");
  assert.equal(payload.reply_to, "alex@heartwoodew.com");
  assert.deepEqual(payload.to, ["jo@orbit.example"]);
  assert.deepEqual(payload.cc, ["accounts@orbit.example"]);
  assert.match(payload.subject, /^Job: Spoil removal/);
  assert.match(payload.text, /\$1,840\.50/);
  assert.match(payload.text, /\$88\.40 inc GST/);
  assert.match(payload.text, /Site plan/);
  assert.doesNotMatch(payload.text, /Caltex|Tip claim shop|Mystery Dump/);
  assert.doesNotMatch(payload.text, /tenants\/|firebasestorage|X-Goog-|token=/);
  const names = payload.attachments.map(file => file.filename);
  assert.equal(names.some(name => /Remondis/.test(name)), true);
  assert.equal(names.some(name => /Caltex|Mystery|claim/.test(name)), false);
  assert.deepEqual(calls.reads, [
    "tenants/heartwood/receipts/dump1/original",
    "tenants/heartwood/jobs/job1/photos/pSite01",
  ]);
  assert.equal(calls.reads.includes(dump.path), false);
  const docket = payload.attachments.find(file => /Remondis/.test(file.filename));
  const photo = payload.attachments.find(file => !/Remondis/.test(file.filename));
  assert.equal(docket.content, Buffer.from(DOCKET).toString("base64"));
  assert.equal(photo.content, Buffer.from(PHOTO).toString("base64"));
  assert.equal(JSON.stringify(calls.mail).includes(docket.content), false);
  assert.equal(calls.mail[0].col, "jobMail");
  assert.equal(calls.mail[0].doc.kind, "job-email");
  assert.equal(calls.mail[0].doc.text, undefined);
});

test("crew and labourers get no prices and no receipts", async () => {
  for (const [uid, role] of [["crew1", "operator"], ["lab1", "labourer"]]) {
    const { deps, calls, jobs } = world();
    jobs.job1 = job({ assigned: [uid] });
    const result = await sendJobEmail({ callerUid: uid, jobId: "job1", to: "jo@orbit.example" }, deps);
    assert.equal(result.ok, true, role);
    const payload = payloadOf(calls);
    assert.equal(payload.attachments.length, 1);
    assert.doesNotMatch(payload.text, /\$|186\.25|1,840|88\.40|Caltex|Remondis|Dump receipts|Invoice/);
    assert.match(payload.text, /\[price removed\]/);
    assert.match(payload.text, /Site plan/);
    assert.doesNotMatch(payload.text, /Invoice \$1840/);
    assert.deepEqual(calls.reads, ["tenants/heartwood/jobs/job1/photos/pSite01"]);
  }
});

test("a supervisor who can see prices gets the dump receipt; another company and a stranger do not", async () => {
  const own = world();
  own.jobs.job1 = job({ assigned: ["sup1"] });
  const sent = await sendJobEmail({ callerUid: "sup1", jobId: "job1", to: "jo@orbit.example" }, own.deps);
  assert.equal(sent.ok, true);
  assert.equal(payloadOf(own.calls).attachments.length, 2);
  assert.match(payloadOf(own.calls).text, /Remondis/);

  const other = world();
  const denied = await sendJobEmail({ callerUid: "bravoAdmin", jobId: "job1", to: "jo@orbit.example" }, other.deps);
  assert.deepEqual(denied, { ok: false, reason: "not-allowed" });
  assert.equal(other.calls.send.length, 0);
  assert.equal(other.calls.photos.length, 0);

  const stranger = world();
  const crew = await sendJobEmail({ callerUid: "crew1", jobId: "job1", to: "jo@orbit.example" }, {
    ...stranger.deps,
    async getJob() { return job({ assigned: ["someone-else"] }); },
  });
  assert.equal(crew.reason, "not-allowed");
  assert.equal(stranger.calls.send.length, 0);

  const bare = world();
  const ungranted = await sendJobEmail({ callerUid: "bare", jobId: "job1", to: "jo@orbit.example" }, bare.deps);
  assert.equal(ungranted.reason, "not-allowed");
  assert.equal(bare.calls.send.length, 0);
});

test("recipients are real emails, five at most", async () => {
  const { deps, calls } = world();
  assert.equal((await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "" }, deps)).reason, "invalid-recipient");
  assert.equal((await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "not-an-email" }, deps)).reason, "invalid-recipient");
  assert.equal((await sendJobEmail({ callerUid: "", jobId: "job1", to: "jo@orbit.example" }, deps)).reason, "unauthenticated");
  const six = ["a", "b", "c", "d", "e", "f"].map(n => `${n}@orbit.example`).join(", ");
  assert.equal((await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: six }, deps)).reason, "invalid-recipient");
  const five = await sendJobEmail({
    callerUid: ALEX_UID, jobId: "job1",
    to: "a@orbit.example, b@orbit.example",
    cc: "b@orbit.example, c@orbit.example, d@orbit.example, e@orbit.example",
  }, deps);
  assert.equal(five.ok, true);
  assert.deepEqual(payloadOf(calls).to, ["a@orbit.example", "b@orbit.example"]);
  assert.deepEqual(payloadOf(calls).cc, ["c@orbit.example", "d@orbit.example", "e@orbit.example"]);
  assert.equal(calls.jobs.length, 1);
});

test("twenty emails an hour are allowed, and the next one is not sent", async () => {
  const { deps, calls } = world();
  for (let i = 0; i < 20; i++) {
    const result = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, deps);
    assert.equal(result.ok, true, String(i));
  }
  const blocked = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, deps);
  assert.deepEqual(blocked, { ok: false, reason: "rate-limited" });
  assert.equal(calls.send.length, 20);
  const later = jobEmailRateDecision(
    calls.rate.slice(0, 20).map(() => NOW.getTime()),
    new Date(NOW.getTime() + 60 * 60 * 1000),
  );
  assert.equal(later.ok, true);
});

test("files over 20 MB are named as CallUp links, not public storage urls", async () => {
  const { deps, calls } = world({
    budget: 100,
    photos: [
      { path: "tenants/heartwood/jobs/job1/photos/small", contentType: "image/jpeg", size: 80, customMetadata: { purpose: "job-photo" } },
      { path: "tenants/heartwood/jobs/job1/photos/wide", contentType: "image/jpeg", size: 120, customMetadata: { purpose: "job-photo" }, fileName: "Wide shot.jpg" },
    ],
    receipts: [],
  });
  const result = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, deps);
  assert.equal(result.ok, true);
  assert.equal(result.attached, 1);
  assert.equal(result.overflowCount, 1);
  const payload = payloadOf(calls);
  assert.equal(payload.attachments.length, 1);
  assert.match(payload.text, /Photos:/);
  assert.match(payload.text, /Wide shot\.jpg|Photo 2\.jpg/);
  assert.match(payload.text, /https:\/\/jobs\.heartwoodew\.com\/app\//);
  assert.match(payload.text, /signed in to this company/);
  assert.doesNotMatch(payload.text, /tenants\/|firebasestorage|token=|X-Goog-/);
  // The wide file is opened so it can be re-encoded. These bytes are not an
  // image, so it still falls back to the signed-in link.
  assert.deepEqual(calls.reads, [
    "tenants/heartwood/jobs/job1/photos/small",
    "tenants/heartwood/jobs/job1/photos/wide",
  ]);
});

test("mail stays off unless invite email is enabled, and a test cannot send live", async () => {
  const held = world();
  held.deps.env = {};
  held.deps.allowLiveMail = false;
  const quiet = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, held.deps);
  assert.deepEqual(quiet, { ok: false, reason: "not-sent" });
  assert.equal(held.calls.send.length, 0);
  assert.equal(held.calls.photos.length, 0);

  const allowed = world();
  allowed.deps.env = { INVITE_EMAIL_ENABLED: "true", INVITE_EMAIL_ALLOW_TO: "callup932+" };
  const blocked = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, allowed.deps);
  assert.equal(blocked.reason, "not-sent");
  assert.equal(allowed.calls.send.length, 0);

  await assert.rejects(() => queueJobEmail({
    to: ["jo@orbit.example"], cc: [], subject: "Job", text: "Hello", from: jobEmailFrom("Heartwood Earthworx"),
  }, {
    env: { NODE_TEST_CONTEXT: "child", INVITE_EMAIL_ENABLED: "true" },
    allowLiveMail: true,
    sendResend: () => { throw new Error("should not send"); },
  }), /refusing live job email under test/);
});

test("the callable reuses the invite mail secret and the rate collection is closed", () => {
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  const handler = index.slice(index.indexOf("export const sendJobEmail = onCall"), index.indexOf("export const inviteEmailWorker"));
  assert.match(handler, /secrets: \[RESEND_API_KEY\]/);
  // Default onCall memory is 256MiB with concurrency 80. A Heartwood job
  // email with 16 photos was killed in production at 274MiB, so the email
  // never went out and the photos were not attached.
  assert.match(handler, /memory:\s*"1GiB"/);
  assert.match(handler, /concurrency:\s*1/);
  assert.match(handler, /timeoutSeconds:\s*120/);
  assert.match(handler, /INVITE_EMAIL_ENABLED/);
  assert.match(handler, /env: process\.env/);
  assert.match(handler, /jobEmailRate/);
  assert.match(handler, /NODE_TEST_CONTEXT/);
  assert.doesNotMatch(handler, /nodemailer|smtp|createTransport|defineSecret\(/);
  assert.doesNotMatch(index, /defineSecret\("JOB_EMAIL/);
  assert.match(index, /JOB_EMAIL_FROM_OVERRIDES/);
  assert.match(index, /JOB_EMAIL_VERIFIED_DOMAINS/);
  const rules = readFileSync(new URL("../emulator/firestore.rules", import.meta.url), "utf8");
  const prod = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
  assert.match(rules, /match \/jobEmailRate\/\{uid\} \{\s*allow read, write: if false;/);
  assert.match(prod, /match \/jobEmailRate\/\{uid\} \{\s*allow read, write: if false;/);
  assert.match(rules, /match \/jobMail\/\{id\} \{\s*allow read, write: if false;/);
  assert.match(prod, /match \/jobMail\/\{id\} \{\s*allow read, write: if false;/);
  const storage = readFileSync(new URL("../emulator/storage.rules", import.meta.url), "utf8");
  assert.doesNotMatch(storage, /allow read: if true/);
});

test("sixteen job photos that fit the budget are all attached as base64 Resend content", async () => {
  const files = [];
  const blobs = new Map();
  for (let i = 1; i <= 16; i++) {
    const id = `p${String(i).padStart(2, "0")}`;
    const path = `tenants/heartwood/jobs/job1/photos/${id}`;
    const bytes = Buffer.from(`photo-${id}-${"x".repeat(60)}`);
    files.push({
      path,
      contentType: "image/jpeg",
      size: bytes.length,
      customMetadata: { purpose: "job-photo" },
    });
    blobs.set(path, bytes);
  }
  const { deps, calls } = world({ photos: files, receipts: [] });
  const logs = [];
  deps.log = (...args) => logs.push(args);
  deps.readObject = async path => {
    calls.reads.push(path);
    const bytes = blobs.get(path);
    if (!bytes) throw new Error("missing " + path);
    return { bytes, contentType: "image/jpeg", size: bytes.length };
  };
  const result = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, deps);
  assert.equal(result.ok, true);
  assert.equal(result.attached, 16);
  assert.equal(result.overflowCount, 0);
  const payload = payloadOf(calls);
  assert.equal(payload.attachments.length, 16);
  assert.equal(calls.reads.length, 16);
  for (let i = 0; i < 16; i++) {
    const file = payload.attachments[i];
    const path = files[i].path;
    assert.equal(file.content, blobs.get(path).toString("base64"));
    assert.equal(file.content_type, "image/jpeg");
    assert.match(file.filename, /\.jpe?g$/i);
  }
  const packed = logs.find(row => row[0] === "sendJobEmail packed");
  assert.ok(packed);
  assert.equal(packed[1].attached, 16);
  assert.equal(packed[1].photos, 16);
  assert.equal(packed[1].listed, 16);
  assert.equal("to" in packed[1], false);
});

test("the default 256MiB function is too small for a real job-photo send", () => {
  // Reproduce the 17 Nov 2026 11:56:12Z production kill:
  // "Memory limit of 256 MiB exceeded with 274 MiB used."
  const used = 274 * 1024 * 1024;
  const defaultLimit = 256 * 1024 * 1024;
  assert.ok(used > defaultLimit);
  const budget = 20 * 1024 * 1024;
  const encoded = Math.ceil(budget / 3) * 4;
  assert.ok(encoded > 26 * 1024 * 1024);
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  const handler = index.slice(index.indexOf("export const sendJobEmail = onCall"), index.indexOf("export const inviteEmailWorker"));
  assert.match(handler, /memory:\s*"1GiB"/);
  assert.match(handler, /concurrency:\s*1/);
});

test("a tonnes-only Veolia docket is attached for an admin, from receiptChunks when Storage is missing", async () => {
  const veolia = {
    id: "zaeXl7JYtyfALNEy56Se",
    uid: "crew1",
    jobId: "job1",
    supplier: "Veolia wattleglen - tip fees",
    paidPersonally: false,
    amountInc: null,
    tonnes: 2.45,
    status: "queued",
    bytes: 99552,
    mime: "image/jpeg",
  };
  const chunk = Buffer.from("veolia-tip-docket");
  const { deps, calls } = world({ receipts: [veolia, personal] });
  const logs = [];
  deps.log = (...args) => logs.push(args);
  deps.statObject = async path => {
    calls.stats.push(path);
    if (path.endsWith("/original")) throw new Error("missing object");
    const row = (await deps.listPhotos(job())).find(item => item.path === path);
    return { size: row ? row.size : 0, contentType: "image/jpeg" };
  };
  deps.readObject = async path => {
    calls.reads.push(path);
    if (path.endsWith("/original")) throw new Error("missing object");
    return { bytes: PHOTO, contentType: "image/jpeg", size: PHOTO.length };
  };
  deps.readReceiptChunks = async (receiptId, tenantId) => {
    calls.chunks = calls.chunks || [];
    calls.chunks.push({ receiptId, tenantId });
    if (receiptId !== veolia.id || tenantId !== "heartwood") return null;
    return { bytes: chunk, contentType: "image/jpeg", size: chunk.length };
  };
  const result = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, deps);
  assert.equal(result.ok, true);
  const payload = payloadOf(calls);
  const names = payload.attachments.map(file => file.filename);
  assert.equal(names.some(name => /Veolia/i.test(name)), true);
  assert.equal(names.some(name => /Caltex/.test(name)), false);
  const docket = payload.attachments.find(file => /Veolia/i.test(file.filename));
  assert.equal(docket.content, chunk.toString("base64"));
  assert.deepEqual(calls.chunks, [{ receiptId: veolia.id, tenantId: "heartwood" }]);
  const packed = logs.find(row => row[0] === "sendJobEmail packed");
  assert.equal(packed[1].receipts, 1);
  assert.equal(packed[1].receiptChunks, 1);
  assert.equal(packed[1].receiptStorage, 0);
  assert.match(payload.text, /Veolia wattleglen - tip fees tip docket \(2\.45 t\)/);
  assert.doesNotMatch(payload.text, /Caltex/);
});

test("when the budget is tight, receipts are attached before extra photos", async () => {
  const photos = [{
    path: "tenants/heartwood/jobs/job1/photos/pSite01",
    contentType: "image/jpeg",
    size: 80,
    customMetadata: { purpose: "job-photo" },
  }, {
    path: "tenants/heartwood/jobs/job1/photos/pSite02",
    contentType: "image/jpeg",
    size: 80,
    customMetadata: { purpose: "job-photo" },
  }];
  const { deps, calls } = world({ photos, receipts: [dump, personal], budget: 90 });
  const result = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, deps);
  assert.equal(result.ok, true);
  const payload = payloadOf(calls);
  const names = payload.attachments.map(file => file.filename);
  assert.equal(names.some(name => /Remondis/.test(name)), true);
  assert.equal(payload.attachments.length, 2);
  assert.equal(result.overflowCount, 1);
  assert.match(payload.text, /Remondis/);
  assert.match(payload.text, /Photo 2/);
});

test("a photo that does not fit is re-encoded just enough and still attached", async () => {
  const steps = [];
  const { deps, calls } = world({
    budget: 1000,
    photos: [{
      path: "tenants/heartwood/jobs/job1/photos/wide",
      contentType: "image/jpeg",
      size: 1500,
      customMetadata: { purpose: "job-photo" },
      fileName: "Wide shot.jpg",
    }],
    receipts: [],
  });
  deps.encodeJpeg = async (_bytes, step) => {
    steps.push(step);
    if (step.longEdge == null && step.quality === 85) return Buffer.from("mild-jpeg");
    return Buffer.alloc(1200);
  };
  const result = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, deps);
  assert.equal(result.ok, true);
  assert.equal(result.attached, 1);
  assert.equal(result.overflowCount, 0);
  assert.equal(result.overflow, 0);
  assert.equal(result.compressed, 1);
  assert.equal(steps.length, 1);
  assert.deepEqual(steps[0], { longEdge: null, quality: 85 });
  const file = payloadOf(calls).attachments[0];
  assert.equal(file.filename, "Wide shot.jpg");
  assert.equal(file.content, Buffer.from("mild-jpeg").toString("base64"));
  assert.equal(file.content_type, "image/jpeg");
  assert.equal(calls.reads.length, 1);
});

test("a photo that cannot fit even at the smallest JPEG becomes a link", async () => {
  const steps = [];
  const { deps, calls } = world({
    budget: 1000,
    photos: [{
      path: "tenants/heartwood/jobs/job1/photos/wide",
      contentType: "image/jpeg",
      size: 1500,
      customMetadata: { purpose: "job-photo" },
      fileName: "Wide shot.jpg",
    }],
    receipts: [],
  });
  deps.encodeJpeg = async (_bytes, step) => {
    steps.push(`${step.longEdge}:${step.quality}`);
    return Buffer.alloc(1200);
  };
  const result = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, deps);
  assert.equal(result.ok, true);
  assert.equal(result.attached, 0);
  assert.equal(result.overflowCount, 1);
  assert.equal(result.compressed, 0);
  assert.equal(steps.at(-1), "1280:60");
  const payload = payloadOf(calls);
  assert.equal(payload.attachments, undefined);
  assert.match(payload.text, /Wide shot\.jpg/);
  assert.match(payload.text, /too large to attach/);
  assert.doesNotMatch(payload.text, /tenants\/|firebasestorage|token=/);
});

test("a missing photo is named in the email and counted, and is not a link", async () => {
  const { deps, calls } = world({
    photos: [{
      path: "tenants/heartwood/jobs/job1/photos/kept",
      contentType: "image/jpeg",
      size: 80,
      customMetadata: { purpose: "job-photo" },
      fileName: "Kept.jpg",
    }, {
      path: "tenants/heartwood/jobs/job1/photos/gone",
      contentType: "image/jpeg",
      size: 80,
      customMetadata: { purpose: "job-photo" },
      fileName: "Gone.jpg",
    }],
    receipts: [],
  });
  deps.readObject = async path => {
    calls.reads.push(path);
    if (path.endsWith("/gone")) throw new Error("No such object: gone");
    return { bytes: PHOTO, contentType: "image/jpeg", size: PHOTO.length };
  };
  const result = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, deps);
  assert.equal(result.ok, true);
  assert.equal(result.attached, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.overflowCount, 0);
  const payload = payloadOf(calls);
  assert.equal(payload.attachments.length, 1);
  assert.match(payload.text, /missing in CallUp/);
  assert.match(payload.text, /Gone\.jpg/);
  assert.doesNotMatch(payload.text, /tenants\/|firebasestorage|token=|X-Goog-/);
  assert.doesNotMatch(payload.text, /too large to attach/);
});

test("crew still get no receipts when a job has a tonnes-only docket", async () => {
  const veolia = {
    id: "JsZWqaWNVOgp3KptZwgi", uid: "crew1", jobId: "job1",
    supplier: "Veolia Wattleglen - Concrete and Brick tip fees",
    paidPersonally: false, amountInc: null, tonnes: 4.38, status: "queued", bytes: 69897,
  };
  const { deps, calls, jobs } = world({ receipts: [veolia] });
  jobs.job1 = job({ assigned: ["crew1"] });
  const result = await sendJobEmail({ callerUid: "crew1", jobId: "job1", to: "jo@orbit.example" }, deps);
  assert.equal(result.ok, true);
  const payload = payloadOf(calls);
  assert.equal(payload.attachments.length, 1);
  assert.doesNotMatch(payload.text, /Veolia|Dump receipts|4\.38/);
  assert.equal(calls.reads.some(path => /receipts/.test(path)), false);
});

test("a 403 sender-domain refusal from Resend retries once from the CallUp sender and logs the error", async () => {
  const w = world();
  w.deps.env = overrideEnv();
  const errors = [];
  w.deps.logError = (label, line) => errors.push({ label, line });
  w.deps.sendResend = async (payload, key) => {
    w.calls.send.push({ payload, key });
    if (/heartwoodew\.com>$/.test(payload.from)) {
      return { ok: false, reason: "resend-403", error: "This API key is not authorized to send emails from heartwoodew.com" };
    }
    return { ok: true, id: "em_fallback" };
  };
  const sent = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, w.deps);
  assert.equal(sent.ok, true);
  assert.equal(sent.senderFallback, true);
  assert.equal(w.calls.send.length, 2);
  assert.equal(w.calls.send[0].payload.from, "Alex Daly - Heartwood Earthworx <alex@heartwoodew.com>");
  assert.equal(w.calls.send[1].payload.from, "Heartwood Earthworx via CallUp <noreply@callupapp.com.au>");
  assert.equal(w.calls.send[1].payload.reply_to, "alex@heartwoodew.com");
  assert.notEqual(w.calls.send[1].key, w.calls.send[0].key);
  assert.deepEqual(w.calls.send[1].payload.attachments, w.calls.send[0].payload.attachments);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].line.status, 403);
  assert.equal(errors[0].line.fromDomain, "heartwoodew.com");
  assert.match(errors[0].line.error, /not authorized/);
  assert.doesNotMatch(JSON.stringify(errors), /jo@orbit|re_|Bearer/);
  const audit = w.calls.mail.find(row => row.col === "jobMail").doc;
  assert.equal(audit.delivery, "sent");
  assert.equal(audit.senderFallback, true);
  assert.match(audit.primaryError, /not authorized/);
});

test("Resend failures map to specific messages instead of 'try again in a minute'", async () => {
  for (const [status, error, reason] of [
    [403, "This API key is not authorized to send emails from heartwoodew.com", "sender-not-authorised"],
    [413, "Request entity too large", "too-large"],
    [422, "Invalid `to` field", "mail-rejected"],
    [429, "Too many requests", "mail-unavailable"],
    [500, "Internal", "mail-unavailable"],
  ]) {
    const w = world();
    w.deps.env = { INVITE_EMAIL_ENABLED: "true" };
    w.deps.logError = () => {};
    w.deps.sendResend = async () => ({ ok: false, reason: "resend-" + status, error });
    const out = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, w.deps);
    assert.equal(out.ok, false);
    assert.equal(out.reason, reason, `status ${status}`);
    assert.doesNotMatch(jobEmailFailureText(reason), /You can't email this job/);
  }
});

test("a job email is logged on the job after Resend accepts, and a rejection is logged failed", async () => {
  const sentLog = [];
  const ok = world();
  ok.deps.recordJobEmail = async row => { sentLog.push(row); };
  const sent = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "Jo@Orbit.example", cc: "accounts@orbit.example" }, ok.deps);
  assert.equal(sent.ok, true);
  assert.equal(sentLog.length, 1);
  assert.equal(sentLog[0].jobId, "job1");
  assert.equal(sentLog[0].money, false);
  assert.equal(sentLog[0].entry.type, "email");
  assert.equal(sentLog[0].entry.kind, "job");
  assert.equal(sentLog[0].entry.status, "sent");
  assert.deepEqual(sentLog[0].entry.to, ["jo@orbit.example"]);
  assert.deepEqual(sentLog[0].entry.cc, ["accounts@orbit.example"]);
  assert.equal(sentLog[0].entry.sentBy, ALEX_UID);
  assert.equal(sentLog[0].entry.sentByName, "Alex");
  assert.match(sentLog[0].entry.subject, /^Job:/);
  assert.doesNotMatch(sentLog[0].entry.subject, /\$/);

  const failed = [];
  const bad = world();
  bad.deps.recordJobEmail = async row => { failed.push(row); };
  bad.deps.sendResend = async () => ({ ok: false, reason: "resend-422", error: "Invalid `to` field" });
  const out = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, bad.deps);
  assert.equal(out.ok, false);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].entry.status, "failed");
  assert.equal(failed[0].entry.kind, "job");

  const held = [];
  const quiet = world();
  quiet.deps.env = {};
  quiet.deps.allowLiveMail = false;
  quiet.deps.recordJobEmail = async row => { held.push(row); };
  const skipped = await sendJobEmail({ callerUid: ALEX_UID, jobId: "job1", to: "jo@orbit.example" }, quiet.deps);
  assert.equal(skipped.ok, false);
  assert.equal(held.length, 0);
});
