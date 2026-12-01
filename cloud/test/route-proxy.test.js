import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeConfig } from "../../app/route-config.js";
import {
  MAX_LOCATIONS,
  ORS_BASE,
  QUOTA,
  applyQuota,
  authorizeRouteCaller,
  orsHttpRequest,
  runRouteProxy,
  validateRouteRequest,
} from "../../cloud/functions/route-proxy.js";

const crew = { role: "operator", companyId: "heartwood" };
const places = [[153, -27.6], [153.1, -27.5]];
const now = new Date("2026-12-01T00:30:00Z");

function matrixBody(extra = {}) {
  return { kind: "matrix", profile: "driving-car", locations: places, ...extra };
}

test("the live OpenRouteService host is HeiGIT and the old host is not used", () => {
  assert.equal(ORS_BASE, "https://api.heigit.org/openrouteservice");
  assert.equal(routeConfig.orsUrl, ORS_BASE);
  assert.equal(routeConfig.orsUrl.includes("api.openrouteservice.org"), false);
  assert.equal(routeConfig.orsApiKey, "");
  const spec = orsHttpRequest(validateRouteRequest(matrixBody()), routeConfig.orsUrl);
  assert.equal(spec.url, "https://api.heigit.org/openrouteservice/v2/matrix/driving-car");
  assert.equal(spec.headers.Accept, "application/json");
  const custom = orsHttpRequest(validateRouteRequest({ kind: "directions", profile: "driving-hgv", coordinates: places }), "https://example.test/ors/");
  assert.equal(custom.url, "https://example.test/ors/v2/directions/driving-hgv/geojson");
  assert.equal(custom.headers.Accept, "application/geo+json");
  const src = readFileSync(new URL("../../app/features/best-route.js", import.meta.url), "utf8");
  assert.equal(src.includes("api.openrouteservice.org"), false);
  assert.equal(src.includes("Authorization"), false);
  assert.equal(src.includes("orsApiKey"), false);
});

test("only a signed-in company member can ask for a road route", () => {
  assert.equal(authorizeRouteCaller({}).code, "unauthenticated");
  assert.equal(authorizeRouteCaller({ uid: "u1" }).code, "permission-denied");
  assert.equal(authorizeRouteCaller({ uid: "u1", profile: { role: "operator", removedAt: "2026-01-01" } }).code, "permission-denied");
  assert.equal(authorizeRouteCaller({ uid: "u1", profile: { role: "customer", companyId: "bravo" } }).code, "permission-denied");
  for (const role of ["operator", "labourer", "supervisor", "manager", "admin"]) {
    const gate = authorizeRouteCaller({ uid: "u1", profile: { role, companyId: "bravo" } });
    assert.equal(gate.ok, true, role);
    assert.equal(gate.companyId, "bravo");
  }
  assert.equal(authorizeRouteCaller({ uid: "u1", profile: { role: "operator" } }).companyId, "heartwood");
});

test("only driving matrix and directions are accepted, and 25 locations is the cap", () => {
  assert.equal(MAX_LOCATIONS, 25);
  assert.equal(validateRouteRequest({ kind: "geocode", profile: "driving-car", locations: places }).ok, false);
  assert.equal(validateRouteRequest({ kind: "matrix", profile: "foot-walking", locations: places }).ok, false);
  assert.equal(validateRouteRequest({ kind: "matrix", profile: "driving-car", locations: [[153]] }).ok, false);
  assert.equal(validateRouteRequest({ kind: "matrix", profile: "driving-car", locations: [[200, -27]] }).ok, false);
  assert.equal(validateRouteRequest({ kind: "directions", profile: "driving-car", coordinates: [places[0]] }).ok, false);
  const tooMany = Array.from({ length: 26 }, (_, i) => [153 + i * 0.01, -27.5]);
  const capped = validateRouteRequest({ kind: "matrix", profile: "driving-car", locations: tooMany });
  assert.equal(capped.ok, false);
  assert.match(capped.message, /too many/);
  const ok = validateRouteRequest({ kind: "directions", profile: "driving-car", coordinates: places, apiKey: "secret" });
  assert.equal(ok.ok, true);
  assert.equal(ok.points.length, 2);
  const built = orsHttpRequest(ok, ORS_BASE);
  assert.equal(JSON.stringify(built).includes("secret"), false);
});

test("each company stays inside the free OpenRouteService quota", () => {
  assert.equal(QUOTA.matrix.day, 500);
  assert.equal(QUOTA.matrix.minute, 40);
  assert.equal(QUOTA.directions.day, 2000);
  assert.equal(QUOTA.directions.minute, 40);
  let quota = null;
  for (let i = 0; i < 40; i++) {
    const next = applyQuota(quota, "matrix", now);
    assert.equal(next.ok, true);
    quota = next.quota;
  }
  assert.equal(applyQuota(quota, "matrix", now).ok, false);
  const later = new Date(now.getTime() + 60 * 1000);
  const resumed = applyQuota(quota, "matrix", later);
  assert.equal(resumed.ok, true);
  assert.equal(resumed.quota.matrixMinute, 1);
  assert.equal(resumed.quota.matrixDay, 41);
  let day = { day: resumed.quota.day, minute: "other", matrixDay: 500, directionsDay: 0, matrixMinute: 0, directionsMinute: 0 };
  assert.equal(applyQuota(day, "matrix", later).code, "resource-exhausted");
  const directions = applyQuota(day, "directions", later);
  assert.equal(directions.ok, true);
  assert.equal(directions.quota.directionsDay, 1);
  day = { ...day, minute: directions.quota.minute, directionsMinute: 40, directionsDay: 10 };
  assert.equal(applyQuota(day, "directions", later).ok, false);
});

test("a proxy call returns the OpenRouteService JSON and does not echo the key", async () => {
  let sent = null;
  const result = await runRouteProxy({
    uid: "crew1",
    profile: crew,
    data: matrixBody(),
    now,
    key: "ors-secret",
    baseUrl: ORS_BASE,
    fetchImpl: async (url, init) => {
      sent = { url, accept: init.headers.Accept, auth: init.headers.Authorization, body: init.body };
      return { ok: true, status: 200, text: async () => JSON.stringify({ durations: [[0, 10]], distances: [[0, 100]] }) };
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.result, { durations: [[0, 10]], distances: [[0, 100]] });
  assert.equal(sent.url, "https://api.heigit.org/openrouteservice/v2/matrix/driving-car");
  assert.equal(sent.auth, "ors-secret");
  assert.equal(JSON.stringify(result.result).includes("ors-secret"), false);
  assert.equal(result.quota.matrixDay, 1);
  const denied = await runRouteProxy({ uid: "", data: matrixBody(), key: "ors-secret", fetchImpl: async () => { throw new Error("called"); } });
  assert.equal(denied.code, "unauthenticated");
  const down = await runRouteProxy({
    uid: "crew1",
    profile: crew,
    data: { kind: "directions", profile: "driving-car", coordinates: places },
    key: "ors-secret",
    fetchImpl: async () => ({ ok: false, status: 410, text: async () => "" }),
  });
  assert.equal(down.code, "unavailable");
  const index = readFileSync(new URL("../../cloud/functions/index.js", import.meta.url), "utf8");
  const fn = readFileSync(new URL("../../cloud/functions/route-proxy-fn.js", import.meta.url), "utf8");
  assert.match(index, /export \{ routeProxy \} from "\.\/route-proxy-fn\.js"/);
  assert.match(fn, /defineSecret\("ORS_API_KEY"\)/);
  assert.match(fn, /secrets: \[ORS_API_KEY\]/);
  assert.match(fn, /return called\.json/);
});
