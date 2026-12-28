// Email verification for new self-serve company sign-ups.
// Existing Heartwood and owner accounts keep working even when the address is unverified.
// The office sees a reminder banner; nothing in the app is locked behind verification.

export const HEARTWOOD_COMPANY_ID = "heartwood";
export const VERIFY_DISMISS_KEY = "callup.verifyEmailBanner";

export function emailIsVerified(user) {
  return !!(user && user.emailVerified === true);
}

export function isOfficeRole(role) {
  return role === "admin" || role === "manager" || role === "supervisor";
}

/** New self-serve companies are every tenant except Heartwood. */
export function isSelfServeCompany(companyId) {
  const id = String(companyId || "").trim();
  return !!id && id !== HEARTWOOD_COMPANY_ID;
}

export function shouldShowVerifyBanner({
  emailVerified = false,
  companyId = "",
  role = "",
  platformOwner = false,
  dismissed = false,
} = {}) {
  if (dismissed || platformOwner || emailVerified) return false;
  if (!isOfficeRole(role)) return false;
  return isSelfServeCompany(companyId);
}

export function verifyBannerHtml() {
  return `<div class="trial-banner" id="verifybanner" role="status"><span>Confirm your email so CallUp can reach you about this company. Check your inbox for the verification link.</span> <button type="button" class="sm-btn" id="verifyresend">Resend email</button> <button type="button" class="sm-btn" id="verifyreload">I've confirmed</button> <button type="button" class="sm-btn" id="verifydismiss">Dismiss</button></div>`;
}

export async function sendSignupVerification(user, sendEmailVerification) {
  if (!user || typeof sendEmailVerification !== "function") return { ok: false, reason: "missing" };
  if (emailIsVerified(user)) return { ok: true, skipped: true };
  try {
    await sendEmailVerification(user);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: (err && (err.code || err.message)) || "send-failed" };
  }
}
