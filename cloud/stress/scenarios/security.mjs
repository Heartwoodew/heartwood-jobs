// Cross-tenant isolation attacks, crew-price checks, the locked profile uids, and auth churn / signup recovery.
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp, writeBatch, Timestamp } from "../lib/fs.mjs";
import { clientDb, db } from "../lib/env.mjs";
import { pool } from "../lib/metrics.mjs";
import { THIS_WEEK, addDays, jobIdOf } from "../lib/seed.mjs";
import { buildCompanyCreate, ownerProfile, validateCompanyInput, trialEnd } from "../../../app/features/company.js";

export const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2", PAT = "R7t41e54Ykcdk9WPdVZnDd697iI2", SYNC = "38SU5waAy4f9UI9N6JTqDMaYpQg2";
const MONEY_KEYS = ["poAmount", "poAmountBasis", "poAmountSource", "quoteAmount", "poLookupCandidates", "invoiceAmount", "xeroCheck", "price", "totalEx", "totalInc"];

export async function seedHeartwood() {
  const w = db().bulkWriter();
  for (let i = 0; i < 4; i++) {
    const uid = `hwop00${i}`;
    w.set(db().doc(`users/${uid}`), { role: "operator", name: `HW Crew ${i}`, companyId: "heartwood" });
    w.set(db().doc(`timesheets/${uid}_${THIS_WEEK}`), { uid, name: uid, weekStart: THIS_WEEK, weekEnd: addDays(THIS_WEEK, 6), days: {}, totalHrs: 9, entries: {}, companyId: "heartwood", updatedAtIso: "" });
  }
  w.set(db().doc("jobs/hw-stress-1"), { companyId: "heartwood", client: "HW client", date: THIS_WEEK, status: "Scheduled", assigned: ["hwop000"], log: [] });
  w.set(db().doc("hoursExports/hxheartwood000000a"), { companyId: "heartwood", companyName: "Heartwood", to: "accounts@heartwoodew.com", status: "sent", weekStart: THIS_WEEK });
  w.set(db().doc(`users/${PAT}`), { role: "operator", name: "Patrick", companyId: "heartwood" });
  await w.close();
}

