// Jobber tick fields on production rules. Fake data only. Does not touch heartwood-9f37f.
// Does not load cloud/emulator/firestore.rules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc, serverTimestamp, Timestamp } from "firebase/firestore";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
const OP = "opJobber";
const LAB = "labJobber";
const BADM = "bJobberAdmin";
const BSUP = "bJobberSup";
const MGR = "hwJobberMgr";
const WHEN = Timestamp.fromDate(new Date("2026-12-01T01:00:00Z"));

let env;
const db = uid => env.authenticatedContext(uid).firestore();
const pending = (uid, name) => ({ state: "pending", requestedAt: serverTimestamp(), requestedBy: uid, requestedByName: name });

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-jobber-complete",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/" + OP), { role: "operator", name: "Sam", companyId: "heartwood" });
    await setDoc(doc(d, "users/" + LAB), { role: "labourer", name: "Lee", companyId: "heartwood" });
    await setDoc(doc(d, "users/" + BADM), { role: "admin", name: "Bea", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "users/" + BSUP), { role: "supervisor", name: "Sid", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "users/" + MGR), { role: "manager", name: "Mo", companyId: "heartwood" });
    await setDoc(doc(d, "companies/bravo"), { name: "Bravo", ownerUid: BADM, status: "active", plan: "base", isTest: false });
    const hw = (id, extra) => setDoc(doc(d, "jobs/" + id), {
      companyId: "heartwood", client: "Joyful", address: id + " St", assigned: [OP], status: "Scheduled", source: "app", ...extra,
    });
    await hw("j_jobber_909_royal", { assigned: [OP, LAB], notes: "From Jobber #909", poAmount: 900 });
    await hw("j_jobber_966_cma", { assigned: [LAB], notes: "Jobber job #966" });
    await hw("hwPlain", { notes: "Ordinary job" });
    await hw("crewDoneState", { notes: "From Jobber #1" });
    await hw("crewFailedState", { notes: "From Jobber #2" });
    await hw("crewMap", { notes: "From Jobber #3" });
    await hw("crewPendingOnly", { notes: "From Jobber #4" });
    await hw("crewMoney", { notes: "From Jobber #5" });
    await hw("hwReopen", {
      status: "Done", notes: "From Jobber #77",
      jobberComplete: { state: "pending", requestedAt: WHEN, requestedBy: OP, requestedByName: "Sam" },
    });
    await hw("hwTicked", {
      status: "Done", notes: "From Jobber #78",
      jobberComplete: { state: "done", requestedAt: WHEN, requestedBy: OP, requestedByName: "Sam", doneAt: WHEN, note: "ticked" },
    });
    await hw("hwOther", { assigned: [LAB], notes: "From Jobber #8" });
    await setDoc(doc(d, "jobs/bJobber"), { companyId: "bravo", tenantId: "bravo", assigned: [OP], status: "Scheduled", notes: "From Jobber #100", source: "app" });
    await setDoc(doc(d, "jobs/bSupJob"), { companyId: "bravo", tenantId: "bravo", assigned: [], status: "Scheduled", notes: "Jobber job #101", source: "app" });
    await hw("hwManagerJob", { notes: "From Jobber #9" });
  });
});

test.after(async () => { if (env) await env.cleanup(); });

test("assigned crew can queue a pending tick only while marking the job Done", async () => {
  await assertSucceeds(updateDoc(doc(db(OP), "jobs/j_jobber_909_royal"), {
    status: "Done", updatedAt: serverTimestamp(), updatedBy: OP, completedAt: serverTimestamp(), completedBy: OP, completedByName: "Sam",
    jobberComplete: pending(OP, "Sam"),
  }));
  await assertSucceeds(updateDoc(doc(db(LAB), "jobs/j_jobber_966_cma"), {
    status: "Done", updatedAt: serverTimestamp(), updatedBy: LAB, completedAt: serverTimestamp(), completedBy: LAB, completedByName: "Lee",
    jobberComplete: pending(LAB, "Lee"),
  }));
  await assertSucceeds(updateDoc(doc(db(OP), "jobs/hwPlain"), {
    status: "Done", updatedAt: serverTimestamp(), updatedBy: OP, completedAt: serverTimestamp(), completedBy: OP, completedByName: "Sam",
  }));
  await assertSucceeds(updateDoc(doc(db(OP), "jobs/hwReopen"), {
    status: "In progress", updatedAt: serverTimestamp(), updatedBy: OP,
    jobberComplete: { state: "cancelled", requestedAt: WHEN, requestedBy: OP, requestedByName: "Sam" },
  }));
});

