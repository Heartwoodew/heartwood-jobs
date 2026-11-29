// Loads cloud/firestore.production.rules. Fake data only. Does not touch heartwood-9f37f.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, query, where } from "firebase/firestore";
import { SWMS } from "../../app/features/swms-sign.js";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
const OP = "op1";
const BRAVO = "coB";

let env;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-production-rules",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/op1"), { role: "operator", name: "Sam" });
    await setDoc(doc(db, "users/coB"), { role: "admin", name: "Bea", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(db, "jobs/legacy"), { client: "Orbit Homes", address: "1 Creek Rd", assigned: [OP], status: "Scheduled" });
    await setDoc(doc(db, "jobs/hw1"), { companyId: "heartwood", client: "Secret Homes", address: "9 Private Rd", assigned: [OP], status: "Scheduled" });
    await setDoc(doc(db, "jobs/hw2"), { companyId: "heartwood", client: "Other Homes", address: "2 Other St", assigned: [], status: "Scheduled" });
    await setDoc(doc(db, "jobs/bravo1"), { companyId: "bravo", tenantId: "bravo", client: "Bravo Secret", address: "8 Hidden St", assigned: [BRAVO], status: "Scheduled" });
    await setDoc(doc(db, "quotes/q1"), { companyId: "heartwood", client: "Secret Quote", quoteStatus: "Draft" });
    await setDoc(doc(db, "receipts/r1"), { uid: OP, supplier: "Secret supplier", jobId: "hw1", amountInc: 10, status: "queued" });
    await setDoc(doc(db, "inbox/mail1"), { builder: "Orbit", subject: "PO for Secret Homes", read: false });
    await setDoc(doc(db, "hoursExports/hxheartwood0123456"), { companyId: "heartwood", companyName: "Heartwood", to: "accounts@heartwoodew.com", status: "queued" });
    await setDoc(doc(db, "leaveRequests/lvheartwood012345"), { companyId: "heartwood", uid: OP, name: "Sam", status: "pending" });
    await setDoc(doc(db, "reimbursementClaims/rc1"), { companyId: "heartwood", uid: OP, name: "Sam", status: "submitted", supplier: "Secret shop" });
    await setDoc(doc(db, "swmsSignatures/s1"), { companyId: "heartwood", uid: OP, name: "Sam", swmsId: "mobile-plant" });
    await setDoc(doc(db, "tenants/heartwood/fleet/tipper"), { type: "vehicle", name: "Tipper" });
    await setDoc(doc(db, "tenants/heartwood/chats/staff/messages/m1"), { text: "Hello from Heartwood", senderUid: ALEX });
    await setDoc(doc(db, "meta/quoteRates"), { travelPerKm: 4 });
  });
});

test.after(async () => { if (env) await env.cleanup(); });

function db(uid) { return env.authenticatedContext(uid).firestore(); }

test("Heartwood admin and assigned staff keep jobs, quotes, inbox, hours, leave, fleet and chat", async () => {
  const alex = db(ALEX);
  const op = db(OP);
  const legacy = await assertSucceeds(getDoc(doc(alex, "jobs/legacy")));
  assert.equal(legacy.data().client, "Orbit Homes");
  assert.equal(legacy.data().companyId, undefined);
  await assertSucceeds(getDoc(doc(alex, "jobs/hw1")));
  await assertSucceeds(getDocs(query(collection(alex, "jobs"), where("companyId", "==", "heartwood"))));
  await assertSucceeds(setDoc(doc(alex, "jobs/hwnew"), { companyId: "heartwood", client: "New Homes", address: "3 New St", assigned: [], status: "Scheduled" }));
  await assertSucceeds(updateDoc(doc(alex, "jobs/hw1"), { address: "9 Private Road" }));
  await assertSucceeds(getDoc(doc(op, "jobs/hw1")));
  await assertSucceeds(getDoc(doc(op, "jobs/legacy")));
  await assertFails(getDoc(doc(op, "jobs/hw2")));
  const mine = await assertSucceeds(getDocs(query(collection(op, "jobs"), where("companyId", "==", "heartwood"), where("assigned", "array-contains", OP))));
  assert.ok(mine.docs.some(d => d.id === "hw1"));
  assert.ok(!mine.docs.some(d => d.id === "hw2"));
  const quote = await assertSucceeds(getDoc(doc(alex, "quotes/q1")));
  assert.equal(quote.data().client, "Secret Quote");
  await assertSucceeds(getDocs(query(collection(alex, "quotes"), where("companyId", "==", "heartwood"))));
  await assertSucceeds(getDoc(doc(alex, "inbox/mail1")));
  await assertFails(getDoc(doc(op, "inbox/mail1")));
  await assertSucceeds(getDoc(doc(alex, "hoursExports/hxheartwood0123456")));
  await assertSucceeds(getDoc(doc(alex, "leaveRequests/lvheartwood012345")));
  await assertSucceeds(getDoc(doc(op, "leaveRequests/lvheartwood012345")));
  await assertSucceeds(getDoc(doc(alex, "reimbursementClaims/rc1")));
  await assertSucceeds(getDoc(doc(alex, "swmsSignatures/s1")));
  await assertSucceeds(getDoc(doc(alex, "tenants/heartwood/fleet/tipper")));
  const chat = await assertSucceeds(getDoc(doc(alex, "tenants/heartwood/chats/staff/messages/m1")));
  assert.equal(chat.data().text, "Hello from Heartwood");
  const rates = await assertSucceeds(getDoc(doc(alex, "meta/quoteRates")));
  assert.equal(rates.data().travelPerKm, 4);
  const receipt = await assertSucceeds(getDoc(doc(op, "receipts/r1")));
  assert.equal(receipt.data().supplier, "Secret supplier");
});

