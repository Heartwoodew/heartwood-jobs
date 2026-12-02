// Subcontract planning. No network, no Firebase, no production project.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  acceptedScreenHtml, displayOffer, incomingScreenHtml, readSendForm, sendJobView, sendScreenHtml,
} from "../../app/features/subcontract.js";
import {
  buildShare, companyKind, handleCreateConnectCode, handleJobSync, handleRequestLink,
  handleRespondLink, handleRespondOffer, handleSendJob, inviteMailPlan, linkClassesAllowed, normalisePrice,
  priceDoc, TRIAL_SIGNUP_URL,
} from "../functions/subcontract.js";

const SECRET_NOTE = "INTERNAL ONLY NOTE";
const CREW = "Pat Crew";
const CUSTOMER = "Coral Homes";
const PO = "PO-4412";
const AMOUNT = 9999.5;

function job(over = {}) {
  return {
    id: "job1",
    companyId: "north",
    tenantId: "north",
    client: CUSTOMER,
    po: PO,
    poAmount: AMOUNT,
    invoiceAmount: 111,
    quoteAmount: 222,
    address: "14 Wharf Rd, Pinkenba",
    date: "2026-11-29",
    time: "07:00",
    durationHrs: 4,
    timeWindow: "7am-11am",
    description: "Excavate for the garage slab",
    notes: SECRET_NOTE,
    contactName: "Sam Builder",
    contactPhone: "0400111222",
    contactEmail: "sam@builder.test",
    assigned: ["crew1"],
    assignedNames: [CREW],
    completedByName: "Alex Office",
    log: [{ byName: CREW, text: "on site" }],
    ...over,
  };
}

function memory(seed = {}) {
  const companies = new Map(Object.entries(seed.companies || {}));
  const users = new Map(Object.entries(seed.users || {}));
  const partners = new Map();
  const jobs = new Map(Object.entries(seed.jobs || {}));
  const requirements = new Map();
  const documents = new Map();
  const photoLists = new Map();
  const copies = [];
  const mail = [];
  let n = 1;
  const fill = bytes => { for (let i = 0; i < bytes.length; i++) bytes[i] = (n * 17 + i * 3) % 255; n += 1; };
  const key = (companyId, docId) => companyId + "/" + docId;
  const deps = {
    now: () => new Date("2026-11-29T01:00:00Z"),
    env: seed.env || {},
    allowLiveMail: seed.allowLiveMail === true,
    fill,
    sendMail: async payload => { mail.push(payload); return { ok: true, id: "mail1" }; },
    copyFile: async (from, to) => { copies.push({ from, to }); },
    async getUser(uid) { return { uid, profile: users.get(uid) || null }; },
    async getCompany(id) { const row = companies.get(id); return row ? { id, ...row } : null; },
    async findAdminByEmail(email) {
      const addr = String(email || "").toLowerCase();
      for (const [uid, profile] of users) {
        if (profile.email === addr && profile.role === "admin") {
          const company = companies.get(profile.companyId);
          if (!company) continue;
          return { uid, profile, companyId: profile.companyId, company: { id: profile.companyId, ...company } };
        }
      }
      return null;
    },
    async findCode(code) {
      for (const [id, data] of partners) {
        if (data.kind === "code" && data.code === code && data.status === "open") return { id: id.split("/")[1], ...data };
      }
      return null;
    },
    async getPartner(companyId, docId) {
      const row = partners.get(key(companyId, docId));
      return row ? { id: docId, ...row } : null;
    },
    async setPartner(companyId, docId, data) {
      const next = { ...data };
      delete next.id;
      partners.set(key(companyId, docId), next);
    },
    async listPartners(companyId) {
      const out = [];
      for (const [id, data] of partners) if (id.startsWith(companyId + "/")) out.push({ id: id.split("/")[1], ...data });
      return out;
    },
    async getJob(id) { const row = jobs.get(id); return row ? { id, ...row } : null; },
    async setJob(id, data) { const next = { ...data }; delete next.id; jobs.set(id, next); },
    async updateJob(id, patch) { jobs.set(id, { ...(jobs.get(id) || {}), ...patch }); },
    async listRequirements() { return requirements.get("job1") || [{ text: "Dial before you dig" }]; },
    async listDocuments() { return documents.get("job1") || []; },
    async listPhotos(companyId, jobId) { return photoLists.get(companyId + "/" + jobId) || []; },
    async setRequirement(jobId, itemId, data) { requirements.set(jobId + "/" + itemId, data); },
    async setDocument(jobId, docId, data) { documents.set(jobId + "/" + docId, data); },
  };
  return { deps, companies, users, partners, jobs, copies, mail, photoLists, documents, requirements };
}

