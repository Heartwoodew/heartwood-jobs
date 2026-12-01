import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  activeAdminIds, billableStaffCount, buildRemovalPlan, buildRestorePlan, callerCanRemove,
  futureJobLine, jobsToUnassign, removeDialogHtml, removedAccessHtml, restoreDialogHtml,
  runRemoveStaff, runRestoreStaff,
} from "../functions/shared/remove-staff.js";
import { dispatchRoster, staffViewHtml } from "../../app/features/staff-invites.js";

const TODAY = "2026-12-01";
const company = { name: "Bravo Civil", ownerUid: "bAdmin" };

function admin(uid, extra = {}) {
  return { uid, role: "admin", name: uid, companyId: "bravo", tenantId: "bravo", ...extra };
}

function plan(extra) {
  return buildRemovalPlan({
    confirm: true,
    today: TODAY,
    callerUid: "bAdmin",
    callerProfile: { role: "admin", name: "Bea", companyId: "bravo", tenantId: "bravo" },
    company,
    companyId: "bravo",
    staff: [admin("bAdmin", { name: "Bea" }), admin("bAdmin2", { name: "Bo" })],
    jobs: [],
    ...extra,
  });
}

test("managers, supervisors and crew cannot remove someone", () => {
  for (const role of ["manager", "supervisor", "operator", "labourer"]) {
    const gate = callerCanRemove({
      uid: "m",
      profile: { role, companyId: "bravo" },
      company,
      companyId: "bravo",
    });
    assert.equal(gate.ok, false, role);
    assert.equal(gate.reason, "not-admin");
  }
  const decided = plan({
    callerUid: "bMgr",
    callerProfile: { role: "manager", companyId: "bravo" },
    targetUid: "bOp",
    targetProfile: { role: "operator", name: "Riley", companyId: "bravo" },
  });
  assert.equal(decided.reason, "not-admin");
});

test("an admin cannot remove someone from another company, themselves, or a locked login", () => {
  const other = plan({
    targetUid: "cOp",
    targetProfile: { role: "operator", name: "Cy", companyId: "charlie" },
    staff: [admin("bAdmin"), { uid: "cOp", role: "operator", companyId: "charlie" }],
  });
  assert.equal(other.reason, "wrong-company");
  const self = plan({ targetUid: "bAdmin", targetProfile: admin("bAdmin") });
  assert.equal(self.reason, "self");
  const alex = plan({
    callerUid: "1JKLsoxkQNfkphBBO0vDz2ziEyj2",
    callerProfile: null,
    companyId: "heartwood",
    company: { name: "Heartwood" },
    targetUid: "R7t41e54Ykcdk9WPdVZnDd697iI2",
    targetProfile: { role: "operator", companyId: "heartwood", name: "Patrick" },
    staff: [],
  });
  assert.equal(alex.reason, "locked");
});

test("the last admin cannot be removed, and a second admin can remove the owner", () => {
  const only = plan({
    callerUid: "other",
    callerProfile: { role: "admin", companyId: "bravo" },
    targetUid: "bAdmin",
    targetProfile: admin("bAdmin", { name: "Bea" }),
    staff: [admin("bAdmin", { name: "Bea" })],
  });
  assert.equal(only.reason, "last-admin");
  assert.match(only.message, /last admin/i);
  const moved = plan({
    callerUid: "bAdmin2",
    callerProfile: admin("bAdmin2", { name: "Bo" }),
    targetUid: "bAdmin",
    targetProfile: admin("bAdmin", { name: "Bea" }),
  });
  assert.equal(moved.ok, true);
  assert.equal(moved.nextOwner, "bAdmin2");
  assert.equal(activeAdminIds([admin("bAdmin"), admin("bAdmin2")], "bravo", company).size, 2);
});