test("a second company cannot read Heartwood jobs, quotes, receipts, inbox, hours, leave, fleet or chat", async () => {
  const bravo = db(BRAVO);
  for (const path of [
    "jobs/legacy", "jobs/hw1", "jobs/hw2", "quotes/q1", "receipts/r1", "inbox/mail1",
    "hoursExports/hxheartwood0123456", "leaveRequests/lvheartwood012345", "reimbursementClaims/rc1",
    "swmsSignatures/s1", "tenants/heartwood/fleet/tipper", "tenants/heartwood/chats/staff/messages/m1",
    "meta/quoteRates",
  ]) {
    await assertFails(getDoc(doc(bravo, path)));
  }
  await assertFails(getDocs(query(collection(bravo, "jobs"), where("companyId", "==", "heartwood"))));
  await assertFails(getDocs(query(collection(bravo, "quotes"), where("companyId", "==", "heartwood"))));
  const own = await assertSucceeds(getDoc(doc(bravo, "jobs/bravo1")));
  assert.equal(own.data().client, "Bravo Secret");
  await assertFails(updateDoc(doc(bravo, "jobs/hw1"), { client: "Stolen" }));
  await assertFails(setDoc(doc(bravo, "jobs/stolen"), { companyId: "heartwood", client: "Stolen", address: "x", assigned: [], status: "Scheduled" }));
});

// New-user paths (audit 10 Nov 2026): self-signup owner profile, company staff list, company invites.
import { runTransaction, serverTimestamp, Timestamp } from "firebase/firestore";
import { buildCompanyCreate, ownerProfile, validateCompanyInput, trialEnd } from "../../app/features/company.js";
import { buildInviteDraft, inviteLockDocId, inviteLockId, newInviteToken } from "../../app/features/staff-invites.js";

const signupInput = validateCompanyInput({ name: "Delta Diggers", legalName: "Delta Diggers Pty Ltd", abn: "51 824 753 556",
  address: "1 Test St, Ipswich QLD", phone: "", email: "office@delta.test", accountsEmail: "accounts@delta.test", hubdocAddress: "", logoUrl: "" }).value;

test("self-signup: a new owner creates the company and their own admin profile, then sees their staff", async () => {
  const owner = env.authenticatedContext("deltaowner", { email: "owner@delta.test" }).firestore();
  const companyId = "delta-diggers-zz01";
  await assertSucceeds(setDoc(doc(owner, "companies", companyId), buildCompanyCreate(signupInput, {
    companyId, ownerUid: "deltaowner", signedUpAt: serverTimestamp(), trialEndsAt: Timestamp.fromDate(trialEnd(new Date())), lastActivityAt: serverTimestamp(),
  })));
  await assertSucceeds(setDoc(doc(owner, "users", "deltaowner"), { ...ownerProfile(signupInput, companyId, "Dee Owner"), email: "owner@delta.test" }));
  await assertSucceeds(getDoc(doc(owner, "companies", companyId)));
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), "users/deltaop"), { name: "Dan", role: "operator", companyId, tenantId: companyId });
  });
  const staff = await assertSucceeds(getDocs(query(collection(owner, "users"), where("companyId", "==", companyId))));
  assert.deepEqual(staff.docs.map(d => d.id).sort(), ["deltaop", "deltaowner"]);
  // Not Heartwood's staff, and not an unscoped list.
  await assertFails(getDocs(query(collection(owner, "users"), where("companyId", "==", "heartwood"))));
  await assertFails(getDocs(collection(owner, "users")));
  await assertFails(getDoc(doc(owner, "users/op1")));
  // An operator cannot list staff, and nobody can give themselves admin of someone else's company.
  const op = env.authenticatedContext("deltaop").firestore();
  await assertFails(getDocs(query(collection(op, "users"), where("companyId", "==", companyId))));
  const sneaky = env.authenticatedContext("sneaky").firestore();
  await assertFails(setDoc(doc(sneaky, "users/sneaky"), { name: "S", email: "s@x.test", role: "admin", companyId, tenantId: companyId }));
  await assertFails(setDoc(doc(sneaky, "users/sneaky"), { name: "S", email: "s@x.test", role: "admin", companyId: "heartwood", tenantId: "heartwood" }));
});

// 15 Nov 2026: PR 71 made the signup screen add jobTitle/jobTitleId to the owner profile, and
// ownerProfileCreate rejected it, leaving company docs with no owner. This mirrors app/app.js renderSignup exactly.
test("self-signup with several trades: the app's exact owner profile (jobTitle, jobTitleId) is accepted", async () => {
  for (const [uid, token] of [["echoowner", { email: "owner@echo.test" }],
    ["foxowner", { email: "owner@fox.test", email_verified: true, firebase: { sign_in_provider: "google.com" } }]]) {
    const owner = env.authenticatedContext(uid, token).firestore();
    const companyId = uid.replace("owner", "") + "-diggers-zz02";
    const trades = ["landscaping", "earthworks", "concreting", "fencing"];
    await assertSucceeds(setDoc(doc(owner, "companies", companyId), { ...buildCompanyCreate({ ...signupInput, accountsEmail: "someone@hotmail.com" }, {
      companyId, ownerUid: uid, signedUpAt: serverTimestamp(), trialEndsAt: Timestamp.fromDate(trialEnd(new Date())), lastActivityAt: serverTimestamp(),
    }), trades, trade: trades[0] }));
    const profile = { ...ownerProfile(signupInput, companyId, "Owner"), email: token.email, jobTitle: "Admin", jobTitleId: trades[0] + ":admin" };
    // Only the owner label is allowed at signup, not any other title.
    await assertFails(setDoc(doc(owner, "users", uid), { ...profile, jobTitle: "Owner" }));
    await assertFails(setDoc(doc(owner, "users", uid), { ...profile, jobTitleId: "landscaping:labourer" }));
    await assertFails(setDoc(doc(owner, "users", uid), { ...profile, jobTitleId: "bogus:admin" }));
    await assertSucceeds(setDoc(doc(owner, "users", uid), profile));
  }
});

