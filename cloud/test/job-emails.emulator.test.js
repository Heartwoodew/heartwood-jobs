// Crew may append one opened non-money email on a job they are on.
// PO, invoice and quote email rows live on jobMoney, which crew cannot read.
// Loads cloud/firestore.production.rules. Fake data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
let env;

const opened = (uid, extra = {}) => ({
  type: "email",
  to: ["office@heartwoodew.com"],
  cc: [],
  subject: "[Job Photos] Job #1",
  kind: "photos",
  sentBy: uid,
  sentByName: "Sam",
  at: "2026-12-02T05:20:00.000Z",
  status: "opened-in-mail-app",
  ...extra,
});

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-job-emails",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/op1"), { role: "operator", name: "Sam" });
    await setDoc(doc(d, "users/bAdm"), { role: "admin", name: "Bea", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "jobs/hw1"), { companyId: "heartwood", client: "Silkwood", assigned: ["op1"], status: "Scheduled", po: "TB100" });
    await setDoc(doc(d, "jobs/b1"), { companyId: "bravo", tenantId: "bravo", client: "Acme", assigned: ["bOp"], status: "Scheduled" });
    await setDoc(doc(d, "companies/bravo"), { name: "Bravo", status: "active", isTest: true });
  });
});
test.after(async () => { if (env) await env.cleanup(); });
const db = uid => env.authenticatedContext(uid).firestore();

test("crew can record an opened photo email and cannot store a quote or a price", async () => {
  await assertSucceeds(updateDoc(doc(db("op1"), "jobs/hw1"), {
    emailsSent: [opened("op1")], updatedAt: serverTimestamp(), updatedBy: "op1",
  }));
  const saved = await assertSucceeds(getDoc(doc(db("op1"), "jobs/hw1")));
  assert.equal(saved.data().emailsSent.length, 1);
  assert.equal(saved.data().emailsSent[0].kind, "photos");
  assert.equal(saved.data().photosEmailedCount, undefined);
  await assertSucceeds(updateDoc(doc(db("op1"), "jobs/hw1"), {
    status: "In progress", updatedAt: serverTimestamp(), updatedBy: "op1",
  }));
  await assertSucceeds(updateDoc(doc(db("op1"), "jobs/hw1"), {
    emailsSent: [opened("op1"), opened("op1", { at: "2026-12-02T06:00:00.000Z", subject: "[Job Photos] Job #1 again" })],
    updatedAt: serverTimestamp(), updatedBy: "op1",
  }));
  await assertFails(updateDoc(doc(db("op1"), "jobs/hw1"), {
    emailsSent: [opened("op1"), opened("op1", { kind: "quote", subject: "Quote from Heartwood", at: "2026-12-02T06:00:00.000Z" })],
    updatedAt: serverTimestamp(), updatedBy: "op1",
  }));
  await assertFails(updateDoc(doc(db("op1"), "jobs/hw1"), {
    emailsSent: [opened("op1"), opened("op1", { subject: "PO exceeded - 12 Cedar - PO TB100", at: "2026-12-02T06:00:00.000Z" })],
    updatedAt: serverTimestamp(), updatedBy: "op1",
  }));
  await assertFails(updateDoc(doc(db("op1"), "jobs/hw1"), {
    emailsSent: [opened("op1", { status: "sent" })], updatedAt: serverTimestamp(), updatedBy: "op1",
  }));
});

test("office can store a quote email on jobMoney and crew cannot read it", async () => {
  const row = {
    jobId: "hw1", companyId: "heartwood",
    emailsSent: [{
      type: "email", to: ["buyer@silkwood.example"], cc: [], subject: "Quote from Heartwood",
      kind: "quote", sentBy: ALEX, sentByName: "Alex", at: "2026-12-02T04:00:00.000Z", status: "sent",
    }],
    updatedAt: serverTimestamp(), updatedBy: ALEX,
  };
  await assertSucceeds(setDoc(doc(db(ALEX), "jobMoney/hw1"), row, { merge: true }));
  const office = await assertSucceeds(getDoc(doc(db(ALEX), "jobMoney/hw1")));
  assert.equal(office.data().emailsSent[0].kind, "quote");
  await assertFails(getDoc(doc(db("op1"), "jobMoney/hw1")));
  await assertFails(setDoc(doc(db("op1"), "jobMoney/hw1"), row));
  await assertFails(setDoc(doc(db("bAdm"), "jobMoney/hw1"), { ...row, companyId: "bravo" }));
});
