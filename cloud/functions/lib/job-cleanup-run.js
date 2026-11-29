// cleanupOldJobs: deletes finished jobs an admin has already downloaded. Called by the admin's button only;
// there is no schedule. Every check in shared/job-cleanup.js runs again here with server data before a delete.
// Each job is copied to jobCleanupArchive first. There is no soft-delete flag on jobs, so the archive is the backup.
// Then the job doc, its subcollections, the job chat and the Storage files under tenants/{c}/jobs/{id}/ are removed.
// Keeps: receipts, claims, invoices, Xero records, and timesheets unless includeTimesheets is true.
// Heartwood on the live project (heartwood-9f37f) is refused unless JOB_CLEANUP_ALLOW_HEARTWOOD=true.
import { FieldValue as AdminFieldValue } from "firebase-admin/firestore";
import { isCompanyAdmin } from "../password-reset.js";
import {
  HEARTWOOD, LIVE_PROJECT_ID, MAX_JOBS_PER_RUN, checkCleanupRequest, explicitCompanyId, jobLabel, timesheetRemovals,
} from "../shared/job-cleanup.js";

// The ServiceM8 sync login is an admin in the rules file. It must not delete jobs.
export const SYNC_UID = "38SU5waAy4f9UI9N6JTqDMaYpQg2";

export function callerScope(uid, profile, heartwoodGrant = false) {
  if (uid === SYNC_UID) return { companyId: HEARTWOOD, isAdmin: false, name: profile && profile.name ? String(profile.name) : "" };
  const decision = isCompanyAdmin({ uid, profile, heartwoodGrant });
  return {
    companyId: decision.companyId,
    isAdmin: decision.ok === true,
    name: profile && profile.name ? String(profile.name) : "",
  };
}

function ms(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  return 0;
}

function archivePayload(job, nested) {
  const body = { job, subcollections: nested || {} };
  try {
    if (Buffer.byteLength(JSON.stringify(body)) <= 800000) return body;
  } catch { /* fall through to the short copy */ }
  return {
    truncated: true,
    job: {
      id: job.id,
      companyId: explicitCompanyId(job),
      status: job.status || "",
      sm8Status: job.sm8Status || "",
      date: job.date || "",
      completedAt: job.completedAt || null,
      client: job.client || "",
      address: job.address || "",
      sm8JobNo: job.sm8JobNo || "",
      jobNo: job.jobNo || "",
      notes: String(job.notes || "").slice(0, 2000),
    },
    subcollections: {},
  };
}

