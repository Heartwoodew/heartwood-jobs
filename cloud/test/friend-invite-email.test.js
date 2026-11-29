// Friend trial invite email: the Master email box, the CallUp-branded message, the worker decision, expiry,
// Revoke/Resend on the Master card, signup prefill and the "company name taken" message.
// callup932+ addresses only. The mail sender is a fake; nothing touches the network.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as appCopy from "../../app/features/friend-invites.js";
import * as fnCopy from "../functions/shared/friend-invites.js";
import { inviteEmailConfig, inviteHoldReason, buildInviteDraft } from "../functions/shared/staff-invites.js";
import { masterPageHtml, failureText } from "../../app/features/company-ui.js";
import { friendInviteLink } from "../../app/features/company.js";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
const TO = "callup932+friend@gmail.com";
const NOW = new Date("2026-12-01T00:00:00Z").getTime();
const DAY = 24 * 60 * 60 * 1000;
const NO_HW = /heartwood|heartwoodew/i;
const ts = ms => ({ toMillis: () => ms });
const ENV = { INVITE_EMAIL_ENABLED: "true" };

test("both copies of friend-invites.js are identical", () => {
  const a = readFileSync(new URL("../../app/features/friend-invites.js", import.meta.url), "utf8");
  const b = readFileSync(new URL("../functions/shared/friend-invites.js", import.meta.url), "utf8");
  assert.equal(a, b);
});

test("the Master doc: email optional, valid when given, expires in 14 days, mail requested only with an email", () => {
  const plain = fnCopy.buildFriendInviteDoc({ createdBy: ALEX, now: new Date(NOW), serverTime: "ST" });
  assert.equal(plain.ok, true);
  assert.deepEqual(Object.keys(plain.doc).sort(), ["createdAt", "createdBy", "expiresAt", "note", "status"]);
  assert.equal(plain.doc.expiresAt.getTime(), NOW + 14 * DAY);
  const mailed = fnCopy.buildFriendInviteDoc({ createdBy: ALEX, email: "  CallUp932+Friend@Gmail.com ", now: new Date(NOW), serverTime: "ST" });
  assert.equal(mailed.doc.email, TO);
  assert.equal(mailed.doc.mailRequestedAt, "ST");
  assert.deepEqual(fnCopy.buildFriendInviteDoc({ createdBy: ALEX, email: "not-an-email" }), { ok: false, reason: "email" });
});

test("expiry: expiresAt wins, older invites run 14 days from createdAt, states for the card", () => {
  assert.equal(fnCopy.friendInviteExpired({ expiresAt: ts(NOW + 1000) }, NOW), false);
  assert.equal(fnCopy.friendInviteExpired({ expiresAt: ts(NOW - 1) }, NOW), true);
  assert.equal(fnCopy.friendInviteExpired({ createdAt: ts(NOW - 13 * DAY) }, NOW), false);
  assert.equal(fnCopy.friendInviteExpired({ createdAt: ts(NOW - 15 * DAY) }, NOW), true);
  assert.equal(fnCopy.friendInviteState({ status: "pending", expiresAt: ts(NOW - 1) }, NOW), "expired");
  assert.equal(fnCopy.friendInviteState({ status: "pending", expiresAt: ts(NOW + DAY) }, NOW), "pending");
  assert.equal(fnCopy.friendInviteState({ status: "used" }, NOW), "used");
  assert.equal(fnCopy.friendInviteState({ status: "revoked" }, NOW), "revoked");
});

test("worker sends only Alex's pending, unexpired invites with an email, once per mail request", () => {
  const inv = { status: "pending", createdBy: ALEX, email: TO, expiresAt: ts(NOW + 14 * DAY), mailRequestedAt: ts(NOW) };
  assert.equal(fnCopy.shouldSendFriendInvite(null, inv, NOW), true);
  // The worker's own status write does not resend.
  assert.equal(fnCopy.shouldSendFriendInvite(inv, { ...inv, mail: { delivery: "sent" } }, NOW), false);
  // Resend bumps mailRequestedAt.
  assert.equal(fnCopy.shouldSendFriendInvite(inv, { ...inv, mailRequestedAt: ts(NOW + 5000) }, NOW), true);
  assert.equal(fnCopy.shouldSendFriendInvite(null, { ...inv, email: undefined }, NOW), false);
  assert.equal(fnCopy.shouldSendFriendInvite(null, { ...inv, mailRequestedAt: undefined }, NOW), false);
  assert.equal(fnCopy.shouldSendFriendInvite(null, { ...inv, createdBy: "someone-else" }, NOW), false);
  assert.equal(fnCopy.shouldSendFriendInvite(null, { ...inv, status: "used" }, NOW), false);
  assert.equal(fnCopy.shouldSendFriendInvite(null, { ...inv, expiresAt: ts(NOW - 1) }, NOW), false);
});