test("signup can store split address parts, and a company with only an address string can still be edited", async () => {
  const owner = env.authenticatedContext("civilowner", { email: "owner@civil.test" }).firestore();
  const checked = validateCompanyInput({
    name: "Civil Co", legalName: "Civil Co Pty Ltd", abn: "51 824 753 556",
    street: "12 Creek Rd", suburb: "Chuwar", state: "QLD", postcode: "4306",
    phone: "", email: "office@civil.test", accountsEmail: "accounts@civil.test", hubdocAddress: "", logoUrl: "", signoff: "Civil Co",
  });
  assert.equal(checked.ok, true);
  assert.equal(checked.value.address, "12 Creek Rd, Chuwar QLD 4306");
  const companyId = "civil-co-zz01";
  const trades = ["civil-earthworks"];
  await assertSucceeds(setDoc(doc(owner, "companies", companyId), {
    ...buildCompanyCreate(checked.value, {
      companyId, ownerUid: "civilowner", signedUpAt: serverTimestamp(),
      trialEndsAt: Timestamp.fromDate(trialEnd(new Date())), lastActivityAt: serverTimestamp(),
    }),
    trades, trade: trades[0],
  }));
  const profile = { ...ownerProfile(checked.value, companyId, "Cee"), email: "owner@civil.test", jobTitle: "Admin", jobTitleId: "civil-earthworks:admin" };
  await assertSucceeds(setDoc(doc(owner, "users", "civilowner"), profile));
  await assertSucceeds(updateDoc(doc(owner, "companies", companyId), {
    address: "14 Creek Rd, Chuwar QLD 4306",
    addressParts: { street: "14 Creek Rd", suburb: "Chuwar", state: "QLD", postcode: "4306" },
  }));
  await assertFails(updateDoc(doc(owner, "companies", companyId), {
    addressParts: { street: "14 Creek Rd", suburb: "Chuwar", state: "QLD", postcode: "43" },
  }));
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), "companies/legacyco"), {
      name: "Legacy Co", legalName: "Legacy Co Pty Ltd", abn: "51 824 753 556", signoff: "Legacy",
      logoUrl: "", address: "1 Yard St", phone: "", email: "office@legacy.test", accountsEmail: "accounts@legacy.test",
      hubdocAddress: "", ownerUid: "legacyadm", createdBy: "legacyadm", status: "active", plan: "trial", origin: "signup",
      isTest: false, staffCount: 1, jobCount: 0,
      billing: { provider: null, status: "not-configured", stripeCustomerId: null, stripeSubscriptionId: null },
    });
    await setDoc(doc(ctx.firestore(), "users/legacyadm"), { role: "admin", name: "Lee", companyId: "legacyco", tenantId: "legacyco" });
  });
  const legacy = env.authenticatedContext("legacyadm").firestore();
  await assertSucceeds(updateDoc(doc(legacy, "companies/legacyco"), { phone: "0400111222" }));
  await assertSucceeds(updateDoc(doc(legacy, "companies/legacyco"), { address: "1 Yard Street" }));
});

test("a second company's admin can create a staff invite (the app adds companyId)", async () => {
  const bravo = db(BRAVO);
  const draft = buildInviteDraft({ name: "Bob New", email: "bob.new@bravo.test", role: "operator", createdBy: BRAVO, now: new Date(), token: newInviteToken(), tenantId: "bravo" });
  assert.equal(draft.invite.companyId, "bravo");
  const inviteRef = doc(collection(bravo, "invites"));
  const expiresAt = Timestamp.fromDate(draft.invite.expiresAt);
  const payload = { ...draft.invite, createdAt: serverTimestamp(), expiresAt };
  await assertSucceeds(runTransaction(bravo, async tx => {
    const lockRef = doc(bravo, "inviteEmails", "bravo:" + payload.email);
    await tx.get(lockRef);
    tx.set(inviteRef, payload);
    tx.set(lockRef, { email: payload.email, status: "pending", inviteId: inviteRef.id, expiresAt, role: payload.role, tenantId: payload.tenantId });
  }));
  // companyId must match the caller's tenant.
  const bad = buildInviteDraft({ name: "Eve", email: "eve@bravo.test", role: "operator", createdBy: BRAVO, now: new Date(), token: newInviteToken(), tenantId: "bravo" });
  const badRef = doc(collection(bravo, "invites"));
  const badExp = Timestamp.fromDate(bad.invite.expiresAt);
  await assertFails(runTransaction(bravo, async tx => {
    const lockRef = doc(bravo, "inviteEmails", "bravo:" + bad.invite.email);
    await tx.get(lockRef);
    tx.set(badRef, { ...bad.invite, companyId: "heartwood", createdAt: serverTimestamp(), expiresAt: badExp });
    tx.set(lockRef, { email: bad.invite.email, status: "pending", inviteId: badRef.id, expiresAt: badExp, role: "operator", tenantId: "bravo" });
  }));
});

test("a pending invite in one company does not block or reveal itself to another company", async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "companies/callupa"), { name: "A", ownerUid: "admA", status: "active", plan: "trial", isTest: false });
    await setDoc(doc(d, "companies/callupc"), { name: "C", ownerUid: "admC", status: "active", plan: "trial", isTest: false });
    await setDoc(doc(d, "users/admA"), { role: "admin", name: "Ann", companyId: "callupa", tenantId: "callupa" });
    await setDoc(doc(d, "users/admC"), { role: "admin", name: "Cam", companyId: "callupc", tenantId: "callupc" });
  });
  const email = "shared.person@example.test";
  const a = db("admA");
  const c = db("admC");
  const draftA = buildInviteDraft({ name: "Shared", email, role: "operator", createdBy: "admA", now: new Date(), token: newInviteToken(), tenantId: "callupa" });
  const expA = Timestamp.fromDate(draftA.invite.expiresAt);
  await assertSucceeds(runTransaction(a, async tx => {
    const inviteRef = doc(collection(a, "invites"));
    const lockRef = doc(a, "inviteEmails", inviteLockId("callupa", email));
    tx.set(inviteRef, { ...draftA.invite, createdAt: serverTimestamp(), expiresAt: expA });
    tx.set(lockRef, { email, status: "pending", inviteId: inviteRef.id, expiresAt: expA, role: "operator", tenantId: "callupa" });
  }));
  await assertFails(getDoc(doc(c, "inviteEmails", inviteLockId("callupa", email))));
  const draftC = buildInviteDraft({ name: "Shared", email, role: "operator", createdBy: "admC", now: new Date(), token: newInviteToken(), tenantId: "callupc" });
  const expC = Timestamp.fromDate(draftC.invite.expiresAt);
  await assertSucceeds(runTransaction(c, async tx => {
    const inviteRef = doc(collection(c, "invites"));
    const lockRef = doc(c, "inviteEmails", inviteLockId("callupc", email));
    const existing = await tx.get(lockRef);
    if (existing.exists() && existing.data().status === "pending") throw new Error("already-pending");
    tx.set(inviteRef, { ...draftC.invite, createdAt: serverTimestamp(), expiresAt: expC });
    tx.set(lockRef, { email, status: "pending", inviteId: inviteRef.id, expiresAt: expC, role: "operator", tenantId: "callupc" });
  }));
  await assertFails(runTransaction(c, async tx => {
    const inviteRef = doc(collection(c, "invites"));
    const lockRef = doc(c, "inviteEmails", inviteLockId("callupc", email));
    tx.set(inviteRef, { ...draftC.invite, token: newInviteToken(), createdAt: serverTimestamp(), expiresAt: expC });
    tx.set(lockRef, { email, status: "pending", inviteId: inviteRef.id, expiresAt: expC, role: "operator", tenantId: "callupc" });
  }));
});

