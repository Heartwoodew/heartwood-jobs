// Subcontract rules and functions against the local emulators only.
// Fake companies. Does not touch heartwood-9f37f and does not send email.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { depsFromFirestore, handleJobSync, handleRequestLink, handleRespondOffer, handleSendJob } from "../functions/subcontract.js";

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || "";
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(firestoreHost)) {
  console.error("Refusing subcontract emulator test without the local Firestore emulator.");
  process.exit(1);
}

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
if (!getApps().length) initializeApp({ projectId: "demo-subcontract", storageBucket: "demo-subcontract.appspot.com" });
const adminDb = getFirestore();

const BRAVO = "bravoAdmin";
const CREW = "bravoCrew";
const MANAGER = "bravoManager";
const ACME = "acmeAdmin";
const YARD = "yardAdmin";
let env;

function db(uid, token) { return env.authenticatedContext(uid, token || {}).firestore(); }

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-subcontract",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const root = ctx.firestore();
    await setDoc(doc(root, "users/" + BRAVO), { role: "admin", name: "Bea", companyId: "bravo", tenantId: "bravo", email: "admin@bravo.test" });
    await setDoc(doc(root, "users/" + CREW), { role: "operator", name: "Sam Crew", companyId: "bravo", tenantId: "bravo", email: "crew@bravo.test" });
    await setDoc(doc(root, "users/" + MANAGER), { role: "manager", name: "Mo", companyId: "bravo", tenantId: "bravo", email: "mo@bravo.test" });
    await setDoc(doc(root, "users/" + ACME), { role: "admin", name: "Ada", companyId: "acme", tenantId: "acme", email: "admin@acme.test" });
    await setDoc(doc(root, "users/" + YARD), { role: "admin", name: "Yan", companyId: "yard", tenantId: "yard", email: "admin@yard.test" });
    const billing = { provider: null, status: "not-configured", stripeCustomerId: null, stripeSubscriptionId: null };
    await setDoc(doc(root, "companies/bravo"), { name: "Bravo Civil", status: "active", plan: "paid", isTest: false, email: "office@bravo.test", billing });
    await setDoc(doc(root, "companies/acme"), { name: "Acme Plant", status: "active", plan: "paid", isTest: false, email: "office@acme.test", billing });
    await setDoc(doc(root, "companies/yard"), { name: "Yard Demo", status: "active", plan: "trial", isTest: true, email: "preview@example.com", billing });
    await setDoc(doc(root, "companies/bravo/partners/price_secret"), {
      kind: "price", offerId: "secret", companyId: "bravo", mode: "agreed", amount: 4400, label: "Agreed",
    });
    await setDoc(doc(root, "companies/bravo/partners/offer_secret"), {
      kind: "offer", offerId: "secret", companyId: "bravo", role: "sender", status: "pending",
      fromCompanyName: "Bravo Civil", share: { scope: "Hidden from crew" },
    });
  });
});

test.after(async () => { if (env) await env.cleanup(); });

test("crew cannot read prices, another company cannot read the offer, and the phone cannot write", async () => {
  await assertFails(getDoc(doc(db(CREW), "companies/bravo/partners/price_secret")));
  await assertFails(getDoc(doc(db(CREW), "companies/bravo/partners/offer_secret")));
  await assertFails(getDoc(doc(db(MANAGER), "companies/bravo/partners/price_secret")));
  await assertFails(getDoc(doc(db(ACME), "companies/bravo/partners/offer_secret")));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "companies/bravo/partners/price_secret")));
  const seen = await assertSucceeds(getDoc(doc(db(BRAVO), "companies/bravo/partners/price_secret")));
  assert.equal(seen.data().amount, 4400);
  await assertFails(setDoc(doc(db(BRAVO), "companies/bravo/partners/link_client"), { kind: "link", status: "active" }));
  await assertFails(setDoc(doc(db(ACME), "companies/acme/partners/price_planted"), { kind: "price", amount: 1, companyId: "acme" }));
});

