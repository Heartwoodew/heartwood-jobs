// firebase/storage with a global cap on in-flight client calls (STRESS_STORAGE_CONC, default 6).
// The Storage emulator evaluates every request's rules (including firestore.get() cross-service calls) on a small pool
// and wedges for good when ~50 uploads arrive at once, so every later Storage call times out. Production Storage does
// not have that limit, so the cap keeps the run measuring the rules and the app flow, not the emulator's thread pool.
// Queueing time is included in the caller's op latency (and its 30 s timeout), and is also reported as storageQueue.
import * as S from "firebase/storage";
export * from "firebase/storage";

const CAP = Math.max(1, Number(process.env.STRESS_STORAGE_CONC || 6));
let active = 0;
const waiters = [];
export const storageQueue = { cap: CAP, calls: 0, waitedMs: 0, maxQueue: 0 };
async function slot(fn) {
  storageQueue.calls++;
  if (active >= CAP) {
    const t0 = performance.now();
    await new Promise(r => { waiters.push(r); storageQueue.maxQueue = Math.max(storageQueue.maxQueue, waiters.length); });
    storageQueue.waitedMs += performance.now() - t0;
  }
  active++;
  try { return await fn(); } finally { active--; const next = waiters.shift(); if (next) next(); }
}
export const uploadBytes = (...a) => slot(() => S.uploadBytes(...a));
export const getBytes = (...a) => slot(() => S.getBytes(...a));
export const listAll = (...a) => slot(() => S.listAll(...a));
export const getMetadata = (...a) => slot(() => S.getMetadata(...a));
export const getDownloadURL = (...a) => slot(() => S.getDownloadURL(...a));
export const deleteObject = (...a) => slot(() => S.deleteObject(...a));
