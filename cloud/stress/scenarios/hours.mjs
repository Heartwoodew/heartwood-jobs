// Hours exports at scale: office uploads the .xlsx and writes hoursExports/<id> through the production rules, then the
// real hoursExportMailer trigger and several hoursExportRetry sweeps race on every export (Resend is the guard stub).
// Exactly-once: each sendable export must produce one accepted Resend send, whatever the race or injected failures.
import { doc, setDoc, serverTimestamp } from "../lib/fs.mjs";
import { ref as sref, uploadBytes } from "../lib/storage.mjs";
import { clientDb, clientStorage, db } from "../lib/env.mjs";
import { pool } from "../lib/metrics.mjs";
import { calls } from "../lib/guard.mjs";
import { THIS_WEEK, addDays } from "../lib/seed.mjs";

const XLSX = new Uint8Array([0x50, 0x4b, 3, 4, ...new Array(4096).fill(1)]);
const MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const rid = () => Array.from({ length: 16 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

export async function hoursExports(S, t, m, fns) {
  const exports = [];
  const per = Math.max(1, Math.round(t.exports / S.companies.length));
  await pool(S.companies, t.conc, async co => {
    await pool(Array.from({ length: per }, (_, i) => i), 6, async i => {
      const id = "hx" + rid(), name = `Stress_hours_${i}.xlsx`, path = `hoursExports/${id}/${name}`;
      const up = await m.time("hours.uploadXlsx", () => uploadBytes(sref(clientStorage(co.adm), path), XLSX, { contentType: MIME,
        customMetadata: { purpose: "hours-export", uploaderUid: co.adm, exportId: id, companyId: co.id } }));
      if (!up.ok) return;
      const r = await m.time("hours.createExport", () => setDoc(doc(clientDb(co.adm), "hoursExports", id), { weekStart: addDays(THIS_WEEK, -7), weekEnd: addDays(THIS_WEEK, -1),
        to: `callup932+stress-acc-${co.id.slice(-2)}@gmail.com`, fileName: name, storagePath: path, people: co.staff.length, totalHours: co.staff.length * 38,
        status: "queued", attempts: 0, createdBy: co.adm, createdByName: "Admin", createdAt: serverTimestamp(), companyId: co.id, companyName: `Stress Co ${co.id.slice(-2)}` }));
      if (r.ok) exports.push({ id, co });
    });
    // A supervisor cannot queue an export to an outside address for Heartwood's mailbox.
    await m.time("attack.hours.companyToHeartwoodAccounts", () => setDoc(doc(clientDb(co.adm), "hoursExports", "hx" + rid()), { weekStart: THIS_WEEK, weekEnd: addDays(THIS_WEEK, 6),
      to: "accounts@heartwoodew.com", fileName: "x.xlsx", storagePath: "hoursExports/x/x.xlsx", people: 1, totalHours: 1, status: "queued", attempts: 0, createdBy: co.adm, createdByName: "A", createdAt: serverTimestamp(), companyId: co.id, companyName: "X" }), "deny");
  });
  m.check("hours: every planned export was uploaded and queued", exports.length === per * S.companies.length, `${exports.length}/${per * S.companies.length}`);
  const sendable = exports.filter(e => e.co.kind !== "test");
  const before = calls.resend.length;

  // Phase 1: every export's trigger fires while three sweeps run at the same time, with every 4th Resend send failing (500).
  process.env.STRESS_RESEND_FAIL_EVERY = "4";
  const t0 = performance.now();
  await Promise.all([
    pool(exports, t.conc, e => m.time("fn.hoursExportMailer(trigger)", () => fns.hoursExportMailer.run({ params: { id: e.id }, data: null }))),
    ...[0, 1, 2].map(() => m.time("fn.hoursExportRetry(sweep,racing)", () => fns.hoursExportRetry.run({ scheduleTime: new Date().toISOString() }))),
  ]);
  // Phase 2: sweeps until the backlog is gone (each production sweep runs every 15 minutes).
  let sweeps = 0;
  for (; sweeps < 30; sweeps++) {
    const left = (await db().collection("hoursExports").where("status", "in", ["queued", "failed", "sending"]).get()).docs.filter(d => (d.data().attempts || 0) < 5 && d.data().companyId !== "heartwood" && !String(d.data().error || "").startsWith("Held"));
    if (!left.length) break;
    if (sweeps === 3) process.env.STRESS_RESEND_FAIL_EVERY = "0";
    await m.time("fn.hoursExportRetry(sweep)", () => fns.hoursExportRetry.run({ scheduleTime: new Date().toISOString() }));
  }
  process.env.STRESS_RESEND_FAIL_EVERY = "0";
  m.note(`hours exports: ${exports.length} queued (${sendable.length} sendable, ${exports.length - sendable.length} test-company); drained after ${sweeps} extra sweeps (${sweeps * 15} min of production time) in ${Math.round(performance.now() - t0)} ms. hoursExportRetry reads at most 50 per status per sweep.`);

  // Crash after Resend accepted but before "sent" was written: the doc is stuck in "sending" with an old updatedAt.
  const crash = sendable.slice(0, Math.min(3, sendable.length));
  for (const e of crash) await db().doc(`hoursExports/${e.id}`).update({ status: "sending", updatedAt: new Date(Date.now() - 31 * 60000).toISOString() });
  await m.time("fn.hoursExportRetry(staleSending)", () => fns.hoursExportRetry.run({ scheduleTime: new Date().toISOString() }));

  // Exactly-once accounting.
  const mine = calls.resend.slice(before).filter(c => c.key.startsWith("hours-export-"));
  const byId = new Map();
  for (const c of mine) { const id = c.key.slice("hours-export-".length); const x = byId.get(id) || { accepted: 0, replayed: 0, failed: 0 }; if (c.failed) x.failed++; else if (c.replayedByKey) x.replayed++; else x.accepted++; byId.set(id, x); }
  let dup = 0, missing = 0, testSent = 0, wrongStatus = 0, replays = 0;
  for (const e of exports) {
    const x = byId.get(e.id) || { accepted: 0, replayed: 0 };
    replays += x.replayed;
    if (e.co.kind === "test") { if (x.accepted) testSent++; continue; }
    if (x.accepted > 1) dup += x.accepted - 1;
    if (x.accepted === 0) missing++;
  }
  const snaps = !exports.length ? [] : await db().getAll(...exports.map(e => db().doc(`hoursExports/${e.id}`)));
  const hist = {};
  snaps.forEach(s => { const k = `${s.data().status}:${String(s.data().error || "").slice(0, 60)}`; hist[k] = (hist[k] || 0) + 1; });
  m.note("hours exports: final status histogram " + JSON.stringify(hist));
  snaps.forEach((s, i) => { const want = exports[i].co.kind === "test" ? "failed" : "sent"; if (s.data().status !== want) wrongStatus++; });
  m.duplicateSends = dup;
  m.check("hours exports: no duplicate accepted sends (idempotency claim)", dup === 0, `${dup} duplicates across ${sendable.length}`);
  m.check("hours exports: every sendable export sent once", missing === 0, `${missing} never sent`);
  m.check("hours exports: test companies never emailed", testSent === 0, `${testSent}`);
  m.check("hours exports: final status sent / held", wrongStatus === 0, `${wrongStatus} wrong`);
  m.note(`hours exports: ${mine.length} Resend calls (${mine.filter(c => c.failed).length} injected failures, ${replays} re-sends absorbed by the Idempotency-Key after a stale "sending" claim). Recipients all callup932+: ${mine.every(c => c.to.every(x => String(x).startsWith("callup932+")))}.`);
}