const north = { name: "Northside Plant", plan: "paid", status: "active", isTest: false, email: "office@north.test" };
const harbor = { name: "Harbor Civil", plan: "paid", status: "active", isTest: false, email: "office@harbor.test" };
const yard = { name: "Yard Demo", plan: "trial", status: "active", isTest: true, email: "preview@example.com" };
const friend = { name: "Friend Co", plan: "friend", status: "active", isTest: false, email: "friend@example.com" };

function world() {
  return memory({
    companies: { north, harbor, yard, friend },
    users: {
      northAdmin: { role: "admin", companyId: "north", email: "admin@north.test" },
      harborAdmin: { role: "admin", companyId: "harbor", email: "admin@harbor.test" },
      yardAdmin: { role: "admin", companyId: "yard", email: "admin@yard.test" },
      friendAdmin: { role: "admin", companyId: "friend", email: "admin@friend.test" },
      northCrew: { role: "operator", companyId: "north", email: "crew@north.test" },
    },
    jobs: { job1: job() },
  });
}

test("a real company cannot link to a TEST or FRIEND company", () => {
  assert.equal(linkClassesAllowed(north, harbor).ok, true);
  assert.equal(linkClassesAllowed(north, yard).reason, "test-real");
  assert.equal(linkClassesAllowed(friend, north).reason, "test-real");
  assert.equal(linkClassesAllowed(yard, friend).ok, true);
  assert.equal(companyKind(yard), "test");
  assert.equal(companyKind(friend), "friend");
});

test("the shared job omits notes, staff, money, and customer or PO unless ticked", () => {
  const hidden = buildShare(job(), {
    address: true, schedule: true, scope: true, siteContact: true, requirements: true,
    swms: true, induction: true, customer: false, po: false, message: "Spoil stays on site",
  }, { requirements: [{ text: "Dial before you dig" }] });
  const text = JSON.stringify(hidden);
  assert.equal(text.includes(SECRET_NOTE), false);
  assert.equal(text.includes(CREW), false);
  assert.equal(text.includes("Alex Office"), false);
  assert.equal(text.includes(String(AMOUNT)), false);
  assert.equal(text.includes(CUSTOMER), false);
  assert.equal(text.includes(PO), false);
  assert.equal(hidden.share.address, "14 Wharf Rd, Pinkenba");
  assert.equal(hidden.share.date, "2026-11-29");
  assert.equal(hidden.share.window, "7am-11am");
  assert.equal(hidden.share.scope, "Excavate for the garage slab");
  assert.equal(hidden.share.message, "Spoil stays on site");
  assert.equal(hidden.share.contactName, "Sam Builder");
  assert.equal(hidden.share.requirements[0].text, "Dial before you dig");
  assert.equal(hidden.share.swmsRequired, true);
  const shown = buildShare(job(), { customer: true, po: true });
  assert.equal(shown.share.customerName, CUSTOMER);
  assert.equal(shown.share.po, PO);
  assert.equal(JSON.stringify(shown).includes(SECRET_NOTE), false);
});

