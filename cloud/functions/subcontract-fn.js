// Callable entry points for subcontracting. The phone never writes another
// company's data. Mail stays behind INVITE_EMAIL_ENABLED. This file does not
// touch Stripe and does not change that switch.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { defineSecret } from "firebase-functions/params";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { sendViaResend } from "./shared/staff-invites.js";
import {
  depsFromFirestore,
  handleCreateConnectCode,
  handleJobSync,
  handleRequestLink,
  handleRespondLink,
  handleRespondOffer,
  handleSendJob,
  subcontractFailureText,
} from "./subcontract.js";

const REGION = "australia-southeast1";
const RESEND_API_KEY = defineSecret("RESEND_API_KEY");

function ensureAdmin() {
  if (!getApps().some(app => app.name === "[DEFAULT]")) initializeApp();
}

function fail(reason) {
  const code = reason === "unauthenticated" ? "unauthenticated"
    : reason === "not-found" || reason === "no-job" ? "not-found"
      : reason === "expired" || reason === "already-open" || reason === "not-pending" || reason === "test-real" || reason === "too-many-codes" || reason === "copy-failed" || reason === "bad-price" || reason === "bad-reason"
        ? "failed-precondition"
        : "permission-denied";
  throw new HttpsError(code, subcontractFailureText(reason));
}

function uidOf(request) {
  return request && request.auth && request.auth.uid;
}

async function copyStorage(from, to) {
  const bucket = getStorage().bucket();
  const [buf] = await bucket.file(from).download();
  await bucket.file(to).save(buf, { resumable: false });
}

async function listStoragePhotos(companyId, jobId) {
  const bucket = getStorage().bucket();
  const prefix = `tenants/${companyId}/jobs/${jobId}/photos/`;
  const [files] = await bucket.getFiles({ prefix });
  return (files || [])
    .map(file => file.name)
    .filter(name => name.startsWith(prefix) && name.length > prefix.length)
    .map(path => ({ path, id: path.split("/").pop() }));
}

function liveDeps(extra = {}) {
  ensureAdmin();
  return depsFromFirestore(getFirestore(), {
    env: process.env,
    allowLiveMail: process.env.INVITE_EMAIL_ENABLED === "true",
    copyFile: copyStorage,
    listPhotos: listStoragePhotos,
    ...extra,
  });
}

export const createConnectCode = onCall({ region: REGION }, async request => {
  if (!uidOf(request)) throw new HttpsError("unauthenticated", subcontractFailureText("unauthenticated"));
  if (process.env.NODE_TEST_CONTEXT) throw new HttpsError("failed-precondition", subcontractFailureText("not-found"));
  const result = await handleCreateConnectCode(liveDeps(), { uid: request.auth.uid });
  if (!result.ok) fail(result.reason);
  return result;
});

export const requestCompanyLink = onCall({ region: REGION, secrets: [RESEND_API_KEY] }, async request => {
  if (!uidOf(request)) throw new HttpsError("unauthenticated", subcontractFailureText("unauthenticated"));
  if (process.env.NODE_TEST_CONTEXT) throw new HttpsError("failed-precondition", subcontractFailureText("not-found"));
  const data = request.data || {};
  const result = await handleRequestLink(liveDeps({
    sendMail: async payload => sendViaResend({
      apiKey: RESEND_API_KEY.value(),
      payload,
      fetchImpl: fetch,
      idempotencyKey: "subinvite-" + String(payload.to && payload.to[0] || "").slice(0, 80),
    }),
  }), { uid: request.auth.uid, code: data.code, email: data.email });
  if (!result.ok && result.reason !== "not-on-callup") fail(result.reason);
  return result;
});

export const respondCompanyLink = onCall({ region: REGION }, async request => {
  if (!uidOf(request)) throw new HttpsError("unauthenticated", subcontractFailureText("unauthenticated"));
  if (process.env.NODE_TEST_CONTEXT) throw new HttpsError("failed-precondition", subcontractFailureText("not-found"));
  const data = request.data || {};
  const result = await handleRespondLink(liveDeps(), {
    uid: request.auth.uid,
    linkId: data.linkId,
    accept: data.accept === true,
    reason: data.reason,
  });
  if (!result.ok) fail(result.reason);
  return result;
});

export const sendSubcontractJob = onCall({ region: REGION, timeoutSeconds: 60, memory: "512MiB" }, async request => {
  if (!uidOf(request)) throw new HttpsError("unauthenticated", subcontractFailureText("unauthenticated"));
  if (process.env.NODE_TEST_CONTEXT) throw new HttpsError("failed-precondition", subcontractFailureText("not-found"));
  const data = request.data || {};
  const result = await handleSendJob(liveDeps(), {
    uid: request.auth.uid,
    jobId: data.jobId,
    toCompanyId: data.toCompanyId,
    include: { ...(data.include || {}), message: data.message, price: data.price },
  });
  if (!result.ok) fail(result.reason);
  return result;
});

export const respondSubcontractJob = onCall({ region: REGION, timeoutSeconds: 120, memory: "512MiB" }, async request => {
  if (!uidOf(request)) throw new HttpsError("unauthenticated", subcontractFailureText("unauthenticated"));
  if (process.env.NODE_TEST_CONTEXT) throw new HttpsError("failed-precondition", subcontractFailureText("not-found"));
  const data = request.data || {};
  const result = await handleRespondOffer(liveDeps(), {
    uid: request.auth.uid,
    offerId: data.offerId,
    accept: data.accept === true,
    reason: data.reason,
  });
  if (!result.ok) fail(result.reason);
  return result;
});

export const subcontractJobSync = onDocumentWritten(
  { document: "jobs/{jobId}", region: REGION, timeoutSeconds: 120, memory: "512MiB" },
  async event => {
    if (process.env.NODE_TEST_CONTEXT) return;
    const afterSnap = event.data && event.data.after;
    const after = afterSnap && afterSnap.exists ? afterSnap.data() : null;
    if (!after || !after.subcontract || after.subcontract.role !== "receiver") return;
    const beforeSnap = event.data && event.data.before;
    const before = beforeSnap && beforeSnap.exists ? beforeSnap.data() : null;
    await handleJobSync(liveDeps(), { jobId: event.params.jobId, before, after });
  },
);
