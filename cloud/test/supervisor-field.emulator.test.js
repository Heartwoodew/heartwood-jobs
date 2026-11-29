// Heartwood supervisors do the same field writes as operators, on Heartwood only.
// Loads cloud/firestore.production.rules. Fake data only. Never points at heartwood-9f37f.
// Job reads, quote reads and other companies' field work are already on main. This file
// checks the writes that were still missing, and that client reads stay closed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch, query, where, serverTimestamp } from "firebase/firestore";

const SUP = "hwSup", SUP2 = "hwSup2", OP = "hwOp", MGR = "hwMgr", BSUP = "bSup", BADM = "bAdm";
let env;
const db = uid => env.authenticatedContext(uid).firestore();
const receipt = (uid, companyId = "heartwood") => ({ uid, companyId, status: "queued", supplier: "Ampol", amountInc: 42 });
const approve = uid => ({ status: "approved", decidedBy: uid, decidedByName: "x", decidedAt: serverTimestamp(), updatedAt: serverTimestamp() });
function sig(uid, companyId) {
  const now = Date.now();
  return {
    uid, name: "Sue Supervisor", swmsId: "mobile-plant", swmsTitle: "Mobile plant", version: "2026-11",
    jobId: "", jobLabel: "", sig: "data:image/png;base64," + "A".repeat(40), signedAt: serverTimestamp(),
    signedAtMs: now, expiresAtMs: now + 365 * 24 * 3600 * 1000, device: "test", companyId,
  };
}
function incident(n, reportedBy, companyId) {
  const reportNo = "INC-" + String(n).padStart(4, "0");
  return {
    reportNo, seq: n, reportedBy, reporterName: "Sue", status: "Open", type: "Hazard", description: "Loose kerb", companyId,
    ...(companyId !== "heartwood" ? { tenantId: companyId } : {}),
  };
}
async function reportIncident(uid, companyId, n, reportedBy = uid) {
  const d = db(uid), b = writeBatch(d);
  const counter = companyId === "heartwood" ? "main" : companyId;
  const id = companyId === "heartwood" ? "INC-" + String(n).padStart(4, "0") : companyId + "_INC-" + String(n).padStart(4, "0");
  b.set(doc(d, "incidentCounter/" + counter), { n });
  b.set(doc(d, "incidents/" + id), incident(n, reportedBy, companyId));
  return b.commit();
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-supervisor-field",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/" + SUP), { role: "supervisor", name: "Sue" });
    await setDoc(doc(d, "users/" + SUP2), { role: "supervisor", name: "Sid", companyId: "heartwood" });
    await setDoc(doc(d, "users/" + OP), { role: "operator", name: "Sam", companyId: "heartwood" });
    await setDoc(doc(d, "users/" + MGR), { role: "manager", name: "Mo", companyId: "heartwood" });
    await setDoc(doc(d, "users/" + BSUP), { role: "supervisor", name: "Bea Sup", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "users/" + BADM), { role: "admin", name: "Bea", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "companies/bravo"), { name: "Bravo", ownerUid: BADM, status: "active", plan: "trial", isTest: false });
    await setDoc(doc(d, "jobs/hwSupJob"), { companyId: "heartwood", client: "Orbit", address: "1 Field St", assigned: [SUP, SUP2, BSUP, MGR], status: "Scheduled" });
    await setDoc(doc(d, "jobs/hwLegacy"), { client: "Orbit", address: "2 Old Rd", assigned: [SUP], status: "Scheduled" });
    await setDoc(doc(d, "jobs/hwOther"), { companyId: "heartwood", client: "Orbit", address: "3 Not Mine", assigned: [OP], status: "Scheduled" });
    await setDoc(doc(d, "jobs/bravoJob"), { companyId: "bravo", tenantId: "bravo", client: "Acme", address: "8 B St", assigned: [SUP, BSUP], status: "Scheduled" });
    await setDoc(doc(d, "jobMoney/hwSupJob"), { jobId: "hwSupJob", companyId: "heartwood", poAmount: 900 });
    await setDoc(doc(d, "quotes/hwDraft"), { companyId: "heartwood", client: "Orbit", quoteStatus: "Draft", totalEx: 200 });
    await setDoc(doc(d, "incidentCounter/main"), { n: 5 });
    await setDoc(doc(d, "incidents/INC-0001"), { reportNo: "INC-0001", seq: 1, reportedBy: OP, status: "Open", type: "Hazard", companyId: "heartwood" });
    await setDoc(doc(d, "receipts/opReceipt"), receipt(OP));
    await setDoc(doc(d, "swmsChunks/mobile-plant_0"), { data: "AAAA", companyId: "heartwood" });
    await setDoc(doc(d, "clients/orbit"), { name: "Orbit", companyId: "heartwood", contacts: [] });
    await setDoc(doc(d, "clients/legacy"), { name: "Legacy", contacts: [] });
    await setDoc(doc(d, "clients/acme"), { name: "Acme", companyId: "bravo", tenantId: "bravo", contacts: [] });
    await setDoc(doc(d, "reimbursementClaims/rcsupclaim00000000"), { uid: SUP, name: "Sue", status: "submitted", amountCents: 1500, supplier: "Bunnings", companyId: "heartwood" });
    await setDoc(doc(d, "reimbursementClaims/rcopclaim000000000"), { uid: OP, name: "Sam", status: "submitted", amountCents: 1500, supplier: "Bunnings", companyId: "heartwood" });
    await setDoc(doc(d, "companies/bravo/reimbursementClaims/rcbsupclaim0000000"), { uid: BSUP, name: "Bea Sup", status: "submitted", amountCents: 1500, supplier: "Bunnings", companyId: "bravo" });
    await setDoc(doc(d, "meta/quoteRates"), { travelPerKm: 4 });
    await setDoc(doc(d, "timesheets/" + OP + "_2026-11-09"), { uid: OP, companyId: "heartwood", totalHrs: 8 });
  });
});
test.after(async () => { if (env) await env.cleanup(); });