test("the function keeps customer, PO, notes, money and crew off the other company unless ticked", async () => {
  const copies = [];
  const deps = depsFromFirestore(adminDb, {
    now: () => new Date("2026-11-29T01:00:00Z"),
    env: {},
    copyFile: async (from, to) => { copies.push({ from, to }); },
    listPhotos: async () => [{ id: "p1", path: "tenants/bravo/jobs/jobbravo/photos/p1" }],
  });
  await adminDb.collection("jobs").doc("jobbravo").set({
    companyId: "bravo", tenantId: "bravo", client: "Coral Homes", po: "PO-4412", poAmount: 9999, invoiceAmount: 50,
    address: "1 Site St", date: "2026-11-29", time: "07:00", durationHrs: 3, description: "Dig the trench",
    notes: "INTERNAL ONLY NOTE", assigned: ["crew1"], assignedNames: ["Sam Crew"], completedByName: "Bea",
  });
  await adminDb.collection("companies").doc("bravo").collection("partners").doc("link_lnbravoacme1").set({
    kind: "link", linkId: "lnbravoacme1", status: "active", companyId: "bravo", otherCompanyId: "acme", otherCompanyName: "Acme Plant", direction: "out",
  });
  await adminDb.collection("companies").doc("acme").collection("partners").doc("link_lnbravoacme1").set({
    kind: "link", linkId: "lnbravoacme1", status: "active", companyId: "acme", otherCompanyId: "bravo", otherCompanyName: "Bravo Civil", direction: "in",
  });
  const hidden = await handleSendJob(deps, {
    uid: BRAVO, jobId: "jobbravo", toCompanyId: "acme",
    include: { address: true, schedule: true, scope: true, customer: false, po: false, photos: true, price: { mode: "quote" } },
  });
  assert.equal(hidden.ok, true);
  const offer = (await adminDb.collection("companies").doc("acme").collection("partners").doc("offer_" + hidden.offerId).get()).data();
  const price = (await adminDb.collection("companies").doc("acme").collection("partners").doc("price_" + hidden.offerId).get()).data();
  const packed = JSON.stringify(offer);
  assert.equal(packed.includes("Coral Homes"), false);
  assert.equal(packed.includes("PO-4412"), false);
  assert.equal(packed.includes("INTERNAL ONLY NOTE"), false);
  assert.equal(packed.includes("Sam Crew"), false);
  assert.equal(packed.includes("9999"), false);
  assert.equal(price.kind, "price");
  assert.equal(price.mode, "quote");
  assert.equal(price.amount, null);
  await assertFails(getDoc(doc(db(CREW), "companies/bravo/partners/price_" + hidden.offerId)));
  await assertFails(getDoc(doc(db(BRAVO), "companies/acme/partners/offer_" + hidden.offerId)));
  const senderJob = (await adminDb.collection("jobs").doc("jobbravo").get()).data();
  assert.equal(senderJob.poAmount, 9999);
  assert.equal(senderJob.notes, "INTERNAL ONLY NOTE");

  const shown = await handleSendJob(deps, {
    uid: BRAVO, jobId: "jobbravo", toCompanyId: "acme",
    include: { customer: true, po: true, scope: true },
  });
  assert.equal(shown.reason, "already-open");
  await handleRespondOffer(deps, { uid: ACME, offerId: hidden.offerId, accept: false, reason: "Wrong week" });
  const resent = await handleSendJob(deps, {
    uid: BRAVO, jobId: "jobbravo", toCompanyId: "acme",
    include: { customer: true, po: true, scope: true, photos: true, price: { mode: "agreed", amount: 800 } },
  });
  assert.equal(resent.ok, true, JSON.stringify(resent));
  const accepted = await handleRespondOffer(deps, { uid: ACME, offerId: resent.offerId, accept: true });
  assert.equal(accepted.status, "accepted");
  const created = await adminDb.collection("jobs").doc(accepted.receiverJobId).get();
  const row = created.data();
  assert.equal(row.companyId, "acme");
  assert.equal(row.tenantId, "acme");
  assert.equal(row.client, "Coral Homes");
  assert.equal(row.po, "PO-4412");
  assert.equal(row.notes, "");
  assert.deepEqual(row.assignedNames, []);
  assert.equal(row.poAmount, undefined);
  assert.equal(row.invoiceAmount, undefined);
  assert.equal(JSON.stringify(row).includes("Sam Crew"), false);
  assert.equal(copies.length, 1);
  assert.equal(copies[0].to.startsWith("tenants/acme/jobs/" + accepted.receiverJobId + "/photos/"), true);
  const stillBravo = await adminDb.collection("jobs").doc("jobbravo").get();
  assert.equal(stillBravo.data().companyId, "bravo");
});

test("a TEST company cannot link to a real company", async () => {
  const deps = depsFromFirestore(adminDb, { now: () => new Date("2026-11-29T01:00:00Z"), env: { INVITE_EMAIL_ENABLED: "true" }, allowLiveMail: true, sendMail: async () => { throw new Error("mail"); } });
  const before = (await adminDb.collection("companies").doc("yard").collection("partners").get()).size;
  const refused = await handleRequestLink(deps, { uid: YARD, email: "admin@bravo.test" });
  assert.equal(refused.reason, "test-real");
  const after = (await adminDb.collection("companies").doc("yard").collection("partners").get()).size;
  assert.equal(after, before);
});

test("sync writes status, the new date and the completion photo, not the receiver crew", async () => {
  const copies = [];
  const deps = depsFromFirestore(adminDb, {
    now: () => new Date("2026-11-29T02:00:00Z"),
    copyFile: async (from, to) => { copies.push({ from, to }); },
    listPhotos: async () => [
      { path: "tenants/acme/jobs/recvemu/photos/p1" },
      { path: "tenants/acme/jobs/recvemu/photos/done1" },
    ],
  });
  await adminDb.collection("jobs").doc("recvemu").set({
    companyId: "acme", status: "Booked", date: "2026-11-29", assignedNames: ["Ada Crew"], completedByName: "Ada Crew",
    seededPhotos: ["tenants/acme/jobs/recvemu/photos/p1"],
    subcontract: { role: "receiver", offerId: "ofemu123456", senderJobId: "jobbravo", senderCompanyId: "bravo", fromCompanyId: "bravo" },
  });
  const before = (await adminDb.collection("jobs").doc("recvemu").get()).data();
  const result = await handleJobSync(deps, {
    jobId: "recvemu",
    before,
    after: { ...before, status: "Done", date: "2026-11-30", assignedNames: ["Ada Crew", "Second"] },
  });
  assert.equal(result.action, "mirror");
  assert.equal(result.photos, 1);
  const sender = (await adminDb.collection("jobs").doc("jobbravo").get()).data();
  assert.equal(sender.status, "Done");
  assert.equal(sender.date, "2026-11-30");
  assert.deepEqual(sender.assignedNames, ["Sam Crew"]);
  assert.equal(JSON.stringify(sender).includes("Ada Crew"), false);
  assert.equal(sender.subcontractPhotos[0].source, "tenants/acme/jobs/recvemu/photos/done1");
  assert.equal(copies[0].to, "tenants/bravo/jobs/jobbravo/photos/done1");
});
