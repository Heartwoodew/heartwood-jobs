// Security regression checks that do not need the emulator. Fake data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { esc, safeHttpUrl, safePngSignature } from "../../app/features/html-safe.js";
import { buildQuoteRatesSave } from "../../app/features/quotes.js";
import { CALLABLE_CORS, allowRate, resetRateLimitForTests } from "../functions/callable-cors.js";
import { allowedOrsBase } from "../functions/ors-base.js";
import { ORS_BASE } from "../functions/route-proxy.js";

const rules = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
const hosting = readFileSync(new URL("../firebase.hosting.json", import.meta.url), "utf8");
const siteHosting = readFileSync(new URL("../../callup-site/firebase.json", import.meta.url), "utf8");
const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
const appIndex = readFileSync(new URL("../../app/index.html", import.meta.url), "utf8");

test("HTML escaping covers text and attributes, and Maps links reject javascript URLs", () => {
  assert.equal(esc(`<img src=x onerror=alert(1)>`), "&lt;img src=x onerror=alert(1)&gt;");
  assert.equal(safeHttpUrl("javascript:alert(1)"), "");
  assert.equal(safeHttpUrl("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(safeHttpUrl("http://maps.example/x"), "");
  assert.match(safeHttpUrl("https://maps.app.goo.gl/w4AX7X6VtPtqH75S7?g_st=ic"), /^https:\/\/maps\.app\.goo\.gl\//);
  const saved = buildQuoteRatesSave({ yardMapsUrl: "javascript:alert(1)", yardAddress: "1 Yard St" }, {}, { enabled: ["earthworks"], companyId: "heartwood" });
  assert.equal(saved.fields.yardMapsUrl.startsWith("https://"), true);
  assert.equal(saved.fields.yardMapsUrl.includes("javascript:"), false);
  const quotes = readFileSync(new URL("../../app/features/quotes.js", import.meta.url), "utf8");
  assert.match(quotes, /safeHttpUrl\(rates\.yardMapsUrl/);
  assert.doesNotMatch(quotes, /href="\$\{esc\(rates\.yardMapsUrl/);
  assert.match(quotes, /safeHttpUrl\(rates\.yardMapsUrl \|\| DEFAULT_DEPOT\.yardMapsUrl\)/);
});

test("SWMS signature display only accepts a PNG data URL", () => {
  assert.equal(safePngSignature("javascript:alert(1)"), "");
  assert.equal(safePngSignature('data:image/png;base64,abc" onerror="alert(1)'), "");
  assert.equal(safePngSignature("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(app, /data:image\\\/png;base64/);
  assert.match(app, /Signature image is not available/);
  assert.match(app, /test\(s\.sig \|\| ""\)/);
});

test("clients rules scope Heartwood reads and writes to Heartwood documents", () => {
  const block = rules.slice(rules.indexOf("match /clients/{cid}"), rules.indexOf("// BEGIN INBOX IMPORT RULES"));
  assert.match(block, /allow get: if isWorker\(\) && notOtherCompany\(\) && docCompany\(prevData\(\)\) == "heartwood"/);
  assert.match(block, /allow list: if isWorker\(\) && notOtherCompany\(\) && prevData\(\)\.companyId == "heartwood"/);
  assert.match(block, /allow create: if isAdmin\(\) && clientColourOk\(\) && docCompany\(docData\(\)\) == "heartwood"/);
  assert.doesNotMatch(block, /allow read: if isWorker\(\) && notOtherCompany\(\);/);
  assert.doesNotMatch(block, /allow write: if isAdmin\(\) && clientColourOk\(\);/);
  assert.match(rules, /function quoteMapsUrlOk/);
  assert.match(rules, /function cmMapsUrlOk/);
  assert.match(rules, /yardMapsUrl\.matches\('\^https:\/\//);
});

test("crew still cannot read jobMoney, and catch-all deny remains", () => {
  const money = rules.slice(rules.indexOf("match /jobMoney/{jobId}"), rules.indexOf("match /meta/{docId}") > 0 ? rules.indexOf("// Invoicing counters") : rules.indexOf("match /meta/{docId}"));
  assert.match(rules, /match \/jobMoney\/\{jobId\}/);
  assert.match(rules, /match \/\{document=\*\*\} \{ allow read, write: if false; \}/);
  const jobMoney = rules.slice(rules.indexOf("match /jobMoney/{jobId}"), rules.indexOf("match /meta/{docId}"));
  assert.doesNotMatch(jobMoney, /isOperator\(\)/);
  assert.doesNotMatch(jobMoney, /isWorker\(\)/);
});

test("hosting sends CSP and framing headers for the app and the marketing site", () => {
  for (const src of [hosting, siteHosting, appIndex]) {
    assert.match(src, /Content-Security-Policy/);
  }
  assert.match(hosting, /https:\/\/overpass-api\.de/);
  assert.match(hosting, /https:\/\/router\.hereapi\.com/);
  assert.match(appIndex, /https:\/\/overpass-api\.de/);
  assert.match(appIndex, /https:\/\/router\.hereapi\.com/);
  assert.match(hosting, /https:\/\/gc\.zgo\.at/);
  assert.match(hosting, /https:\/\/callup\.goatcounter\.com/);
  assert.match(hosting, /X-Frame-Options/);
  assert.match(hosting, /DENY/);
  assert.match(appIndex, /https:\/\/gc\.zgo\.at/);
  assert.match(appIndex, /https:\/\/callup\.goatcounter\.com/);
  assert.doesNotMatch(hosting, /unsafe-eval/);
  assert.doesNotMatch(appIndex, /unsafe-eval/);
  assert.match(hosting, /frame-ancestors 'none'/);
  assert.match(siteHosting, /frame-ancestors 'none'/);
  assert.match(hosting, /X-Content-Type-Options/);
  assert.match(hosting, /nosniff/);
  assert.match(hosting, /Referrer-Policy/);
  assert.match(hosting, /strict-origin-when-cross-origin/);
  assert.match(hosting, /Permissions-Policy/);
  assert.match(siteHosting, /X-Frame-Options/);
  assert.match(siteHosting, /DENY/);
});

test("the service worker still refuses to cache Firestore and Auth traffic", () => {
  assert.match(sw, /googleapis\.com/);
  assert.match(sw, /u\.hostname\.endsWith\("googleapis\.com"\)/);
  assert.match(sw, /features\/html-safe\.js/);
});

test("callable CORS is an allowlist and invite endpoints are rate limited", () => {
  assert.equal(CALLABLE_CORS.includes("https://app.callupapp.com.au"), true);
  assert.equal(CALLABLE_CORS.includes("*"), false);
  assert.doesNotMatch(index, /cors:\s*true/);
  assert.match(index, /cors: CALLABLE_CORS/);
  assert.match(index, /allowRate\("preview:"/);
  assert.match(index, /allowRate\("accept:"/);
  resetRateLimitForTests();
  assert.equal(allowRate("t", { limit: 2, windowMs: 1000, now: 1 }), true);
  assert.equal(allowRate("t", { limit: 2, windowMs: 1000, now: 2 }), true);
  assert.equal(allowRate("t", { limit: 2, windowMs: 1000, now: 3 }), false);
});

test("route proxy ignores a non-HeiGIT ORS base URL", () => {
  assert.equal(allowedOrsBase("https://api.heigit.org/openrouteservice"), ORS_BASE);
  assert.equal(allowedOrsBase("http://169.254.169.254/"), ORS_BASE);
  assert.equal(allowedOrsBase("https://evil.example/ors"), ORS_BASE);
});