test("an admin can resend and cancel a pre-change invite lock, and another company cannot see it", async () => {
  const email = "legacy.person@example.test";
  const inviteId = "legacy-invite-callupa";
  const expiresAt = Timestamp.fromMillis(Date.now() + 3 * 24 * 60 * 60 * 1000);
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/legacyA"), { role: "admin", name: "Ann", companyId: "callupa", tenantId: "callupa" });
    await setDoc(doc(d, "users/legacyC"), { role: "admin", name: "Cam", companyId: "callupc", tenantId: "callupc" });
    await setDoc(doc(d, "invites", inviteId), {
      name: "Legacy Person", email, role: "operator", status: "pending", createdBy: "legacyA",
      createdAt: Timestamp.fromMillis(Date.now() - 2 * 24 * 60 * 60 * 1000), expiresAt,
      token: "a".repeat(43), tenantId: "callupa", companyId: "callupa",
    });
    await setDoc(doc(d, "inviteEmails", email), {
      email, status: "pending", inviteId, expiresAt, role: "operator", tenantId: "callupa",
    });
  });
  const a = db("legacyA");
  const c = db("legacyC");
  await assertFails(getDoc(doc(c, "inviteEmails", email)));
  await assertFails(getDoc(doc(c, "invites", inviteId)));
  await assertSucceeds(getDoc(doc(a, "inviteEmails", email)));
  const nextExpiry = Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const resent = "b".repeat(43);
  await assertSucceeds(runTransaction(a, async tx => {
    const nextRef = doc(a, "inviteEmails", inviteLockId("callupa", email));
    const legacyRef = doc(a, "inviteEmails", email);
    const nextSnap = await tx.get(nextRef);
    const legacySnap = await tx.get(legacyRef);
    const chosen = inviteLockDocId({ id: inviteId, email, tenantId: "callupa" }, {
      next: nextSnap.exists() ? { exists: true, inviteId: nextSnap.data().inviteId } : { exists: false },
      legacy: legacySnap.exists() ? { exists: true, inviteId: legacySnap.data().inviteId } : { exists: false },
    });
    tx.update(doc(a, "invites", inviteId), { token: resent, expiresAt: nextExpiry, resentAt: serverTimestamp(), resentBy: "legacyA" });
    tx.update(chosen === email ? legacyRef : nextRef, { expiresAt: nextExpiry, status: "pending" });
  }));
  const afterResend = await assertSucceeds(getDoc(doc(a, "inviteEmails", email)));
  assert.equal(afterResend.data().status, "pending");
  assert.equal(afterResend.data().inviteId, inviteId);
  await assertFails(getDoc(doc(c, "inviteEmails", email)));
  await assertFails(runTransaction(c, async tx => {
    tx.update(doc(c, "invites", inviteId), { status: "cancelled", cancelledAt: serverTimestamp(), cancelledBy: "legacyC" });
    tx.update(doc(c, "inviteEmails", email), { status: "cancelled" });
  }));
  await assertFails(setDoc(doc(a, "inviteEmails", "brand.new@example.test"), {
    email: "brand.new@example.test", status: "pending", inviteId: "no-such-invite", expiresAt: nextExpiry,
    role: "operator", tenantId: "callupa",
  }));
  await assertSucceeds(runTransaction(a, async tx => {
    const legacyRef = doc(a, "inviteEmails", email);
    const nextRef = doc(a, "inviteEmails", inviteLockId("callupa", email));
    await tx.get(nextRef);
    const legacySnap = await tx.get(legacyRef);
    assert.equal(legacySnap.data().inviteId, inviteId);
    tx.update(doc(a, "invites", inviteId), { status: "cancelled", cancelledAt: serverTimestamp(), cancelledBy: "legacyA" });
    tx.update(legacyRef, { status: "cancelled" });
  }));
  const cancelled = await assertSucceeds(getDoc(doc(a, "invites", inviteId)));
  assert.equal(cancelled.data().status, "cancelled");
  assert.equal(cancelled.data().token, resent);
  const lock = await assertSucceeds(getDoc(doc(a, "inviteEmails", email)));
  assert.equal(lock.data().status, "cancelled");
  assert.equal(lock.data().tenantId, "callupa");
  await assertFails(getDoc(doc(c, "inviteEmails", email)));
  await assertFails(updateDoc(doc(c, "inviteEmails", email), { status: "pending", tenantId: "callupc" }));
});

// Multi-company audit batch 2 (10 Nov 2026): incidents per company, company clients, settings extras.
const incData = (uid, companyId, n) => ({
  type: "Near miss", occurredAt: "2026-11-10T09:00", jobId: "", jobNo: "", location: "1 Test St", people: "", what: "Slipped", injury: "", action: "Cleaned up",
  reportedBy: uid, reportedByName: "Someone", reportedAt: "2026-11-10T09:05:00.000Z", status: "Open", companyId, ...(companyId === "heartwood" ? {} : { tenantId: companyId }),
  rootCause: "", actions: [], history: [], seq: n, reportNo: "INC-" + String(n).padStart(4, "0"),
});
async function reportIncident(fdb, uid, companyId) {
  return runTransaction(fdb, async tx => {
    const cref = doc(fdb, "incidentCounter", companyId === "heartwood" ? "main" : companyId);
    const c = await tx.get(cref);
    const n = (c.exists() ? c.data().n : 0) + 1;
    const data = incData(uid, companyId, n);
    const id = companyId === "heartwood" ? data.reportNo : companyId + "_" + data.reportNo;
    tx.set(cref, { n }); tx.set(doc(fdb, "incidents", id), data); return id;
  });
}

