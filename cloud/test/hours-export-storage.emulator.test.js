// Hours spreadsheet upload (hoursExports/<id>/<file>.xlsx) against the production Storage rules.
// Regression: Alex's users/{uid} profile pointing at another company (the stray "Yard demo" profile) made Storage
// resolve his tenant to that company, so the Heartwood upload failed with storage/unauthorized while Firestore
// (hxAdmin, by uid) and the app both treat him as Heartwood. Fake data only. Does not touch heartwood-9f37f.
import test from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, setDoc, deleteDoc } from "firebase/firestore";
import { getBytes, ref, uploadBytes } from "firebase/storage";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2", PATRICK = "R7t41e54Ykcdk9WPdVZnDd697iI2";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const FILE = "Heartwood_hours_2026-11-23_to_2026-11-29.xlsx";
const bytes = new Uint8Array([80, 75, 3, 4]);
let env, n = 0;
const nextId = () => "hx" + String(++n).padStart(16, "0");
const store = uid => env.authenticatedContext(uid).storage();
const upload = (uid, companyId, { id = nextId(), uploaderUid = uid } = {}) => uploadBytes(ref(store(uid), `hoursExports/${id}/${FILE}`), bytes,
  { contentType: XLSX, customMetadata: { purpose: "hours-export", uploaderUid, exportId: id, companyId } });
const setProfile = (uid, data) => env.withSecurityRulesDisabled(c => data ? setDoc(doc(c.firestore(), "users", uid), data) : deleteDoc(doc(c.firestore(), "users", uid)));
const STRAY = { name: "Yard demo", role: "admin", companyId: "yard-demo-ze2c", tenantId: "yard-demo-ze2c", email: "alex@heartwoodew.com" };

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-heartwood",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
    storage: { rules: readFileSync(new URL("../production/storage.rules", import.meta.url), "utf8") },
  });
  await env.clearFirestore();
  await env.clearStorage();
  await setProfile(PATRICK, { name: "Patrick", role: "operator", companyId: "heartwood" });
  await setProfile("hwAdmin", { name: "HW admin", role: "admin", companyId: "heartwood" });
  await setProfile("hwOp", { name: "HW op", role: "operator", companyId: "heartwood" });
  await setProfile("acmeAdmin", { name: "Acme admin", role: "admin", companyId: "acme", tenantId: "acme" });
  await setProfile("acmeOp", { name: "Acme op", role: "operator", companyId: "acme", tenantId: "acme" });
  await env.withSecurityRulesDisabled(async c => {
    const d = c.firestore();
    await setDoc(doc(d, "hoursExports/hxheartwoodfile001"), { companyId: "heartwood" });
    await setDoc(doc(d, "hoursExports/hxacmefile00000001"), { companyId: "acme" });
    const s = c.storage();
    await uploadBytes(ref(s, `hoursExports/hxheartwoodfile001/${FILE}`), bytes, { contentType: XLSX });
    await uploadBytes(ref(s, "hoursExports/hxacmefile00000001/Acme_hours.xlsx"), bytes, { contentType: XLSX });
  });
});
test.after(async () => { if (env) await env.cleanup(); });

test("Alex uploads Heartwood hours with no profile", async () => {
  await setProfile(ALEX, null);
  await assertSucceeds(upload(ALEX, "heartwood"));
});

test("Alex uploads Heartwood hours even with a stray other-company profile, and cannot upload as that company", async () => {
  await setProfile(ALEX, STRAY);
  await assertSucceeds(upload(ALEX, "heartwood"));
  await assertFails(upload(ALEX, "yard-demo-ze2c"));
  await assertSucceeds(getBytes(ref(store(ALEX), `hoursExports/hxheartwoodfile001/${FILE}`)));
  await assertFails(getBytes(ref(store(ALEX), "hoursExports/hxacmefile00000001/Acme_hours.xlsx")));
  await setProfile(ALEX, null);
});

test("Patrick uploads Heartwood hours only", async () => {
  await assertSucceeds(upload(PATRICK, "heartwood"));
  await assertFails(upload(PATRICK, "acme"));
});

test("Other admins and staff are unchanged", async () => {
  await assertSucceeds(upload("hwAdmin", "heartwood"));
  await assertFails(upload("hwOp", "heartwood"));
  await assertSucceeds(upload("acmeAdmin", "acme"));
  await assertFails(upload("acmeAdmin", "heartwood"));
  await assertFails(upload("acmeOp", "acme"));
  await assertFails(getBytes(ref(store("acmeAdmin"), `hoursExports/hxheartwoodfile001/${FILE}`)));
  await assertFails(getBytes(ref(store("hwOp"), `hoursExports/hxheartwoodfile001/${FILE}`)));
  await assertFails(upload(ALEX, "heartwood", { uploaderUid: "someoneElse" }));
});