test("the price is optional and lives on its own record", () => {
  assert.deepEqual(normalisePrice(null), { ok: true, mode: "quote", amount: null, label: "To be quoted" });
  assert.equal(normalisePrice({ mode: "agreed", amount: 1200 }).amount, 1200);
  assert.equal(normalisePrice({ mode: "agreed", amount: -1 }).ok, false);
  const row = priceDoc("of1", "north", normalisePrice(undefined), "2026-11-29T01:00:00.000Z");
  assert.equal(row.kind, "price");
  assert.equal(row.mode, "quote");
  assert.equal(row.amount, null);
});

test("selected files must already belong to the sender job", () => {
  const path = "tenants/north/jobs/job1/documents/d1";
  const built = buildShare(job(), { documents: true, documentIds: ["d1"], photos: true }, {
    documents: [
      { id: "d1", name: "Site plan.pdf", storagePath: path },
      { id: "d2", name: "Other.pdf", storagePath: "tenants/harbor/jobs/job9/documents/d2" },
    ],
    photos: [{ id: "p1", path: "tenants/north/jobs/job1/photos/p1" }],
  });
  assert.deepEqual(built.files.map(file => file.id), ["d1", "p1"]);
});

test("linking a TEST company to a real one writes nothing", async () => {
  const box = world();
  const code = await handleCreateConnectCode(box.deps, { uid: "northAdmin" });
  assert.equal(code.ok, true);
  const refused = await handleRequestLink(box.deps, { uid: "yardAdmin", code: code.code });
  assert.equal(refused.reason, "test-real");
  const links = [...box.partners.values()].filter(row => row.kind === "link");
  assert.equal(links.length, 0);
  const byEmail = await handleRequestLink(box.deps, { uid: "yardAdmin", email: "admin@north.test" });
  assert.equal(byEmail.reason, "test-real");
  assert.equal([...box.partners.values()].filter(row => row.kind === "link").length, 0);
});

test("an unknown admin email shows the trial link and does not email unless the switch is on", async () => {
  const off = world();
  const held = await handleRequestLink(off.deps, { uid: "northAdmin", email: "callup932+new@example.com" });
  assert.equal(held.reason, "not-on-callup");
  assert.equal(held.invite.url, TRIAL_SIGNUP_URL);
  assert.equal(held.invite.emailed, false);
  assert.equal(off.mail.length, 0);

  const on = world();
  on.deps.env = { NODE_TEST_CONTEXT: "1", INVITE_EMAIL_ENABLED: "true", INVITE_EMAIL_ALLOW_TO: "callup932+" };
  on.deps.allowLiveMail = true;
  const sent = await handleRequestLink(on.deps, { uid: "northAdmin", email: "callup932+new@example.com" });
  assert.equal(sent.invite.emailed, true);
  assert.deepEqual(on.mail[0].to, ["callup932+new@example.com"]);

  const blocked = world();
  blocked.deps.env = { NODE_TEST_CONTEXT: "1", INVITE_EMAIL_ENABLED: "true" };
  blocked.deps.allowLiveMail = true;
  const no = await handleRequestLink(blocked.deps, { uid: "northAdmin", email: "person@realco.test" });
  assert.equal(no.invite.emailed, false);
  assert.equal(blocked.mail.length, 0);

  const testCo = inviteMailPlan({
    to: "callup932+new@example.com", fromName: "Yard", env: { INVITE_EMAIL_ENABLED: "true" }, allowLiveMail: true, senderIsTest: true,
  });
  assert.equal(testCo.emailReason, "test-company");
  assert.equal(testCo.payload, undefined);
});

