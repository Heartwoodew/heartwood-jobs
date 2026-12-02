// Dumped weight is on the job, which assigned crew can read. It is not money.
// Receipt dollar amounts stay on the receipt. Crew still cannot read someone else's receipt.
// Loads cloud/firestore.production.rules only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
const PATRICK = "R7t41e54Ykcdk9WPdVZnDd697iI2";
const OP = "op1";
const OTHER = "op2";

let env;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-dump-weight",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/op1"), { role: "operator", name: "Sam" });
    await setDoc(doc(db, "users/op2"), { role: "operator", name: "Pat" });
    await setDoc(doc(db, "users/bAdm"), { role: "admin", name: "Bea", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(db, "users/bOp"), { role: "operator", name: "Bo", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(db, "companies/bravo"), { name: "Bravo", status: "active", plan: "paid", billing: { status: "active" } });
    await setDoc(doc(db, "jobs/hwclean"), {
      companyId: "heartwood", type: "clean", status: "Scheduled", assigned: [OP],
      dumpedWeight: {
        tonnes: 4.5, receiptCount: 1, unreadCount: 0, updatedAt: "2026-12-02T00:00:00.000Z",
        lines: [{ id: "r1", supplier: "Remondis", weightTonnes: 4.5, confidence: 0.8, unread: false }],
      },
    });
    await setDoc(doc(db, "jobs/bravo1"), {
      companyId: "bravo", tenantId: "bravo", type: "clean", status: "Scheduled", assigned: ["bOp"],
      dumpedWeight: { tonnes: 2, receiptCount: 1, unreadCount: 0, updatedAt: "2026-12-02T00:00:00.000Z", lines: [] },
    });
    await setDoc(doc(db, "receipts/rOwn"), { uid: OP, supplier: "Remondis", tonnes: 4.5, amountInc: 20, status: "queued", jobId: "hwclean" });
    await setDoc(doc(db, "receipts/rOther"), { uid: OTHER, supplier: "Veolia", amountInc: 180, status: "queued", jobId: "hwclean" });
    await setDoc(doc(db, "receipts/rBravo"), { uid: "bOp", companyId: "bravo", tenantId: "bravo", supplier: "BMI", tonnes: 2, status: "queued", jobId: "bravo1" });
    await setDoc(doc(db, "jobMoney/hwclean"), { jobId: "hwclean", companyId: "heartwood", poAmount: 900 });
  });
});

test.after(async () => { if (env) await env.cleanup(); });

const db = uid => env.authenticatedContext(uid).firestore();

function weightPatch(uid, tonnes = 6.5) {
  return {
    weightTonnes: tonnes,
    weightSource: "manual",
    confidence: 1,
    weightUpdatedBy: uid,
    weightUpdatedAt: serverTimestamp(),
  };
}

test("assigned crew read the dumped weight and not another person's receipt or job money", async () => {
  const job = await assertSucceeds(getDoc(doc(db(OP), "jobs/hwclean")));
  const weight = job.data().dumpedWeight;
  assert.equal(weight.tonnes, 4.5);
  assert.equal(weight.receiptCount, 1);
  assert.equal(weight.lines[0].supplier, "Remondis");
  assert.equal("amountInc" in weight, false);
  assert.doesNotMatch(JSON.stringify(weight), /\$|amountInc|poAmount/);
  await assertFails(getDoc(doc(db(OP), "receipts/rOther")));
  await assertFails(getDoc(doc(db(OP), "jobMoney/hwclean")));
  const own = await assertSucceeds(getDoc(doc(db(OP), "receipts/rOwn")));
  assert.equal(own.data().amountInc, 20);
});

test("clients cannot write dumpedWeight, including an admin editing the job", async () => {
  await assertFails(updateDoc(doc(db(OP), "jobs/hwclean"), { dumpedWeight: { tonnes: 99, receiptCount: 1 } }));
  await assertFails(updateDoc(doc(db(ALEX), "jobs/hwclean"), { dumpedWeight: { tonnes: 99, receiptCount: 1 } }));
  await assertSucceeds(updateDoc(doc(db(ALEX), "jobs/hwclean"), { notes: "still a site clean" }));
  const kept = await assertSucceeds(getDoc(doc(db(OP), "jobs/hwclean")));
  assert.equal(kept.data().dumpedWeight.tonnes, 4.5);
  assert.equal(kept.data().notes, "still a site clean");
});

test("Heartwood admin Patrick can set a receipt weight without changing the amount", async () => {
  await assertSucceeds(updateDoc(doc(db(PATRICK), "receipts/rOwn"), weightPatch(PATRICK, 6.25)));
  const row = await assertSucceeds(getDoc(doc(db(OP), "receipts/rOwn")));
  assert.equal(row.data().weightTonnes, 6.25);
  assert.equal(row.data().weightSource, "manual");
  assert.equal(row.data().confidence, 1);
  assert.equal(row.data().amountInc, 20);
  await assertFails(updateDoc(doc(db(PATRICK), "receipts/rOwn"), { ...weightPatch(PATRICK, 7), amountInc: 1 }));
  await assertFails(updateDoc(doc(db(OP), "receipts/rOwn"), weightPatch(OP, 8)));
});

test("a company admin can correct their own receipt weight and not another company's", async () => {
  await assertFails(updateDoc(doc(db(PATRICK), "receipts/rBravo"), weightPatch(PATRICK, 3)));
  await assertSucceeds(updateDoc(doc(db("bAdm"), "receipts/rBravo"), weightPatch("bAdm", 3.5)));
  const bravo = await assertSucceeds(getDoc(doc(db("bOp"), "receipts/rBravo")));
  assert.equal(bravo.data().weightTonnes, 3.5);
  assert.equal(bravo.data().tonnes, 2);
  await assertFails(getDoc(doc(db("bOp"), "jobs/hwclean")));
  const ownJob = await assertSucceeds(getDoc(doc(db("bOp"), "jobs/bravo1")));
  assert.equal(ownJob.data().dumpedWeight.tonnes, 2);
  await assertFails(getDoc(doc(db("bOp"), "receipts/rOwn")));
});

test("crew can upload a receipt and still cannot change its weight afterwards", async () => {
  const base = { uid: OP, status: "queued", supplier: "Remondis", tonnes: 2, workerName: "Sam" };
  await assertSucceeds(setDoc(doc(db(OP), "receipts/rNew"), base));
  await assertFails(updateDoc(doc(db(OP), "receipts/rNew"), weightPatch(OP, 9)));
  await assertFails(setDoc(doc(db("bOp"), "receipts/bWrong"), {
    uid: "bOp", status: "queued", supplier: "BMI", tonnes: 2, companyId: "heartwood",
  }));
});
