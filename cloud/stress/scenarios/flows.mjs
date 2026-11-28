// Load scenarios through the client SDK with the production rules. Every write uses the app's own shapes.
import { doc, getDoc, getDocs, setDoc, updateDoc, collection, query, where, orderBy, limit, startAfter, serverTimestamp, arrayUnion, runTransaction, writeBatch } from "../lib/fs.mjs";
import { ref as sref, uploadBytes, listAll, getBytes } from "../lib/storage.mjs";
import { clientDb, clientStorage, db } from "../lib/env.mjs";
import { pool } from "../lib/metrics.mjs";
import { THIS_WEEK, addDays, entryIdOf, jobIdOf, pad } from "../lib/seed.mjs";
import { buildApproval, setRouteDepot } from "../../../app/features/route-order.js";

const allStaff = S => S.companies.flatMap(c => c.staff.map(uid => ({ uid, c: c.id })));

// ---------- Timesheets: concurrent clock on, machine pick, clock off, then admins mark the week sent ----------
export async function timesheets(S, t, m) {
  const wk = THIS_WEEK;
  const entryNew = (id, uid) => ({ id, source: "clock", status: "open", date: addDays(wk, 2), start: "06:00", finish: "", breakStart: "", breakEnd: "", note: "", job: "",
    clockOn: { at: serverTimestamp(), fix: "no location" }, enteredBy: uid, enteredByName: uid, enteredAt: serverTimestamp(), edits: {}, lastEditId: "" });
  const people = allStaff(S);
  await pool(people, t.conc, async ({ uid, c }) => {
    const d = clientDb(uid), id = entryIdOf(uid, wk), ref = doc(d, `timesheets/${uid}_${wk}`);
    const body = { uid, name: uid, weekStart: wk, weekEnd: addDays(wk, 6), days: {}, totalHrs: 0, updatedAt: serverTimestamp(), updatedAtIso: new Date().toISOString(),
      lastEntryId: id, entries: { [id]: entryNew(id, uid) }, companyId: c };
    const on = await m.time("timesheet.clockOn", () => setDoc(ref, body));
    if (!on.ok) return;
    // A second device (or an offline replay) re-sends the clock-on with a fresh server stamp: the recorded clock-on
    // time must not be rewritten. Expected refusal; the error text shows whether it hit the 1000-expression cap.
    await m.time("attack.timesheet.rewriteClockOn(replay)", () => setDoc(ref, body), "deny");
    const first = (await getDoc(ref)).data().entries[id];
    await m.time("timesheet.machinePick", () => updateDoc(ref, { [`entries.${id}`]: { ...first, machineChoice: "none", machineId: "", machineName: "" },
      lastEntryId: id, updatedAt: serverTimestamp(), updatedAtIso: new Date().toISOString(), totalHrs: 0, companyId: c }));
    // While clocked on the phone shares its position (app.js:4479, liveLocationBody).
    await m.time("feature.liveLocation.shareWhileClockedOn", () => setDoc(doc(d, `companies/${c}/liveLocations/${uid}`), { uid, name: uid, companyId: c, clockedOn: true, sharing: "gps",
      lat: -27.47, lng: 153.02, accuracy: 12, updatedAt: serverTimestamp(), weekStart: wk, entryId: id }));
    const cur = (await getDoc(ref)).data().entries[id];
    await m.time("timesheet.clockOff", () => updateDoc(ref, { [`entries.${id}`]: { ...cur, status: "closed", finish: "14:30", clockOff: { at: serverTimestamp(), fix: "no location" } },
      lastEntryId: id, updatedAt: serverTimestamp(), updatedAtIso: new Date().toISOString(), totalHrs: 8.5, companyId: c }));
  });
  // Admin views the week, then marks every sheet sent (the approve/send step).
  await pool(S.companies, t.conc, async co => {
    const d = clientDb(co.adm);
    const r = await m.time("timesheet.adminListWeek", () => getDocs(query(collection(d, "timesheets"), where("companyId", "==", co.id), where("weekStart", "==", wk))));
    if (r.ok) m.check(`timesheets visible to ${co.id} admin`, r.v.size === co.staff.length, `${r.v.size}/${co.staff.length}`);
    await pool(co.staff, 8, uid => m.time("timesheet.adminMarkSent", () => updateDoc(doc(d, `timesheets/${uid}_${wk}`), { sent: true, sentAt: new Date().toISOString(), sentBy: co.adm })));
  });
  // Integrity: one closed shift each, hours kept, nobody's week lost.
  let bad = 0;
  const snaps = !people.length ? [] : await db().getAll(...people.map(p => db().doc(`timesheets/${p.uid}_${wk}`)));
  for (const s of snaps) { const x = s.data(); const e = x && Object.values(x.entries || {}); if (!x || e.length !== 1 || e[0].status !== "closed" || x.totalHrs !== 8.5 || x.sent !== true) bad++; }
  m.check("timesheets: every staff member has exactly one closed 8.5h shift marked sent", bad === 0, `${bad} of ${people.length} wrong`);
}