test("a Heartwood supervisor works an assigned Heartwood job and cannot change money or office fields", async () => {
  for (const uid of [SUP, SUP2]) {
    await assertSucceeds(getDoc(doc(db(uid), "jobs/hwSupJob")));
    await assertSucceeds(getDocs(query(collection(db(uid), "jobs"), where("companyId", "==", "heartwood"), where("assigned", "array-contains", uid))));
    await assertSucceeds(updateDoc(doc(db(uid), "jobs/hwSupJob"), { status: "In progress", updatedAt: serverTimestamp(), updatedBy: uid }));
  }
  // Capacity (already on main): a Heartwood supervisor can read every Heartwood job, not only assigned ones.
  await assertSucceeds(getDocs(query(collection(db(SUP), "jobs"), where("companyId", "==", "heartwood"))));
  await assertSucceeds(getDoc(doc(db(SUP), "jobs/hwOther")));
  await assertSucceeds(getDoc(doc(db(SUP), "jobs/hwLegacy")));
  await assertSucceeds(updateDoc(doc(db(SUP), "jobs/hwLegacy"), { status: "In progress", updatedAt: serverTimestamp(), updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwOther"), { status: "In progress", updatedAt: serverTimestamp(), updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(MGR), "jobs/hwSupJob"), { status: "Done", updatedAt: serverTimestamp(), updatedBy: MGR, completedBy: MGR, completedByName: "Mo" }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwSupJob"), { poAmount: 1, updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwSupJob"), { quoteAmount: 1, updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwSupJob"), { invoiceAmount: 1, updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwSupJob"), { address: "Elsewhere", updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwSupJob"), { assigned: [SUP], updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwSupJob"), { companyId: "bravo", updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwSupJob"), { xeroStatus: "queued", updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwSupJob"), { status: "Cancelled", updatedBy: SUP }));
  await assertFails(updateDoc(doc(db(SUP), "jobs/hwSupJob"), { status: "Done", updatedBy: OP }));
  await assertSucceeds(updateDoc(doc(db(OP), "jobs/hwOther"), { status: "In progress", updatedAt: serverTimestamp(), updatedBy: OP }));
});

test("a Heartwood supervisor files their own receipt and cannot see job money or quote rates", async () => {
  await assertSucceeds(setDoc(doc(db(SUP), "receipts/supR1"), receipt(SUP)));
  await assertSucceeds(setDoc(doc(db(SUP), "receiptChunks/supC1"), { uid: SUP, companyId: "heartwood", data: "AAAA" }));
  await assertSucceeds(getDoc(doc(db(SUP), "receipts/supR1")));
  await assertFails(setDoc(doc(db(SUP), "receipts/supR2"), receipt(OP)));
  await assertFails(setDoc(doc(db(SUP), "receipts/supR3"), receipt(SUP, "bravo")));
  await assertFails(setDoc(doc(db(SUP), "receipts/supR4"), { ...receipt(SUP), status: "done" }));
  await assertFails(getDoc(doc(db(SUP), "receipts/opReceipt")));
  await assertFails(updateDoc(doc(db(SUP), "receipts/supR1"), { status: "done" }));
  // Quotes are already readable by supervisors on main. jobMoney and quote rates are not, and stay that way.
  await assertSucceeds(getDoc(doc(db(SUP), "quotes/hwDraft")));
  await assertFails(getDoc(doc(db(OP), "quotes/hwDraft")));
  await assertFails(getDoc(doc(db(SUP), "jobMoney/hwSupJob")));
  await assertFails(getDoc(doc(db(SUP), "meta/quoteRates")));
});

test("a Heartwood supervisor reports an incident as themself and cannot read or close another", async () => {
  await assertSucceeds(reportIncident(SUP, "heartwood", 6));
  await assertSucceeds(getDoc(doc(db(SUP), "incidents/INC-0006")));
  await assertFails(reportIncident(SUP, "heartwood", 7, OP));
  await assertFails(getDoc(doc(db(SUP), "incidents/INC-0001")));
  await assertFails(getDocs(query(collection(db(SUP), "incidents"), where("companyId", "==", "heartwood"))));
  await assertFails(updateDoc(doc(db(SUP), "incidents/INC-0006"), { status: "Closed", closedBy: SUP, closedAt: serverTimestamp() }));
});

test("a Heartwood supervisor opens and signs SWMS, and still cannot read clients", async () => {
  await assertSucceeds(getDoc(doc(db(SUP), "swmsChunks/mobile-plant_0")));
  await assertSucceeds(setDoc(doc(db(SUP), "swmsSignatures/supSig1"), sig(SUP, "heartwood")));
  await assertFails(setDoc(doc(db(SUP), "swmsSignatures/supSig2"), sig(OP, "heartwood")));
  // Open decision, most restrictive: the client read has no company check, so supervisors are not added to it.
  await assertFails(getDoc(doc(db(SUP), "clients/orbit")));
  await assertFails(getDoc(doc(db(SUP), "clients/legacy")));
  await assertFails(getDoc(doc(db(SUP), "clients/acme")));
  await assertFails(getDocs(query(collection(db(SUP), "clients"), where("companyId", "==", "heartwood"))));
  await assertFails(updateDoc(doc(db(SUP), "clients/orbit"), { name: "Renamed" }));
});

test("a Heartwood supervisor gets no admin, payroll or claim powers", async () => {
  await assertFails(getDoc(doc(db(SUP), "reimbursementClaims/rcopclaim000000000")));
  await assertFails(updateDoc(doc(db(SUP), "reimbursementClaims/rcsupclaim00000000"), approve(SUP)));
  await assertFails(updateDoc(doc(db(SUP), "reimbursementClaims/rcopclaim000000000"), approve(SUP)));
  await assertFails(getDoc(doc(db(SUP), "users/" + OP)));
  await assertFails(getDoc(doc(db(SUP), "timesheets/" + OP + "_2026-11-09")));
  await assertFails(setDoc(doc(db(SUP), "jobs/supNew"), { companyId: "heartwood", client: "x", address: "x", assigned: [SUP], status: "Scheduled" }));
});

test("a Heartwood supervisor cannot work another company's job, even when assigned", async () => {
  await assertFails(getDoc(doc(db(SUP), "jobs/bravoJob")));
  await assertFails(updateDoc(doc(db(SUP), "jobs/bravoJob"), { status: "In progress", updatedAt: serverTimestamp(), updatedBy: SUP }));
  await assertFails(getDoc(doc(db(BSUP), "quotes/hwDraft")));
});

test("another company's supervisor does field work in their own company only", async () => {
  const b = db(BSUP);
  await assertSucceeds(getDoc(doc(b, "jobs/bravoJob")));
  await assertSucceeds(updateDoc(doc(b, "jobs/bravoJob"), { status: "In progress", updatedAt: serverTimestamp(), updatedBy: BSUP }));
  await assertSucceeds(setDoc(doc(b, "receipts/bsupR1"), receipt(BSUP, "bravo")));
  await assertSucceeds(reportIncident(BSUP, "bravo", 1));
  await assertSucceeds(setDoc(doc(b, "swmsSignatures/bsupSig1"), sig(BSUP, "bravo")));
  await assertSucceeds(getDoc(doc(b, "clients/acme")));
  await assertFails(getDoc(doc(b, "jobs/hwSupJob")));
  await assertFails(updateDoc(doc(b, "jobs/hwSupJob"), { status: "In progress", updatedAt: serverTimestamp(), updatedBy: BSUP }));
  await assertFails(setDoc(doc(b, "receipts/bsupR2"), receipt(BSUP)));
  await assertFails(reportIncident(BSUP, "heartwood", 8));
  await assertFails(getDoc(doc(b, "swmsChunks/mobile-plant_0")));
  await assertFails(setDoc(doc(b, "swmsSignatures/bsupSig2"), sig(BSUP, "heartwood")));
  await assertFails(getDoc(doc(b, "clients/orbit")));
  await assertFails(updateDoc(doc(b, "companies/bravo/reimbursementClaims/rcbsupclaim0000000"), approve(BSUP)));
  await assertFails(setDoc(doc(b, "receipts/bsupR3"), receipt(BADM, "bravo")));
});
