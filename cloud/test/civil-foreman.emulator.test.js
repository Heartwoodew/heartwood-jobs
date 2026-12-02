// Civil Foreman rules against the local emulator only. Does not touch heartwood-9f37f.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc } from "firebase/firestore";

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || "";
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(firestoreHost)) {
  console.error("Refusing civil foreman emulator test without the local Firestore emulator.");
  process.exit(1);
}

const ADMIN = "civilAdmin";
const CREW = "civilCrew";
const OTHER = "otherAdmin";
let env;

function db(uid) { return env.authenticatedContext(uid, {}).firestore(); }

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-civil-foreman",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const root = ctx.firestore();
    const billing = { provider: null, status: "active", stripeCustomerId: null, stripeSubscriptionId: null };
    await setDoc(doc(root, "companies/civcorp"), { name: "Civcorp", status: "active", plan: "paid", isTest: false, email: "office@civcorp.test", billing });
    await setDoc(doc(root, "companies/otherco"), { name: "Other", status: "active", plan: "paid", isTest: false, email: "office@other.test", billing });
    await setDoc(doc(root, "users/" + ADMIN), { role: "admin", name: "Alex", companyId: "civcorp", tenantId: "civcorp", email: "alex@civcorp.test" });
    await setDoc(doc(root, "users/" + CREW), { role: "operator", name: "Sam", companyId: "civcorp", tenantId: "civcorp", email: "sam@civcorp.test" });
    await setDoc(doc(root, "users/" + OTHER), { role: "admin", name: "Ada", companyId: "otherco", tenantId: "otherco", email: "ada@other.test" });
  });
});

test.after(async () => { if (env) await env.cleanup(); });

test("office can save a subcontractor, crew can read it, and rates are refused", async () => {
  const directory = {
    kind: "directory", companyId: "civcorp", personKind: "subcontractor", company: "Acme Pipes", trade: "Stormwater", plant: "Excavator",
  };
  await assertSucceeds(setDoc(doc(db(ADMIN), "companies/civcorp/foreman/acme"), directory));
  await assertSucceeds(getDoc(doc(db(CREW), "companies/civcorp/foreman/acme")));
  await assertFails(setDoc(doc(db(CREW), "companies/civcorp/foreman/secret"), { kind: "directory", companyId: "civcorp", company: "Nope" }));
  await assertFails(getDoc(doc(db(OTHER), "companies/civcorp/foreman/acme")));
  await assertFails(setDoc(doc(db(ADMIN), "companies/civcorp/foreman/priced"), { kind: "directory", companyId: "civcorp", hourly: 50 }));
  await assertFails(setDoc(doc(db(ADMIN), "companies/civcorp/foremanRates/acme"), { kind: "rates", companyId: "civcorp", hourly: 120 }));
  await assertFails(getDoc(doc(db(CREW), "companies/civcorp/foremanRates/acme")));
});

test("office can save a roster contact and a diary day, and crew cannot write them", async () => {
  const person = { companyId: "civcorp", name: "Nick", role: "Excavator operator", company: "Civcorp", phone: "", notes: "", archived: false };
  await assertSucceeds(setDoc(doc(db(ADMIN), "companies/civcorp/foreman/roster/people/starter-nick"), person));
  await assertSucceeds(getDoc(doc(db(CREW), "companies/civcorp/foreman/roster/people/starter-nick")));
  await assertFails(setDoc(doc(db(CREW), "companies/civcorp/foreman/roster/people/nope"), { ...person, name: "Nope" }));
  await assertFails(getDoc(doc(db(OTHER), "companies/civcorp/foreman/roster/people/starter-nick")));
  await assertFails(setDoc(doc(db(ADMIN), "companies/civcorp/foreman/roster/people/priced"), { ...person, email: "nick@site.test" }));
  await assertFails(setDoc(doc(db(ADMIN), "companies/civcorp/foreman/settings/people/stray"), person));
  const day = { companyId: "civcorp", jobId: "job1", date: "2026-12-02", notes: "Slab T06", rows: [{ name: "Nick", role: "Excavator operator", company: "Civcorp", start: "07:00", finish: "15:30", breakMinutes: 30, did: "Trim" }] };
  await assertSucceeds(setDoc(doc(db(ADMIN), "companies/civcorp/foreman/diary/days/job1_2026-12-02"), day));
  const seen = await assertSucceeds(getDoc(doc(db(CREW), "companies/civcorp/foreman/diary/days/job1_2026-12-02")));
  assert.equal(seen.data().notes, "Slab T06");
  await assertFails(setDoc(doc(db(CREW), "companies/civcorp/foreman/diary/days/job1_2026-12-02"), day));
  await assertFails(setDoc(doc(db(ADMIN), "companies/civcorp/foreman/diary/days/job1_2026-12-03"), { ...day, date: "2026-12-02" }));
  await assertFails(getDoc(doc(db(OTHER), "companies/civcorp/foreman/diary/days/job1_2026-12-02")));
  await assertSucceeds(deleteDoc(doc(db(ADMIN), "companies/civcorp/foreman/roster/people/starter-nick")));
  await assertFails(deleteDoc(doc(db(CREW), "companies/civcorp/foreman/diary/days/job1_2026-12-02")));
});

test("an admin can turn Civil Foreman mode on for that company only", async () => {
  await assertSucceeds(setDoc(doc(db(ADMIN), "companies/civcorp/foreman/settings"), {
    kind: "settings", companyId: "civcorp", enabled: true,
  }));
  const seen = await assertSucceeds(getDoc(doc(db(CREW), "companies/civcorp/foreman/settings")));
  assert.equal(seen.data().enabled, true);
  await assertFails(setDoc(doc(db(OTHER), "companies/civcorp/foreman/settings"), {
    kind: "settings", companyId: "civcorp", enabled: true,
  }));
});
