// Firestore writes for remove / restore. Admin SDK only. Does not delete Auth users,
// timesheets, jobs, photos, receipts or leave. Future jobs lose the assignment.
import { FieldValue } from "firebase-admin/firestore";
import {
  buildRemovalPlan,
  buildRestorePlan,
  jobsToUnassign,
  memberCompanyId,
} from "./shared/remove-staff.js";

export function brisbaneToday(now = Date.now()) {
  return new Date(now + 10 * 3600 * 1000).toISOString().slice(0, 10);
}

function userView(snap, grantSnap) {
  return {
    profile: snap.exists ? (snap.data() || null) : null,
    heartwoodGrant: !!(grantSnap && grantSnap.exists && (grantSnap.data() || {}).role === "admin"),
  };
}

async function readUser(db, uid, tx) {
  const snap = await tx.get(db.collection("users").doc(uid));
  const grant = await tx.get(db.collection("heartwoodAdmins").doc(uid));
  return userView(snap, grant);
}

function refusal(result) {
  const err = new Error(result.reason || "failed");
  err.result = result;
  return err;
}

async function unassignJobs(db, jobs, { uid, name, by }) {
  const lower = String(name || "").trim().toLowerCase();
  for (let i = 0; i < jobs.length; i += 400) {
    const batch = db.batch();
    for (const job of jobs.slice(i, i + 400)) {
      const assigned = (Array.isArray(job.assigned) ? job.assigned : []).filter(id => id !== uid);
      const names = Array.isArray(job.assignedNames) ? job.assignedNames.slice() : [];
      if (lower) {
        const at = names.findIndex(item => String(item || "").trim().toLowerCase() === lower);
        if (at >= 0) names.splice(at, 1);
      }
      batch.update(db.collection("jobs").doc(job.id), {
        assigned,
        assignedNames: names,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: by,
      });
    }
    await batch.commit();
  }
}

async function cancelInvite(db, plan) {
  await db.runTransaction(async tx => {
    const caller = await readUser(db, plan.callerUid, tx);
    const companySnap = plan.companyId === "heartwood" ? null : await tx.get(db.collection("companies").doc(plan.companyId));
    const inviteSnap = await tx.get(db.collection("invites").doc(plan.inviteId));
    const invite = inviteSnap.exists ? { id: inviteSnap.id, ...(inviteSnap.data() || {}) } : null;
    const again = buildRemovalPlan({
      confirm: true,
      today: plan.today,
      callerUid: plan.callerUid,
      callerProfile: caller.profile,
      heartwoodGrant: caller.heartwoodGrant,
      company: companySnap && companySnap.exists ? (companySnap.data() || {}) : null,
      companyId: memberCompanyId(caller.profile, plan.callerUid),
      invite,
      targetUid: "",
    });
    if (!again.ok) throw refusal(again);
    const locks = [];
    for (const lockId of again.lockIds || []) {
      const lockRef = db.collection("inviteEmails").doc(lockId);
      const lock = await tx.get(lockRef);
      if (lock.exists && (lock.data() || {}).inviteId === plan.inviteId) locks.push(lockRef);
    }
    tx.update(inviteSnap.ref, {
      status: "cancelled",
      cancelledAt: FieldValue.serverTimestamp(),
      cancelledBy: plan.callerUid,
    });
    for (const lockRef of locks) tx.update(lockRef, { status: "cancelled" });
  });
}

