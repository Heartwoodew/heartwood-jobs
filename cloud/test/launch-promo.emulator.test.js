// Launch promo counter and rules against the local emulator. Fake data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, Timestamp } from "firebase/firestore";
import { buildCompanyCreate, ownerProfile, validateCompanyInput, trialEnd } from "../../app/features/company.js";
import { claimLaunchPromo, LAUNCH_PROMO_DAYS } from "../functions/billing/launch-promo.js";

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || "";
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(firestoreHost)) {
  console.error("Refusing launch promo test without the local Firestore emulator.");
  process.exit(1);
}

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore, Timestamp: AdminTimestamp } = require("firebase-admin/firestore");

if (!getApps().length) initializeApp({ projectId: "demo-heartwood" });
const adminDb = getFirestore();

let env;
test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-launch-promo-rules",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
});
test.after(async () => { if (env) await env.cleanup(); });

function clientDb(uid) {
  return env.authenticatedContext(uid, { email: uid + "@example.test" }).firestore();
}

const input = validateCompanyInput({
  name: "Promo Civil", legalName: "Promo Civil Pty Ltd", abn: "51 824 753 556",
  address: "1 Test St", phone: "", email: "office@promo.test", accountsEmail: "accounts@promo.test",
  hubdocAddress: "", logoUrl: "",
}).value;

async function seedSignup({ companyId, uid, region = "AU" }) {
  const now = Date.now();
  await adminDb.collection("companies").doc(companyId).set({
    ...buildCompanyCreate({ ...input, region, name: companyId }, {
      companyId, ownerUid: uid, signedUpAt: AdminTimestamp.fromMillis(now),
      trialEndsAt: AdminTimestamp.fromMillis(now + 14 * 86400000), lastActivityAt: AdminTimestamp.fromMillis(now),
    }),
    region,
  });
  await adminDb.collection("users").doc(uid).set({
    ...ownerProfile({ ...input, region }, companyId, "Owner"),
    email: uid + "@example.test",
    jobTitle: "Admin",
    jobTitleId: "earthworks:admin",
  });
}

test("clients can read remaining spots and cannot write the promo counter or claim fields", async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), "promos/launch_first_5"), { id: "launch_first_5", cap: 5, claimed: 2, days: 180 });
  });
  const anon = env.unauthenticatedContext().firestore();
  const shown = await assertSucceeds(getDoc(doc(anon, "promos/launch_first_5")));
  assert.equal(shown.data().claimed, 2);
  await assertFails(setDoc(doc(anon, "promos/launch_first_5"), { claimed: 0 }));
  const owner = clientDb("promo-owner");
  await assertFails(setDoc(doc(owner, "promos/launch_first_5"), { claimed: 0 }));
  await assertFails(getDoc(doc(owner, "launchPromoClaims/acme")));
  const created = buildCompanyCreate(input, {
    companyId: "promo-lock", ownerUid: "promo-owner", signedUpAt: serverTimestamp(),
    trialEndsAt: Timestamp.fromDate(trialEnd(new Date())), lastActivityAt: serverTimestamp(),
  });
  await assertFails(setDoc(doc(owner, "companies/promo-lock"), { ...created, launchPromo: { id: "launch_first_5", slot: 1 } }));
  await assertSucceeds(setDoc(doc(owner, "companies/promo-lock"), created));
  await assertSucceeds(setDoc(doc(owner, "users/promo-owner"), {
    ...ownerProfile(input, "promo-lock", "Pat"), email: "promo-owner@example.test", jobTitle: "Admin", jobTitleId: "earthworks:admin",
  }));
  await assertFails(updateDoc(doc(owner, "companies/promo-lock"), {
    trialEndsAt: Timestamp.fromDate(new Date(Date.now() + LAUNCH_PROMO_DAYS * 86400000)),
    launchPromo: { id: "launch_first_5", slot: 1, days: 180 },
  }));
});

