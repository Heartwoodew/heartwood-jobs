// Remove a person from one company. The login stays (they may belong to another company).
// Past timesheets, jobs, photos, receipts and leave are not deleted.
// Future jobs lose this person's assignment. The callable applies the plan; this file does not write Firestore.

import { HEARTWOOD_TENANT, inviteLockId } from "./staff-invites.js";

export const ALEX_UID = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
export const PATRICK_UID = "R7t41e54Ykcdk9WPdVZnDd697iI2";
export const SYNC_UID = "38SU5waAy4f9UI9N6JTqDMaYpQg2";
export const LOCKED_STAFF_UIDS = Object.freeze([ALEX_UID, PATRICK_UID, SYNC_UID]);
const FINISHED = new Set(["Done", "Cancelled", "Invoiced"]);

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function isRemovedMember(profile) {
  return !!(profile && profile.removedAt);
}

export function memberCompanyId(profile, uid = "") {
  if (!profile) return uid === ALEX_UID || uid === PATRICK_UID ? HEARTWOOD_TENANT : "";
  const company = typeof profile.companyId === "string" ? profile.companyId.trim() : "";
  if (company) return company;
  const tenant = typeof profile.tenantId === "string" ? profile.tenantId.trim() : "";
  if (tenant) return tenant;
  return HEARTWOOD_TENANT;
}

export function jobCompanyId(job) {
  if (!job) return "";
  const company = typeof job.companyId === "string" ? job.companyId.trim() : "";
  if (company) return company;
  const tenant = typeof job.tenantId === "string" ? job.tenantId.trim() : "";
  return tenant || HEARTWOOD_TENANT;
}

export function companyDisplayName(company, companyId) {
  const name = company && typeof company.name === "string" ? company.name.trim() : "";
  if (name) return name.slice(0, 120);
  if (companyId === HEARTWOOD_TENANT) return "Heartwood Jobs";
  return "your company";
}

export function removalMessage(reason) {
  if (reason === "unauthenticated") return "Sign in to remove someone.";
  if (reason === "not-admin") return "Only an admin can remove someone from the company.";
  if (reason === "wrong-company") return "That person isn't in your company.";
  if (reason === "self") return "You can't remove yourself.";
  if (reason === "locked") return "That person can't be removed.";
  if (reason === "last-admin") return "That's the last admin. Add another admin before removing them.";
  if (reason === "not-found") return "That person isn't on the staff list.";
  if (reason === "invite-closed") return "That invite is already finished.";
  if (reason === "not-removed") return "That person is already on the staff list.";
  return "Couldn't do that.";
}

function fail(reason) {
  return { ok: false, reason, message: removalMessage(reason) };
}

// Admins and the company owner. Managers, supervisors and crew are refused.
// Heartwood: Alex, Patrick, or a profile role admin with a heartwoodAdmins grant.
export function callerCanRemove({ uid, profile, heartwoodGrant = false, company = null, companyId = "" } = {}) {
  const home = memberCompanyId(profile, uid);
  if (!uid || !home) return { ok: false, reason: "not-admin", companyId: home };
  if (companyId && companyId !== home) return { ok: false, reason: "wrong-company", companyId: home };
  if (isRemovedMember(profile)) return { ok: false, reason: "not-admin", companyId: home };
  const owner = !!(company && company.ownerUid && company.ownerUid === uid && home !== HEARTWOOD_TENANT);
  if (home === HEARTWOOD_TENANT) {
    if (uid === ALEX_UID || uid === PATRICK_UID) return { ok: true, companyId: home };
    if (profile && profile.role === "admin" && heartwoodGrant === true) return { ok: true, companyId: home };
    return { ok: false, reason: "not-admin", companyId: home };
  }
  if ((profile && profile.role === "admin") || owner) return { ok: true, companyId: home };
  return { ok: false, reason: "not-admin", companyId: home };
}

export function activeAdminIds(staff, companyId, company) {
  const ids = new Set();
  for (const person of staff || []) {
    if (!person || !person.uid || isRemovedMember(person)) continue;
    if (memberCompanyId(person, person.uid) !== companyId) continue;
    if (person.role === "admin") ids.add(person.uid);
  }
  if (companyId === HEARTWOOD_TENANT) {
    ids.add(ALEX_UID);
    ids.add(PATRICK_UID);
  }
  const owner = company && company.ownerUid;
  if (owner && companyId !== HEARTWOOD_TENANT) {
    const row = (staff || []).find(person => person && person.uid === owner);
    if (!row || !isRemovedMember(row)) ids.add(owner);
  }
  return ids;
}

export function nextOwnerUid({ company, companyId, targetUid, callerUid, adminIds }) {
  if (!company || companyId === HEARTWOOD_TENANT || company.ownerUid !== targetUid) return "";
  const others = [...adminIds].filter(id => id !== targetUid);
  if (others.includes(callerUid)) return callerUid;
  others.sort();
  return others[0] || "";
}