export async function commitRemoval(db, plan) {
  try {
    if (plan.kind === "invite") {
      await cancelInvite(db, plan);
      return { ...plan, ok: true, preview: false, deletesAuth: false, deletesHistory: false };
    }
    await db.runTransaction(async tx => {
      const caller = await readUser(db, plan.callerUid, tx);
      const target = await readUser(db, plan.targetUid, tx);
      const companySnap = plan.companyId === "heartwood" ? null : await tx.get(db.collection("companies").doc(plan.companyId));
      const company = companySnap && companySnap.exists ? (companySnap.data() || {}) : null;
      const staffSnap = await tx.get(db.collection("users").where("companyId", "==", plan.companyId));
      const staff = staffSnap.docs.map(docSnap => ({ uid: docSnap.id, ...(docSnap.data() || {}) }));
      if (target.profile && !staff.some(person => person.uid === plan.targetUid)) {
        staff.push({ uid: plan.targetUid, ...target.profile });
      }
      const again = buildRemovalPlan({
        confirm: true,
        today: plan.today,
        callerUid: plan.callerUid,
        callerProfile: caller.profile,
        heartwoodGrant: caller.heartwoodGrant,
        company,
        companyId: memberCompanyId(caller.profile, plan.callerUid),
        targetUid: plan.targetUid,
        targetProfile: target.profile,
        targetGrant: target.heartwoodGrant,
        staff,
        jobs: [],
      });
      if (!again.ok) throw refusal(again);
      if (!again.already) {
        tx.update(db.collection("users").doc(plan.targetUid), {
          removedAt: FieldValue.serverTimestamp(),
          removedBy: plan.callerUid,
          removedCompanyName: again.companyName,
        });
      }
      if (again.nextOwner) {
        tx.update(db.collection("companies").doc(plan.companyId), { ownerUid: again.nextOwner });
      }
      if (again.revokeGrant) tx.delete(db.collection("heartwoodAdmins").doc(plan.targetUid));
    });
    const assigned = await db.collection("jobs").where("assigned", "array-contains", plan.targetUid).get();
    const jobs = assigned.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() || {}) }));
    const future = jobsToUnassign(jobs, { uid: plan.targetUid, companyId: plan.companyId, today: plan.today });
    await unassignJobs(db, future, { uid: plan.targetUid, name: plan.name, by: plan.callerUid });
    return {
      ...plan,
      ok: true,
      preview: false,
      futureJobs: future.length,
      jobIds: future.map(job => job.id),
      deletesAuth: false,
      deletesHistory: false,
    };
  } catch (err) {
    if (err && err.result) return err.result;
    throw err;
  }
}

export async function commitRestore(db, plan) {
  try {
    await db.runTransaction(async tx => {
      const caller = await readUser(db, plan.callerUid, tx);
      const target = await readUser(db, plan.targetUid, tx);
      const companySnap = plan.companyId === "heartwood" ? null : await tx.get(db.collection("companies").doc(plan.companyId));
      const again = buildRestorePlan({
        callerUid: plan.callerUid,
        callerProfile: caller.profile,
        heartwoodGrant: caller.heartwoodGrant,
        company: companySnap && companySnap.exists ? (companySnap.data() || {}) : null,
        companyId: memberCompanyId(caller.profile, plan.callerUid),
        targetUid: plan.targetUid,
        targetProfile: target.profile,
      });
      if (!again.ok) throw refusal(again);
      tx.update(db.collection("users").doc(plan.targetUid), {
        removedAt: FieldValue.delete(),
        removedBy: FieldValue.delete(),
        removedCompanyName: FieldValue.delete(),
        restoredAt: FieldValue.serverTimestamp(),
        restoredBy: plan.callerUid,
      });
      if (again.grantAdmin) {
        tx.set(db.collection("heartwoodAdmins").doc(plan.targetUid), {
          uid: plan.targetUid,
          role: "admin",
          companyId: "heartwood",
          inviteId: "",
          grantedBy: plan.callerUid,
          grantedAt: FieldValue.serverTimestamp(),
        });
      }
    });
    return { ...plan, ok: true, deletesAuth: false, deletesHistory: false };
  } catch (err) {
    if (err && err.result) return err.result;
    throw err;
  }
}

export function removalDeps(db, now = () => new Date()) {
  return {
    today() { return brisbaneToday(now()); },
    async getUser(uid) {
      const [snap, grant] = await Promise.all([
        db.collection("users").doc(uid).get(),
        db.collection("heartwoodAdmins").doc(uid).get(),
      ]);
      return userView(snap, grant);
    },
    async getCompany(companyId) {
      if (!companyId || companyId === "heartwood") {
        const snap = await db.collection("companies").doc(companyId || "heartwood").get();
        return snap.exists ? (snap.data() || {}) : null;
      }
      const snap = await db.collection("companies").doc(companyId).get();
      return snap.exists ? (snap.data() || {}) : null;
    },
    async listStaff(companyId) {
      const snap = await db.collection("users").where("companyId", "==", companyId).get();
      return snap.docs.map(docSnap => ({ uid: docSnap.id, ...(docSnap.data() || {}) }));
    },
    async listAssignedJobs(uid) {
      const snap = await db.collection("jobs").where("assigned", "array-contains", uid).get();
      return snap.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() || {}) }));
    },
    async getInvite(id) {
      const snap = await db.collection("invites").doc(id).get();
      return snap.exists ? { id: snap.id, ...(snap.data() || {}) } : null;
    },
    commit: plan => commitRemoval(db, plan),
    commitRestore: plan => commitRestore(db, plan),
  };
}