test("incidents: each company numbers its own; admins see only their company's", async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "companies/bravo"), { name: "Bravo", ownerUid: BRAVO, status: "active", plan: "trial", isTest: false });
    await setDoc(doc(d, "users/bravoOp"), { role: "operator", name: "Bo", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "incidentCounter/main"), { n: 41 });
  });
  // Heartwood continues from main (41 -> 42) exactly as before.
  const hwId = await assertSucceeds(reportIncident(db(OP), OP, "heartwood"));
  assert.equal(hwId, "INC-0042");
  // Bravo starts at 1 on its own counter, in its own id space.
  const bId = await assertSucceeds(reportIncident(db("bravoOp"), "bravoOp", "bravo"));
  assert.equal(bId, "bravo_INC-0001");
  await env.withSecurityRulesDisabled(async ctx => {
    const main = await getDoc(doc(ctx.firestore(), "incidentCounter/main"));
    assert.equal(main.data().n, 42);
  });
  // Bravo's admin lists Bravo incidents only.
  const list = await assertSucceeds(getDocs(query(collection(db(BRAVO), "incidents"), where("companyId", "==", "bravo"))));
  assert.deepEqual(list.docs.map(d => d.id), ["bravo_INC-0001"]);
  await assertFails(getDocs(query(collection(db(BRAVO), "incidents"), where("companyId", "==", "heartwood"))));
  await assertFails(getDoc(doc(db(BRAVO), "incidents/INC-0042")));
  await assertSucceeds(updateDoc(doc(db(BRAVO), "incidents/bravo_INC-0001"), { rootCause: "Wet floor" }));
  await assertFails(updateDoc(doc(db(BRAVO), "incidents/INC-0042"), { rootCause: "x" }));
  // A Bravo operator can't list the company's incidents, only their own.
  await assertFails(getDocs(query(collection(db("bravoOp"), "incidents"), where("companyId", "==", "bravo"))));
  await assertSucceeds(getDocs(query(collection(db("bravoOp"), "incidents"), where("companyId", "==", "bravo"), where("reportedBy", "==", "bravoOp"))));
  // Bravo staff can't take a Heartwood number or bump Heartwood's counter.
  const bo = db("bravoOp");
  await assertFails(runTransaction(bo, async tx => {
    const cref = doc(bo, "incidentCounter", "main"); const c = await tx.get(cref); const n = c.data().n + 1;
    tx.set(cref, { n }); tx.set(doc(bo, "incidents", "INC-" + String(n).padStart(4, "0")), incData("bravoOp", "bravo", n));
  }));
  await assertFails(updateDoc(doc(db("bravoOp"), "incidentCounter/main"), { n: 43 }));
  // Heartwood admin still lists Heartwood incidents.
  const hw = await assertSucceeds(getDocs(query(collection(db(ALEX), "incidents"), where("companyId", "==", "heartwood"))));
  assert.ok(hw.docs.some(d => d.id === "INC-0042"));
});

test("company clients are scoped; settings accept a job prefix and accounts contact", async () => {
  const bravo = db(BRAVO);
  await assertSucceeds(setDoc(doc(bravo, "clients/bravo_acme-homes"), { name: "Acme Homes", office: {}, contacts: [], companyId: "bravo", tenantId: "bravo" }, { merge: true }));
  await assertFails(setDoc(doc(bravo, "clients/acme-homes"), { name: "Acme Homes", office: {}, contacts: [] }));
  const mine = await assertSucceeds(getDocs(query(collection(bravo, "clients"), where("companyId", "==", "bravo"))));
  assert.deepEqual(mine.docs.map(d => d.id), ["bravo_acme-homes"]);
  await assertFails(getDocs(collection(bravo, "clients")));
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), "companies/bravo"), {
      name: "Bravo", legalName: "Bravo Pty Ltd", abn: "51 824 753 556", signoff: "Bravo", logoUrl: "", address: "1 B St", phone: "", email: "office@bravo.test",
      accountsEmail: "acc@bravo.test", hubdocAddress: "", ownerUid: BRAVO, createdBy: BRAVO, status: "active", plan: "trial", origin: "signup", isTest: false,
      staffCount: 1, jobCount: 0, billing: { provider: null, status: "not-configured", stripeCustomerId: null, stripeSubscriptionId: null },
    });
  });
  await assertSucceeds(updateDoc(doc(bravo, "companies/bravo"), { jobPrefix: "BRV", accountsName: "Nina Numbers" }));
  await assertFails(updateDoc(doc(bravo, "companies/bravo"), { jobPrefix: "br-v" }));
  await assertFails(updateDoc(doc(bravo, "companies/bravo"), { plan: "paid" }));
});