export function jobIsFuture(job, today) {
  if (!job) return false;
  const status = String(job.status || "");
  if (FINISHED.has(status)) return false;
  if (job.sm8Status === "Unsuccessful" || job.sm8Status === "Completed") return false;
  const date = String(job.date || "").trim();
  if (!date) return true;
  return date >= String(today || "");
}

export function jobsToUnassign(jobs, { uid, companyId, today } = {}) {
  return (jobs || []).filter(job => {
    if (!job || !job.id) return false;
    if (jobCompanyId(job) !== companyId) return false;
    const assigned = Array.isArray(job.assigned) ? job.assigned : [];
    if (!assigned.includes(uid)) return false;
    return jobIsFuture(job, today);
  });
}

export function futureJobLine(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n === 0) return "They are not on any future jobs.";
  if (n === 1) return "They will be taken off 1 future job.";
  return `They will be taken off ${n} future jobs.`;
}

export function billableStaffCount(rows) {
  let n = 0;
  for (const row of rows || []) {
    const data = row && typeof row.data === "function" ? (row.data() || {}) : (row || {});
    if (isRemovedMember(data)) continue;
    n += 1;
  }
  return n;
}

function inviteCompany(invite) {
  if (!invite) return "";
  const company = typeof invite.companyId === "string" ? invite.companyId.trim() : "";
  if (company) return company;
  const tenant = typeof invite.tenantId === "string" ? invite.tenantId.trim() : "";
  return tenant || HEARTWOOD_TENANT;
}

export function buildRemovalPlan(state) {
  const callerUid = String(state.callerUid || "");
  const companyId = String(state.companyId || "");
  const gate = callerCanRemove({
    uid: callerUid,
    profile: state.callerProfile,
    heartwoodGrant: state.heartwoodGrant === true,
    company: state.company,
    companyId,
  });
  if (!callerUid) return fail("unauthenticated");
  if (!gate.ok) return fail(gate.reason);
  const companyName = companyDisplayName(state.company, companyId);

  if (state.invite && !state.targetUid) {
    const invite = state.invite;
    if (inviteCompany(invite) !== companyId) return fail("wrong-company");
    if (invite.status !== "pending") return fail("invite-closed");
    const name = String(invite.name || invite.email || "This person").trim() || "This person";
    const email = String(invite.email || "").trim().toLowerCase();
    const tenant = invite.tenantId || invite.companyId || companyId;
    return {
      ok: true,
      preview: state.confirm !== true,
      kind: "invite",
      name,
      companyName,
      companyId,
      callerUid,
      inviteId: invite.id,
      futureJobs: 0,
      lockIds: email ? [inviteLockId(tenant, email), email] : [],
      today: state.today,
      deletesAuth: false,
      deletesHistory: false,
    };
  }

  const targetUid = String(state.targetUid || "");
  if (!targetUid || !state.targetProfile) return fail("not-found");
  if (targetUid === callerUid) return fail("self");
  if (LOCKED_STAFF_UIDS.includes(targetUid)) return fail("locked");
  if (memberCompanyId(state.targetProfile, targetUid) !== companyId) return fail("wrong-company");
  const admins = activeAdminIds(state.staff, companyId, state.company);
  const targetIsAdmin = admins.has(targetUid);
  if (targetIsAdmin && admins.size <= 1) return fail("last-admin");
  const future = jobsToUnassign(state.jobs, { uid: targetUid, companyId, today: state.today });
  const name = String(state.targetProfile.name || state.targetProfile.email || "This person").trim() || "This person";
  return {
    ok: true,
    preview: state.confirm !== true,
    kind: "member",
    already: isRemovedMember(state.targetProfile),
    name,
    companyName,
    companyId,
    callerUid,
    targetUid,
    futureJobs: future.length,
    jobIds: future.map(job => job.id),
    jobs: future,
    nextOwner: nextOwnerUid({ company: state.company, companyId, targetUid, callerUid, adminIds: admins }),
    revokeGrant: companyId === HEARTWOOD_TENANT && state.targetGrant === true,
    today: state.today,
    deletesAuth: false,
    deletesHistory: false,
  };
}

export function buildRestorePlan(state) {
  const callerUid = String(state.callerUid || "");
  const companyId = String(state.companyId || "");
  if (!callerUid) return fail("unauthenticated");
  const gate = callerCanRemove({
    uid: callerUid,
    profile: state.callerProfile,
    heartwoodGrant: state.heartwoodGrant === true,
    company: state.company,
    companyId,
  });
  if (!gate.ok) return fail(gate.reason);
  const targetUid = String(state.targetUid || "");
  if (!targetUid || !state.targetProfile) return fail("not-found");
  if (memberCompanyId(state.targetProfile, targetUid) !== companyId) return fail("wrong-company");
  if (!isRemovedMember(state.targetProfile)) return fail("not-removed");
  const name = String(state.targetProfile.name || "This person").trim() || "This person";
  return {
    ok: true,
    kind: "restore",
    name,
    companyName: companyDisplayName(state.company, companyId),
    companyId,
    callerUid,
    targetUid,
    grantAdmin: companyId === HEARTWOOD_TENANT && state.targetProfile.role === "admin",
    deletesAuth: false,
    deletesHistory: false,
  };
}

