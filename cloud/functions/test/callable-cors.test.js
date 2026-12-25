import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALLABLE_CORS, allowRate, resetRateLimitForTests } from "../callable-cors.js";
import { allowedOrsBase } from "../ors-base.js";

test("callable CORS allowlist has no wildcard", () => {
  assert.equal(CALLABLE_CORS.includes("*"), false);
  assert.equal(CALLABLE_CORS.includes("https://app.callupapp.com.au"), true);
  const index = readFileSync(new URL("../index.js", import.meta.url), "utf8");
  assert.doesNotMatch(index, /cors:\s*true/);
});

test("invite rate limit trips after the cap", () => {
  resetRateLimitForTests();
  assert.equal(allowRate("ip", { limit: 1, windowMs: 1000, now: 10 }), true);
  assert.equal(allowRate("ip", { limit: 1, windowMs: 1000, now: 11 }), false);
});

test("ORS base allowlist drops metadata and third-party hosts", () => {
  assert.equal(allowedOrsBase("https://evil.test"), "https://api.heigit.org/openrouteservice");
});