test("crew cannot set done or failed, write the jobber map, or touch a price", async () => {
  await assertFails(updateDoc(doc(db(OP), "jobs/crewDoneState"), {
    status: "Done", updatedAt: serverTimestamp(), updatedBy: OP, completedBy: OP, completedByName: "Sam",
    jobberComplete: { state: "done", requestedAt: serverTimestamp(), requestedBy: OP, requestedByName: "Sam", doneAt: serverTimestamp(), note: "no" },
  }));
  await assertFails(updateDoc(doc(db(OP), "jobs/crewFailedState"), {
    status: "Done", updatedAt: serverTimestamp(), updatedBy: OP, completedBy: OP, completedByName: "Sam",
    jobberComplete: { state: "failed", requestedAt: serverTimestamp(), requestedBy: OP, requestedByName: "Sam", doneAt: serverTimestamp(), note: "no" },
  }));
  await assertFails(updateDoc(doc(db(OP), "jobs/crewMap"), {
    updatedAt: serverTimestamp(), updatedBy: OP,
    jobber: { number: "3", kind: "visit", url: "", title: "x", scheduledDate: "2026-12-02" },
  }));
  await assertFails(updateDoc(doc(db(OP), "jobs/crewPendingOnly"), {
    updatedAt: serverTimestamp(), updatedBy: OP, jobberComplete: pending(OP, "Sam"),
  }));
  await assertFails(updateDoc(doc(db(OP), "jobs/crewMoney"), {
    status: "Done", updatedAt: serverTimestamp(), updatedBy: OP, completedBy: OP, poAmount: 1,
    jobberComplete: pending(OP, "Sam"),
  }));
  await assertFails(updateDoc(doc(db(OP), "jobs/hwTicked"), {
    status: "Scheduled", updatedAt: serverTimestamp(), updatedBy: OP,
    jobberComplete: { state: "cancelled", requestedAt: WHEN, requestedBy: OP, requestedByName: "Sam" },
  }));
  await assertFails(updateDoc(doc(db(OP), "jobs/hwOther"), {
    status: "Done", updatedAt: serverTimestamp(), updatedBy: OP, jobberComplete: pending(OP, "Sam"),
  }));
  await assertFails(updateDoc(doc(db(MGR), "jobs/hwManagerJob"), {
    jobberComplete: { state: "done", requestedAt: serverTimestamp(), requestedBy: MGR, requestedByName: "Mo", doneAt: serverTimestamp(), note: "no" },
    updatedAt: serverTimestamp(), updatedBy: MGR,
  }));
});

test("office and admin can write jobber and jobberComplete, including done and failed", async () => {
  await assertSucceeds(updateDoc(doc(db(ALEX), "jobs/j_jobber_909_royal"), {
    jobber: { number: "909", kind: "assessment", url: "https://secure.getjobber.com/jobs/909", title: "Site clean Assessment", scheduledDate: "2026-12-02" },
    jobberComplete: { state: "done", requestedAt: serverTimestamp(), requestedBy: ALEX, requestedByName: "Alex", doneAt: serverTimestamp(), note: "ticked" },
  }));
  await assertSucceeds(updateDoc(doc(db(BADM), "jobs/bJobber"), {
    jobber: { number: "100", kind: "assessment", url: "", title: "Bravo assessment", scheduledDate: "2026-12-02" },
    jobberComplete: { state: "failed", requestedAt: serverTimestamp(), requestedBy: BADM, requestedByName: "Bea", doneAt: serverTimestamp(), note: "popup missing" },
    updatedAt: serverTimestamp(), updatedBy: BADM,
  }));
  await assertSucceeds(updateDoc(doc(db(BSUP), "jobs/bSupJob"), {
    jobber: { number: "101", kind: "visit", url: "", title: "Supervisor visit", scheduledDate: "2026-12-02" },
    jobberComplete: { state: "pending", requestedAt: serverTimestamp(), requestedBy: BSUP, requestedByName: "Sid" },
  }));
});