async function loadCaller(deps, callerUid) {
  const row = await deps.getUser(callerUid);
  return {
    callerProfile: row ? row.profile : null,
    heartwoodGrant: !!(row && row.heartwoodGrant),
  };
}

export async function runRemoveStaff(input, deps) {
  const callerUid = String(input && input.callerUid || "");
  const caller = await loadCaller(deps, callerUid);
  const home = memberCompanyId(caller.callerProfile, callerUid);
  const requested = String(input && input.companyId || "").trim();
  if (requested && home && requested !== home) return fail("wrong-company");
  const company = home ? await deps.getCompany(home) : null;
  const inviteId = String(input && input.inviteId || "").trim();
  const targetUid = String(input && input.targetUid || "").trim();
  let invite = null;
  let targetProfile = null;
  let targetGrant = false;
  let staff = [];
  let jobs = [];
  if (inviteId && !targetUid) {
    invite = await deps.getInvite(inviteId);
    if (invite) invite = { ...invite, id: invite.id || inviteId };
  } else if (targetUid) {
    const target = await deps.getUser(targetUid);
    targetProfile = target ? target.profile : null;
    targetGrant = !!(target && target.heartwoodGrant);
    if (targetProfile && home) {
      staff = await deps.listStaff(home);
      if (!staff.some(person => person && person.uid === targetUid)) staff = [{ uid: targetUid, ...targetProfile }, ...staff];
      jobs = await deps.listAssignedJobs(targetUid);
    }
  }
  const plan = buildRemovalPlan({
    confirm: input && input.confirm === true,
    today: deps.today(),
    callerUid,
    ...caller,
    company,
    companyId: home,
    targetUid,
    targetProfile,
    targetGrant,
    staff,
    jobs,
    invite,
  });
  if (!plan.ok || plan.preview || input.confirm !== true) return plan;
  return deps.commit(plan);
}

export async function runRestoreStaff(input, deps) {
  const callerUid = String(input && input.callerUid || "");
  const caller = await loadCaller(deps, callerUid);
  const home = memberCompanyId(caller.callerProfile, callerUid);
  const targetUid = String(input && input.targetUid || "").trim();
  const company = home ? await deps.getCompany(home) : null;
  const target = targetUid ? await deps.getUser(targetUid) : null;
  const plan = buildRestorePlan({
    callerUid,
    ...caller,
    company,
    companyId: home,
    targetUid,
    targetProfile: target ? target.profile : null,
  });
  if (!plan.ok) return plan;
  return deps.commitRestore(plan);
}

export function removeDialogHtml({ name, companyName, futureJobs, kind } = {}) {
  const who = esc(name || "This person");
  const company = esc(companyName || "the company");
  if (kind === "invite") {
    return `<h2>Remove ${who} from ${company}?</h2>
      <p>This cancels their invite. The link stops working, and they will not join ${company}.</p>
      <div class="btns"><button type="button" class="primary" data-rm-yes>Remove from company</button><button type="button" data-rm-no>Keep the invite</button></div>`;
  }
  return `<h2>Remove ${who} from ${company}?</h2>
    <p>${who} loses access straight away.</p>
    <p>Their past timesheets, jobs, photos, receipts and leave stay on record.</p>
    <p>${esc(futureJobLine(futureJobs))}</p>
    <div class="btns"><button type="button" class="primary" data-rm-yes>Remove from company</button><button type="button" data-rm-no>Keep them</button></div>`;
}

export function restoreDialogHtml({ name, companyName } = {}) {
  const who = esc(name || "This person");
  const company = esc(companyName || "the company");
  return `<h2>Add ${who} back to ${company}?</h2>
    <p>They can sign in and see ${company} again. Past timesheets, jobs, photos, receipts and leave stay as they are. They are not put back on jobs.</p>
    <div class="btns"><button type="button" class="primary" data-rm-yes>Add back</button><button type="button" data-rm-no>Cancel</button></div>`;
}

export function removedAccessHtml({ companyName, email } = {}) {
  const company = esc(companyName || "the company");
  return `<form class="card login" id="removedaccess">
    <h2>You no longer have access to ${company}</h2>
    <p>Your past timesheets, jobs, photos, receipts and leave stay on the company record.</p>
    ${email ? `<p class="sub">${esc(email)}</p>` : ""}
    <button class="big primary" type="button" id="removedout">Sign out</button>
  </form>`;
}