test("future jobs are unassigned and past work is kept", () => {
  const jobs = [
    { id: "past", companyId: "bravo", date: "2026-11-01", status: "Scheduled", assigned: ["bOp"], assignedNames: ["Riley"] },
    { id: "done", companyId: "bravo", date: "2026-12-20", status: "Done", assigned: ["bOp"] },
    { id: "later", companyId: "bravo", date: "2026-12-20", status: "Scheduled", assigned: ["bOp", "bLab"], assignedNames: ["Riley", "Lee"] },
    { id: "open", companyId: "bravo", date: "", status: "Scheduled", assigned: ["bOp"] },
    { id: "other", companyId: "charlie", date: "2026-12-20", status: "Scheduled", assigned: ["bOp"] },
  ];
  const future = jobsToUnassign(jobs, { uid: "bOp", companyId: "bravo", today: TODAY });
  assert.deepEqual(future.map(job => job.id), ["later", "open"]);
  const decided = plan({
    targetUid: "bOp",
    targetProfile: { role: "operator", name: "Riley", companyId: "bravo", email: "riley@bravo.test" },
    staff: [admin("bAdmin", { name: "Bea" }), { uid: "bOp", role: "operator", name: "Riley", companyId: "bravo" }],
    jobs,
  });
  assert.equal(decided.ok, true);
  assert.deepEqual(decided.jobIds, ["later", "open"]);
  assert.equal(decided.deletesAuth, false);
  assert.equal(decided.deletesHistory, false);
  assert.equal(decided.futureJobs, 2);
  assert.equal(futureJobLine(0), "They are not on any future jobs.");
  assert.equal(futureJobLine(1), "They will be taken off 1 future job.");
});

test("a removed person does not count toward the Stripe staff quantity", () => {
  const docs = [
    { data: () => ({ companyId: "bravo", role: "admin" }) },
    { data: () => ({ companyId: "bravo", role: "operator", removedAt: { seconds: 1 } }) },
    { role: "operator", companyId: "bravo" },
  ];
  assert.equal(billableStaffCount(docs), 2);
});

test("the dialog names the person, and a removed sign-in says which company", () => {
  const html = removeDialogHtml({ name: "Riley", companyName: "Bravo Civil", futureJobs: 2, kind: "member" });
  assert.match(html, /Remove Riley from Bravo Civil\?/);
  assert.match(html, /loses access straight away/);
  assert.match(html, /past timesheets, jobs, photos, receipts and leave stay on record/);
  assert.match(html, /taken off 2 future jobs/);
  const invite = removeDialogHtml({ name: "Casey", companyName: "Bravo Civil", kind: "invite" });
  assert.match(invite, /cancels their invite/);
  assert.match(invite, /link stops working/);
  const screen = removedAccessHtml({ companyName: "Bravo Civil", email: "riley@bravo.test" });
  assert.match(screen, /You no longer have access to Bravo Civil/);
  assert.match(screen, /timesheets, jobs, photos, receipts and leave/);
  assert.match(restoreDialogHtml({ name: "Riley", companyName: "Bravo Civil" }), /Add Riley back to Bravo Civil/);
});

test("the staff list hides removed people from dispatch and shows Add back only to an admin", () => {
  const logins = [
    { uid: "bOp", name: "Riley", role: "operator", companyId: "bravo" },
    { uid: "gone", name: "Sam", role: "operator", companyId: "bravo", removedAt: new Date("2026-11-20T00:00:00Z") },
  ];
  assert.deepEqual(dispatchRoster(logins, "bravo").map(person => person.uid), ["bOp"]);
  const adminHtml = staffViewHtml([], {
    companyId: "bravo", logins, canRemove: true, resetPasswords: true, viewerUid: "bAdmin",
  });
  assert.match(adminHtml, /data-remove-staff="bOp"/);
  assert.match(adminHtml, /Removed staff/);
  assert.match(adminHtml, /data-staff-restore="gone"/);
  assert.doesNotMatch(adminHtml, /data-remove-staff="bAdmin"|data-remove-staff="gone"/);
  const crew = staffViewHtml([], { companyId: "bravo", logins, canRemove: false, viewerUid: "bMgr" });
  assert.doesNotMatch(crew, /Remove from company|Removed staff|data-staff-restore/);
  assert.doesNotMatch(adminHtml, /\$|poAmount|hourlyRate/);
});

