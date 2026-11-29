// Builder email and hipages pickup against the Firestore emulator. Admin SDK, fake data only.
// Runs only under firebase emulators:exec with project demo-heartwood.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc } from "firebase/firestore";
import { handleInboundWebhook, resendSignatureFor, saveInboundDecision } from "../functions/inbound-email.js";
import { createBuilderStore } from "../functions/builder-store.js";

const host = process.env.FIRESTORE_EMULATOR_HOST || "";
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) {
  console.error("Refusing to run without the local Firestore emulator.");
  process.exit(1);
}
const req = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp, getApps } = req("firebase-admin/app");
const { getFirestore } = req("firebase-admin/firestore");
if (!getApps().length) initializeApp({ projectId: "demo-heartwood" });
const db = getFirestore();

const SECRET = "whsec_" + Buffer.from("builder-emulator-secret-32bytes!").toString("base64");
const NOW = Date.parse("2026-11-29T01:00:00Z");
const LOCAL = "heartwood-abcd2345";
const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";

function signed(event) {
  const rawBody = JSON.stringify(event);
  const timestamp = String(Math.floor(NOW / 1000));
  const sig = resendSignatureFor({ id: "msg_em_1", timestamp, rawBody, secret: SECRET });
  return { rawBody, headers: { "svix-id": "msg_em_1", "svix-timestamp": timestamp, "svix-signature": `v1,${sig}` } };
}

async function send(data) {
  return handleInboundWebhook({
    now: NOW,
    secret: SECRET,
    today: "2026-11-29",
    findRoute: async local => local === LOCAL ? { companyId: "heartwood" } : null,
    loadSupervisors: async () => ({}),
    builderStore: createBuilderStore(db, { now: () => NOW }),
    saveResult: decision => saveInboundDecision(db, null, decision),
    ...signed({ type: "email.received", data: { to: [`${LOCAL}@inbound.callupapp.com.au`], ...data } }),
  });
}

const DETAILS = `Sample Customer  Sunnybank, 4109
0412 345 678
sample.customer@example.com
Category: Concreting
Description: Remove an old slab
Where is the job?: Back yard
Budget: $5,000
`;

test("builder mail lands in inbox once, matched to the job by PO", async () => {
  await db.collection("jobs").doc("em-job-1").set({ po: "654321/900/02", address: "9 Wattle Street", companyId: "heartwood", date: "2026-12-01" });
  await db.collection("jobs").doc("em-other").set({ po: "654321/900/02", address: "Other", companyId: "acme" });
  const data = { email_id: "em_orbit_1", from: "Pat <pat@orbithomes.com.au>", subject: "Purchase order J654321", text: "Spoil please.", message_id: "<em1@orbit>", created_at: "2026-11-28T22:00:00.000Z" };
  const first = await send(data);
  assert.equal(first.body.kind, "builder-inbox");
  const row = (await db.collection("inbox").doc("em_orbit_1").get()).data();
  assert.deepEqual(row.jobIds, ["em-job-1"]);
  assert.equal(row.read, false);
  assert.equal(row.builder, "Orbit");
  assert.equal((await send(data)).body.kind, "duplicate");
  assert.equal((await send({ ...data, email_id: "em_orbit_2" })).body.kind, "duplicate");
  const all = await db.collection("inbox").where("messageId", "in", ["em_orbit_1", "em_orbit_2"]).get();
  assert.equal(all.size, 1);
});

test("a lot and street email finds the job from recent dates", async () => {
  await db.collection("jobs").doc("em-job-2").set({ po: "", address: "Lot 33 Banksia Crescent, Test Park", companyId: "heartwood", date: "2026-12-05" });
  const out = await send({ email_id: "em_lot_1", from: "pat@torsionbuilt.au", subject: "Site clean instruction", text: "Please clean Lot 33 Banksia Crescent.", message_id: "<em2@t>", created_at: "2026-11-28T22:00:00.000Z" });
  assert.equal(out.body.kind, "builder-inbox");
  assert.deepEqual((await db.collection("inbox").doc("em_lot_1").get()).data().jobIds, ["em-job-2"]);
});

test("hipages: lead, accepted job (create only), phone dedupe, hired note", async () => {
  const hp = { from: "hipages <support@mg.hipages.com.au>", created_at: "2026-11-27T01:00:00.000Z" };
  await send({ ...hp, email_id: "em_lead_1", subject: "New Job: Concreting job in Sunnybank 4109", text: "Job ID: 7654321 Sample can you help Sample from Sunnybank", message_id: "<l1@hp>" });
  const acc = { ...hp, email_id: "em_acc_1", subject: "hipages Job Details - Sample", text: DETAILS, message_id: "<a1@hp>", created_at: "2026-11-28T03:00:00.000Z" };
  assert.equal((await send(acc)).body.kind, "hipages-job");
  const job = (await db.collection("jobs").doc("hp7654321").get()).data();
  assert.equal(job.source, "hipages");
  assert.equal(job.companyId, "heartwood");
  assert.equal(job.date, "");
  assert.equal(JSON.stringify(job).includes("5,000"), false);
  assert.ok(job.createdAt.toDate instanceof Function);
  // Edit the job; a second accepted email must not overwrite it.
  await db.collection("jobs").doc("hp7654321").update({ client: "edited by office" });
  assert.equal((await send({ ...acc, email_id: "em_acc_2", message_id: "<a2@hp>" })).body.kind, "builder-skipped");
  assert.equal((await db.collection("jobs").doc("hp7654321").get()).data().client, "edited by office");
  const hired = { ...hp, email_id: "em_hired_1", subject: "Great news - has hired you for their job", text: "Great news! Sample Customer from Sunnybank 4109 has hired you for their job.", message_id: "<h1@hp>", created_at: "2026-11-29T00:00:00.000Z" };
  assert.equal((await send(hired)).body.kind, "hipages-note");
  assert.match((await db.collection("jobs").doc("hp7654321").get()).data().notes, /Hired on hipages 29\/11\/2026 10:00 AEST/);
  assert.equal((await send({ ...hired, email_id: "em_hired_2", message_id: "<h2@hp>" })).body.kind, "builder-skipped");
  assert.equal(((await db.collection("jobs").doc("hp7654321").get()).data().notes.match(/Hired on hipages/g) || []).length, 1);
});

test("the record of builder mail is not readable from the app", async () => {
  const env = await initializeTestEnvironment({ projectId: "demo-heartwood", firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") } });
  try {
    await assertFails(getDoc(doc(env.authenticatedContext(ALEX).firestore(), "companies/heartwood/builderMail/em_lead_1")));
  } finally {
    await env.cleanup();
  }
});
