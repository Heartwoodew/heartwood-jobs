// Builder email and hipages pickup. Fake names, fake POs, no network, no secrets.
// The webhook is driven end to end with an in-memory store and a fake saver.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  builderOfEmail, classifyBuilderMail, findJobId, hiredNote, indexJobs, isJob, keysOf, lotStreet, matchJobs,
  normPhone, parseDetails, parseLead, planBuilderMail,
} from "../functions/shared/builder-mail.js";
import { handleInboundWebhook, resendSignatureFor } from "../functions/inbound-email.js";

const SECRET = "whsec_" + Buffer.from("builder-test-secret-key-32bytes!").toString("base64");
const NOW = Date.parse("2026-11-29T01:00:00Z");

function signed(event, now = NOW) {
  const raw = JSON.stringify(event);
  const id = "msg_builder_1";
  const timestamp = String(Math.floor(now / 1000));
  const sig = resendSignatureFor({ id, timestamp, rawBody: raw, secret: SECRET });
  return { rawBody: raw, headers: { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${sig}` } };
}

const DETAILS = `Hi there,

Sample Customer  Sunnybank, 4109
0412 345 678
sample.customer@example.com

Category: Concreting
Description: Remove an old slab
and level the yard.

Where is the job?: Back yard
Budget: $5,000
Australia's # 1 trade directory
`;

function memoryStore({ jobs = [], recent = [], mail = [] } = {}) {
  return {
    jobsByPo: async keys => jobs.filter(j => keys.includes(String(j.data.po || "").split("/")[0].toUpperCase())),
    recentJobs: async () => recent,
    hipagesLeads: async ({ postcode }) => mail.filter(m => m.hpType === "lead" && m.hpPostcode === postcode).map(m => ({ date: m.hpDate, jobId: m.hpJobId, first: m.hpFirst, suburb: m.hpSuburb, postcode: m.hpPostcode })),
    hipagesMessages: async ({ first }) => mail.filter(m => m.hpType === "message" && m.hpFirst === first).map(m => ({ date: m.hpDate, jobId: m.hpJobId, first: m.hpFirst })),
    hipagesJobs: async () => jobs.filter(j => j.data.source === "hipages"),
    phoneJob: async phone => (jobs.concat(recent).find(j => JSON.stringify(j.data).replace(/\s/g, "").includes(phone)) || {}).id || "",
  };
}

test("builder senders match on the domain or a subdomain, nothing else", () => {
  assert.equal(builderOfEmail("a@orbithomes.com.au"), "Orbit");
  assert.equal(builderOfEmail("a@mail.torsionbuilt.au"), "Torsion");
  assert.equal(builderOfEmail("a@torsionhomes.au"), "Torsion");
  assert.equal(builderOfEmail("a@silkwoodhomes.com.au"), "Silkwood");
  assert.equal(builderOfEmail("a@notorbithomes.com.au"), "");
  assert.equal(builderOfEmail("a@gmail.com"), "");
});

test("PO, job number and lot keys are read the same way the old sync read them", () => {
  assert.deepEqual(keysOf("Orbit J123456 and PO #7654321 plus silk1234 and po 12345"), ["123456", "7654321", "SILK1234"]);
  assert.deepEqual(lotStreet("Spoil at Lot 12 Wattle Street, Springfield"), ["12", "wattle"]);
  assert.deepEqual(lotStreet("lot no 7 near the big Acacia Cres"), ["7", "acacia"]);
  assert.equal(lotStreet("nothing here"), null);
});

test("a PO match wins over lot and street, and a lot match is the fallback", () => {
  const rows = [
    { id: "j1", data: { po: "123456/900/02", address: "Lot 3 Wattle St" } },
    { id: "j2", data: { po: "", address: "Lot 12 Wattle Street, Springfield" } },
  ];
  const { byKey, byLot } = indexJobs(rows);
  assert.equal(matchJobs("Order J123456 Lot 12 Wattle Street", byKey, byLot).jobs[0].id, "j1");
  const lot = matchJobs("Please clean Lot 12 Wattle Street", byKey, byLot);
  assert.equal(lot.key, "Lot 12 wattle");
  assert.equal(lot.jobs[0].id, "j2");
  assert.deepEqual(matchJobs("J999999 unknown", byKey, byLot), { key: "999999", jobs: [] });
});

test("only job emails pass: accounts, payments and the blocked sender do not", () => {
  const base = { fromEmail: "x@orbithomes.com.au", fromName: "", jobIds: [] };
  assert.equal(isJob({ ...base, subject: "Purchase order J123456", snippet: "" }), true);
  assert.equal(isJob({ ...base, subject: "Site clean instruction", snippet: "" }), true);
  assert.equal(isJob({ ...base, subject: "Remittance advice", snippet: "" }), false);
  assert.equal(isJob({ ...base, subject: "Hello", snippet: "Newsletter" }), false);
  assert.equal(isJob({ ...base, fromEmail: "accounts@orbithomes.com.au", subject: "Your order", snippet: "" }), false);
  assert.equal(isJob({ ...base, fromEmail: "accounts@orbithomes.com.au", subject: "Cancel PO 123456", snippet: "" }), true);
  assert.equal(isJob({ ...base, fromEmail: "rebekah.h@torsionbuilt.au", subject: "PO 123456", snippet: "" }), false);
  assert.equal(isJob({ ...base, fromEmail: "accounts@orbithomes.com.au", subject: "Invoice for PO 123456", snippet: "" }), false);
});

test("mail from other senders is not builder mail, and other companies never use it", () => {
  const mail = { from: "Pat <pat@orbithomes.com.au>", subject: "PO 123456", body: "Please do it", messageId: "e1" };
  assert.equal(classifyBuilderMail({ companyId: "acme", ...mail }), null);
  assert.equal(classifyBuilderMail({ companyId: "heartwood", ...mail, from: "x@gmail.com" }), null);
  const info = classifyBuilderMail({ companyId: "heartwood", ...mail, receivedAt: "2026-11-28T22:00:00Z" });
  assert.equal(info.builder, "Orbit");
  assert.equal(info.fromName, "Pat");
  assert.equal(info.date, "2026-11-28T22:00:00Z");
  const fwd = classifyBuilderMail({ companyId: "heartwood", from: "alex@example.com", subject: "Fwd: PO 123456", body: "---------- Forwarded message ---------\nFrom: Pat <pat@silkwoodhomes.com.au>\n\nbody", messageId: "e2" });
  assert.equal(fwd.builder, "Silkwood");
});

test("a builder email becomes an unread Inbox row linked to the matching job", async () => {
  const info = classifyBuilderMail({ companyId: "heartwood", from: "Pat <pat@orbithomes.com.au>", subject: "Purchase order J123456", body: "Spoil at Lot 12 Wattle Street.   Cost is $450 ex GST.", messageId: "e1", attachments: [{ filename: "po.pdf" }] });
  const store = memoryStore({ jobs: [{ id: "job1", data: { po: "123456/900/02", address: "12 Wattle St" } }] });
  const plan = await planBuilderMail(info, store);
  assert.equal(plan.kind, "builder-inbox");
  const doc = plan.inbox.data;
  assert.equal(plan.inbox.id, "e1");
  assert.equal(doc.builder, "Orbit");
  assert.deepEqual(doc.jobIds, ["job1"]);
  assert.equal(doc.matchKey, "123456");
  assert.equal(doc.read, false);
  assert.deepEqual(doc.attachments, ["po.pdf"]);
  assert.equal(doc.snippet.includes("$"), false);
  assert.equal(doc.snippet.includes("450"), false);
  const skipped = await planBuilderMail(classifyBuilderMail({ companyId: "heartwood", from: "pat@orbithomes.com.au", subject: "Statement for October", body: "Account summary", messageId: "e3" }), store);
  assert.equal(skipped.kind, "skipped");
  assert.equal(skipped.inbox, undefined);
});

test("an accepted hipages email becomes one unscheduled job, no prices, with the lead's Job ID", async () => {
  const details = classifyBuilderMail({ companyId: "heartwood", from: "hipages <support@mg.hipages.com.au>", subject: "hipages Job Details - Sample", body: DETAILS, messageId: "mail1", receivedAt: "2026-11-28T03:00:00Z" });
  const mail = [{ hpType: "lead", hpJobId: "7654321", hpFirst: "sample", hpSuburb: "Sunnybank", hpPostcode: "4109", hpDate: "2026-11-27T01:00:00Z" }];
  const plan = await planBuilderMail(details, memoryStore({ mail }));
  assert.equal(plan.kind, "hipages-job");
  assert.equal(plan.job.id, "hp7654321");
  const job = plan.job.data;
  assert.equal(job.client, "hipages – Sample Customer");
  assert.equal(job.address, "Sunnybank QLD 4109");
  assert.equal(job.description, "Concreting: Remove an old slab\nand level the yard.");
  assert.equal(job.status, "Scheduled");
  assert.equal(job.date, "");
  assert.equal(job.source, "hipages");
  assert.equal(job.companyId, "heartwood");
  assert.equal(job.contactPhone, "0412345678");
  assert.equal(job.contactEmail, "sample.customer@example.com");
  assert.deepEqual(job.assigned, []);
  assert.match(job.notes, /From hipages \(accepted lead, 28\/11\/2026 13:00 AEST\)/);
  assert.match(job.notes, /Job ID: 7654321/);
  const everything = JSON.stringify(job);
  assert.equal(everything.includes("$"), false);
  assert.equal(everything.includes("5,000"), false);
  assert.equal(everything.includes("poAmount"), false);
});

test("hipages with no lead falls back to a message id, and the same phone is not added twice", async () => {
  const details = classifyBuilderMail({ companyId: "heartwood", from: "support@mg.hipages.com.au", subject: "hipages Job Details - Sample", body: DETAILS, messageId: "mail-77", receivedAt: "2026-11-28T03:00:00Z" });
  const plan = await planBuilderMail(details, memoryStore());
  assert.equal(plan.job.id, "hpmmail77");
  assert.match(plan.job.data.notes, /Job ID: not found/);
  const taken = await planBuilderMail(details, memoryStore({ recent: [{ id: "old", data: { notes: "Call 0412 345 678" } }] }));
  assert.equal(taken.kind, "skipped");
  assert.equal(taken.reason, "hipages-phone-already-on-job");
});

test("hipages job lookup uses postcode and first name inside 14 days, and refuses an ambiguous match", () => {
  const d = { firstName: "Sample", postcode: "4109", acceptedAt: "2026-11-28T03:00:00Z" };
  const lead = (jobId, date) => ({ jobId, date, first: "sample", suburb: "Sunnybank", postcode: "4109" });
  assert.equal(findJobId(d, [lead("1111111", "2026-11-20T00:00:00Z")], []).jobId, "1111111");
  assert.equal(findJobId(d, [lead("1111111", "2026-11-01T00:00:00Z")], []).jobId, "");
  assert.equal(findJobId(d, [lead("1111111", "2026-11-20T00:00:00Z"), lead("2222222", "2026-11-21T00:00:00Z")], []).jobId, "");
  assert.equal(findJobId(d, [], [{ first: "sample", jobId: "3333333", date: "2026-11-27T00:00:00Z" }]).jobId, "3333333");
});

test("lead and details parsing, and phone normalising", () => {
  const lead = parseLead({ subject: "New Job: Concreting job in Sunnybank 4109", snippet: "Job ID: 7654321 Sample can you help Sample from Sunnybank", date: "d" });
  assert.equal(lead.jobId, "7654321");
  assert.equal(lead.first, "sample");
  assert.equal(parseLead({ subject: "Something else", snippet: "", date: "" }), null);
  assert.equal(normPhone("+61 412 345 678"), "0412345678");
  const d = parseDetails({ subject: "hipages Job Details - Sample", body: DETAILS, acceptedAt: "t", messageId: "m" });
  assert.equal(d.suburb, "Sunnybank");
  assert.equal(d.category, "Concreting");
});

test("a hired email adds one dated note to the single matching hipages job, once", async () => {
  const hired = classifyBuilderMail({ companyId: "heartwood", from: "support@mg.hipages.com.au", subject: "Great news, you have been hired - has hired you for their job", body: "Great news! Sample Customer from Sunnybank 4109 has hired you for their job.", messageId: "h1", receivedAt: "2026-11-29T00:00:00Z" });
  const job = { id: "hp7654321", data: { source: "hipages", contactName: "Sample Customer", address: "Sunnybank QLD 4109", notes: "From hipages" } };
  const plan = await planBuilderMail(hired, memoryStore({ jobs: [job] }));
  assert.equal(plan.kind, "hipages-note");
  assert.equal(plan.jobNote.patch.notes, "From hipages\nHired on hipages 29/11/2026 10:00 AEST");
  const twice = await planBuilderMail(hired, memoryStore({ jobs: [{ ...job, data: { ...job.data, notes: plan.jobNote.patch.notes } }] }));
  assert.equal(twice.reason, "hipages-hired-already-noted");
  assert.equal((await planBuilderMail(hired, memoryStore({ jobs: [job, { ...job, id: "other" }] }))).reason, "hipages-hired-2-matches");
  assert.equal(hiredNote("a", "2026-11-29T00:00:00Z"), "a\nHired on hipages 29/11/2026 10:00 AEST");
});

test("hipages mail that is not job mail is skipped, and a lead email is remembered", async () => {
  const promo = classifyBuilderMail({ companyId: "heartwood", from: "support@mg.hipages.com.au", subject: "Tips for winning more work", body: "hi", messageId: "p1" });
  assert.equal((await planBuilderMail(promo, memoryStore())).kind, "skipped");
  const lead = classifyBuilderMail({ companyId: "heartwood", from: "support@mg.hipages.com.au", subject: "New Job: Concreting job in Sunnybank 4109", body: "Job ID: 7654321 Sample can you help Sample from Sunnybank", messageId: "l1", receivedAt: "2026-11-27T01:00:00Z" });
  const plan = await planBuilderMail(lead, memoryStore());
  assert.equal(plan.kind, "hipages-lead");
  assert.equal(plan.mailExtra.hpJobId, "7654321");
  assert.equal(plan.job, undefined);
});

test("the webhook checks the signature, writes builder mail for Heartwood, and dedupes by message id", async () => {
  const saved = [];
  const seen = new Set();
  const logs = [];
  const deps = {
    now: NOW,
    secret: SECRET,
    today: "2026-11-29",
    findRoute: async local => local === "heartwood-abcd2345" ? { companyId: "heartwood" } : local === "acme-abcd2345" ? { companyId: "acme" } : null,
    loadSupervisors: async () => ({}),
    builderStore: memoryStore({ jobs: [{ id: "job1", data: { po: "123456/900/02", address: "12 Wattle St" } }] }),
    log: (m, f) => logs.push({ m, f }),
    saveResult: async decision => {
      const key = decision.mail.messageId;
      if (seen.has(key) || (decision.seenId && seen.has(decision.seenId))) return { duplicate: true };
      seen.add(key);
      if (decision.seenId) seen.add(decision.seenId);
      saved.push(decision);
      return { duplicate: false };
    },
  };
  const data = { email_id: "email_orbit_1", from: "Pat <pat@orbithomes.com.au>", to: ["heartwood-abcd2345@inbound.callupapp.com.au"], subject: "Purchase order J123456", text: "Please attend. Secret body text.", message_id: "<abc@orbit>", created_at: "2026-11-28T22:00:00.000Z" };
  const event = { type: "email.received", data };
  const wrong = signed(event);
  wrong.headers["svix-signature"] = "v1,AAAA";
  assert.equal((await handleInboundWebhook({ ...deps, ...wrong })).status, 401);
  assert.equal(saved.length, 0);
  const first = await handleInboundWebhook({ ...deps, ...signed(event) });
  assert.equal(first.status, 200);
  assert.equal(first.body.kind, "builder-inbox");
  assert.deepEqual(saved[0].inbox.data.jobIds, ["job1"]);
  assert.equal(saved[0].mail.textPreview.includes("Secret body"), true);
  assert.equal(Object.hasOwn(saved[0].mail, "bodyText"), false);
  assert.equal((await handleInboundWebhook({ ...deps, ...signed(event) })).body.kind, "duplicate");
  const again = { ...event, data: { ...data, email_id: "email_orbit_2" } };
  assert.equal((await handleInboundWebhook({ ...deps, ...signed(again) })).body.kind, "duplicate");
  assert.equal(saved.length, 1);
  // Another company's address never takes builder mail.
  const other = { ...event, data: { ...data, email_id: "email_orbit_3", message_id: "<x@y>", to: ["acme-abcd2345@inbound.callupapp.com.au"] } };
  const outcome = await handleInboundWebhook({ ...deps, ...signed(other) });
  assert.equal(outcome.body.kind, "ignored");
  assert.equal(saved.at(-1).inbox, undefined);
  assert.equal(JSON.stringify(logs).includes("Secret body"), false);
  assert.equal(JSON.stringify(logs).includes(SECRET), false);
});

test("the webhook is wired to the builder store, and no ServiceM8 import is left", () => {
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  assert.match(index, /builderStore: createBuilderStore\(db\)/);
  const src = readFileSync(new URL("../functions/shared/builder-mail.js", import.meta.url), "utf8");
  assert.equal(/gmail\.googleapis|fetchPortal|portal.*(accept|decline|confirm)/i.test(src), false);
});