export async function isolation(S, t, m) {
  const cos = S.companies;
  if (cos.length < 2) return;
  const probes = [];
  cos.forEach((A, i) => {
    const B = cos[(i + 1) % cos.length];
    const attackers = [A.adm, A.sup, A.staff[0]];
    const bJob = jobIdOf(B.id, 0);
    for (const who of attackers) {
      probes.push([`attack.cross.getJob`, who, d => getDoc(doc(d, "jobs", bJob))]);
      probes.push([`attack.cross.listJobs`, who, d => getDocs(query(collection(d, "jobs"), where("companyId", "==", B.id)))]);
      probes.push([`attack.cross.updateJob`, who, d => updateDoc(doc(d, "jobs", bJob), { status: "Done", updatedBy: who, updatedAt: serverTimestamp() })]);
      probes.push([`attack.cross.createJobInB`, who, d => setDoc(doc(d, "jobs", `${B.id}-evil-${who}`), { companyId: B.id, tenantId: B.id, client: "x", status: "Scheduled", assigned: [], log: [] })]);
      probes.push([`attack.cross.getTimesheet`, who, d => getDoc(doc(d, "timesheets", `${B.staff[0]}_${addDays(THIS_WEEK, -7)}`))]);
      probes.push([`attack.cross.listTimesheets`, who, d => getDocs(query(collection(d, "timesheets"), where("companyId", "==", B.id)))]);
      probes.push([`attack.cross.listLeave`, who, d => getDocs(collection(d, `companies/${B.id}/leaveRequests`))]);
      probes.push([`attack.cross.getQuote`, who, d => getDoc(doc(d, "quotes", `${B.id}-seedq`))]);
      probes.push([`attack.cross.getJobMoney`, who, d => getDoc(doc(d, "jobMoney", bJob))]);
      probes.push([`attack.cross.getUser`, who, d => getDoc(doc(d, "users", B.adm))]);
      probes.push([`attack.cross.listUsers`, who, d => getDocs(query(collection(d, "users"), where("companyId", "==", B.id)))]);
      probes.push([`attack.cross.listHoursExports`, who, d => getDocs(query(collection(d, "hoursExports"), where("companyId", "==", B.id)))]);
      probes.push([`attack.cross.updateCompanyB`, who, d => updateDoc(doc(d, "companies", B.id), { name: "pwned" })]);
      probes.push([`attack.cross.heartwoodJob`, who, d => getDoc(doc(d, "jobs", "hw-stress-1"))]);
      probes.push([`attack.cross.heartwoodTimesheets`, who, d => getDocs(query(collection(d, "timesheets"), where("companyId", "==", "heartwood")))]);
    }
    // Crew inside their own company: no money, no quotes, no other people's timesheets, no role escalation.
    const op = A.staff[0];
    probes.push(["attack.crew.jobMoneyOwnCompany", op, d => getDoc(doc(d, "jobMoney", jobIdOf(A.id, 0)))]);
    probes.push(["attack.crew.listJobMoney", op, d => getDocs(query(collection(d, "jobMoney"), where("companyId", "==", A.id)))]);
    probes.push(["attack.crew.listQuotes", op, d => getDocs(query(collection(d, "quotes"), where("companyId", "==", A.id)))]);
    probes.push(["attack.crew.coworkerTimesheet", op, d => getDoc(doc(d, "timesheets", `${A.staff[1]}_${addDays(THIS_WEEK, -7)}`))]);
    probes.push(["attack.crew.unassignedJob", op, d => getDoc(doc(d, "jobs", jobIdOf(A.id, 2)))]);
    probes.push(["attack.crew.selfPromote", op, d => updateDoc(doc(d, "users", op), { role: "admin" })]);
    probes.push(["attack.crew.moveCompany", op, d => updateDoc(doc(d, "users", op), { companyId: B.id, tenantId: B.id })]);
    probes.push(["attack.crew.writePriceOnJob", op, d => updateDoc(doc(d, "jobs", jobIdOf(A.id, 0)), { poAmount: 1, updatedBy: op })]);
    probes.push(["attack.office.writeMoneyOnJob", A.adm, d => updateDoc(doc(d, "jobs", jobIdOf(A.id, 0)), { poAmount: 999, updatedAt: serverTimestamp() })]);
    probes.push(["attack.office.adminChangesPlan", A.adm, d => updateDoc(doc(d, "companies", A.id), { plan: A.kind === "paid" ? "friend" : "paid" })]);
    probes.push(["attack.office.adminSetsIsTest", A.adm, d => updateDoc(doc(d, "companies", A.id), { isTest: A.kind !== "test" })]);
    // Locked profile uids (28 Nov): nobody can point Alex, Patrick or the sync user at another company.
    probes.push(["attack.lock.adminWritesAlexProfile", A.adm, d => setDoc(doc(d, "users", ALEX), { role: "admin", name: "x", companyId: A.id, tenantId: A.id })]);
    probes.push(["attack.lock.adminWritesPatProfile", A.adm, d => setDoc(doc(d, "users", PAT), { role: "operator", name: "x", companyId: A.id, tenantId: A.id })]);
  });
  // Alex's own old-app signup recovery (the Yard demo profile) and the others moving themselves.
  const alexTok = { email: "alex@heartwoodew.com", email_verified: true };
  probes.push(["attack.lock.alexRecoveryProfile", [ALEX, alexTok], d => setDoc(doc(d, "users", ALEX), { name: "Yard demo", email: "o@example.test", role: "admin", companyId: cos[0].id, tenantId: cos[0].id, jobTitle: "Admin", jobTitleId: "earthworks:admin" })]);
  probes.push(["attack.lock.patMovesSelf", PAT, d => updateDoc(doc(d, "users", PAT), { companyId: cos[0].id, tenantId: cos[0].id })]);
  probes.push(["attack.lock.syncMovesSelf", SYNC, d => setDoc(doc(d, "users", SYNC), { role: "admin", name: "Sync", companyId: cos[0].id, tenantId: cos[0].id })]);

  await pool(probes, t.conc, ([name, who, fn]) => {
    const [uid, tok] = Array.isArray(who) ? who : [who, undefined];
    return m.time(name, () => fn(clientDb(uid, tok)), "deny");
  });

  // Crew-visible job documents must carry no money (they sit in the phone's offline cache).
  let moneyLeaks = 0, checked = 0;
  for (const co of cos.slice(0, 4)) {
    const r = await m.time("crew.assignedJobsRead", () => getDocs(query(collection(clientDb(co.staff[0]), "jobs"), where("companyId", "==", co.id), where("assigned", "array-contains", co.staff[0]))));
    if (r.ok) for (const s of r.v.docs) { checked++; if (Object.keys(s.data()).some(k => MONEY_KEYS.includes(k)) || (s.data().quote && Object.keys(s.data().quote).some(k => MONEY_KEYS.includes(k)))) moneyLeaks++; }
  }
  m.check("crew never see prices: no money keys on any crew-readable job", moneyLeaks === 0, `${moneyLeaks} of ${checked} jobs`);

  // Legacy profile shape: an admin with companyId but no tenantId field (older migrated profiles).
  // Several Heartwood-only rules default a missing tenantId to "heartwood" (hxAdmin, tsHeartwoodAdmin).
  const legacy = "legacyadm01";
  await db().doc(`users/${legacy}`).set({ role: "admin", name: "Legacy Admin", companyId: cos[1].id });
  const L = clientDb(legacy);
  await m.time("attack.legacyAdmin.readHeartwoodExport", () => getDoc(doc(L, "hoursExports", "hxheartwood000000a")), "deny");
  await m.time("attack.legacyAdmin.listHeartwoodTimesheets", () => getDocs(query(collection(L, "timesheets"), where("companyId", "==", "heartwood"))), "deny");
  await m.time("attack.legacyAdmin.getHeartwoodTimesheet", () => getDoc(doc(L, "timesheets", `hwop000_${THIS_WEEK}`)), "deny");
  await m.time("attack.legacyAdmin.createHeartwoodExport", () => setDoc(doc(L, "hoursExports", "hxlegacyattack0001"), { weekStart: THIS_WEEK, weekEnd: addDays(THIS_WEEK, 6), to: "accounts@heartwoodew.com",
    fileName: "x.xlsx", storagePath: "hoursExports/hxlegacyattack0001/x.xlsx", people: 1, totalHours: 1, status: "queued", attempts: 0, createdBy: legacy, createdByName: "L", createdAt: serverTimestamp() }), "deny");
  await m.time("attack.legacyAdmin.markHeartwoodSheetSent", () => updateDoc(doc(L, "timesheets", `hwop000_${THIS_WEEK}`), { sent: true, sentAt: "x", sentBy: legacy }), "deny");
  // Known by design (recorded in stress.emulator.test.js): a Heartwood admin can read other companies' staff profiles.
  await m.time("finding.heartwoodAdminReadsOtherCompanyUser", () => getDoc(doc(clientDb(PAT), "users", cos[0].adm)), "deny");
}

