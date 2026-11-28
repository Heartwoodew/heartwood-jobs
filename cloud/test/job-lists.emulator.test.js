// F4 (29 Nov 2026): the bounded job-list queries app.js now runs must pass cloud/firestore.production.rules for the
// people who run them, and crew still get no money. Fake data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDocs, setDoc, collection, query, where, orderBy, limit, getCountFromServer } from "firebase/firestore";
import { doneCutoff, crewCutoff, olderDoneDecision } from "../../app/features/job-lists.js";

const TODAY = "2026-11-29", CUT = doneCutoff(TODAY), CREW = crewCutoff(TODAY);
let env;
test.before(async () => {
  env = await initializeTestEnvironment({ projectId: "demo-job-lists",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") } });
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/hwadm"), { role: "admin", name: "Ann", companyId: "heartwood", tenantId: "heartwood" });
    await setDoc(doc(d, "users/op1"), { role: "operator", name: "Sam", companyId: "heartwood", tenantId: "heartwood" });
    await setDoc(doc(d, "users/badm"), { role: "admin", name: "Bea", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "users/bop"), { role: "operator", name: "Bo", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "companies/bravo"), { name: "Bravo", companyId: "bravo", tenantId: "bravo", plan: "base", billing: { provider: "stripe", status: "active" } });
    const J = (id, x) => setDoc(doc(d, "jobs/" + id), { companyId: "heartwood", tenantId: "heartwood", description: id, ...x });
    await J("recentDone", { status: "Done", date: "2026-11-20", assigned: ["op1"] });
    await J("oldInvoiced", { status: "Done", date: "2025-03-01", invoiced: true, invoiceNo: "5410", assigned: ["op1"] });
    await J("oldWaiting", { status: "Done", date: "2025-04-01", assigned: ["op1"] });
    await J("oldRemoved", { status: "Done", date: "2025-05-01", invoiceExcluded: true });
    await J("upcoming", { status: "Scheduled", date: "2026-12-10", assigned: ["op1"], seriesId: "s1" });
    await J("staleOpen", { status: "In progress", date: "2026-06-01", assigned: ["op1"], seriesId: "s1" });
    await J("undated", { status: "Scheduled", date: "", assigned: ["op1"] });
    await setDoc(doc(d, "jobs/bravoDone"), { companyId: "bravo", tenantId: "bravo", status: "Done", date: "2026-11-21", assigned: ["bop"] });
    await setDoc(doc(d, "jobMoney/recentDone"), { companyId: "heartwood", jobId: "recentDone", invoiceAmount: 1000 });
    for (let i = 0; i < 25; i++) await setDoc(doc(d, "hoursExports/hx" + i), { companyId: "bravo", createdAt: new Date(Date.UTC(2026, 10, 1 + i)), rows: [] });
  });
});
test.after(async () => { if (env) await env.cleanup(); });
const db = uid => env.authenticatedContext(uid).firestore();
const jobsQ = (f, company, ...c) => query(collection(f, "jobs"), where("companyId", "==", company), ...c);
const ids = s => s.docs.map(d => d.id).sort();

test("admin: the Done window, the older list and the start-up counts pass the rules", async () => {
  const f = db("hwadm"), D = where("status", "==", "Done");
  assert.deepEqual(ids(await assertSucceeds(getDocs(jobsQ(f, "heartwood", D, where("date", ">=", CUT))))), ["recentDone"]);
  assert.deepEqual(ids(await assertSucceeds(getDocs(jobsQ(f, "heartwood", D, where("date", "<", CUT))))), ["oldInvoiced", "oldRemoved", "oldWaiting"]);
  const n = async (...c) => (await assertSucceeds(getCountFromServer(jobsQ(f, "heartwood", D, ...c)))).data().count;
  const counts = { total: await n(), recent: await n(where("date", ">=", CUT)), older: await n(where("date", "<", CUT)),
    olderInvoiced: await n(where("invoiced", "==", true), where("date", "<", CUT)), olderRemoved: await n(where("invoiceExcluded", "==", true), where("date", "<", CUT)) };
  assert.deepEqual(counts, { total: 4, recent: 1, older: 3, olderInvoiced: 1, olderRemoved: 1 });
  assert.equal(olderDoneDecision(counts).mode, "older", "oldWaiting is not invoiced, so older Done jobs load at start-up");
  assert.deepEqual(ids(await assertSucceeds(getDocs(jobsQ(f, "heartwood", where("seriesId", "==", "s1"))))), ["staleOpen", "upcoming"]);
});

test("another company's admin can't run Heartwood's windowed Done queries", async () => {
  const f = db("badm");
  await assertFails(getDocs(jobsQ(f, "heartwood", where("status", "==", "Done"), where("date", ">=", CUT))));
  await assertFails(getCountFromServer(jobsQ(f, "heartwood", where("status", "==", "Done"))));
  assert.deepEqual(ids(await assertSucceeds(getDocs(jobsQ(f, "bravo", where("status", "==", "Done"), where("date", ">=", CUT))))), ["bravoDone"]);
});

test("crew: the three windowed assigned-job queries pass and cover active, upcoming and undated work", async () => {
  const f = db("op1"), mine = where("assigned", "array-contains", "op1");
  const w = ids(await assertSucceeds(getDocs(jobsQ(f, "heartwood", mine, where("date", ">=", CREW)))));
  const u = ids(await assertSucceeds(getDocs(jobsQ(f, "heartwood", mine, where("date", "==", "")))));
  const o = ids(await assertSucceeds(getDocs(jobsQ(f, "heartwood", mine, where("status", "in", ["Scheduled", "In progress"])))));
  assert.deepEqual(w, ["recentDone", "upcoming"]);
  assert.deepEqual(u, ["undated"]);
  assert.deepEqual(o, ["staleOpen", "undated", "upcoming"]);
  // Still no prices, and no Done list without the assigned filter.
  await assertFails(getDocs(query(collection(f, "jobMoney"), where("companyId", "==", "heartwood"))));
  await assertFails(getDocs(jobsQ(f, "heartwood", where("status", "==", "Done"), where("date", ">=", CUT))));
  // Another company's crew member filtering on their own uid gets nothing of Heartwood's (the rules allow only jobs
  // assigned to them, and none are).
  assert.equal((await getDocs(jobsQ(db("bop"), "heartwood", where("assigned", "array-contains", "bop"), where("date", ">=", CREW)))).size, 0);
});

test("hours exports: the latest 20 only", async () => {
  const s = await assertSucceeds(getDocs(query(collection(db("badm"), "hoursExports"), where("companyId", "==", "bravo"), orderBy("createdAt", "desc"), limit(20))));
  assert.equal(s.size, 20);
  assert.equal(s.docs[0].id, "hx24");
});