test("signups 1 to 5 mixed AU and US get 6 months free and signup 6 stays on 14 days", async () => {
  await adminDb.collection("promos").doc("launch_first_5").delete().catch(() => {});
  const rows = [
    ["alpha-au", "u-alpha", "AU"],
    ["bravo-us", "u-bravo", "US"],
    ["charlie-au", "u-charlie", "AU"],
    ["delta-us", "u-delta", "US"],
    ["echo-au", "u-echo", "AU"],
    ["foxtrot-us", "u-foxtrot", "US"],
  ];
  const results = [];
  for (const [companyId, uid, region] of rows) {
    await seedSignup({ companyId, uid, region });
    results.push(await claimLaunchPromo({
      db: adminDb,
      uid,
      companyId,
      now: Date.now(),
      timestampFromMillis: ms => AdminTimestamp.fromMillis(ms),
    }));
  }
  for (let i = 0; i < 5; i++) {
    assert.equal(results[i].claimed, true, rows[i][0]);
    assert.equal(results[i].slot, i + 1);
    const snap = await adminDb.collection("companies").doc(rows[i][0]).get();
    const data = snap.data();
    assert.equal(data.launchPromo.slot, i + 1);
    const days = (data.trialEndsAt.toMillis() - data.signedUpAt.toMillis()) / 86400000;
    assert.ok(days > 179 && days < 181, rows[i][0] + " trial days " + days);
  }
  assert.equal(results[5].claimed, false);
  assert.equal(results[5].reason, "full");
  const sixth = (await adminDb.collection("companies").doc("foxtrot-us").get()).data();
  assert.equal(sixth.launchPromo, undefined);
  const sixthDays = (sixth.trialEndsAt.toMillis() - sixth.signedUpAt.toMillis()) / 86400000;
  assert.ok(sixthDays > 13 && sixthDays < 15, "signup 6 stays on the 14-day trial");
  const promo = (await adminDb.collection("promos").doc("launch_first_5").get()).data();
  assert.equal(promo.claimed, 5);
});

test("concurrent claims never grant more than 5 slots", async () => {
  await adminDb.collection("promos").doc("launch_first_5").set({ id: "launch_first_5", cap: 5, claimed: 0, days: 180 });
  const jobs = [];
  for (let i = 0; i < 8; i++) {
    const companyId = "race-" + i;
    const uid = "race-owner-" + i;
    await seedSignup({ companyId, uid, region: i % 2 ? "US" : "AU" });
    jobs.push(claimLaunchPromo({
      db: adminDb, uid, companyId, now: Date.now(),
      timestampFromMillis: ms => AdminTimestamp.fromMillis(ms),
    }));
  }
  const results = await Promise.all(jobs);
  const won = results.filter(row => row.claimed);
  assert.equal(won.length, 5);
  assert.deepEqual(won.map(row => row.slot).sort((a, b) => a - b), [1, 2, 3, 4, 5]);
  const promo = (await adminDb.collection("promos").doc("launch_first_5").get()).data();
  assert.equal(promo.claimed, 5);
});

test("a test company and Heartwood do not consume a founding spot", async () => {
  await adminDb.collection("promos").doc("launch_first_5").set({ id: "launch_first_5", cap: 5, claimed: 0, days: 180 });
  await adminDb.collection("companies").doc("yard").set({
    name: "Yard", ownerUid: "yard-owner", origin: "test", plan: "trial", isTest: true,
    signedUpAt: AdminTimestamp.now(), trialEndsAt: null,
  });
  await adminDb.collection("users").doc("yard-owner").set({ role: "admin", companyId: "yard", tenantId: "yard" });
  const yard = await claimLaunchPromo({ db: adminDb, uid: "yard-owner", companyId: "yard", now: Date.now() });
  assert.equal(yard.ok, false);
  const heartwood = await claimLaunchPromo({ db: adminDb, uid: "hw", companyId: "heartwood", now: Date.now() });
  assert.equal(heartwood.ok, false);
  const promo = (await adminDb.collection("promos").doc("launch_first_5").get()).data();
  assert.equal(promo.claimed, 0);
});
