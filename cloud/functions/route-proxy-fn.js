// Callable proxy for Best route. The OpenRouteService key stays in Secret Manager
// as ORS_API_KEY. The phone sends coordinates only. A failed call is the client's
// cue to draw the straight-line estimate. This file does not deploy itself.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import {
  ORS_BASE,
  applyQuota,
  authorizeRouteCaller,
  callOpenRoute,
  validateRouteRequest,
} from "./route-proxy.js";
import { allowedOrsBase } from "./ors-base.js";

const REGION = "australia-southeast1";
const ORS_API_KEY = defineSecret("ORS_API_KEY");

function ensureAdmin() {
  if (!getApps().some(app => app.name === "[DEFAULT]")) initializeApp();
}

async function claimQuota(db, companyId, kind, now) {
  const ref = db.collection("routeQuota").doc(companyId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const next = applyQuota(snap.exists ? snap.data() : null, kind, now);
    if (!next.ok) return next;
    tx.set(ref, { ...next.quota, companyId, updatedAt: FieldValue.serverTimestamp() });
    return next;
  });
}

export const routeProxy = onCall(
  { region: REGION, secrets: [ORS_API_KEY], timeoutSeconds: 30, memory: "256MiB" },
  async request => {
    const uid = request && request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to plan a route.");
    ensureAdmin();
    const db = getFirestore();
    const user = await db.collection("users").doc(uid).get();
    const gate = authorizeRouteCaller({ uid, profile: user.exists ? user.data() : null });
    if (!gate.ok) throw new HttpsError(gate.code, gate.message);
    const checked = validateRouteRequest(request.data);
    if (!checked.ok) throw new HttpsError("invalid-argument", checked.message);
    const claimed = await claimQuota(db, gate.companyId, checked.kind, new Date());
    if (!claimed.ok) throw new HttpsError(claimed.code || "resource-exhausted", claimed.message);
    const key = String(ORS_API_KEY.value() || "").trim();
    if (!key) throw new HttpsError("failed-precondition", "Road routing is not configured.");
    const base = allowedOrsBase(process.env.ORS_BASE_URL || ORS_BASE);
    let called;
    try {
      called = await callOpenRoute(checked, { key, baseUrl: base, fetchImpl: fetch });
    } catch {
      throw new HttpsError("unavailable", "Road routing did not answer.");
    }
    if (!called.ok) throw new HttpsError("unavailable", "Road routing did not answer.");
    return called.json;
  },
);