test("a declined job can be sent to another company, and the price stays off the job", async () => {
  const box = world();
  box.photoLists.set("north/job1", [{ id: "p1", path: "tenants/north/jobs/job1/photos/p1" }]);
  box.documents.set("job1", [{ id: "d1", name: "Site plan.pdf", storagePath: "tenants/north/jobs/job1/documents/d1" }]);
  const linked = await handleRequestLink(box.deps, { uid: "northAdmin", email: "admin@harbor.test" });
  assert.equal(linked.status, "pending");
  const accepted = await handleRespondLink(box.deps, { uid: "harborAdmin", linkId: linked.linkId, accept: true });
  assert.equal(accepted.status, "active");
  const sent = await handleSendJob(box.deps, {
    uid: "northAdmin",
    jobId: "job1",
    toCompanyId: "harbor",
    include: { address: true, schedule: true, scope: true, photos: true, documents: true, documentIds: ["d1"], customer: false, po: false, price: { mode: "quote" } },
  });
  assert.equal(sent.ok, true);
  const offer = box.partners.get("harbor/offer_" + sent.offerId);
  assert.equal(JSON.stringify(offer).includes(CUSTOMER), false);
  assert.equal(JSON.stringify(offer).includes(PO), false);
  assert.equal(JSON.stringify(offer).includes(SECRET_NOTE), false);
  assert.equal(JSON.stringify(offer).includes(CREW), false);
  const price = box.partners.get("harbor/price_" + sent.offerId);
  assert.equal(price.kind, "price");
  assert.equal(price.mode, "quote");
  assert.equal(box.jobs.get("job1").poAmount, AMOUNT);
  const declined = await handleRespondOffer(box.deps, { uid: "harborAdmin", offerId: sent.offerId, accept: false, reason: "Crew is booked" });
  assert.equal(declined.status, "declined");
  const again = await handleSendJob(box.deps, {
    uid: "northAdmin", jobId: "job1", toCompanyId: "harbor", include: { scope: true, price: { mode: "agreed", amount: 450 } },
  });
  assert.equal(again.ok, true);
  assert.notEqual(again.offerId, sent.offerId);
  assert.equal(box.partners.get("harbor/price_" + again.offerId).amount, 450);
  assert.equal(box.partners.get("harbor/offer_" + sent.offerId).status, "declined");
  assert.equal(box.jobs.get("job1").poAmount, AMOUNT);
});

test("decline lets the sender try another company, and accept copies files onto a clean job", async () => {
  const box = world();
  box.companies.set("other", { name: "Other Civil", plan: "paid", status: "active", isTest: false });
  box.users.set("otherAdmin", { role: "admin", companyId: "other", email: "admin@other.test" });
  const first = await handleRequestLink(box.deps, { uid: "northAdmin", email: "admin@harbor.test" });
  await handleRespondLink(box.deps, { uid: "harborAdmin", linkId: first.linkId, accept: true });
  const second = await handleRequestLink(box.deps, { uid: "northAdmin", email: "admin@other.test" });
  await handleRespondLink(box.deps, { uid: "otherAdmin", linkId: second.linkId, accept: true });
  box.photoLists.set("north/job1", [{ id: "p1", path: "tenants/north/jobs/job1/photos/p1" }]);
  const sent = await handleSendJob(box.deps, {
    uid: "northAdmin", jobId: "job1", toCompanyId: "harbor", include: { scope: true, photos: true, customer: false, po: false },
  });
  await handleRespondOffer(box.deps, { uid: "harborAdmin", offerId: sent.offerId, accept: false, reason: "Not our work" });
  const resent = await handleSendJob(box.deps, {
    uid: "northAdmin", jobId: "job1", toCompanyId: "other", include: { scope: true, customer: true, po: true, photos: true, price: { mode: "agreed", amount: 800 } },
  });
  assert.equal(resent.ok, true);
  const taken = await handleRespondOffer(box.deps, { uid: "otherAdmin", offerId: resent.offerId, accept: true });
  assert.equal(taken.status, "accepted");
  const created = [...box.jobs.entries()].find(([id]) => id !== "job1");
  assert.ok(created, "receiver job");
  const [id, row] = created;
  assert.equal(row.companyId, "other");
  assert.equal(row.tenantId, "other");
  assert.equal(row.client, CUSTOMER);
  assert.equal(row.po, PO);
  assert.equal(row.notes, "");
  assert.deepEqual(row.assigned, []);
  assert.deepEqual(row.assignedNames, []);
  assert.equal(row.poAmount, undefined);
  assert.equal(row.invoiceAmount, undefined);
  assert.equal(row.quoteAmount, undefined);
  assert.equal(JSON.stringify(row).includes(CREW), false);
  assert.equal(JSON.stringify(row).includes(SECRET_NOTE), false);
  assert.equal(box.copies.length, 1);
  assert.equal(box.copies[0].to.startsWith("tenants/other/jobs/" + id + "/photos/"), true);
  assert.equal(box.jobs.get("job1").companyId, "north");
});

