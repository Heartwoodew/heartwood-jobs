// Friend trial invites against the PRODUCTION rules in the Firestore emulator: email box, 14-day expiry,
// Resend and Revoke (platform owner only), name-taken check, and the worker decision with a fake sender.
// callup932+ addresses only. Nothing is sent.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, runTransaction, Timestamp } from "firebase/firestore";
import { buildFriendCompany, validateCompanyInput, ownerProfile } from "../../app/features/company.js";
import { buildFriendInviteDoc, shouldSendFriendInvite, sendFriendInviteEmail, friendMailLabel } from "../functions/shared/friend-invites.js";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
const DAY = 24 * 60 * 60 * 1000;
const TO = "callup932+friendmail@gmail.com";
let env;
const alex = () => env.authenticatedContext(ALEX, { email: "alex@heartwoodew.com", email_verified: true }).firestore();
const user = (uid, email = "callup932+" + uid + "@gmail.com") => env.authenticatedContext(uid, { email }).firestore();
const value = validateCompanyInput({ name: "Mail Mate Test", legalName: "Mail Mate Pty Ltd", abn: "51 824 753 556",
  street: "1 Test St", suburb: "Ipswich", state: "QLD", postcode: "4305", phone: "", email: "callup932+co@gmail.com",
  accountsEmail: "callup932+co@gmail.com", hubdocAddress: "", logoUrl: "", signoff: "Mail Mate" }).value;

