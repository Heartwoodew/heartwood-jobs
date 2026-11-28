// Synthetic tenants. Fake names only: "Stress Co NN", first names from a fixed list, example.test emails.
import { db, adminFs } from "./env.mjs";

const FIRST = ["Avery", "Blake", "Casey", "Drew", "Emery", "Finley", "Harper", "Jordan", "Kai", "Logan", "Morgan", "Noel", "Parker", "Quinn", "Reese", "Rowan", "Sage", "Taylor", "Toby", "Wren"];
const LAST = ["Ashdown", "Birchley", "Coleford", "Dunmore", "Elwood", "Fernhill", "Glenroy", "Hollins", "Ivers", "Kestrel"];
export const fakeName = i => `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) % LAST.length]}`;
export const pad = (n, w = 2) => String(n).padStart(w, "0");
export const coId = i => `stress-co-${pad(i)}`;
// Uids are alphanumeric like real Firebase uids (run sheet ids and entry ids depend on that).
const tag = c => "sc" + c.slice(-2);
export const admOf = c => `${tag(c)}adm`;
export const supOf = c => `${tag(c)}sup`;
export const opOf = (c, i) => `${tag(c)}op${pad(i, 3)}`;
export const entryIdOf = (uid, wk) => ("e" + uid.replace(/[^a-z0-9]/g, "") + wk.replace(/-/g, "")).slice(0, 24);
export const jobIdOf = (c, i) => `${c}-j-${pad(i, 5)}`;

export function mondayOf(d) { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const w = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - w); return x; }
export const iso = d => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const THIS_WEEK = iso(mondayOf(new Date()));

async function commitAll(writes) {
  const w = db().bulkWriter();
  w.onWriteError(err => err.failedAttempts < 5);
  for (const [path, data] of writes) w.set(db().doc(path), data);
  await w.close();
}

// Company kinds rotate: trial (open), friend, paid-active, test (isTest), so mail and pause paths all get traffic.
export function companyKind(i) { return ["trial", "friend", "paid", "test"][i % 4]; }

export async function seed(t) {
  const { Timestamp } = adminFs;
  const future = Timestamp.fromDate(new Date(Date.now() + 14 * 86400000));
  const writes = [];
  const companies = [];
  const billing = { provider: null, status: "not-configured", stripeCustomerId: null, stripeSubscriptionId: null };
  let nameSeq = 0;
  for (let ci = 0; ci < t.companies; ci++) {
    const c = coId(ci), kind = companyKind(ci);
    const staff = Array.from({ length: t.staff }, (_, i) => opOf(c, i));
    const jobs = ci === 0 ? t.bigListJobs : t.jobs;
    companies.push({ id: c, kind, staff, adm: admOf(c), sup: supOf(c), jobs });
    writes.push([`companies/${c}`, {
      name: `Stress Co ${pad(ci)}`, email: `callup932+stress-${pad(ci)}@gmail.com`, accountsEmail: `callup932+stress-acc-${pad(ci)}@gmail.com`,
      isTest: kind === "test", status: "active", plan: kind === "friend" ? "friend" : kind === "paid" ? "paid" : "trial",
      trialEndsAt: future, ...(kind === "friend" ? { friendEndsAt: future } : {}),
      billing: kind === "paid" ? { provider: "stripe", status: "active", stripeCustomerId: `cus_stress${ci}`, stripeSubscriptionId: `sub_stress${ci}` } : billing,
      ownerUid: admOf(c), staffCount: t.staff + 2, jobCount: jobs, trade: "earthworks", trades: ["earthworks"],
    }]);
    writes.push([`users/${admOf(c)}`, { role: "admin", name: fakeName(nameSeq++), companyId: c, tenantId: c, email: `callup932+${c}-adm@gmail.com` }]);
    writes.push([`users/${supOf(c)}`, { role: "supervisor", name: fakeName(nameSeq++), companyId: c, tenantId: c, email: `callup932+${c}-sup@gmail.com` }]);
    staff.forEach((uid, i) => writes.push([`users/${uid}`, { role: i % 5 === 4 ? "labourer" : "operator", name: fakeName(nameSeq++), companyId: c, tenantId: c, email: `callup932+${uid}@gmail.com` }]));
    for (let j = 0; j < jobs; j++) {
      const id = jobIdOf(c, j);
      const date = addDays(THIS_WEEK, (j % 42) - 21);
      writes.push([`jobs/${id}`, { companyId: c, tenantId: c, client: `Client ${pad(j % 30)}`, address: `${j + 1} Example Rd, Testville`, date, start: "07:00",
        status: date < THIS_WEEK ? "Done" : "Scheduled", assigned: [staff[j % staff.length], staff[(j + 1) % staff.length]], log: [], jobNo: `ST-${pad(j, 5)}`,
        createdAt: Timestamp.now(), updatedAt: Timestamp.now() }]);
      if (j % 3 === 0) writes.push([`jobMoney/${id}`, { companyId: c, poAmount: 1000 + j, poAmountBasis: "ex" }]);
    }
    for (let w = 1; w <= t.weeks; w++) {
      const wk = addDays(THIS_WEEK, -7 * w);
      for (const uid of staff) {
        const id = entryIdOf(uid, wk);
        writes.push([`timesheets/${uid}_${wk}`, { uid, name: uid, weekStart: wk, weekEnd: addDays(wk, 6), days: {}, totalHrs: 8, companyId: c,
          updatedAt: Timestamp.now(), updatedAtIso: new Date().toISOString(), lastEntryId: id,
          entries: { [id]: { id, source: "clock", status: "closed", date: addDays(wk, 1), start: "07:00", finish: "15:00", breakStart: "", breakEnd: "", note: "", job: "",
            enteredBy: uid, enteredByName: uid, enteredAt: Timestamp.now(), edits: {}, lastEditId: "" } } }]);
      }
    }
    writes.push([`quotes/${c}-seedq`, { companyId: c, tenantId: c, client: "Client 00", totalEx: 1234, quoteStatus: "Draft", extraItems: [], priceOverrides: {} }]);
    writes.push([`companies/${c}/leaveRequests/lvseed${String(ci).padStart(12, "0")}`, { uid: staff[0], name: staff[0], status: "pending", companyId: c, type: "annual", start: addDays(THIS_WEEK, 14), end: addDays(THIS_WEEK, 15) }]);
  }
  const t0 = Date.now();
  await commitAll(writes);
  return { companies, docs: writes.length, seedMs: Date.now() - t0 };
}
