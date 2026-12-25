// Heartwood crew must not read or list another company's clients. Fake data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
const OP = "op1";
const BOP = "bOp";
let env;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-clients-isolation",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/" + OP), { role: "operator", name: "Sam" });
    await setDoc(doc(d, "users/" + BOP), { role: "operator", name: "Bo", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "users/" + ALEX), { role: "admin", name: "Alex" });
    await setDoc(doc(d, "companies/bravo"), { name: "Bravo", isTest: true, status: "active" });
    await setDoc(doc(d, "clients/orbit-homes"), { name: "Orbit Homes", companyId: "heartwood", contacts: [{ name: "Pat", mobile: "0400111222" }] });
    await setDoc(doc(d, "clients/legacy-hw"), { name: "Legacy Heartwood", contacts: [] });
    await setDoc(doc(d, "clients/bravo_secret"), { name: "Bravo Secret", companyId: "bravo", tenantId: "bravo", contacts: [{ name: "Hidden", mobile: "0499999999" }] });
  });
});
test.after(async () => { if (env) await env.cleanup(); });
const db = uid => env.authenticatedContext(uid).firestore();

test("Heartwood crew can read Heartwood clients and cannot read Bravo clients", async () => {
  const op = db(OP);
  await assertSucceeds(getDoc(doc(op, "clients/orbit-homes")));
  await assertSucceeds(getDoc(doc(op, "clients/legacy-hw")));
  await assertFails(getDoc(doc(op, "clients/bravo_secret")));
  const listed = await assertSucceeds(getDocs(query(collection(op, "clients"), where("companyId", "==", "heartwood"))));
  assert.deepEqual(listed.docs.map(d => d.id), ["orbit-homes"]);
  await assertFails(getDocs(collection(op, "clients")));
  await assertFails(getDocs(query(collection(op, "clients"), where("companyId", "==", "bravo"))));
});

test("Bravo crew cannot read Heartwood clients, and Heartwood admin cannot rewrite a Bravo client", async () => {
  await assertFails(getDoc(doc(db(BOP), "clients/orbit-homes")));
  await assertSucceeds(getDoc(doc(db(BOP), "clients/bravo_secret")));
  await assertFails(updateDoc(doc(db(ALEX), "clients/bravo_secret"), { name: "Taken" }));
  await assertSucceeds(updateDoc(doc(db(ALEX), "clients/orbit-homes"), { name: "Orbit Homes" }));
});

test("quote rates reject a javascript Maps URL", async () => {
  const alex = db(ALEX);
  await assertFails(setDoc(doc(alex, "meta/quoteRates"), { yardMapsUrl: "javascript:alert(1)" }, { merge: true }));
  await assertSucceeds(setDoc(doc(alex, "meta/quoteRates"), { yardMapsUrl: "https://maps.app.goo.gl/w4AX7X6VtPtqH75S7" }, { merge: true }));
});
