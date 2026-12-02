// Background QLD Globe check. australia-southeast1, v2, jobs/{jobId}.
// Writes geo, geoCheckedAt and geoStatus only. Does not change the address,
// the diary log, assignees, or any other field, so the daily-change push
// (which watches the schedule fields) does not fire, and this write does not
// call the function again: the address is unchanged on the next event.
// A manual pin or a qld-globe pin for the same address is not overwritten.
// TEST and demo companies are skipped the same way as the other workers.
// Do not deploy from this branch. cloud/scripts/refuse-live-deploy.js still
// refuses firebase deploy. Do not edit that guard.
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { searchQld } from "./shared/qld-globe.js";
import { applyQldVerify, companyIdOf, needsQldCheck, normAddress, protectedPin, tenantSkipped } from "./shared/qld-verify.js";

const REGION = "australia-southeast1";

function ensureAdmin() {
  if (!getApps().some(app => app.name === "[DEFAULT]")) initializeApp();
}

export const qldGlobeVerify = onDocumentWritten(
  { document: "jobs/{jobId}", region: REGION, timeoutSeconds: 60, memory: "256MiB" },
  async (event) => {
    if (process.env.NODE_TEST_CONTEXT) return;
    const beforeSnap = event.data && event.data.before;
    const afterSnap = event.data && event.data.after;
    const before = beforeSnap && beforeSnap.exists ? beforeSnap.data() : null;
    const after = afterSnap && afterSnap.exists ? afterSnap.data() : null;
    if (!after || !needsQldCheck(before, after)) return;
    if (tenantSkipped(null, after)) return;
    ensureAdmin();
    const db = getFirestore();
    const companyId = companyIdOf(after);
    let company = null;
    try {
      if (companyId) {
        const companySnap = await db.collection("companies").doc(companyId).get();
        company = companySnap.exists ? companySnap.data() : null;
      }
    } catch {
      return;
    }
    if (tenantSkipped(company, after)) return;
    const plan = await applyQldVerify({ before, after, company, search: searchQld });
    if (!plan || plan.action !== "write" || !plan.patch) return;
    const wanted = normAddress(after.address);
    const ref = db.collection("jobs").doc(event.params.jobId);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const current = snap.data() || {};
      if (normAddress(current.address) !== wanted) return;
      if (protectedPin(current)) return;
      tx.update(ref, plan.patch);
    });
  },
);