test("the email is CallUp-branded with a Start your friend trial button and no Heartwood wording", () => {
  const inv = { status: "pending", createdBy: ALEX, email: TO, expiresAt: ts(NOW + 14 * DAY) };
  const mail = fnCopy.buildFriendInviteEmail("bknepa4v", inv, inviteEmailConfig(ENV));
  assert.equal(mail.from, "CallUp <noreply@callupapp.com.au>");
  assert.equal(mail.replyTo, "admin@callupapp.com.au");
  assert.equal(mail.to, TO);
  const link = "https://app.callupapp.com.au/app?friend=bknepa4v&email=" + encodeURIComponent(TO);
  assert.equal(mail.link, link);
  assert.match(mail.html, /Start your friend trial<\/a>/);
  assert.ok(mail.html.includes('href="' + link.replace(/&/g, "&amp;") + '"'));
  assert.ok(mail.text.includes(link));
  assert.doesNotMatch(JSON.stringify(mail), NO_HW);
  assert.doesNotMatch(mail.text + mail.html, /\bg'day\b|\bmate\b|\brego\b/i);
  assert.equal(fnCopy.buildFriendInviteEmail("BAD", inv, {}), null);
  assert.equal(fnCopy.buildFriendInviteEmail("bknepa4v", { ...inv, email: "" }, {}), null);
});

test("sending: fake sender gets the Resend payload; held when mail is off or filtered; failure is reported", async () => {
  const inv = { status: "pending", createdBy: ALEX, email: TO, expiresAt: ts(NOW + 14 * DAY), mailRequestedAt: ts(NOW) };
  const sent = [];
  const fake = async p => { sent.push(p); return { ok: true, id: "fake-1" }; };
  const ok = await fnCopy.sendFriendInviteEmail("bknepa4v", inv, { env: ENV, allowLiveMail: true, sendResend: fake });
  assert.equal(ok.delivery, "sent");
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, [TO]);
  assert.equal(sent[0].reply_to, "admin@callupapp.com.au");
  assert.equal(sent[0].from, "CallUp <noreply@callupapp.com.au>");
  assert.ok(sent[0].html && sent[0].text);
  // Not held by the Heartwood hold: no INVITE_EMAIL_HEARTWOOD needed.
  assert.equal(inviteEmailConfig(ENV).heartwood, false);
  const off = await fnCopy.sendFriendInviteEmail("bknepa4v", inv, { env: {}, allowLiveMail: true, sendResend: fake });
  assert.deepEqual([off.delivery, off.reason], ["held", "email-disabled"]);
  const filtered = await fnCopy.sendFriendInviteEmail("bknepa4v", { ...inv, email: "callup932x@gmail.com" }, { env: { ...ENV, INVITE_EMAIL_ALLOW_TO: "callup932+" }, allowLiveMail: true, sendResend: fake });
  assert.deepEqual([filtered.delivery, filtered.reason], ["held", "recipient-not-allowed"]);
  const noLive = await fnCopy.sendFriendInviteEmail("bknepa4v", inv, { env: ENV, allowLiveMail: false, sendResend: fake });
  assert.equal(noLive.delivery, "held");
  const bad = await fnCopy.sendFriendInviteEmail("bknepa4v", inv, { env: ENV, allowLiveMail: true, sendResend: async () => ({ ok: false, reason: "resend-422" }) });
  assert.deepEqual([bad.delivery, bad.reason], ["failed", "resend-422"]);
  const threw = await fnCopy.sendFriendInviteEmail("bknepa4v", inv, { env: ENV, allowLiveMail: true, sendResend: async () => { throw new Error("network down"); } });
  assert.equal(threw.delivery, "failed");
  assert.equal(sent.length, 1);
  await assert.rejects(fnCopy.sendFriendInviteEmail("bknepa4v", inv, { env: { ...ENV, NODE_TEST_CONTEXT: "1" }, allowLiveMail: true, sendResend: fake }), /refusing/);
});

test("Heartwood staff invites stay held with the same settings", () => {
  const hw = buildInviteDraft({ name: "Casey", email: "callup932+hw@gmail.com", role: "operator", createdBy: "a", now: new Date(NOW), token: "c".repeat(43), tenantId: "heartwood" }).invite;
  assert.equal(inviteHoldReason(hw, inviteEmailConfig(ENV)), "heartwood-held");
  const other = buildInviteDraft({ name: "Casey", email: "callup932+co@gmail.com", role: "operator", createdBy: "a", now: new Date(NOW), token: "c".repeat(43), tenantId: "bravo" }).invite;
  assert.equal(inviteHoldReason(other, inviteEmailConfig(ENV)), "");
});

test("mail status line on the Master card: queued, sent, held, failed", () => {
  const base = { email: TO, mailRequestedAt: ts(NOW) };
  assert.match(fnCopy.friendMailLabel(base), /^Email queued to callup932\+friend@gmail\.com$/);
  assert.match(fnCopy.friendMailLabel({ ...base, mail: { delivery: "sent", requestedAt: ts(NOW) } }), /^Emailed to /);
  assert.match(fnCopy.friendMailLabel({ ...base, mail: { delivery: "failed", reason: "resend-422", requestedAt: ts(NOW) } }), /Email failed \(resend-422\)/);
  assert.match(fnCopy.friendMailLabel({ ...base, mail: { delivery: "held", reason: "email-disabled", requestedAt: ts(NOW) } }), /not sent/);
  // A Resend after a failure shows queued again until the worker answers.
  assert.match(fnCopy.friendMailLabel({ ...base, mailRequestedAt: ts(NOW + 1), mail: { delivery: "failed", requestedAt: ts(NOW) } }), /queued/);
  assert.equal(fnCopy.friendMailLabel({}), "");
});