async function snapshotSubcollections(db, jobId) {
  const nested = {};
  let cols = [];
  try { cols = await db.collection("jobs").doc(jobId).listCollections(); } catch { cols = []; }
  for (const col of cols) {
    const snap = await col.limit(40).get();
    nested[col.id] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  return nested;
}

async function copyStorage(bucket, companyId, jobId) {
  const prefixes = [
    `tenants/${companyId}/jobs/${jobId}/`,
    `tenants/${companyId}/chat/jobs/${jobId}/`,
  ];
  const copied = [];
  for (const prefix of prefixes) {
    const [files] = await bucket.getFiles({ prefix });
    for (const file of files) {
      const [buf] = await file.download();
      const dest = `tenants/${companyId}/jobCleanupArchive/${jobId}/${file.name.split("/").slice(-2).join("_")}`;
      await bucket.file(dest).save(buf, { contentType: file.metadata && file.metadata.contentType || "application/octet-stream" });
      copied.push({ from: file.name, to: dest });
    }
  }
  return copied;
}

async function deleteStorage(bucket, companyId, jobId) {
  let n = 0;
  const prefix = `tenants/${companyId}/jobs/${jobId}/`;
  const [files] = await bucket.getFiles({ prefix });
  for (const file of files) {
    await file.delete({ ignoreNotFound: true });
    n += 1;
  }
  const chatPrefix = `tenants/${companyId}/chat/jobs/${jobId}/`;
  const [chatFiles] = await bucket.getFiles({ prefix: chatPrefix });
  for (const file of chatFiles) {
    await file.delete({ ignoreNotFound: true });
    n += 1;
  }
  return n;
}

export async function runJobCleanup({
  uid, data, db, bucket, nowMs = Date.now(), FieldValue = AdminFieldValue, projectId, allowLiveHeartwood,
} = {}) {
  const input = data || {};
  const exportId = typeof input.exportId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(input.exportId) ? input.exportId : "";
  const jobIds = Array.isArray(input.jobIds) ? input.jobIds.slice(0, MAX_JOBS_PER_RUN + 1) : [];
  const includeTimesheets = input.includeTimesheets === true;
  const project = projectId || process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "";
  const allowLive = allowLiveHeartwood === true || process.env.JOB_CLEANUP_ALLOW_HEARTWOOD === "true";
  const profileSnap = uid ? await db.collection("users").doc(uid).get() : null;
  let heartwoodGrant = false;
  if (uid) {
    const grant = await db.collection("heartwoodAdmins").doc(uid).get();
    heartwoodGrant = grant.exists && (grant.data() || {}).role === "admin";
  }
  const scope = callerScope(uid, profileSnap && profileSnap.exists ? profileSnap.data() : null, heartwoodGrant);
  const exportRef = exportId ? db.collection("cleanupExports").doc(exportId) : null;
  const exportSnap = exportRef ? await exportRef.get() : null;
  const exportDoc = exportSnap && exportSnap.exists ? { ...exportSnap.data(), createdAtMs: ms(exportSnap.data().createdAt) } : null;
  const refs = jobIds.filter(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id)).map(id => db.collection("jobs").doc(id));
  const snaps = refs.length ? await db.getAll(...refs) : [];
  const jobs = snaps.filter(s => s.exists).map(s => ({ id: s.id, ...s.data() }));
  const check = checkCleanupRequest({
    uid, companyId: scope.companyId, isAdmin: scope.isAdmin, exportDoc, nowMs, jobIds, jobs, typed: input.typed,
    projectId: project, allowLiveHeartwood: allowLive,
  });
  if (!check.ok) return check;

  const companyId = scope.companyId;
  const byId = new Map(jobs.map(j => [j.id, j]));
  const chosen = check.ids.map(id => byId.get(id));
  for (const job of chosen) {
    if (!job || explicitCompanyId(job) !== companyId) {
      return { ok: false, code: "permission-denied", reason: "other-company" };
    }
    if (companyId === HEARTWOOD && project === LIVE_PROJECT_ID && allowLive !== true) {
      return { ok: false, code: "failed-precondition", reason: "heartwood-live-locked" };
    }
  }

  const archives = [];
  try {
    for (const job of chosen) {
      const nested = await snapshotSubcollections(db, job.id);
      let storage = [];
      if (bucket) storage = await copyStorage(bucket, companyId, job.id);
      const ref = db.collection("jobCleanupArchive").doc(`${exportId}_${job.id}`.slice(0, 700));
      await ref.set({
        companyId,
        jobId: job.id,
        exportId,
        by: uid,
        at: FieldValue.serverTimestamp(),
        storage,
        ...archivePayload(job, nested),
      });
      archives.push(ref.id);
    }
  } catch {
    return { ok: false, code: "failed-precondition", reason: "backup-failed" };
  }

  // One run per download, even if the button is pressed twice. The archive is already written.
  const claimed = await db.runTransaction(async tx => {
    const s = await tx.get(exportRef);
    if (!s.exists || s.data().used === true || s.data().companyId !== companyId || s.data().createdBy !== uid) return false;
    tx.update(exportRef, { used: true, usedAt: FieldValue.serverTimestamp() });
    return true;
  });
  if (!claimed) return { ok: false, code: "failed-precondition", reason: "download-already-used" };

  let photosDeleted = 0;
  const deleted = [];
  for (const job of chosen) {
    if (explicitCompanyId(job) !== companyId) continue;
    if (bucket) photosDeleted += await deleteStorage(bucket, companyId, job.id);
    await db.recursiveDelete(db.collection("tenants").doc(companyId).collection("chats").doc("job_" + job.id));
    await db.recursiveDelete(db.collection("jobs").doc(job.id));
    deleted.push(job.id);
  }

  let entriesRemoved = 0, sheetsDeleted = 0;
  if (includeTimesheets) {
    const people = [...new Set(chosen.flatMap(j => Array.isArray(j.assigned) ? j.assigned : []).filter(x => typeof x === "string" && x))];
    const sheets = [];
    for (const person of people) {
      const s = await db.collection("timesheets").where("uid", "==", person).get();
      s.forEach(d => {
        const v = d.data() || {};
        const owned = explicitCompanyId(v) || (typeof v.tenantId === "string" ? v.tenantId.trim() : "");
        if (owned === companyId) sheets.push({ id: d.id, ...v });
      });
    }
    for (const plan of timesheetRemovals(sheets, chosen)) {
      const ref = db.collection("timesheets").doc(plan.id);
      const fresh = await ref.get();
      const current = fresh.exists ? (fresh.data() || {}) : null;
      const owned = current && (explicitCompanyId(current) || (typeof current.tenantId === "string" ? current.tenantId.trim() : ""));
      if (!current || owned !== companyId || current.sent === true) continue;
      if (plan.deleteSheet) { await ref.delete(); sheetsDeleted += 1; }
      else await ref.update(Object.fromEntries(plan.removeEntryIds.map(k => ["entries." + k, FieldValue.delete()])));
      entriesRemoved += plan.removeEntryIds.length;
    }
  }

  const log = {
    companyId, by: uid, byName: scope.name, at: FieldValue.serverTimestamp(), exportId,
    jobIds: deleted, jobLabels: chosen.filter(j => deleted.includes(j.id)).map(jobLabel), count: deleted.length,
    photosDeleted, includeTimesheets, timesheetEntriesRemoved: entriesRemoved, timesheetsDeleted: sheetsDeleted,
    archiveIds: archives,
    projectId: project,
  };
  const logRef = await db.collection("jobCleanupLog").add(log);
  return {
    ok: true, logId: logRef.id, deleted: deleted.length, photosDeleted,
    timesheetEntriesRemoved: entriesRemoved, timesheetsDeleted: sheetsDeleted, archiveIds: archives,
  };
}
