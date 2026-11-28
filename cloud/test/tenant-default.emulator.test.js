// F2 (stress test 28 Nov 2026): Heartwood-only rules used to treat an admin profile with no tenantId field as a
// Heartwood admin, so an older profile shape { role: "admin", companyId: "<other>" } could read and create Heartwood
// hours exports, read and mark Heartwood timesheets, read Heartwood leave and reimbursement claims, and read the
// Heartwood fleet. The helpers now use docCompany(profile()) (companyId, then tenantId, then the legacy Heartwood
// default). Loads cloud/firestore.production.rules and cloud/emulator/firestore.rules. Fake data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, setDoc, updateDoc, collection, query, where, serverTimestamp } from "firebase/firestore";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
const WEEK = "2026-11-23", WEEK_END = "2026-11-29";
const SHEET = `hwop000_${WEEK}`;
const USERS = {
  hwadmin: { role: "admin", name: "HW Admin", companyId: "heartwood", tenantId: "heartwood" },
  hwlegacy: { role: "admin", name: "HW Legacy" },                                   // old Heartwood profile, no company fields
  otherlegacy: { role: "admin", name: "Other Legacy", companyId: "bravo" },         // the F2 shape: companyId, no tenantId
  othermixed: { role: "admin", name: "Other Mixed", companyId: "bravo", tenantId: "heartwood" },
  othernew: { role: "admin", name: "Other New", companyId: "bravo", tenantId: "bravo" },
  hwop000: { role: "operator", name: "HW Op", companyId: "heartwood", tenantId: "heartwood" },
};
const ATTACKERS = ["otherlegacy", "othermixed", "othernew"];
const HEARTWOOD_ADMINS = ["hwadmin", "hwlegacy"];

function envFor(file, projectId) {
  return initializeTestEnvironment({ projectId, firestore: { rules: readFileSync(new URL(file, import.meta.url), "utf8") } });
}
async function seed(e) {
  await e.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "companies/heartwood"), { name: "Heartwood", status: "active" });
    await setDoc(doc(d, "companies/bravo"), { name: "Bravo", isTest: true, status: "active", plan: "trial", ownerUid: "othernew" });
    for (const [uid, p] of Object.entries(USERS)) await setDoc(doc(d, "users", uid), p);
    await setDoc(doc(d, "hoursExports/hxheartwood000000a"), { companyId: "heartwood", companyName: "Heartwood", to: "accounts@heartwoodew.com", status: "sent", weekStart: WEEK });
    await setDoc(doc(d, "timesheets", SHEET), { uid: "hwop000", name: "HW Op", weekStart: WEEK, weekEnd: WEEK_END, days: {}, entries: {}, totalHrs: 8, companyId: "heartwood", updatedAtIso: "" });
    await setDoc(doc(d, "leaveRequests/lvaaaaaaaaaaaaaaaa"), { uid: "hwop000", name: "HW Op", type: "annual", start: WEEK, end: WEEK, status: "pending" });
    await setDoc(doc(d, "reimbursementClaims/rcaaaaaaaaaaaaaaaa"), { uid: "hwop000", name: "HW Op", status: "submitted", amountCents: 4250 });
    await setDoc(doc(d, "tenants/heartwood/fleet/bobcat1"), { name: "Bobcat 1" });
    await setDoc(doc(d, "tenants/heartwood/servicing/svc1"), { assetId: "bobcat1", note: "Service" });
    await setDoc(doc(d, "tenants/heartwood/servicePlans/bobcat1"), { everyHours: 250 });
    await setDoc(doc(d, "tenants/heartwood/prestarts/ps1"), { assetId: "bobcat1", day: WEEK });
    await setDoc(doc(d, "tenants/heartwood/policies/swms"), { title: "SWMS" });
    await setDoc(doc(d, "tenants/heartwood/chats/staff"), { lastAt: null, preview: "hi" });
  });
}
const exportBody = (uid, id) => ({ weekStart: WEEK, weekEnd: WEEK_END, to: "accounts@heartwoodew.com", fileName: "Hours.xlsx", storagePath: `hoursExports/${id}/Hours.xlsx`,
  people: 1, totalHours: 8, status: "queued", attempts: 0, createdBy: uid, createdByName: "X", createdAt: serverTimestamp() });

const probes = {
  readHeartwoodExport: d => getDoc(doc(d, "hoursExports/hxheartwood000000a")),
  createHeartwoodExport: (d, uid) => { const id = "hx" + (uid + "0000000000000000").slice(0, 16).toLowerCase().replace(/[^a-z0-9]/g, "0"); return setDoc(doc(d, "hoursExports", id), exportBody(uid, id)); },
  getHeartwoodTimesheet: d => getDoc(doc(d, "timesheets", SHEET)),
  listHeartwoodTimesheets: d => getDocs(query(collection(d, "timesheets"), where("companyId", "==", "heartwood"))),
  readHeartwoodLeave: d => getDoc(doc(d, "leaveRequests/lvaaaaaaaaaaaaaaaa")),
  readHeartwoodClaim: d => getDoc(doc(d, "reimbursementClaims/rcaaaaaaaaaaaaaaaa")),
  readHeartwoodFleet: d => getDoc(doc(d, "tenants/heartwood/fleet/bobcat1")),
  readHeartwoodServicing: d => getDoc(doc(d, "tenants/heartwood/servicing/svc1")),
  readHeartwoodServicePlan: d => getDoc(doc(d, "tenants/heartwood/servicePlans/bobcat1")),
  readHeartwoodPrestart: d => getDoc(doc(d, "tenants/heartwood/prestarts/ps1")),
  readHeartwoodPolicy: d => getDoc(doc(d, "tenants/heartwood/policies/swms")),
  readHeartwoodStaffChat: d => getDoc(doc(d, "tenants/heartwood/chats/staff")),
};

for (const [label, file] of [["production", "../firestore.production.rules"], ["emulator", "../emulator/firestore.rules"]]) {
  let env;
  test(`${label}: setup`, async () => { env = await envFor(file, `demo-tenant-default-${label}`); await seed(env); });

  for (const name of Object.keys(probes)) {
    // The emulator rules keep their own leave/claims/export blocks; only the shared timesheet/fleet helpers changed there.
    if (label === "emulator" && !["getHeartwoodTimesheet", "listHeartwoodTimesheets", "readHeartwoodFleet"].includes(name)) continue;
    test(`${label}: another company's admin cannot ${name} (any profile shape)`, async () => {
      for (const uid of ATTACKERS) await assertFails(probes[name](env.authenticatedContext(uid).firestore(), uid));
    });
    test(`${label}: Heartwood admins (new and legacy profile) and Alex can still ${name}`, async () => {
      for (const uid of [...HEARTWOOD_ADMINS, ALEX]) {
        const token = uid === ALEX ? { email: "alex@heartwoodew.com", email_verified: true } : {};
        if (name === "createHeartwoodExport" && uid === ALEX) continue; // Alex has no users/ profile in this fixture; covered by hours-export-mail tests
        await assertSucceeds(probes[name](env.authenticatedContext(uid, token).firestore(), uid));
      }
    });
  }
  test(`${label}: another company's admin cannot mark a Heartwood timesheet sent`, async () => {
    for (const uid of ATTACKERS) await assertFails(updateDoc(doc(env.authenticatedContext(uid).firestore(), "timesheets", SHEET), { sent: true, sentAt: "2026-11-29T00:00:00.000Z", sentBy: uid }));
  });
  test(`${label}: cleanup`, async () => { await env.cleanup(); assert.ok(true); });
}
