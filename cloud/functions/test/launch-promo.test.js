import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LAUNCH_PROMO_CAP, planLaunchPromoClaim } from "../billing/launch-promo.js";

test("claimLaunchPromo is exported and the functions package stays self-contained", () => {
  const index = readFileSync(new URL("../index.js", import.meta.url), "utf8");
  assert.match(index, /export const claimLaunchPromo = onCall/);
  assert.match(index, /saveLaunchPromoClaim/);
  const src = readFileSync(new URL("../billing/launch-promo.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from ["']\.\.\/\.\.\//);
  assert.equal(LAUNCH_PROMO_CAP, 5);
  const sixth = planLaunchPromoClaim({
    uid: "o6",
    companyId: "sixth",
    profile: { role: "admin", companyId: "sixth" },
    company: { ownerUid: "o6", origin: "signup", plan: "trial", isTest: false, signedUpAt: new Date().toISOString() },
    promo: { claimed: 5 },
    now: Date.now(),
  });
  assert.equal(sixth.claimed, false);
});