test("runRemoveStaff refuses before any write, and restore requires a removed person", async () => {
  let writes = 0;
  const deps = {
    today: () => TODAY,
    async getUser(uid) {
      if (uid === "bMgr") return { profile: { role: "manager", companyId: "bravo" }, heartwoodGrant: false };
      if (uid === "bOp") return { profile: { role: "operator", name: "Riley", companyId: "bravo" }, heartwoodGrant: false };
      return { profile: null, heartwoodGrant: false };
    },
    async getCompany() { return company; },
    async listStaff() { return [admin("bAdmin"), { uid: "bOp", role: "operator", companyId: "bravo" }]; },
    async listAssignedJobs() { return []; },
    async getInvite() { return null; },
    async commit() { writes += 1; return { ok: true }; },
    async commitRestore() { writes += 1; return { ok: true }; },
  };
  const refused = await runRemoveStaff({ callerUid: "bMgr", targetUid: "bOp", confirm: true }, deps);
  assert.equal(refused.reason, "not-admin");
  const preview = await runRemoveStaff({ callerUid: "bAdmin", targetUid: "bOp", confirm: false }, {
    ...deps,
    async getUser(uid) {
      if (uid === "bAdmin") return { profile: { role: "admin", companyId: "bravo", name: "Bea" }, heartwoodGrant: false };
      return deps.getUser(uid);
    },
  });
  assert.equal(preview.preview, true);
  assert.equal(preview.futureJobs, 0);
  assert.equal(writes, 0);
  const restore = buildRestorePlan({
    callerUid: "bAdmin",
    callerProfile: { role: "admin", companyId: "bravo" },
    company,
    companyId: "bravo",
    targetUid: "bOp",
    targetProfile: { role: "operator", companyId: "bravo", name: "Riley" },
  });
  assert.equal(restore.reason, "not-removed");
  const pending = await runRemoveStaff({
    callerUid: "bAdmin", inviteId: "inv1", confirm: true,
  }, {
    ...deps,
    async getUser() { return { profile: { role: "admin", companyId: "bravo", name: "Bea" }, heartwoodGrant: false }; },
    async getInvite() {
      return { id: "inv1", status: "pending", name: "Casey", email: "casey@bravo.test", companyId: "bravo", tenantId: "bravo" };
    },
    async commit(body) {
      writes += 1;
      assert.equal(body.kind, "invite");
      assert.equal(body.deletesAuth, false);
      return { ...body, ok: true, preview: false };
    },
  });
  assert.equal(pending.kind, "invite");
  assert.equal(writes, 1);
  const rules = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
  assert.match(rules, /removedAt/);
  assert.doesNotMatch(readFileSync(new URL("../emulator/firestore.rules", import.meta.url), "utf8"), /removedAt/);
});

test("a cross-company id on the call is refused before the other company's staff are read", async () => {
  let listed = 0;
  const result = await runRemoveStaff({
    callerUid: "bAdmin", targetUid: "cOp", companyId: "charlie", confirm: true,
  }, {
    today: () => TODAY,
    async getUser() { return { profile: { role: "admin", companyId: "bravo" }, heartwoodGrant: false }; },
    async getCompany() { listed += 1; return company; },
    async listStaff() { listed += 1; return []; },
    async listAssignedJobs() { listed += 1; return []; },
    async getInvite() { return null; },
    async commit() { throw new Error("should not write"); },
  });
  assert.equal(result.reason, "wrong-company");
  assert.equal(listed, 0);
});

test("restore of a removed person does not delete history", async () => {
  const result = await runRestoreStaff({ callerUid: "bAdmin", targetUid: "bOp" }, {
    today: () => TODAY,
    async getUser(uid) {
      if (uid === "bAdmin") return { profile: { role: "admin", companyId: "bravo" }, heartwoodGrant: false };
      return { profile: { role: "operator", name: "Riley", companyId: "bravo", removedAt: new Date() }, heartwoodGrant: false };
    },
    async getCompany() { return company; },
    async commitRestore(body) {
      assert.equal(body.deletesAuth, false);
      assert.equal(body.deletesHistory, false);
      return { ...body, ok: true };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "restore");
});