// ---------- Jobs and dispatch: bulk create, reschedule, reassign, run sheets ----------
export async function jobsDispatch(S, t, m, fns) {
  const per = Math.max(5, Math.round(t.jobs / 5));
  const created = [];
  await pool(S.companies, t.conc, async co => {
    const d = clientDb(co.adm);
    await pool(Array.from({ length: per }, (_, i) => i), 8, async i => {
      const id = `${co.id}-new-${pad(i, 4)}`;
      const r = await m.time("job.create", () => setDoc(doc(d, "jobs", id), { companyId: co.id, tenantId: co.id, client: `Client ${pad(i % 30)}`, address: `${i} New St, Testville`,
        date: addDays(THIS_WEEK, 7 + (i % 5)), start: "07:00", status: "Scheduled", assigned: [co.staff[i % co.staff.length]], log: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
      if (r.ok) created.push({ id, co });
    });
  });
  // Bulk reschedule by the supervisor (planner drag): every new job moves a day and changes crew.
  let triggerRuns = 0;
  await pool(created, t.conc, async ({ id, co }) => {
    const d = clientDb(co.sup);
    const before = await db().doc(`jobs/${id}`).get();
    const r = await m.time("job.reschedule", () => updateDoc(doc(d, "jobs", id), { date: addDays(THIS_WEEK, 8), assigned: [co.staff[0], co.staff[1 % co.staff.length]], updatedAt: serverTimestamp() }));
    if (r.ok && fns && triggerRuns < 60) {
      // The three jobs/{jobId} triggers (recurrenceOnSave, dailyJobChangePush, prestartJobPush) each fire per write in production.
      triggerRuns++;
      const after = await db().doc(`jobs/${id}`).get();
      const ev = { params: { jobId: id }, data: { before, after } };
      for (const name of ["recurrenceOnSave", "dailyJobChangePush", "prestartJobPush"]) await m.time("trigger.jobs." + name, () => fns[name].run(ev));
    }
  });
  // Run sheets: the admin approves a route for each staff member for tomorrow.
  await pool(S.companies, t.conc, async co => {
    const d = clientDb(co.adm);
    setRouteDepot("1 Depot Rd, Testville QLD", { heartwood: false });
    await pool(co.staff, 8, async uid => {
      const built = buildApproval({ me: { uid: co.adm, name: "Admin", role: "admin" }, worker: { uid, name: uid }, companyId: co.id, date: addDays(THIS_WEEK, 8),
        jobIds: [jobIdOf(co.id, 1)], minutes: 30, km: 12, currentMinutes: 40, currentKm: 15 });
      if (!built.ok) { m.add("runSheet.approve", 0, "error", new Error("buildApproval " + built.reason)); return; }
      await m.time("runSheet.approve", () => setDoc(doc(d, "runSheets", built.id), { ...built.data, approvedAt: serverTimestamp() }, { merge: true }));
      await m.time("runSheet.workerRead", () => getDoc(doc(clientDb(uid), "runSheets", built.id)));
    });
  });
  const n = (await db().collection("jobs").where("date", "==", addDays(THIS_WEEK, 8)).count().get()).data().count;
  m.check("jobs: every rescheduled job landed on the new date", n >= created.length, `${n} >= ${created.length}`);
}

// ---------- Leave ----------
export async function leave(S, t, m) {
  const reqs = [];
  await pool(allStaff(S), t.conc, async ({ uid, c }, i) => {
    const id = "lv" + (uid.replace(/[^a-z0-9]/g, "") + "0000000000000000").slice(0, 16);
    const r = await m.time("leave.request", () => setDoc(doc(clientDb(uid), `companies/${c}/leaveRequests/${id}`), {
      uid, name: uid, type: i % 2 ? "sick" : "annual", start: addDays(THIS_WEEK, 21), end: addDays(THIS_WEEK, 22), startHalf: "", endHalf: "", reason: "stress",
      certificatePath: "", certificateName: "", status: "pending", decisionNote: "", decidedBy: "", decidedByName: "", decidedAt: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    if (r.ok) reqs.push({ id, c, i });
    // A staff member approving their own leave is refused.
    await m.time("attack.leave.selfApprove", () => updateDoc(doc(clientDb(uid), `companies/${c}/leaveRequests/${id}`), { status: "approved" }), "deny");
  });
  await pool(reqs, t.conc, async ({ id, c, i }) => {
    const co = S.companies.find(x => x.id === c);
    await m.time("leave.decide", () => updateDoc(doc(clientDb(co.sup), `companies/${c}/leaveRequests/${id}`), {
      status: i % 3 ? "approved" : "declined", decisionNote: "ok", decidedBy: co.sup, decidedByName: "Sup", decidedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });
  await pool(S.companies, t.conc, async co => {
    const r = await m.time("leave.adminList", () => getDocs(collection(clientDb(co.adm), `companies/${co.id}/leaveRequests`)));
    if (r.ok) m.check(`leave: ${co.id} admin sees all requests`, r.v.size === co.staff.length + 1, `${r.v.size}/${co.staff.length + 1}`);
  });
}

// ---------- Quotes ----------
export async function quotes(S, t, m) {
  await pool(S.companies, t.conc, async co => {
    const per = Math.max(2, Math.round(t.quotes / S.companies.length));
    await pool(Array.from({ length: per }, (_, i) => i), 6, async i => {
      const id = `${co.id}-q-${pad(i, 4)}`, who = i % 2 ? co.sup : co.adm;
      const base = { companyId: co.id, tenantId: co.id, client: `Client ${pad(i)}`, quoteStatus: "Draft", extraItems: [{ name: "Tip fees", qty: 1, rate: 120 }], priceOverrides: {},
        lines: [{ item: "Excavator 5t", hours: 8, rate: 140 }], totalEx: 1240, gst: 124, totalInc: 1364, createdBy: who, createdAt: serverTimestamp() };
      const r = await m.time("quote.create", () => setDoc(doc(clientDb(who), "quotes", id), base));
      if (!r.ok) return;
      await m.time("quote.edit", () => updateDoc(doc(clientDb(who), "quotes", id), { totalEx: 1300, updatedAt: serverTimestamp() }));
      // A supervisor may not change the guided price overrides (admin/manager only).
      if (who === co.sup) await m.time("attack.quote.supervisorPriceOverride", () => updateDoc(doc(clientDb(co.sup), "quotes", id), { priceOverrides: { excavator: 1 } }), "deny");
      await m.time("attack.quote.crewRead", () => getDoc(doc(clientDb(co.staff[0]), "quotes", id)), "deny");
    });
    await m.time("quote.list", () => getDocs(query(collection(clientDb(co.adm), "quotes"), where("companyId", "==", co.id))));
  });
}

// ---------- Photos and receipts in Storage ----------
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(2048).fill(7), 0xff, 0xd9]);
export async function storageFlows(S, t, m) {
  const per = Math.max(1, Math.round(t.photos / S.companies.length));
  await pool(S.companies, t.conc, async co => {
    await pool(Array.from({ length: per }, (_, i) => i), 6, async i => {
      const j = i % 40, jobId = jobIdOf(co.id, j), uid = co.staff[j % co.staff.length];
      const path = `tenants/${co.id}/jobs/${jobId}/photos/p${Date.now()}${i}.jpg`;
      await m.time("photo.upload", () => uploadBytes(sref(clientStorage(uid), path), JPEG, { contentType: "image/jpeg",
        customMetadata: { tenantId: co.id, jobId, uploaderUid: uid, purpose: "job-photo", batchCount: "1" } }));
      // Crew from another company, and unassigned crew, cannot upload to this job.
      const other = S.companies.find(x => x.id !== co.id);
      if (other) await m.time("attack.photo.otherCompanyUpload", () => uploadBytes(sref(clientStorage(other.staff[0]), path + "x.jpg"), JPEG, { contentType: "image/jpeg",
        customMetadata: { tenantId: co.id, jobId, uploaderUid: other.staff[0], purpose: "job-photo", batchCount: "1" } }), "deny");
    });
    await m.time("photo.officeList", () => listAll(sref(clientStorage(co.sup), `tenants/${co.id}/jobs/${jobIdOf(co.id, 0)}/photos`)));
    // Receipts: Firestore record then the image, then the Veolia guard trigger.
    await pool(co.staff.slice(0, Math.min(co.staff.length, 6)), 6, async (uid, i) => {
      const rid = `${uid}r${i}${Date.now() % 100000}`;
      const r = await m.time("receipt.create", () => setDoc(doc(clientDb(uid), "receipts", rid), { uid, companyId: co.id, tenantId: co.id, status: "queued", supplier: i % 2 ? "Bob's Quarry" : "Tip Co", amountInc: 55.5, createdAt: serverTimestamp() }));
      if (!r.ok) return;
      await m.time("receipt.uploadOriginal", () => uploadBytes(sref(clientStorage(uid), `tenants/${co.id}/receipts/${rid}/original`), JPEG, { contentType: "image/jpeg",
        customMetadata: { tenantId: co.id, receiptId: rid, uploaderUid: uid, purpose: "receipt" } }));
      await m.time("attack.receipt.coworkerRead", () => getDoc(doc(clientDb(co.staff[(i + 1) % co.staff.length]), "receipts", rid)), "deny");
      await m.time("attack.receipt.veoliaPaidPersonally", () => setDoc(doc(clientDb(uid), "receipts", rid + "v"), { uid, companyId: co.id, tenantId: co.id, status: "queued", supplier: "Veolia Tip", amountInc: 1, paidPersonally: true }), "deny");
    });
  });
}

// ---------- Hot document: many writers on one job, and a transaction counter ----------
export async function hotDocument(S, t, m) {
  const co = S.companies[1] || S.companies[0];
  const writers = Array.from({ length: t.hotWriters }, (_, i) => co.staff[i % co.staff.length]);
  const uniq = [...new Set(writers)];
  const hotId = `${co.id}-hot`;
  await db().doc(`jobs/${hotId}`).set({ companyId: co.id, tenantId: co.id, client: "Hot", date: THIS_WEEK, status: "Scheduled", assigned: uniq, log: [] });
  const perWriter = 2;
  const items = writers.flatMap((uid, w) => Array.from({ length: perWriter }, (_, k) => ({ uid, line: `w${w}k${k}` })));
  const t0 = performance.now();
  await pool(items, Math.max(t.conc, 32), ({ uid, line }) => m.time("hot.job.logAppend", () => updateDoc(doc(clientDb(uid), "jobs", hotId), {
    status: "In progress", log: arrayUnion({ by: uid, t: line }), updatedAt: serverTimestamp(), updatedBy: uid })));
  const wall = performance.now() - t0;
  const log = (await db().doc(`jobs/${hotId}`).get()).data().log;
  const accepted = Math.min(items.length, 200);
  m.note(`hot job: ${items.length} diary appends from ${uniq.length} crew in ${Math.round(wall)} ms (${Math.round(items.length / (wall / 1000))} writes/s on one document; production sustains about 1/s per document before contention).`);
  m.check("hot job: every accepted diary line survived (no lost update)", log.length === Math.min(items.length, accepted), `${log.length} lines, ${items.length} attempted, rules cap 200`);
  if (items.length > 200) m.note(`hot job: diary is capped at 200 lines by the rules; ${items.length - 200} crew updates were refused once the cap was hit.`);
  // Transactions racing on one company doc (companyStatsBump path the app uses for counters).
  const tx = Array.from({ length: Math.min(60, t.hotWriters) }, (_, i) => co.staff[i % co.staff.length]);
  await pool(tx, tx.length, uid => m.time("hot.company.txBump", () => runTransaction(clientDb(uid), async tr => {
    const ref = doc(clientDb(uid), "companies", co.id);
    const cur = (await tr.get(ref)).data();
    tr.update(ref, { staffCount: cur.staffCount + 1, lastActivityAt: serverTimestamp() });
  })));
  // Same bump, one user, one at a time: separates the rules cost from contention.
  for (let i = 0; i < 5; i++) await m.time("hot.company.txBump(sequential)", () => runTransaction(clientDb(co.staff[0]), async tr => {
    const ref = doc(clientDb(co.staff[0]), "companies", co.id);
    const cur = (await tr.get(ref)).data();
    tr.update(ref, { staffCount: cur.staffCount + 1, lastActivityAt: serverTimestamp() });
  }));
  // Admin SDK transactions on one document (the hours export claim pattern).
  await db().doc("stressHot/counter").set({ n: 0 });
  const k = Math.min(100, t.hotWriters * 2);
  await pool(Array.from({ length: k }, (_, i) => i), k, () => m.time("hot.admin.tx", () => db().runTransaction(async tr => {
    const r = db().doc("stressHot/counter"); const s = await tr.get(r); tr.update(r, { n: s.data().n + 1 });
  })));
  const n = (await db().doc("stressHot/counter").get()).data().n;
  const okTx = m.op("hot.admin.tx").outcomes.ok || 0;
  m.check("hot admin transactions: counter equals committed transactions", n === okTx, `${n} vs ${okTx}`);
}

// ---------- Large lists: the app's real job queries on a company with 1,000+ jobs ----------
export async function largeLists(S, t, m) {
  const co = S.companies[0];
  const d = clientDb(co.adm), q = (...c) => query(collection(d, "jobs"), where("companyId", "==", co.id), ...c);
  const today = THIS_WEEK;
  for (let rep = 0; rep < 3; rep++) {
    const all = await m.time("list.jobs.allCompany(noLimit)", () => getDocs(q()));
    if (rep === 0 && all.ok) m.note(`large list: one unbounded company job read returned ${all.v.size} documents.`);
    await m.time("list.jobs.window(-14..+28,app)", () => getDocs(q(where("date", ">=", addDays(today, -14)), where("date", "<=", addDays(today, 28)), orderBy("date"))));
    const done = await m.time("list.jobs.statusDone(app,noLimit)", () => getDocs(q(where("status", "==", "Done"))));
    if (rep === 0 && done.ok) m.note(`large list: the always-on Done jobs listener (app.js:955) loads ${done.v.size} documents for this company and grows forever.`);
    await m.time("list.jobs.open(app,noLimit)", () => getDocs(q(where("status", "in", ["Scheduled", "In progress"]))));
    await m.time("list.jobMoney.all(app,noLimit)", () => getDocs(query(collection(d, "jobMoney"), where("companyId", "==", co.id))));
    await m.time("list.jobs.crewAssigned(app,noDate)", () => getDocs(query(collection(clientDb(co.staff[0]), "jobs"), where("companyId", "==", co.id), where("assigned", "array-contains", co.staff[0]))));
  }
  // Paginated alternative (what the fix would do): 100 per page by date.
  let pages = 0, rows = 0, last = null;
  const t0 = performance.now();
  for (;;) {
    const r = await m.time("list.jobs.page100(proposed)", () => getDocs(last ? q(orderBy("date"), startAfter(last), limit(100)) : q(orderBy("date"), limit(100))));
    if (!r.ok || !r.v.size) break;
    pages++; rows += r.v.size; last = r.v.docs[r.v.size - 1];
    if (r.v.size < 100) break;
  }
  m.note(`large list: paginated walk read ${rows} jobs in ${pages} pages in ${Math.round(performance.now() - t0)} ms.`);
  const total = (await db().collection("jobs").where("companyId", "==", co.id).count().get()).data().count;
  m.check("large list: pagination returns every company job exactly once", rows === total, `${rows}/${total}`);
  // Unfiltered list by an admin must still be refused (rules require the companyId filter).
  await m.time("attack.list.jobs.noCompanyFilter", () => getDocs(query(collection(d, "jobs"), limit(10))), "deny");
}
