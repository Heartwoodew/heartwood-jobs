// F1: the Firestore-backed send-once claim under real emulator transactions. Ten racing taps claim once; finishing
// with the wrong nonce is ignored; a failure releases the claim. Admin SDK against the Firestore emulator only.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { claimSend, finishSend, SEND_ONCE_COLLECTION } from "../functions/shared/send-once.js";

const req = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp, getApps } = req("firebase-admin/app");
const { getFirestore } = req("firebase-admin/firestore");

test("send-once claim: racing taps, wrong nonce, release on failure", async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "runs only against the Firestore emulator");
  if (!getApps().length) initializeApp({ projectId: "demo-heartwood" });
  const db = getFirestore();
  const key = "quote-" + "a".repeat(40);
  await db.collection(SEND_ONCE_COLLECTION).doc(key).delete();
  const results = await Promise.all(Array.from({ length: 10 }, () => claimSend(db, key, { kind: "quote", uid: "adm" })));
  const won = results.filter(r => r.claimed);
  assert.equal(won.length, 1, "exactly one tap claims the send");
  assert.ok(results.filter(r => !r.claimed).every(r => r.reason === "in-flight"));
  await finishSend(db, key, "not-the-nonce", true);
  assert.equal((await db.collection(SEND_ONCE_COLLECTION).doc(key).get()).data().state, "sending");
  await finishSend(db, key, won[0].nonce, false);
  assert.equal((await db.collection(SEND_ONCE_COLLECTION).doc(key).get()).exists, false, "a failure releases the claim");
  const again = await claimSend(db, key, { kind: "quote" });
  assert.equal(again.claimed, true);
  await finishSend(db, key, again.nonce, true, { messageId: "em_1" });
  const after = await claimSend(db, key, { kind: "quote" });
  assert.deepEqual(after, { claimed: false, reason: "just-sent" });
});
