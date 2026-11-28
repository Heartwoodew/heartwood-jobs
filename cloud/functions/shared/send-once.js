// Send-once claims for customer emails sent from a callable (quotes, certificates).
// Two quick taps on Send used to call Resend twice, so the customer got two emails (stress test F1, 28 Nov 2026).
// Each send now claims mailSendClaims/{key} in a transaction first. The key is a hash of what is being sent and to whom.
//  - A repeat of the same send while the first is in flight, or within SEND_ONCE_WINDOW_MS after it was sent, is a
//    duplicate. It sends nothing and returns ok, so the second tap just says "sent".
//  - A claim left "sending" longer than SEND_ONCE_LEASE_MS (a crashed call) can be taken again. It reuses the same
//    nonce, so the Resend Idempotency-Key is the same and Resend replays the first send instead of sending again.
//  - A failed send releases the claim, so the user can try again straight away.
//  - Sending the same thing again after the window is a deliberate resend. It gets a new nonce and goes out.
// Clients can't read or write mailSendClaims: no rule matches it, and the Admin SDK ignores rules.
import { createHash, randomBytes } from "node:crypto";

export const SEND_ONCE_COLLECTION = "mailSendClaims";
export const SEND_ONCE_WINDOW_MS = 2 * 60 * 1000;
export const SEND_ONCE_LEASE_MS = 60 * 1000;

const sha = s => createHash("sha256").update(String(s)).digest("hex");

/** Stable JSON: object keys sorted, so the same document always hashes the same way. */
export function stableJson(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
  if (typeof v.toMillis === "function") return JSON.stringify({ ms: v.toMillis() });
  if (Array.isArray(v)) return "[" + v.map(stableJson).join(",") + "]";
  return "{" + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ":" + stableJson(v[k])).join(",") + "}";
}

/** mailSendClaims doc id: "<kind>-<40 hex>". */
export function sendOnceKey(kind, parts) {
  return `${String(kind).replace(/[^a-z0-9]/gi, "").slice(0, 20)}-${sha(stableJson(parts)).slice(0, 40)}`;
}

export const normEmail = to => String(to || "").trim().toLowerCase();

/** Pure decision on an existing claim. { action: "send" | "duplicate", nonce?, reason } */
export function decideClaim(existing, nowMs, { windowMs = SEND_ONCE_WINDOW_MS, leaseMs = SEND_ONCE_LEASE_MS } = {}) {
  if (!existing) return { action: "send", reason: "new" };
  const at = Number(existing.atMs) || 0;
  const age = nowMs - at;
  if (existing.state === "sending") {
    if (age < leaseMs) return { action: "duplicate", reason: "in-flight" };
    return { action: "send", nonce: existing.nonce, reason: "stale-lease" };
  }
  if (existing.state === "sent" && age < windowMs) return { action: "duplicate", reason: "just-sent" };
  return { action: "send", reason: existing.state === "sent" ? "resend" : "after-failure" };
}

/** Firestore-backed claim. Returns { claimed, nonce, reason }. */
export async function claimSend(db, key, { kind = "", uid = "", nowMs = Date.now() } = {}) {
  const ref = db.collection(SEND_ONCE_COLLECTION).doc(key);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = decideClaim(snap.exists ? snap.data() : null, nowMs);
    if (d.action === "duplicate") return { claimed: false, reason: d.reason };
    const nonce = d.nonce || randomBytes(9).toString("hex");
    tx.set(ref, { kind, uid, state: "sending", nonce, atMs: nowMs, tries: ((snap.exists && snap.data().tries) || 0) + 1 });
    return { claimed: true, nonce, reason: d.reason };
  });
}

/** Records the outcome. Only the holder of the nonce can finish. A failure deletes the claim. */
export async function finishSend(db, key, nonce, ok, { nowMs = Date.now(), messageId = "" } = {}) {
  const ref = db.collection(SEND_ONCE_COLLECTION).doc(key);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().nonce !== nonce) return;
    if (ok) tx.update(ref, { state: "sent", atMs: nowMs, messageId: String(messageId || "").slice(0, 100) });
    else tx.delete(ref);
  });
}

/** Deps for the *Work functions, backed by Firestore. */
export function firestoreSendOnce(db, { kind, uid }) {
  return {
    claim: key => claimSend(db, key, { kind, uid }),
    finish: (key, nonce, ok, messageId) => finishSend(db, key, nonce, ok, { messageId }),
  };
}

/** In-memory version for unit tests. */
export function memorySendOnce(clock = () => Date.now()) {
  const store = new Map();
  return {
    store,
    async claim(key) {
      const d = decideClaim(store.get(key) || null, clock());
      if (d.action === "duplicate") return { claimed: false, reason: d.reason };
      const nonce = d.nonce || randomBytes(9).toString("hex");
      store.set(key, { state: "sending", nonce, atMs: clock() });
      return { claimed: true, nonce, reason: d.reason };
    },
    async finish(key, nonce, ok) {
      const cur = store.get(key);
      if (!cur || cur.nonce !== nonce) return;
      if (ok) store.set(key, { ...cur, state: "sent", atMs: clock() }); else store.delete(key);
    },
  };
}