test.before(async () => {
  env = await initializeTestEnvironment({ projectId: "demo-friend-invite-email",
    firestore: { rules: readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8") } });
  await env.withSecurityRulesDisabled(async c => {
    await setDoc(doc(c.firestore(), "users", ALEX), { name: "Alex", role: "admin", companyId: "heartwood" });
    await setDoc(doc(c.firestore(), "companies/heartwood"), { name: "Heartwood", ownerUid: ALEX, plan: "paid", status: "active" });
    await setDoc(doc(c.firestore(), "companies/taken-co"), { name: "Taken Co", ownerUid: "someone", plan: "trial", status: "active" });
  });
});
test.after(async () => env && env.cleanup());

function inviteDoc(email = "") {
  const built = buildFriendInviteDoc({ createdBy: ALEX, email, now: new Date(), serverTime: serverTimestamp() });
  assert.ok(built.ok);
  return { ...built.doc, expiresAt: Timestamp.fromDate(built.doc.expiresAt) };
}

async function claim(uid, code, companyId) {
  const db = user(uid);
  return runTransaction(db, async tx => {
    const ref = doc(db, "friendInvites", code);
    const inv = await tx.get(ref);
    assert.ok(inv.exists());
    tx.set(doc(db, "companies", companyId), { ...buildFriendCompany(value, { companyId, ownerUid: uid, signedUpAt: serverTimestamp(), friendInvite: code }), trades: ["earthworks"], trade: "earthworks" });
    tx.set(doc(db, "users", uid), { ...ownerProfile(value, companyId, "Owner"), email: "callup932+" + uid + "@gmail.com", jobTitle: "Admin", jobTitleId: "earthworks:admin" });
    tx.update(ref, { status: "used", usedBy: uid, companyId, usedAt: serverTimestamp() });
  });
}

test("Alex creates an invite with or without an email; nobody else can", async () => {
  await assertSucceeds(setDoc(doc(alex(), "friendInvites/mailaaa2"), inviteDoc(TO)));
  await assertSucceeds(setDoc(doc(alex(), "friendInvites/plainaa2"), inviteDoc("")));
  await assertFails(setDoc(doc(user("rando"), "friendInvites/randoaa2"), { ...inviteDoc(TO), createdBy: "rando" }));
  // A Heartwood admin who is not Alex cannot either.
  await env.withSecurityRulesDisabled(async c => setDoc(doc(c.firestore(), "users/hwadmin"), { name: "HW Admin", role: "admin", companyId: "heartwood" }));
  await assertFails(setDoc(doc(user("hwadmin"), "friendInvites/hwadmaa2"), { ...inviteDoc(TO), createdBy: "hwadmin" }));
});

test("bad shapes are refused: bad email, mail request without email, expiry not ~14 days, missing expiry", async () => {
  await assertFails(setDoc(doc(alex(), "friendInvites/badmail2"), { ...inviteDoc(TO), email: "not an email" }));
  await assertFails(setDoc(doc(alex(), "friendInvites/nomail22"), { ...inviteDoc(""), mailRequestedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(alex(), "friendInvites/longexp2"), { ...inviteDoc(""), expiresAt: Timestamp.fromDate(new Date(Date.now() + 60 * DAY)) }));
  await assertFails(setDoc(doc(alex(), "friendInvites/shortex2"), { ...inviteDoc(""), expiresAt: Timestamp.fromDate(new Date(Date.now() + DAY)) }));
  const { expiresAt, ...noExpiry } = inviteDoc("");
  await assertFails(setDoc(doc(alex(), "friendInvites/noexpir2"), noExpiry));
  await assertFails(setDoc(doc(alex(), "friendInvites/extrafl2"), { ...inviteDoc(TO), mail: { delivery: "sent" } }));
});

test("Resend: only Alex, only mailRequestedAt, only with an email; Revoke still works", async () => {
  await assertSucceeds(updateDoc(doc(alex(), "friendInvites/mailaaa2"), { mailRequestedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(alex(), "friendInvites/mailaaa2"), { mailRequestedAt: serverTimestamp(), email: "callup932+other@gmail.com" }));
  await assertFails(updateDoc(doc(alex(), "friendInvites/plainaa2"), { mailRequestedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(user("rando"), "friendInvites/mailaaa2"), { mailRequestedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(alex(), "friendInvites/revokea2"), inviteDoc(TO)));
  await assertFails(updateDoc(doc(user("rando"), "friendInvites/revokea2"), { status: "revoked", revokedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(alex(), "friendInvites/revokea2"), { status: "revoked", revokedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(alex(), "friendInvites/revokea2"), { mailRequestedAt: serverTimestamp() }));
  await assertFails(claim("revclaim", "revokea2", "rev-claim-co"));
});

test("a fresh invite with an email can be claimed, the worker's status write does not block it", async () => {
  // Worker status written by the Admin SDK (rules bypassed), as in production.
  await env.withSecurityRulesDisabled(async c => setDoc(doc(c.firestore(), "friendInvites/mailaaa2"), { mail: { delivery: "sent", reason: "sent" } }, { merge: true }));
  await assertSucceeds(claim("mailclaim", "mailaaa2", "mail-mate-test"));
  await assertFails(claim("second", "mailaaa2", "second-co"));
});

test("expired invites cannot be claimed or resent: expiresAt in the past, or an older invite past 14 days", async () => {
  await env.withSecurityRulesDisabled(async c => {
    await setDoc(doc(c.firestore(), "friendInvites/expired2"), { status: "pending", createdBy: ALEX, createdAt: Timestamp.fromDate(new Date(Date.now() - 15 * DAY)), note: "", email: TO, expiresAt: Timestamp.fromDate(new Date(Date.now() - DAY)), mailRequestedAt: Timestamp.fromDate(new Date(Date.now() - 15 * DAY)) });
    await setDoc(doc(c.firestore(), "friendInvites/legacyo2"), { status: "pending", createdBy: ALEX, createdAt: Timestamp.fromDate(new Date(Date.now() - 15 * DAY)), note: "" });
    await setDoc(doc(c.firestore(), "friendInvites/legacyn2"), { status: "pending", createdBy: ALEX, createdAt: Timestamp.fromDate(new Date(Date.now() - 2 * DAY)), note: "" });
  });
  await assertFails(claim("exp1", "expired2", "exp-one-co"));
  await assertFails(updateDoc(doc(alex(), "friendInvites/expired2"), { mailRequestedAt: serverTimestamp() }));
  await assertFails(claim("exp2", "legacyo2", "exp-two-co"));
  // An older invite (no expiresAt) still inside 14 days keeps working.
  await assertSucceeds(claim("legacyok", "legacyn2", "legacy-ok-co"));
});

test("company name check: a new login can read a missing company id, never an existing one", async () => {
  await assertSucceeds(getDoc(doc(user("newbie"), "companies/free-name-co")));
  await assertFails(getDoc(doc(user("newbie"), "companies/taken-co")));
  await assertFails(getDoc(doc(user("newbie"), "companies/heartwood")));
  // Someone with a profile does not get the missing-doc read (they never sign up again).
  await assertFails(getDoc(doc(user("mailclaim"), "companies/another-free-co")));
});

test("worker flow on the emulator: create sends once, status write does not resend, Resend sends again (fake sender)", async () => {
  await assertSucceeds(setDoc(doc(alex(), "friendInvites/workera2"), inviteDoc(TO)));
  const sent = [];
  const fake = async p => { sent.push(p); return { ok: true, id: "fake-" + sent.length }; };
  const env1 = { INVITE_EMAIL_ENABLED: "true" };
  let before = null;
  let after;
  await env.withSecurityRulesDisabled(async c => { after = (await getDoc(doc(c.firestore(), "friendInvites/workera2"))).data(); });
  assert.equal(friendMailLabel(after), "Email queued to " + TO);
  assert.equal(shouldSendFriendInvite(before, after), true);
  const r1 = await sendFriendInviteEmail("workera2", after, { env: env1, allowLiveMail: true, sendResend: fake });
  assert.equal(r1.delivery, "sent");
  await env.withSecurityRulesDisabled(async c => setDoc(doc(c.firestore(), "friendInvites/workera2"), { mail: { delivery: r1.delivery, reason: r1.reason, requestedAt: after.mailRequestedAt } }, { merge: true }));
  let next;
  await env.withSecurityRulesDisabled(async c => { next = (await getDoc(doc(c.firestore(), "friendInvites/workera2"))).data(); });
  assert.equal(shouldSendFriendInvite(after, next), false);
  assert.equal(friendMailLabel(next), "Emailed to " + TO);
  await new Promise(r => setTimeout(r, 5));
  await assertSucceeds(updateDoc(doc(alex(), "friendInvites/workera2"), { mailRequestedAt: serverTimestamp() }));
  let resent;
  await env.withSecurityRulesDisabled(async c => { resent = (await getDoc(doc(c.firestore(), "friendInvites/workera2"))).data(); });
  assert.equal(shouldSendFriendInvite(next, resent), true);
  assert.match(friendMailLabel(resent), /queued/);
  await sendFriendInviteEmail("workera2", resent, { env: env1, allowLiveMail: true, sendResend: fake });
  assert.equal(sent.length, 2);
  assert.ok(sent.every(p => p.to.length === 1 && p.to[0].startsWith("callup932+")));
});