test("second-company audit: Heartwood admins, clients, SWMS, receipts, Find PO, settings and timesheets stay per company", async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "companies/bravo"), { name: "Bravo", ownerUid: BRAVO, status: "active", plan: "trial", isTest: false });
    await setDoc(doc(d, "users/bravoOp"), { role: "operator", name: "Bo", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "incidents/bravo_INC-0099"), { companyId: "bravo", tenantId: "bravo", reportedBy: "bravoOp", status: "open" });
    await setDoc(doc(d, "incidents/INC-0099"), { companyId: "heartwood", reportedBy: OP, status: "open" });
    await setDoc(doc(d, "clients/orbit-homes"), { name: "Orbit Homes", companyId: "heartwood" });
    await setDoc(doc(d, "swmsChunks/mobile-plant_0"), { data: "x" });
    await setDoc(doc(d, "swmsSignatures/bs1"), { companyId: "bravo", uid: "bravoOp", name: "Bo", swmsId: "x" });
    await setDoc(doc(d, "users/hwAdm"), { role: "admin", name: "Pat" });
    await setDoc(doc(d, "timesheets/op1_2026-11-09"), { uid: OP, name: "Sam", weekStart: "2026-11-09", totalHrs: 1 });
  });
  const alex = db(ALEX), bravo = db(BRAVO), bo = db("bravoOp"), op = db(OP);

  // Heartwood admins read Heartwood incidents only.
  await assertSucceeds(getDoc(doc(alex, "incidents/INC-0099")));
  await assertFails(getDoc(doc(alex, "incidents/bravo_INC-0099")));
  await assertFails(getDocs(query(collection(alex, "incidents"), where("companyId", "==", "bravo"))));
  await assertFails(updateDoc(doc(alex, "incidents/bravo_INC-0099"), { rootCause: "x" }));
  await assertSucceeds(getDoc(doc(bo, "incidents/bravo_INC-0099")));
  await assertSucceeds(getDoc(doc(bravo, "incidents/bravo_INC-0099")));
  await assertFails(getDoc(doc(bo, "incidentCounter/main")));
  await assertSucceeds(getDoc(doc(op, "incidentCounter/main")));

  // Heartwood clients, SWMS PDFs and SWMS signatures.
  await assertFails(getDoc(doc(bo, "clients/orbit-homes")));
  await assertSucceeds(getDoc(doc(op, "clients/orbit-homes")));
  await assertFails(getDoc(doc(bo, "swmsChunks/mobile-plant_0")));
  await assertSucceeds(getDoc(doc(op, "swmsChunks/mobile-plant_0")));
  await assertFails(getDoc(doc(alex, "swmsSignatures/bs1")));
  await assertSucceeds(getDoc(doc(bravo, "swmsSignatures/bs1")));
  const sig = { uid: "bravoOp", name: "Bo", swmsId: "mobile-plant", swmsTitle: "Mobile plant", version: "2026-11", jobId: "", jobLabel: "", sig: "data:image/png;base64," + "A".repeat(40), signedAt: serverTimestamp(), signedAtMs: Date.now(), expiresAtMs: Date.now() + 365 * 24 * 3600 * 1000, device: "test" };
  await assertFails(setDoc(doc(bo, "swmsSignatures/bs2"), sig));
  await assertSucceeds(setDoc(doc(bo, "swmsSignatures/bs3"), { ...sig, companyId: "bravo" }));
  await assertFails(setDoc(doc(bo, "swmsSignatures/bs4"), { ...sig, companyId: "heartwood" }));
  await assertSucceeds(setDoc(doc(op, "swmsSignatures/hs1"), { ...sig, uid: OP, name: "Sam", companyId: "heartwood" }));
  const now = Date.now();
  const heartwoodSig = {
    uid: OP, name: "Sam", swmsTitle: "SWMS", version: "2026-11", jobId: "", jobLabel: "",
    sig: "data:image/png;base64," + "A".repeat(40),
    signedAt: serverTimestamp(), signedAtMs: now, expiresAtMs: now + 365 * 24 * 3600 * 1000,
    device: "test", companyId: "heartwood",
  };
  for (const [id] of SWMS) {
    await assertSucceeds(setDoc(doc(op, "swmsSignatures", "seven-" + id), { ...heartwoodSig, swmsId: id }));
  }
  for (const id of ["made-up-method", "screw-pier", "rock-breaking"]) {
    await assertFails(setDoc(doc(op, "swmsSignatures", "bad-" + id), { ...heartwoodSig, swmsId: id }));
  }
  const stranger = db("no-profile");
  await assertFails(setDoc(doc(stranger, "swmsSignatures/nope-excavation"), { ...heartwoodSig, uid: "no-profile", swmsId: "excavation-earthworks" }));
  await assertFails(setDoc(doc(stranger, "swmsSignatures/nope-clean"), { ...heartwoodSig, uid: "no-profile", swmsId: "site-cleaning" }));

  // Receipts: other companies must tag their own company, so they never reach Heartwood's Hubdoc queue.
  const r = { uid: "bravoOp", status: "queued", supplier: "Shop", amountInc: 5 };
  await assertFails(setDoc(doc(bo, "receipts/br1"), r));
  await assertSucceeds(setDoc(doc(bo, "receipts/br2"), { ...r, companyId: "bravo", tenantId: "bravo" }));
  await assertFails(setDoc(doc(bo, "receiptChunks/brc1"), { uid: "bravoOp", data: "AA" }));
  await assertSucceeds(setDoc(doc(bo, "receiptChunks/brc2"), { uid: "bravoOp", data: "AA", companyId: "bravo" }));
  await assertSucceeds(setDoc(doc(op, "receipts/hr1"), { ...r, uid: OP }));

  // Find PO is Heartwood-only.
  await assertFails(setDoc(doc(bravo, "poLookups/bravo_j1"), { companyId: "bravo", jobId: "j1" }));

  // Per-company quote rates and supervisors.
  await assertSucceeds(setDoc(doc(bravo, "companyMeta/bravo_quoteRates"), { companyId: "bravo", travelPerKm: 2 }));
  await assertSucceeds(getDoc(doc(bravo, "companyMeta/bravo_quoteRates")));
  await assertFails(setDoc(doc(bo, "companyMeta/bravo_quoteRates"), { companyId: "bravo", travelPerKm: 9 }));
  await assertFails(setDoc(doc(bravo, "companyMeta/bravo_quoteRates"), { travelPerKm: 2 }));
  await assertFails(setDoc(doc(bravo, "companyMeta/heartwood_quoteRates"), { companyId: "bravo" }));
  await assertFails(getDoc(doc(op, "companyMeta/bravo_quoteRates")));
  await assertFails(getDoc(doc(bravo, "meta/quoteRates")));
  await assertSucceeds(setDoc(doc(bravo, "companyMeta/bravo_supervisors"), { companyId: "bravo", names: ["Bea"] }));
  await assertSucceeds(setDoc(doc(bravo, "companyMeta/bravo_invoicing"), { companyId: "bravo", lastNo: 1 }));
  await assertFails(setDoc(doc(bo, "companyMeta/bravo_invoicing"), { companyId: "bravo", lastNo: 9 }));
  await assertFails(getDoc(doc(bravo, "meta/invoicing")));

  // Timesheets: Bravo's carry companyId; Bravo's admin reads them, never Heartwood's.
  const ts = { uid: "bravoOp", name: "Bo", weekStart: "2026-11-09", weekEnd: "2026-11-15", days: { "2026-11-10": { start: "07:00", finish: "15:00", note: "" } }, totalHrs: 8, updatedAt: serverTimestamp(), updatedAtIso: "2026-11-10T07:00:00.000Z" };
  await assertFails(setDoc(doc(bo, "timesheets/bravoOp_2026-11-09"), ts));
  await assertSucceeds(setDoc(doc(bo, "timesheets/bravoOp_2026-11-09"), { ...ts, companyId: "bravo" }));
  await assertFails(setDoc(doc(bo, "timesheets/bravoOp_2026-11-16"), { ...ts, weekStart: "2026-11-16", weekEnd: "2026-11-22", companyId: "heartwood" }));
  const list = await assertSucceeds(getDocs(query(collection(bravo, "timesheets"), where("companyId", "==", "bravo"), where("weekStart", "==", "2026-11-09"))));
  assert.deepEqual(list.docs.map(x => x.id), ["bravoOp_2026-11-09"]);
  await assertFails(getDoc(doc(bravo, "timesheets/op1_2026-11-09")));
  await assertSucceeds(updateDoc(doc(bravo, "timesheets/bravoOp_2026-11-09"), { sent: true, sentAt: "2026-11-15T00:00:00.000Z", sentBy: BRAVO }));
  await assertFails(updateDoc(doc(db("hwAdm"), "timesheets/bravoOp_2026-11-09"), { sent: false, sentAt: null, sentBy: null }));
  await assertSucceeds(setDoc(doc(op, "timesheets/op1_2026-11-16"), { ...ts, uid: OP, name: "Sam", weekStart: "2026-11-16", weekEnd: "2026-11-22" }));
});

