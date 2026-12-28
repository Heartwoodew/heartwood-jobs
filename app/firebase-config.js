// Paste the web-app config from Firebase console > Project settings > Your apps.
// These values are NOT secrets (security comes from Auth + firestore.rules), so committing them is fine.
export const firebaseConfig = {
  apiKey: "AIzaSyBFtHi3ms9hqOq48k_nW3k_ThCvQqXrn-Q",
  authDomain: "heartwood-9f37f.firebaseapp.com",
  projectId: "heartwood-9f37f",
  storageBucket: "heartwood-9f37f.firebasestorage.app",
  messagingSenderId: "414325106644",
  appId: "1:414325106644:web:0163e3ccfe965dd6fa9841",
};
// Local testing: open the app with ?emu=1 (or on localhost) to use the Firebase Emulator Suite.
// Public Web Push certificate from Firebase console > Project settings >
// Cloud Messaging > Web Push certificates. Not a secret. The private key stays in Firebase.
export const vapidKey = "BMyCNKMjDvbOQW74GyjS7GlTo-Qe7r203dbshLNIPpuDcaafAuZmq-WSjX7Ptys4ZTXEH1GKy8QhtkNsaD1Zlk8";
export const useEmulator = location.hostname === "localhost" || location.hostname === "127.0.0.1" || new URLSearchParams(location.search).has("emu");
// Email capture stays on. features/cloud-storage.js also mirrors new photos and receipts
// into private Storage when the bucket accepts them. This flag stays false so the app
// does not switch to Storage-only. See cloud/MIGRATION.md. Do not deploy rules from here.
export const photosEnabled = false;
// Firebase App Check. Leave the site key empty until the web app is registered in
// Firebase Console > App Check. A non-empty key turns on initializeAppCheck with
// reCAPTCHA Enterprise (or set appCheckProvider to "v3"). Enforcement stays off
// until it is enabled in the console. The site key is not a secret.
export const appCheckSiteKey = "";
export const appCheckProvider = "enterprise";
