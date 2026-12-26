// Launch promo: first 5 signups get 6 months free. Fake data only. No network.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LAUNCH_PROMO_CAP, LAUNCH_PROMO_DAYS, LAUNCH_PROMO_ID, companyLaunchPromo, configuredLaunchCoupon,
  configuredLaunchPromoCode, launchPromoEligible, launchPromoEndMs, launchPromoPublicStatus, planLaunchPromoClaim,
} from "../functions/billing/launch-promo.js";
import { checkoutParams } from "../functions/billing/stripe-billing.js";
import { launchPromoSignupCopy, launchPromoStatus } from "../../app/features/launch-promo.js";
import { companySettingsHtml, signupFormHtml } from "../../app/features/company-ui.js";

const NOW = Date.parse("2026-12-26T00:00:00Z");

function company(extra = {}) {
  return {
    name: "Acme Civil",
    ownerUid: "owner1",
    origin: "signup",
    plan: "trial",
    isTest: false,
    region: "AU",
    signedUpAt: new Date(NOW - 60_000).toISOString(),
    trialEndsAt: new Date(NOW + 14 * 86400000).toISOString(),
    billing: { provider: null, status: "not-configured", stripeCustomerId: null, stripeSubscriptionId: null },
    email: "office@acme.test",
    ...extra,
  };
}

function admin(companyId = "acme") {
  return { role: "admin", companyId, tenantId: companyId };
}

test("the first five claims take slots 1 to 5 and the sixth stays on the 14-day trial", () => {
  let promo = { claimed: 0 };
  const slots = [];
  for (let i = 1; i <= 6; i++) {
    const plan = planLaunchPromoClaim({
      uid: "owner" + i,
      companyId: "co" + i,
      profile: admin("co" + i),
      company: company({ ownerUid: "owner" + i, region: i % 2 ? "AU" : "US" }),
      promo,
      now: NOW,
    });
    if (i <= 5) {
      assert.equal(plan.ok, true);
      assert.equal(plan.claimed, true);
      assert.equal(plan.slot, i);
      assert.equal(plan.companyPatch.launchPromo.slot, i);
      assert.equal((plan.trialEndsAt - NOW + 60_000) / 86400000, LAUNCH_PROMO_DAYS);
      promo = plan.promoWrite;
      slots.push(plan.slot);
    } else {
      assert.equal(plan.ok, true);
      assert.equal(plan.claimed, false);
      assert.equal(plan.reason, "full");
    }
  }
  assert.deepEqual(slots, [1, 2, 3, 4, 5]);
  assert.equal(promo.claimed, 5);
});

test("Heartwood, test companies and friend trials cannot claim a founding spot", () => {
  assert.equal(launchPromoEligible({ isTest: true, origin: "signup", plan: "trial" }, "yard"), "test-company");
  assert.equal(launchPromoEligible({ origin: "friend", plan: "friend" }, "mate"), "not-signup");
  assert.equal(launchPromoEligible(company(), "heartwood"), "heartwood");
  const friend = planLaunchPromoClaim({
    uid: "owner1", companyId: "mate", profile: admin("mate"),
    company: company({ origin: "friend", plan: "friend" }), promo: { claimed: 0 }, now: NOW,
  });
  assert.equal(friend.ok, false);
  const seeded = planLaunchPromoClaim({
    uid: "owner1", companyId: "yard", profile: admin("yard"),
    company: company({ isTest: true, origin: "test" }), promo: { claimed: 0 }, now: NOW,
  });
  assert.equal(seeded.ok, false);
});

test("a second claim for the same company is idempotent and does not take another slot", () => {
  const again = planLaunchPromoClaim({
    uid: "owner1",
    companyId: "acme",
    profile: admin("acme"),
    company: company({ launchPromo: { id: LAUNCH_PROMO_ID, slot: 2, days: 180 } }),
    promo: { claimed: 2 },
    existingClaim: { slot: 2, companyId: "acme" },
    now: NOW,
  });
  assert.equal(again.ok, true);
  assert.equal(again.already, true);
  assert.equal(again.slot, 2);
});

test("signup copy shows the founding offer while spots remain and falls back after five", () => {
  const open = signupFormHtml({ launchPromo: launchPromoStatus({ claimed: 2 }) });
  assert.match(open, /first 5 companies get 6 months free/);
  assert.match(open, /3 spots left/);
  assert.match(open, /id="launchpromo"/);
  const closed = signupFormHtml({ launchPromo: launchPromoStatus({ claimed: 5 }) });
  assert.match(closed, /14-day trial/);
  assert.doesNotMatch(closed, /6 months free/);
  assert.doesNotMatch(closed, /id="launchpromo"/);
  assert.equal(launchPromoSignupCopy(launchPromoStatus({ claimed: 5 })).open, false);
  assert.equal(launchPromoPublicStatus({ claimed: 5 }).remaining, 0);
  assert.equal(LAUNCH_PROMO_CAP, 5);
});

