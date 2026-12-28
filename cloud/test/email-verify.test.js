// Self-serve email verification helpers. Fake data only. Does not send mail.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  emailIsVerified, isSelfServeCompany, sendSignupVerification, shouldShowVerifyBanner, verifyBannerHtml,
} from "../../app/features/email-verify.js";

test("verification reminder is office-only, self-serve only, and never locks Heartwood", () => {
  assert.equal(shouldShowVerifyBanner({ emailVerified: false, companyId: "acme", role: "admin" }), true);
  assert.equal(shouldShowVerifyBanner({ emailVerified: false, companyId: "acme", role: "manager" }), true);
  assert.equal(shouldShowVerifyBanner({ emailVerified: true, companyId: "acme", role: "admin" }), false);
  assert.equal(shouldShowVerifyBanner({ emailVerified: false, companyId: "heartwood", role: "admin" }), false);
  assert.equal(shouldShowVerifyBanner({ emailVerified: false, companyId: "acme", role: "admin", platformOwner: true }), false);
  assert.equal(shouldShowVerifyBanner({ emailVerified: false, companyId: "acme", role: "operator" }), false);
  assert.equal(shouldShowVerifyBanner({ emailVerified: false, companyId: "acme", role: "admin", dismissed: true }), false);
  assert.equal(isSelfServeCompany("heartwood"), false);
  assert.equal(emailIsVerified({ emailVerified: true }), true);
  assert.match(verifyBannerHtml(), /id="verifybanner"/);
  assert.match(verifyBannerHtml(), /Resend email/);
});

test("signup verification is best-effort and does not throw", async () => {
  const calls = [];
  const ok = await sendSignupVerification({ emailVerified: false }, async user => { calls.push(user); });
  assert.equal(ok.ok, true);
  assert.equal(calls.length, 1);
  const skipped = await sendSignupVerification({ emailVerified: true }, async () => { throw new Error("should skip"); });
  assert.equal(skipped.skipped, true);
  const failed = await sendSignupVerification({ emailVerified: false }, async () => { throw Object.assign(new Error("no"), { code: "auth/too-many-requests" }); });
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, "auth/too-many-requests");
});

test("self-serve signup sends a verification email and the office shell can show the banner", () => {
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(app, /sendEmailVerification/);
  assert.match(app, /await sendSignupVerification\(cred\.user, sendEmailVerification\)/);
  assert.match(app, /verifyBannerNow\(\)/);
  assert.match(app, /id="verifybanner"|verifyBannerHtml/);
  assert.doesNotMatch(app, /emailVerified !== true\) \{ render/);
});