test("sync copies status, dates and completion photos, and never crew names", async () => {
  const box = world();
  box.jobs.set("recv1", {
    id: "recv1",
    companyId: "harbor",
    status: "Booked",
    date: "2026-11-29",
    time: "07:00",
    durationHrs: 4,
    assigned: ["h1"],
    assignedNames: ["Harbor Crew"],
    completedByName: "Harbor Crew",
    notes: "receiver private",
    seededPhotos: ["tenants/harbor/jobs/recv1/photos/p1"],
    subcontract: { role: "receiver", offerId: "of123456", senderJobId: "job1", senderCompanyId: "north", fromCompanyId: "north" },
  });
  box.partners.set("north/offer_of123456", {
    kind: "offer", offerId: "of123456", role: "sender", status: "accepted", companyId: "north",
  });
  box.photoLists.set("harbor/recv1", [
    { path: "tenants/harbor/jobs/recv1/photos/p1" },
    { path: "tenants/harbor/jobs/recv1/photos/done1" },
  ]);
  const before = box.jobs.get("recv1");
  const after = { ...before, status: "Done", date: "2026-11-30", time: "08:30", durationHrs: 5, assignedNames: ["Harbor Crew", "Second"] };
  const result = await handleJobSync(box.deps, { jobId: "recv1", before, after });
  assert.equal(result.action, "mirror");
  assert.equal(result.photos, 1);
  const sender = box.jobs.get("job1");
  assert.equal(sender.status, "Done");
  assert.equal(sender.date, "2026-11-30");
  assert.equal(sender.time, "08:30");
  assert.deepEqual(sender.assignedNames, [CREW]);
  assert.equal(JSON.stringify(sender.subcontract).includes("Harbor Crew"), false);
  assert.equal(sender.subcontractPhotos[0].path, "tenants/north/jobs/job1/photos/done1");
  assert.equal(sender.subcontractPhotos[0].source, "tenants/harbor/jobs/recv1/photos/done1");
  assert.equal(box.copies[0].from.includes("/photos/p1"), false);
});

