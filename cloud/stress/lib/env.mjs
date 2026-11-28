// Emulator-only Firebase handles: Admin SDK (the same firebase-admin copy the functions import, so their
// ensureAdmin() reuses this app) and @firebase/rules-unit-testing contexts with the PRODUCTION rules loaded.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { PROJECT } from "./guard.mjs";

const fnRequire = createRequire(new URL("../../functions/package.json", import.meta.url));
export const adminApp = fnRequire("firebase-admin/app");
export const adminFs = fnRequire("firebase-admin/firestore");
export const adminAuth = fnRequire("firebase-admin/auth");
export const adminStorage = fnRequire("firebase-admin/storage");
export const adminMessaging = fnRequire("firebase-admin/messaging");

export const RULES_FILE = new URL("../../firestore.production.rules", import.meta.url);
export const STORAGE_RULES_FILE = new URL("../../production/storage.rules", import.meta.url);

let rte;
export async function init() {
  if (!adminApp.getApps().some(a => a.name === "[DEFAULT]")) {
    adminApp.initializeApp({ projectId: PROJECT, storageBucket: PROJECT + ".appspot.com" });  // no credential: emulator hosts are set; the guard stubs any token fetch
  }
  const [fh, fp] = process.env.FIRESTORE_EMULATOR_HOST.split(":");
  const [sh, sp] = process.env.FIREBASE_STORAGE_EMULATOR_HOST.replace(/^https?:\/\//, "").split(":");
  rte = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { host: fh, port: Number(fp), rules: readFileSync(RULES_FILE, "utf8") },
    storage: { host: sh, port: Number(sp), rules: readFileSync(STORAGE_RULES_FILE, "utf8") },
  });
  return rte;
}
export const db = () => adminFs.getFirestore();
export const bucket = () => adminStorage.getStorage().bucket();
export const rulesEnv = () => rte;

const ctxCache = new Map();
// Client context for a uid with the production rules. Cached so a scenario with 1,000 calls opens one app per user.
export function client(uid, token = {}) {
  const key = uid + JSON.stringify(token);
  if (!ctxCache.has(key)) ctxCache.set(key, rte.authenticatedContext(uid, token));
  return ctxCache.get(key);
}
export const clientDb = (uid, token) => client(uid, token).firestore();
// Same bucket the Admin SDK (functions) reads: <project>.appspot.com.
export const clientStorage = (uid, token) => client(uid, token).storage(`gs://${PROJECT}.appspot.com`);
export async function cleanup() { if (rte) await rte.cleanup(); }