test("invite delivery status is readable by the inviting company's office only", async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/bravoOp"), { role: "operator", name: "Bo", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "inviteStatus/ib1"), { companyId: "bravo", delivery: "sent" });
    await setDoc(doc(d, "inviteStatus/ih1"), { companyId: "heartwood", delivery: "held" });
  });
  await assertSucceeds(getDoc(doc(db(BRAVO), "inviteStatus/ib1")));
  await assertFails(getDoc(doc(db("bravoOp"), "inviteStatus/ib1")));
  await assertFails(getDoc(doc(db(ALEX), "inviteStatus/ib1")));
  await assertSucceeds(getDoc(doc(db(ALEX), "inviteStatus/ih1")));
  await assertFails(getDoc(doc(db(BRAVO), "inviteStatus/ih1")));
  await assertFails(setDoc(doc(db(BRAVO), "inviteStatus/ib2"), { companyId: "bravo", delivery: "sent" }));
});

test("receipts are accepted with a dollar amount or tonnes, not neither", async () => {
  const op = db(OP);
  const alex = db(ALEX);
  const base = { uid: OP, status: "queued", supplier: "Remondis", workerName: "Sam" };
  await assertFails(setDoc(doc(op, "receipts/rnone"), { ...base }));
  await assertFails(setDoc(doc(op, "receipts/rzero"), { ...base, amountInc: 0, tonnes: 0 }));
  await assertFails(setDoc(doc(op, "receipts/rneg"), { ...base, tonnes: -2 }));
  await assertSucceeds(setDoc(doc(op, "receipts/rtonnes"), { ...base, amountInc: null, tonnes: 3.25, paidPersonally: false }));
  await assertSucceeds(setDoc(doc(op, "receipts/rdollars"), { ...base, amountInc: 12.5 }));
  await assertSucceeds(setDoc(doc(op, "receipts/rboth"), { ...base, amountInc: 12.5, tonnes: 1, paidPersonally: true }));
  await assertFails(updateDoc(doc(op, "receipts/rtonnes"), { amountInc: 40 }));
  await assertSucceeds(updateDoc(doc(alex, "receipts/rboth"), { amountInc: 40 }));
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "companies/bravo"), { name: "Bravo", ownerUid: BRAVO, status: "active", plan: "trial", isTest: false });
    await setDoc(doc(d, "users/bravoOp2"), { role: "operator", name: "Bo", companyId: "bravo", tenantId: "bravo" });
  });
  const bo = db("bravoOp2");
  await assertFails(setDoc(doc(bo, "receipts/bt1"), { uid: "bravoOp2", status: "queued", supplier: "Tip", tonnes: 2 }));
  await assertSucceeds(setDoc(doc(bo, "receipts/bt2"), { uid: "bravoOp2", status: "queued", supplier: "Tip", tonnes: 2, companyId: "bravo", tenantId: "bravo" }));
});

test("Veolia receipts cannot be marked paid personally, and old ones can still be filed", async () => {
  const op = db(OP);
  const alex = db(ALEX);
  const sync = db("38SU5waAy4f9UI9N6JTqDMaYpQg2");
  const base = { uid: OP, status: "queued", workerName: "Sam", tonnes: 2.5 };
  await assertFails(setDoc(doc(op, "receipts/vpaid"), { ...base, supplier: "Veolia wattleglen - tip fees", paidPersonally: true }));
  await assertFails(setDoc(doc(op, "receipts/vcase"), { ...base, supplier: "VEOLIA Sunshine", paidPersonally: true }));
  await assertSucceeds(setDoc(doc(op, "receipts/vaccount"), { ...base, supplier: "Veolia wattleglen - tip fees", paidPersonally: false }));
  await assertSucceeds(setDoc(doc(op, "receipts/vlower"), { ...base, supplier: "veolia clayton - tip fees", amountInc: 40, paidPersonally: false }));
  await assertSucceeds(updateDoc(doc(sync, "receipts/vaccount"), { status: "filed" }));
  await assertFails(updateDoc(doc(alex, "receipts/vaccount"), { paidPersonally: true }));
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), "receipts/vlegacy"), { ...base, supplier: "Veolia wattleglen - tip fees", paidPersonally: true });
    await setDoc(doc(ctx.firestore(), "reimbursements/vlegacy"), { supplier: "Veolia wattleglen - tip fees", paid: false, receiptId: "vlegacy" });
  });
  await assertSucceeds(updateDoc(doc(sync, "receipts/vlegacy"), { status: "filed" }));
  await assertSucceeds(updateDoc(doc(alex, "reimbursements/vlegacy"), { hubdocStatus: "filed" }));
  await assertFails(setDoc(doc(alex, "reimbursements/vnew"), { supplier: "Veolia wattleglen - tip fees", receiptId: "vaccount", paid: false }));
  await assertFails(setDoc(doc(alex, "reimbursements/vaccount"), { supplier: "Tip fees", paid: false }));
  await assertSucceeds(setDoc(doc(alex, "reimbursements/rbnew"), { supplier: "Caltex", paid: false, uid: OP }));
});

