// Friend trial invites: one-use codes the platform owner (Alex) creates on the Master page.
// Two identical copies: app/features/friend-invites.js and cloud/functions/shared/friend-invites.js.
// The optional email goes out from CallUp through the same Resend path as staff invites.
// A friend company is never Heartwood, so the Heartwood invite hold does not apply here.
import { CALLUP_APP_ORIGIN, CALLUP_INVITE_FROM, inviteEmailConfig, normalizeInviteEmail } from "./staff-invites.js";

export const FRIEND_INVITE_TTL_DAYS = 14;
export const FRIEND_INVITE_TTL_MS = FRIEND_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;
export const FRIEND_INVITE_REPLY_TO = "admin@callupapp.com.au";
// Only the platform owner may create friend invites (rules) and only his invites are mailed (worker).
export const FRIEND_INVITE_OWNER_UIDS = Object.freeze(["1JKLsoxkQNfkphBBO0vDz2ziEyj2"]);

export function friendCodeValid(code) {
  return typeof code === "string" && /^[a-z0-9]{8}$/.test(code);
}

export function millisOfTime(value) {
  if (value == null) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value.seconds === "number") return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6);
  if (typeof value === "number") return value;
  const n = new Date(value).getTime();
  return Number.isNaN(n) ? null : n;
}

// When the code stops working. Older invites without expiresAt run 14 days from createdAt (same as the rules).
export function friendInviteExpiresAt(invite) {
  if (!invite || typeof invite !== "object") return null;
  const end = millisOfTime(invite.expiresAt);
  if (end != null) return end;
  const created = millisOfTime(invite.createdAt);
  return created == null ? null : created + FRIEND_INVITE_TTL_MS;
}

export function friendInviteExpired(invite, now = Date.now()) {
  const end = friendInviteExpiresAt(invite);
  const at = now instanceof Date ? now.getTime() : Number(now);
  return end != null && !(end > at);
}

// pending | expired | used | revoked | unknown
export function friendInviteState(invite, now = Date.now()) {
  const status = invite && invite.status;
  if (status === "pending") return friendInviteExpired(invite, now) ? "expired" : "pending";
  if (status === "used" || status === "revoked") return status;
  return "unknown";
}

// The address the friend opens. With an invited email it is passed along so the signup form can prefill it.
export function friendInviteUrl(code, email = "", origin = CALLUP_APP_ORIGIN) {
  const base = String(origin || CALLUP_APP_ORIGIN).replace(/\/$/, "") + "/app?friend=" + encodeURIComponent(String(code || ""));
  const to = normalizeInviteEmail(email);
  return to ? base + "&email=" + encodeURIComponent(to) : base;
}

// What the Master page writes. email is optional; with one, mailRequestedAt asks the worker to send.
export function buildFriendInviteDoc({ createdBy, email = "", now = new Date(), serverTime = null } = {}) {
  const raw = String(email ?? "").trim();
  const to = normalizeInviteEmail(raw);
  if (raw && !to) return { ok: false, reason: "email" };
  if (!createdBy || typeof createdBy !== "string") return { ok: false, reason: "createdBy" };
  const at = now instanceof Date ? now : new Date(now);
  const doc = {
    status: "pending",
    createdBy,
    createdAt: serverTime,
    note: "",
    expiresAt: new Date(at.getTime() + FRIEND_INVITE_TTL_MS),
  };
  if (to) {
    doc.email = to;
    doc.mailRequestedAt = serverTime;
  }
  return { ok: true, doc };
}

// The worker sends when Alex's pending, unexpired invite with an email is new or Resend changed mailRequestedAt.
export function shouldSendFriendInvite(before, after, now = Date.now()) {
  if (!after || after.status !== "pending") return false;
  if (!normalizeInviteEmail(after.email)) return false;
  if (!FRIEND_INVITE_OWNER_UIDS.includes(after.createdBy)) return false;
  if (friendInviteExpired(after, now)) return false;
  const req = millisOfTime(after.mailRequestedAt);
  if (req == null) return false;
  if (!before) return true;
  return millisOfTime(before.mailRequestedAt) !== req;
}

function escHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function friendlyDate(ms) {
  if (ms == null) return "";
  try {
    return new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Brisbane" }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

// CallUp-branded invite. No Heartwood wording; replies go to the CallUp admin inbox.
export function buildFriendInviteEmail(code, invite, config = {}) {
  const to = normalizeInviteEmail(invite && invite.email);
  if (!friendCodeValid(code) || !to) return null;
  const link = friendInviteUrl(code, to);
  const until = friendlyDate(friendInviteExpiresAt(invite));
  const subject = "Your CallUp friend trial invite";
  const text = [
    "Hi,",
    "",
    "You've been invited to try CallUp, the jobs app for trades crews, on a free friend trial.",
    "There is nothing to pay and no card is needed.",
    "",
    "Start your friend trial:",
    link,
    "",
    "You'll set up your login and your company, then you can add jobs and invite your crew.",
    until ? `This link works once and expires on ${until}.` : "This link works once.",
    "",
    "Questions? Just reply to this email.",
    "",
    "CallUp",
    "callupapp.com.au",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#142033">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;padding:32px">
<tr><td style="font-size:26px;font-weight:bold;padding-bottom:16px;color:#191b14">Call<span style="color:#f05a16">Up</span></td></tr>
<tr><td style="font-size:16px;line-height:24px;padding-bottom:12px">You've been invited to try CallUp, the jobs app for trades crews, on a free friend trial. There is nothing to pay and no card is needed.</td></tr>
<tr><td style="padding:16px 0 20px"><a href="${escHtml(link)}" style="display:inline-block;background:#c47a12;color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:14px 24px;border-radius:8px">Start your friend trial</a></td></tr>
<tr><td style="font-size:14px;line-height:22px;color:#4a5263;padding-bottom:12px">You'll set up your login and your company, then you can add jobs and invite your crew. ${escHtml(until ? `This link works once and expires on ${until}.` : "This link works once.")}</td></tr>
<tr><td style="font-size:13px;line-height:20px;color:#6b7280;padding-bottom:12px">If the button doesn't work, copy this address into your browser:<br><a href="${escHtml(link)}" style="color:#c47a12;word-break:break-all">${escHtml(link)}</a></td></tr>
<tr><td style="font-size:13px;color:#6b7280">Questions? Just reply to this email.<br>CallUp · callupapp.com.au</td></tr>
</table></td></tr></table></body></html>`;
  return {
    from: config.neutralFrom || CALLUP_INVITE_FROM,
    replyTo: FRIEND_INVITE_REPLY_TO,
    to,
    subject,
    text,
    html,
    link,
  };
}

export function friendInviteResendPayload(message) {
  if (!message) return null;
  return { from: message.from, to: [message.to], subject: message.subject, text: message.text, html: message.html, reply_to: message.replyTo };
}

// Decide and (when allowed) send. Returns the status the worker stores on the invite as `mail`.
// deps: { env, allowLiveMail, sendResend(payload) }. Tests pass a fake sendResend; nothing touches the network.
export async function sendFriendInviteEmail(code, invite, deps = {}) {
  const env = deps.env || {};
  if (env.NODE_TEST_CONTEXT && env.INVITE_EMAIL_ENABLED === "true" && deps.allowLiveMail === true) {
    throw new Error("refusing live friend invite email under test");
  }
  const config = inviteEmailConfig(env);
  const message = buildFriendInviteEmail(code, invite, config);
  if (!message) return { delivery: "failed", reason: "invalid", to: "" };
  if (config.enabled !== true) return { delivery: "held", reason: "email-disabled", to: message.to };
  const allow = Array.isArray(config.allowTo) ? config.allowTo : [];
  if (allow.length && !allow.some(p => message.to.startsWith(p))) return { delivery: "held", reason: "recipient-not-allowed", to: message.to };
  if (deps.allowLiveMail !== true) return { delivery: "held", reason: "live-mail-not-allowed", to: message.to };
  if (typeof deps.sendResend !== "function") return { delivery: "failed", reason: "no-sender", to: message.to };
  let result;
  try {
    result = await deps.sendResend(friendInviteResendPayload(message));
  } catch (e) {
    result = { ok: false, reason: String((e && e.message) || e).slice(0, 200) };
  }
  if (result && result.ok) return { delivery: "sent", reason: "sent", to: message.to, providerId: String(result.id || "") };
  return { delivery: "failed", reason: String((result && (result.reason || result.error)) || "failed").slice(0, 200), to: message.to };
}

// Short line for the Master card.
export function friendMailLabel(invite) {
  if (!invite || !invite.email) return "";
  const req = millisOfTime(invite.mailRequestedAt);
  const mail = invite.mail && typeof invite.mail === "object" ? invite.mail : null;
  const current = mail && millisOfTime(mail.requestedAt) === req;
  if (req != null && !current) return `Email queued to ${invite.email}`;
  if (!mail) return `Not emailed (${invite.email})`;
  if (mail.delivery === "sent") return `Emailed to ${invite.email}`;
  if (mail.delivery === "held") return `Email not sent (${mail.reason || "held"}). Copy the link instead.`;
  return `Email failed (${mail.reason || "error"}). Try Resend or copy the link.`;
}
