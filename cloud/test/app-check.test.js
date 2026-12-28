// App Check stays off until a site key is configured. Fake data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appCheckSettings, shouldInitAppCheck } from "../../app/features/app-check.js";

test("empty site key leaves App Check off; emulator never starts it", () => {
  assert.equal(appCheckSettings(""), null);
  assert.equal(appCheckSettings("   "), null);
  assert.deepEqual(appCheckSettings("site-key"), { siteKey: "site-key", provider: "enterprise" });
  assert.deepEqual(appCheckSettings("site-key", "v3"), { siteKey: "site-key", provider: "v3" });
  assert.equal(shouldInitAppCheck({ siteKey: "", useEmulator: false }), false);
  assert.equal(shouldInitAppCheck({ siteKey: "site-key", useEmulator: true }), false);
  assert.equal(shouldInitAppCheck({ siteKey: "site-key", useEmulator: false }), true);
});

test("the app initializes App Check only through the guarded hook, and config starts empty", () => {
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const cfg = readFileSync(new URL("../../app/firebase-config.js", import.meta.url), "utf8");
  const hosting = readFileSync(new URL("../firebase.hosting.json", import.meta.url), "utf8");
  const index = readFileSync(new URL("../../app/index.html", import.meta.url), "utf8");
  assert.match(cfg, /export const appCheckSiteKey = ""/);
  assert.match(cfg, /export const appCheckProvider = "enterprise"/);
  assert.match(app, /shouldInitAppCheck\(\{ siteKey: appCheckSiteKey, useEmulator \}\)/);
  assert.match(app, /initializeAppCheck\(fb, \{ provider, isTokenAutoRefreshEnabled: true \}\)/);
  assert.match(app, /ReCaptchaEnterpriseProvider/);
  assert.match(app, /ReCaptchaV3Provider/);
  for (const src of [hosting, index]) {
    assert.match(src, /https:\/\/gc\.zgo\.at/);
    assert.match(src, /https:\/\/callup\.goatcounter\.com/);
    assert.match(src, /https:\/\/www\.google\.com/);
    assert.match(src, /https:\/\/recaptcha\.google\.com/);
  }
  assert.match(hosting, /X-Content-Type-Options/);
  assert.match(hosting, /X-Frame-Options/);
  assert.match(hosting, /Referrer-Policy/);
  assert.match(hosting, /Permissions-Policy/);
  assert.match(index, /data-goatcounter="https:\/\/callup\.goatcounter\.com\/count"/);
});