test("billing shows Founding Crew status for a claimed company and keeps AU GST and US pricing", () => {
  const au = companySettingsHtml({
    companyId: "acme", name: "Acme", legalName: "Acme", abn: "1", signoff: "Acme",
    address: "1 Yard St", email: "office@acme.test", accountsEmail: "accounts@acme.test",
    plan: "trial", region: "AU", billing: { status: "not-configured" },
    launchPromo: { id: LAUNCH_PROMO_ID, slot: 1, days: 180 },
  }, { canEdit: true });
  assert.match(au, /6 months free — Founding Crew promo/);
  assert.match(au, /A\$50 a month/);
  assert.match(au, /GST is added at checkout/);
  const us = companySettingsHtml({
    companyId: "lone", name: "Lone", legalName: "Lone", abn: "", signoff: "Lone",
    address: "1 Main", email: "office@lone.test", accountsEmail: "accounts@lone.test",
    plan: "trial", region: "US", billing: { status: "not-configured" },
    launchPromo: { id: LAUNCH_PROMO_ID, slot: 2, days: 180 },
  }, { canEdit: true });
  assert.match(us, /6 months free — Founding Crew promo/);
  assert.match(us, /\$50 a month/);
  assert.doesNotMatch(us, /\+ GST/);
  const crew = companySettingsHtml({
    companyId: "acme", name: "Acme", plan: "trial", billing: { status: "not-configured" },
    launchPromo: { id: LAUNCH_PROMO_ID, slot: 1 },
  }, { canEdit: false });
  assert.doesNotMatch(crew, /Founding Crew/);
  assert.doesNotMatch(crew, /A\$50/);
});

test("checkout keeps the 180-day trial and can attach a configured Stripe coupon after that trial", () => {
  const end = new Date(NOW + LAUNCH_PROMO_DAYS * 86400000);
  const claimed = company({
    trialEndsAt: end.toISOString(),
    launchPromo: { id: LAUNCH_PROMO_ID, slot: 1, days: 180 },
  });
  const kept = checkoutParams({
    companyId: "acme", company: claimed, staffCount: 1,
    successUrl: "https://app.callupapp.com.au/app/?billing=success",
    cancelUrl: "https://app.callupapp.com.au/app/?billing=cancel",
    preserveTrial: true, now: NOW, launchCoupon: "launch_founding_6",
  });
  assert.equal(kept.ok, true);
  assert.equal(kept.params.subscription_data.trial_end, Math.floor(end.getTime() / 1000));
  assert.equal(kept.params.discounts, undefined);
  const after = checkoutParams({
    companyId: "acme",
    company: { ...claimed, trialEndsAt: new Date(NOW - 1000).toISOString() },
    staffCount: 1, successUrl: "x", cancelUrl: "y", now: NOW, launchCoupon: "launch_founding_6",
  });
  assert.deepEqual(after.params.discounts, [{ coupon: "launch_founding_6" }]);
  const coded = checkoutParams({
    companyId: "acme",
    company: { ...claimed, trialEndsAt: new Date(NOW - 1000).toISOString() },
    staffCount: 1, successUrl: "x", cancelUrl: "y", now: NOW, launchPromoCode: "FOUNDING6",
  });
  assert.deepEqual(coded.params.discounts, [{ promotion_code: "FOUNDING6" }]);
  assert.equal(configuredLaunchCoupon({ STRIPE_LAUNCH_PROMO_COUPON: "launch_founding_6" }), "launch_founding_6");
  assert.equal(configuredLaunchPromoCode({ STRIPE_LAUNCH_PROMO_CODE: "FOUNDING6" }), "FOUNDING6");
  assert.equal(companyLaunchPromo(claimed).slot, 1);
  assert.equal(launchPromoEndMs(NOW) - NOW, LAUNCH_PROMO_DAYS * 86400000);
});

test("rules, the callable and the service worker include the launch promo", () => {
  const rules = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
  const emu = readFileSync(new URL("../emulator/firestore.rules", import.meta.url), "utf8");
  for (const text of [rules, emu]) {
    assert.match(text, /match \/promos\/\{promoId\}/);
    assert.match(text, /allow get: if promoId == "launch_first_5"/);
    assert.match(text, /allow list, write: if false/);
  }
  assert.match(rules, /match \/\{document=\*\*\} \{ allow read, write: if false; \}/);
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  assert.match(index, /export const claimLaunchPromo = onCall/);
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  assert.match(sw, /features\/launch-promo\.js/);
});