test("Master card: email box, Copy link, Resend, Revoke, expiry, expired invites lose their buttons", () => {
  const invites = [
    { id: "bknepa4v", status: "pending", email: TO, expiresAt: ts(NOW + 10 * DAY), mailRequestedAt: ts(NOW), mail: { delivery: "sent", requestedAt: ts(NOW) } },
    { id: "plainab2", status: "pending", expiresAt: ts(NOW + 10 * DAY) },
    { id: "oldcode2", status: "pending", expiresAt: ts(NOW - DAY) },
    { id: "usedcode", status: "used", companyId: "mate-co" },
  ];
  const html = masterPageHtml([], {}, invites, "https://app.callupapp.com.au", "", NOW);
  assert.match(html, /<input name="friendEmail" type="email"/);
  assert.match(html, /Friend's email<span class="sub">Optional\.<\/span>/);
  assert.match(html, /data-friend-copy="https:\/\/app\.callupapp\.com\.au\/app\?friend=bknepa4v&amp;email=callup932%2Bfriend%40gmail\.com"/);
  assert.match(html, /data-friend-copy="https:\/\/app\.callupapp\.com\.au\/app\?friend=plainab2"/);
  assert.match(html, /data-friend-resend="bknepa4v"/);
  assert.doesNotMatch(html, /data-friend-resend="plainab2"/);
  assert.match(html, /data-friend-revoke="bknepa4v"/);
  assert.match(html, /data-friend-revoke="plainab2"/);
  assert.match(html, /Emailed to callup932\+friend@gmail\.com/);
  assert.match(html, /data-friend-status="expired"/);
  assert.doesNotMatch(html, /data-friend-(copy|revoke|resend)="[^"]*oldcode2/);
  assert.doesNotMatch(html, /data-friend-(copy|revoke)="[^"]*usedcode/);
  assert.match(html, /works for 14 days/);
  assert.doesNotMatch(html, /No email is sent/);
});

test("friend link prefill, name-taken and expired messages", () => {
  assert.equal(friendInviteLink("bknepa4v", "https://jobs.heartwoodew.com", TO), "https://app.callupapp.com.au/app?friend=bknepa4v&email=callup932%2Bfriend%40gmail.com");
  assert.equal(friendInviteLink("bknepa4v", "", "nope"), "https://app.callupapp.com.au/app?friend=bknepa4v");
  assert.match(failureText("name-taken"), /already taken/);
  assert.match(failureText("invite-expired"), /expired/);
  assert.match(failureText("invite"), /used or was revoked/);
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(app, /get\("email"\)/);
  assert.match(app, /ownerEmail\.value = invitedEmail/);
  assert.match(app, /await companyIdTaken\(companyId\)/);
  assert.match(app, /friendInviteExpired\(inv\.data\(\)\)/);
  assert.match(app, /data-friend-revoke/);
  assert.match(app, /mailRequestedAt: serverTimestamp\(\)/);
});

test("the worker is wired to friendInvites with the Resend secret and writes only a status", () => {
  const src = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  assert.match(src, /export const friendInviteEmailWorker = onDocumentWritten\(\s*\{ document: "friendInvites\/\{code\}", region: INVITE_REGION, secrets: \[RESEND_API_KEY\] \}/);
  const block = src.slice(src.indexOf("export const friendInviteEmailWorker"), src.indexOf("async function billingContext"));
  assert.match(block, /shouldSendFriendInvite\(before, after\)/);
  assert.match(block, /allowLiveMail: process\.env\.INVITE_EMAIL_ENABLED === "true"/);
  assert.doesNotMatch(block, /INVITE_EMAIL_HEARTWOOD/);
  assert.doesNotMatch(block, /link:|text:|html:/);
});

test("rules: only the platform owner creates or resends, 14-day expiry is enforced on claim", () => {
  for (const path of ["../firestore.production.rules", "../emulator/firestore.rules"]) {
    const rules = readFileSync(new URL(path, import.meta.url), "utf8");
    const block = rules.slice(rules.indexOf("match /friendInvites/{code}"), rules.indexOf("match /testMailLog"));
    assert.match(block, /allow create: if platformOwner\(\)/);
    assert.match(block, /Resend: Alex bumps mailRequestedAt[\s\S]*?platformOwner\(\)/);
    assert.match(block, /hasOnly\(\["mailRequestedAt"\]\)/);
    assert.match(block, /duration\.value\(14, 'd'\)\) > request\.time/);
    assert.match(rules, /allow get: if signedIn\(\) && !hasProfile\(\) && resource == null;/);
  }
});