// Site supervisor on a job. Heartwood supervisors and managers may set only the
// contact fields. Crew cannot. Money fields stay off the job document.
const SITE_SUP = "siteSup";
const SITE_MGR = "siteMgr";
function supervisorPatch(uid, extra = {}) {
  return {
    supervisorName: "Dave Brown", contactName: "Dave Brown",
    supervisorEmail: "dave.brown@example.test", contactPhone: "0412 345 678",
    updatedAt: serverTimestamp(), updatedBy: uid, ...extra,
  };
}

test("Heartwood office can set a site supervisor without opening money or crew writes", async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/siteSup"), { role: "supervisor", name: "Sue", companyId: "heartwood", tenantId: "heartwood" });
    await setDoc(doc(d, "users/siteMgr"), { role: "manager", name: "Morgan", companyId: "heartwood", tenantId: "heartwood" });
    await setDoc(doc(d, "users/siteLab"), { role: "labourer", name: "Lee" });
    await setDoc(doc(d, "users/bravoSup"), { role: "supervisor", name: "Bea Sup", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "users/bravoOp"), { role: "operator", name: "Bo", companyId: "bravo", tenantId: "bravo" });
    await setDoc(doc(d, "jobs/supjob"), { companyId: "heartwood", client: "Orbit Homes", address: "1 Supervisor St", assigned: [SITE_SUP, OP, "siteLab"], status: "Scheduled" });
    await setDoc(doc(d, "jobs/bravoSupJob"), { companyId: "bravo", tenantId: "bravo", client: "Acme", address: "1 B St", assigned: ["bravoOp"], status: "Scheduled" });
    await setDoc(doc(d, "clients/orbit-homes"), { name: "Orbit Homes", contacts: [], companyId: "heartwood" });
  });
  const sup = db(SITE_SUP), mgr = db(SITE_MGR), op = db(OP), lab = db("siteLab");
  const alex = db(ALEX), bravoSup = db("bravoSup"), bravoOp = db("bravoOp");

  await assertSucceeds(getDoc(doc(sup, "jobs/supjob")));
  await assertSucceeds(getDoc(doc(sup, "jobs/hw2")));
  await assertFails(getDoc(doc(sup, "jobs/bravo1")));
  await assertSucceeds(updateDoc(doc(sup, "jobs/supjob"), supervisorPatch(SITE_SUP)));
  await assertSucceeds(updateDoc(doc(mgr, "jobs/hw2"), supervisorPatch(SITE_MGR, { supervisorEmail: "" })));
  await assertFails(updateDoc(doc(sup, "jobs/bravoSupJob"), supervisorPatch(SITE_SUP)));
  await assertFails(updateDoc(doc(sup, "jobs/supjob"), supervisorPatch(SITE_SUP, { supervisorEmail: "not an email" })));
  await assertFails(updateDoc(doc(sup, "jobs/supjob"), supervisorPatch(SITE_SUP, { contactName: "Someone else" })));
  await assertFails(updateDoc(doc(sup, "jobs/supjob"), supervisorPatch(SITE_SUP, { supervisorName: "", contactName: "" })));
  await assertFails(updateDoc(doc(sup, "jobs/supjob"), supervisorPatch(SITE_SUP, { invoiceAmount: 99 })));
  await assertFails(updateDoc(doc(sup, "jobs/supjob"), supervisorPatch(SITE_SUP, { poAmount: 50 })));
  await assertFails(updateDoc(doc(sup, "jobs/supjob"), supervisorPatch(SITE_SUP, { address: "Stolen St" })));
  await assertFails(updateDoc(doc(sup, "jobs/supjob"), supervisorPatch(SITE_SUP, { companyId: "bravo" })));

  await assertFails(updateDoc(doc(op, "jobs/supjob"), supervisorPatch(OP, { supervisorName: "Not allowed", contactName: "Not allowed" })));
  await assertFails(updateDoc(doc(lab, "jobs/supjob"), supervisorPatch("siteLab", { supervisorName: "Not allowed", contactName: "Not allowed" })));
  await assertSucceeds(updateDoc(doc(op, "jobs/supjob"), { status: "In progress", updatedAt: serverTimestamp(), updatedBy: OP }));
  await assertSucceeds(updateDoc(doc(alex, "jobs/supjob"), supervisorPatch(ALEX, { supervisorName: "Alex Set", contactName: "Alex Set" })));

  await assertSucceeds(updateDoc(doc(bravoSup, "jobs/bravoSupJob"), supervisorPatch("bravoSup")));
  await assertFails(updateDoc(doc(bravoSup, "jobs/supjob"), supervisorPatch("bravoSup")));
  await assertFails(updateDoc(doc(bravoOp, "jobs/bravoSupJob"), supervisorPatch("bravoOp", { supervisorName: "Not allowed", contactName: "Not allowed" })));

  await assertFails(updateDoc(doc(sup, "clients/orbit-homes"), { contacts: [{ kind: "supervisor", name: "Dave Brown" }] }));
  await assertFails(updateDoc(doc(mgr, "clients/orbit-homes"), { contacts: [{ kind: "supervisor", name: "Dave Brown" }] }));
  await assertSucceeds(updateDoc(doc(alex, "clients/orbit-homes"), { contacts: [{ kind: "supervisor", name: "Dave Brown", mobile: "0412 345 678", email: "dave.brown@example.test" }] }));
});