test("the send, incoming and accepted screens hide the other company's crew", () => {
  const view = sendJobView(job());
  assert.equal(JSON.stringify(view).includes(SECRET_NOTE), false);
  assert.equal(JSON.stringify(view).includes(CREW), false);
  assert.equal(JSON.stringify(view).includes(String(AMOUNT)), false);
  const html = sendScreenHtml({ job: job(), companies: [{ id: "harbor", name: "Harbor Civil" }], files: [{ id: "d1", name: "Site plan.pdf" }] });
  assert.match(html, /data-subcontract="send"/);
  assert.match(html, /To be quoted/);
  assert.match(html, /name="customer" >/);
  assert.match(html, /name="po" >/);
  assert.match(html, /name="address" checked>/);
  assert.equal(html.includes(SECRET_NOTE), false);
  assert.equal(html.includes(CREW), false);
  assert.equal(html.includes(String(AMOUNT)), false);
  const offer = displayOffer({
    offerId: "of1", role: "receiver", status: "pending", fromCompanyName: "Northside Plant",
    assignedNames: ["Harbor Crew"], completedByName: "Harbor Crew", notes: SECRET_NOTE,
    share: { address: "14 Wharf Rd", scope: "Excavate", date: "2026-11-29" },
  }, { mode: "quote", label: "To be quoted" });
  const incoming = incomingScreenHtml({ offers: [offer] });
  assert.match(incoming, /data-subcontract="incoming"/);
  assert.match(incoming, /Accept/);
  assert.equal(incoming.includes("Harbor Crew"), false);
  assert.equal(incoming.includes(CUSTOMER), false);
  assert.equal(incoming.includes(PO), false);
  const accepted = acceptedScreenHtml(displayOffer({
    offerId: "of2", role: "receiver", status: "accepted", fromCompanyName: "Northside Plant",
    receiverStatus: "In progress", receiverDate: "2026-11-30", receiverPhotos: ["tenants/north/jobs/job1/photos/done1.jpg"],
    assignedNames: ["Harbor Crew"], share: { address: "14 Wharf Rd", scope: "Excavate" },
  }, priceDoc("of2", "harbor", { mode: "quote", amount: null, label: "To be quoted" }, "t")));
  assert.match(accepted, /data-subcontract="accepted"/);
  assert.match(accepted, /In progress/);
  assert.match(accepted, /done1\.jpg/);
  assert.match(accepted, /does not see your crew names/);
  assert.equal(accepted.includes("Harbor Crew"), false);
});

test("the customer tick defaults off in the send form", () => {
  const form = {
    company: { value: "harbor" },
    message: { value: "Hello" },
    priceMode: { value: "quote" },
    amount: { value: "" },
    querySelector(sel) { return this[sel.replace("[name=", "").replace("]", "")] || null; },
    querySelectorAll() { return []; },
  };
  form.address = { checked: true };
  form.schedule = { checked: true };
  form.scope = { checked: true };
  form.siteContact = { checked: false };
  form.requirements = { checked: false };
  form.photos = { checked: true };
  form.swms = { checked: false };
  form.induction = { checked: false };
  form.customer = { checked: false };
  form.po = { checked: false };
  const body = readSendForm(form);
  assert.equal(body.include.customer, false);
  assert.equal(body.include.po, false);
  assert.equal(body.price.mode, "quote");
});

test("the shell, rules, indexes and deploy notes name this change", () => {
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v212-photo-restore-verify/);
  assert.match(sw, /features\/subcontract\.js/);
  const rules = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
  const block = rules.slice(rules.indexOf("match /companies/{companyId}/partners/{docId}"));
  assert.match(block, /allow create, update, delete: if false/);
  assert.ok(block.indexOf("match /{document=**}") < 1200, "partners rules stay small");
  const idx = JSON.parse(readFileSync(new URL("../firestore.indexes.json", import.meta.url), "utf8"));
  const hit = idx.indexes.find(row => row.collectionGroup === "partners" && row.queryScope === "COLLECTION_GROUP");
  assert.ok(hit);
  assert.ok(hit.fields.some(field => field.fieldPath === "kind"));
  assert.ok(hit.fields.some(field => field.fieldPath === "code"));
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  for (const name of ["createConnectCode", "requestCompanyLink", "respondCompanyLink", "sendSubcontractJob", "respondSubcontractJob", "subcontractJobSync"]) {
    assert.match(index, new RegExp(name));
  }
  assert.match(index, /export const inboundEmailWebhook/);
  const migration = readFileSync(new URL("../MIGRATION.md", import.meta.url), "utf8");
  assert.match(migration, /callup-shell-v212-photo-restore-verify/);
  assert.match(migration, /firestore:rules --dry-run/);
  assert.match(migration, /inboundEmailWebhook/);
  assert.match(migration, /\.env\.heartwood-9f37f/);
  assert.match(migration, /functions:subcontractJobSync/);
});