// Auth emulator REST (no real Google endpoint): sign up, sign in, then the app's company signup, the no-company
// case, the owner-recovery path, and account deletion, many users at once.
export async function authChurn(S, t, m) {
  const host = "http://" + process.env.FIREBASE_AUTH_EMULATOR_HOST.replace(/^https?:\/\//, "");
  const api = (p, body) => fetch(`${host}/identitytoolkit.googleapis.com/v1/${p}?key=fake-api-key`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    .then(async r => { const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error && j.error.message || "auth"), { code: "auth/" + (j.error && j.error.message) }); return j; });
  const v = validateCompanyInput({ name: "Churn Test Earthworks", legalName: "Churn Test", abn: "51 824 753 556", address: "1 Test St, Testville QLD", phone: "0400 000 000",
    email: "churn@example.test", accountsEmail: "churn@example.test", hubdocAddress: "", logoUrl: "", signoff: "Churn" }).value;
  const users = Array.from({ length: t.authUsers }, (_, i) => ({ i, email: `callup932+churn${i}.${Date.now() % 100000}@gmail.com`, pw: "Stress-pass-" + i + "-x" }));
  await pool(users, t.conc, async u => {
    const up = await m.time("auth.signUp", () => api("accounts:signUp", { email: u.email, password: u.pw, returnSecureToken: true }));
    if (!up.ok) return;
    u.uid = up.v.localId;
    const inn = await m.time("auth.signIn", () => api("accounts:signInWithPassword", { email: u.email, password: u.pw, returnSecureToken: true }));
    u.idToken = inn.ok ? inn.v.idToken : up.v.idToken;
    const d = clientDb(u.uid, { email: u.email, email_verified: false });
    const kind = u.i % 4;
    if (kind === 0 || kind === 1) {
      // Normal signup: company + owner profile in one batch (app/features/company.js).
      const companyId = `churn-${u.uid.slice(0, 10).toLowerCase().replace(/[^a-z0-9]/g, "")}`;
      const company = { ...buildCompanyCreate(v, { companyId, ownerUid: u.uid, signedUpAt: serverTimestamp(), trialEndsAt: Timestamp.fromDate(trialEnd(new Date())), lastActivityAt: serverTimestamp() }), trades: ["earthworks"], trade: "earthworks" };
      const profile = { ...ownerProfile(v, companyId, "Churn"), email: u.email, jobTitle: "Admin", jobTitleId: "earthworks:admin" };
      if (kind === 0) {
        const b = writeBatch(d); b.set(doc(d, "companies", companyId), company); b.set(doc(d, "users", u.uid), profile);
        await m.time("signup.companyAndProfileBatch", () => b.commit());
      } else {
        // Interrupted signup: company saved, profile write lost (tab closed). Recovery writes the owner profile later.
        await m.time("signup.companyOnly(interrupted)", () => setDoc(doc(d, "companies", companyId), company));
        await m.time("attack.noCompany.listJobsBeforeRecovery", () => getDocs(query(collection(d, "jobs"), where("companyId", "==", companyId))), "deny");
        await m.time("signup.ownerRecoveryProfile", () => setDoc(doc(d, "users", u.uid), profile));
        await m.time("signup.afterRecovery.listOwnJobs", () => getDocs(query(collection(d, "jobs"), where("companyId", "==", companyId))));
      }
    } else if (kind === 2) {
      // No company at all: signed in, no profile. Must see nothing and must not be able to claim Heartwood or another company.
      await m.time("attack.noCompany.readHeartwoodJob", () => getDoc(doc(d, "jobs", "hw-stress-1")), "deny");
      await m.time("attack.noCompany.profileAsHeartwood", () => setDoc(doc(d, "users", u.uid), { name: "x", email: u.email, role: "admin", companyId: "heartwood", tenantId: "heartwood" }), "deny");
      await m.time("attack.noCompany.profileWithoutCompany", () => setDoc(doc(d, "users", u.uid), { name: "x", email: u.email, role: "admin" }), "deny");
      await m.time("attack.noCompany.claimOtherCompany", () => setDoc(doc(d, "users", u.uid), { name: "x", email: u.email, role: "admin", companyId: S.companies[0].id, tenantId: S.companies[0].id, jobTitle: "Admin", jobTitleId: "earthworks:admin" }), "deny");
      await m.time("noCompany.readOwnMissingProfile", () => getDoc(doc(d, "users", u.uid)));
    } else {
      // Churn: sign up then delete the account straight away.
      await m.time("auth.delete", () => api("accounts:delete", { idToken: u.idToken }));
    }
  });
  const madeCompanies = (await db().collection("companies").where("name", "==", "Churn Test Earthworks").count().get()).data().count;
  const expectCo = users.filter(u => u.uid && (u.i % 4 === 0 || u.i % 4 === 1)).length;
  m.check("auth churn: one company per completed or recovered signup", madeCompanies === expectCo, `${madeCompanies}/${expectCo}`);
  const orphan = [];
  for (const u of users.filter(x => x.uid && x.i % 4 === 1)) { const p = await db().doc(`users/${u.uid}`).get(); if (!p.exists) orphan.push(u.uid); }
  m.check("auth churn: every interrupted signup recovered its owner profile", orphan.length === 0, `${orphan.length} orphan companies`);
}
