// Truck and trailer hazard routing. Fake geometry and OSM tags only. No live routers.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SAFETY_BANNER, corridorQuery, decodeFlexiblePolyline, detectTightTurns, fetchHereAlternatives,
  formatRouteDistance, hardGateCount, hazardRouteHtml, hereRoutingUrl, hereVehicleParams,
  matchHazards, parseHereNotices, parseOsmMeasure, planHazardRoutes, rankAlternativeRoutes,
  restrictionsFromOverpass, scoreRouteEase, HAZARD_CORRIDOR_M,
} from "../../app/features/hazard-routing.js";
import {
  VEHICLE_PRESETS, feetInchesToMetres, formatHeight, formatLength, formatWeight,
  kgToLbs, lbsToKg, metresToFeetInches, normalizeVehicleProfile, profileFromForm,
  profileFromPreset, tonnesToKg, vehicleFormValues,
} from "../../app/features/vehicle-profile.js";

const RIGID_TAG = profileFromPreset("rigid-tag", "AU");
const UTE = profileFromPreset("ute", "AU");

function straightLine() {
  return [
    [-27.5000, 153.0000],
    [-27.4980, 153.0000],
    [-27.4960, 153.0000],
    [-27.4940, 153.0000],
    [-27.4920, 153.0000],
  ];
}

function hairpinLine() {
  return [
    [-27.50000, 153.00000],
    [-27.49970, 153.00000],
    [-27.49952, 153.00004],
    [-27.49948, 153.00012],
    [-27.49962, 153.00018],
    [-27.49990, 153.00018],
  ];
}

test("AU presets stay metric and US presets switch to feet, inches and pounds", () => {
  assert.equal(VEHICLE_PRESETS.length, 5);
  assert.equal(profileFromPreset("ute", "AU").name, "Standard Car/Ute");
  assert.equal(profileFromPreset("ute", "US").name, "Standard Car/Pickup");
  assert.match(formatHeight(4.1, "AU"), /4\.1 m/);
  assert.equal(formatHeight(4.1, "US"), "13 ft 5 in");
  assert.match(formatLength(19, "AU"), /19 m/);
  assert.match(formatLength(19, "US"), /ft/);
  assert.equal(formatWeight(42500, "AU"), "42.5 t");
  assert.match(formatWeight(42500, "US"), /lbs/);
  const inches = metresToFeetInches(4.1);
  assert.equal(inches.feet, 13);
  assert.equal(inches.inches, 5);
  assert.ok(Math.abs(feetInchesToMetres(13, 5) - 4.1) < 0.02);
  assert.equal(tonnesToKg(42.5), 42500);
  assert.equal(Math.round(lbsToKg(kgToLbs(42500))), 42500);
  const usForm = vehicleFormValues(RIGID_TAG, "US");
  assert.equal(usForm.heightFt, "13");
  const fromUs = profileFromForm({
    presetId: "custom", heightFt: "13", heightIn: "5", length: usForm.length, width: usForm.width,
    weight: usForm.weight, axleCount: "6", trailerAttached: true,
  }, "US");
  assert.ok(Math.abs(fromUs.heightM - 4.1) < 0.03);
  assert.equal(fromUs.trailerAttached, true);
  assert.equal(normalizeVehicleProfile({ heightM: 99 }).heightM, 6.5);
});

test("tight-turn geometry flags a hairpin more readily for a 19 m rigid + tag than for a ute", () => {
  const uteTurns = detectTightTurns(hairpinLine(), UTE);
  const rigTurns = detectTightTurns(hairpinLine(), RIGID_TAG);
  assert.equal(detectTightTurns(straightLine(), RIGID_TAG).length, 0);
  assert.ok(rigTurns.length >= 1, "rigid + tag should flag the hairpin");
  assert.ok(rigTurns.length >= uteTurns.length);
  assert.ok(rigTurns.some(row => row.kind === "hairpin" || row.kind === "tight-turn" || row.kind === "consecutive-turns"));
});

test("low-bridge, weight, width and length limits match the selected vehicle", () => {
  assert.equal(parseOsmMeasure("3.8"), 3.8);
  assert.equal(parseOsmMeasure("12'6\""), 3.81);
  const restrictions = restrictionsFromOverpass({
    elements: [
      { type: "way", id: 1, lat: -27.5, lon: 153, tags: { maxheight: "3.8", name: "Creek Rd bridge" } },
      { type: "way", id: 2, lat: -27.5, lon: 153, tags: { maxweight: "10" } },
      { type: "way", id: 3, lat: -27.5, lon: 153, tags: { maxwidth: "2.3" } },
      { type: "way", id: 4, lat: -27.5, lon: 153, tags: { maxlength: "12" } },
      { type: "way", id: 5, lat: -27.5, lon: 153, tags: { maxheight: "4.6" } },
    ],
  });
  const rig = matchHazards(restrictions, RIGID_TAG, { region: "AU" });
  const ute = matchHazards(restrictions, UTE, { region: "AU" });
  assert.ok(rig.some(row => row.kind === "maxheight" && /3\.8 m/.test(row.detail) && /4\.1 m/.test(row.detail)));
  assert.ok(rig.some(row => row.kind === "maxweight" && row.severity === "violation"));
  assert.ok(rig.some(row => row.kind === "maxwidth" && row.severity === "violation"));
  assert.ok(rig.some(row => row.kind === "maxlength" && row.severity === "violation"));
  assert.equal(ute.some(row => row.kind === "maxheight" && row.severity === "violation"), false);
  assert.equal(hardGateCount(rig) >= 4, true);
});

test("HERE Routing v8 uses centimetres and kilograms and parses restriction notices", () => {
  const params = hereVehicleParams(RIGID_TAG);
  assert.equal(params.heightCm, 410);
  assert.equal(params.widthCm, 250);
  assert.equal(params.lengthCm, 1900);
  assert.equal(params.grossWeightKg, 42500);
  assert.equal(params.axleCount, 6);
  assert.equal(params.trailerCount, 1);
  const url = hereRoutingUrl({
    origin: { lat: -27.47, lng: 153.02 },
    destination: { lat: -27.5, lng: 153.03 },
    vehicle: RIGID_TAG,
    apiKey: "test-key",
    alternatives: 2,
  });
  assert.match(url, /^https:\/\/router\.hereapi\.com\/v8\/routes\?/);
  assert.match(url, /transportMode=truck/);
  assert.match(url, /vehicle%5Bheight%5D=410|vehicle\[height\]=410/);
  assert.match(url, /vehicle%5Bwidth%5D=250|vehicle\[width\]=250/);
  assert.match(url, /vehicle%5Blength%5D=1900|vehicle\[length\]=1900/);
  assert.match(url, /vehicle%5BgrossWeight%5D=42500|vehicle\[grossWeight\]=42500/);
  assert.match(url, /vehicle%5BaxleCount%5D=6|vehicle\[axleCount\]=6/);
  assert.match(url, /vehicle%5BtrailerCount%5D=1|vehicle\[trailerCount\]=1/);
  assert.match(url, /alternatives=2/);
  assert.match(url, /return=summary/);
  assert.doesNotMatch(url, /vehicle\[height\]=4\.1/);
  const notices = parseHereNotices({
    sections: [{
      notices: [
        { code: "violatedVehicleRestriction", title: "Violated vehicle restriction", severity: "critical", details: [{ cause: "max height 3.8 m" }] },
        { code: "avoidedTruckRestriction", title: "Avoided weight limit", details: [{ cause: "max weight 10 t" }] },
      ],
    }],
  }, RIGID_TAG, "AU");
  assert.equal(notices[0].severity, "violation");
  assert.equal(notices[0].group, "clearance");
  assert.equal(notices[1].group, "weight");
  const decoded = decodeFlexiblePolyline("BFoz5xJ67i1B1B7PzIhaxL7Y");
  assert.ok(Array.isArray(decoded));
});

test("inverted ease scoring ranks a flatter sealed route ahead of a shorter steep tight unsealed route", () => {
  const easy = {
    id: "easy",
    distanceM: 8200,
    durationS: 720,
    elevationGainM: 18,
    hazards: [],
    roads: [
      { highway: "primary", surface: "asphalt" },
      { highway: "primary", surface: "asphalt" },
      { highway: "secondary", surface: "paved" },
    ],
    line: straightLine(),
  };
  const rough = {
    id: "rough",
    distanceM: 5100,
    durationS: 540,
    elevationGainM: 160,
    hazards: [
      { kind: "incline", group: "grade", severity: "warning", limit: 14, title: "Steep grade" },
      { kind: "hairpin", group: "tight-turn", severity: "violation", title: "Hairpin bend" },
      { kind: "tight-turn", group: "tight-turn", severity: "warning", title: "Tight turn" },
      { kind: "surface", group: "surface", severity: "warning", title: "Unsealed road" },
    ],
    roads: [
      { highway: "residential", surface: "gravel" },
      { highway: "track", surface: "dirt" },
    ],
    line: hairpinLine(),
  };
  const blocked = {
    id: "blocked",
    distanceM: 4800,
    durationS: 500,
    elevationGainM: 10,
    hazards: [
      { kind: "maxheight", group: "clearance", severity: "violation", title: "Low bridge", detail: "Low bridge 3.8 m — vehicle is 4.1 m" },
    ],
    roads: [{ highway: "primary", surface: "asphalt" }],
    line: straightLine(),
  };
  const easyScore = scoreRouteEase(easy, RIGID_TAG);
  const roughScore = scoreRouteEase(rough, RIGID_TAG);
  const blockedScore = scoreRouteEase(blocked, RIGID_TAG);
  assert.ok(easyScore.easeScore > roughScore.easeScore, `${easyScore.easeScore} vs ${roughScore.easeScore}`);
  assert.ok(easyScore.easeScore >= 80);
  assert.equal(blockedScore.restricted, true);
  assert.ok(blockedScore.easeScore <= 39);
  const easiest = rankAlternativeRoutes([rough, blocked, easy], { preference: "easiest", vehicle: RIGID_TAG });
  assert.equal(easiest[0].id, "easy");
  assert.equal(easiest[0].label, "Easiest path");
  assert.equal(easiest[easiest.length - 1].id, "blocked");
  assert.equal(easiest[easiest.length - 1].restricted, true);
  const fastest = rankAlternativeRoutes([rough, blocked, easy], { preference: "fastest", vehicle: RIGID_TAG });
  assert.equal(fastest[0].restricted, false);
  assert.equal(fastest[fastest.length - 1].id, "blocked");
  const html = hazardRouteHtml({ routes: easiest, preference: "easiest" }, { region: "AU" });
  assert.match(html, /Easiest path/);
  assert.match(html, /\/100/);
  assert.match(html, /Easiest for rig/);
  assert.match(html, /Fastest clear/);
  assert.match(html, /Clearance/);
  assert.match(html, /Grades/);
  assert.match(html, /Turns/);
  assert.match(html, /Surface/);
  assert.match(html, new RegExp(SAFETY_BANNER.slice(0, 24)));
  assert.equal(formatRouteDistance(8200, "AU"), "8.2 km");
  assert.match(formatRouteDistance(8200, "US"), /mi/);
  assert.doesNotMatch(html, /\$|invoiceAmount|jobMoney|poAmount/);
});

test("planHazardRoutes uses mocked OSRM and Overpass and still works with zero keys", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push(String(url));
    if (String(url).includes("router.project-osrm.org")) {
      return {
        ok: true,
        json: async () => ({
          routes: [
            { distance: 5100, duration: 540, geometry: { coordinates: hairpinLine().map(([lat, lng]) => [lng, lat]) } },
            { distance: 8200, duration: 720, geometry: { coordinates: straightLine().map(([lat, lng]) => [lng, lat]) } },
          ],
        }),
      };
    }
    if (String(url).includes("overpass")) {
      const body = String(options.body || "");
      const decoded = decodeURIComponent(body);
      const hairpin = body.includes("27.49952") || decoded.includes("-27.49952") || decoded.includes("27.49952");
      return {
        ok: true,
        json: async () => ({
          elements: hairpin
            ? [
              { type: "way", id: 11, lat: -27.49952, lon: 153.00004, tags: { highway: "residential", surface: "gravel", incline: "14%" } },
            ]
            : [
              { type: "way", id: 21, lat: -27.496, lon: 153, tags: { highway: "primary", surface: "asphalt" } },
            ],
        }),
      };
    }
    if (String(url).includes("open-meteo.com")) {
      return { ok: true, json: async () => ({ elevation: [12, 14, 13, 15, 16] }) };
    }
    return { ok: false, json: async () => ({}) };
  };
  const plan = await planHazardRoutes({
    points: [{ lat: -27.5, lng: 153 }, { lat: -27.492, lng: 153 }],
    vehicle: RIGID_TAG,
    fetchImpl,
    region: "AU",
    config: { routingProvider: "osm", hereApiKey: "" },
  });
  assert.equal(plan.ok, true);
  assert.ok(plan.routes.length >= 1);
  assert.equal(plan.routes[0].restricted, false);
  assert.ok(calls.some(url => url.includes("router.project-osrm.org")));
  assert.equal(calls.some(url => url.includes("hereapi")), false);
  const query = corridorQuery(straightLine());
  assert.match(query, /maxheight/);
  assert.match(query, /highway/);
});

test("HERE alternatives are requested only when a key is configured", async () => {
  let seen = "";
  const fetchImpl = async url => {
    seen = String(url);
    return {
      ok: true,
      json: async () => ({
        routes: [{
          summary: { length: 8000, duration: 700 },
          sections: [{ polyline: "", notices: [{ code: "violatedVehicleRestriction", title: "Low bridge", severity: "critical", details: [{ cause: "height" }] }] }],
        }],
      }),
    };
  };
  const none = await fetchHereAlternatives([{ lat: -27.5, lng: 153 }, { lat: -27.49, lng: 153.01 }], RIGID_TAG, "", { fetchImpl });
  assert.deepEqual(none, []);
  assert.equal(seen, "");
});

test("corridor matching catches a hazard on the polyline between sparse vertices", () => {
  const line = [[30.2700, -97.7431], [30.2740, -97.7431]];
  const mid = {
    id: "mid-bridge",
    kind: "maxheight",
    group: "clearance",
    lat: 30.2720,
    lng: -97.7431,
    value: "3.8",
    title: "Low bridge",
  };
  const beside = { ...mid, id: "beside", lng: -97.74275 };
  const far = { ...mid, id: "far", lng: -97.7418 };
  const hit = matchHazards([mid, beside, far], RIGID_TAG, { line, region: "US" });
  assert.ok(hit.some(row => row.id === "mid-bridge"), "hazard on the line between vertices is kept");
  assert.ok(hit.some(row => row.id === "beside"), "hazard inside the 45 m corridor is kept");
  assert.equal(hit.some(row => row.id === "far"), false);
  assert.match(hit.find(row => row.id === "mid-bridge").detail, /ft/);
  assert.doesNotMatch(hit.find(row => row.id === "mid-bridge").detail, /\d m/);
  const query = corridorQuery(line);
  assert.match(query, /around:/);
  assert.match(query, /30\.27/);
  assert.doesNotMatch(query, /\[bbox:/);
  assert.ok(HAZARD_CORRIDOR_M === 45);
});

test("US tight-turn details use feet rather than metres", () => {
  const turns = detectTightTurns(hairpinLine(), RIGID_TAG, "US");
  assert.ok(turns.length >= 1);
  assert.match(turns[0].detail, /ft/);
  assert.doesNotMatch(turns[0].detail, /\d m/);
  const html = hazardRouteHtml({
    routes: [{ id: "us", label: "Easiest path", distanceM: 8200, durationS: 720, easeScore: 80, hazards: turns, badges: {} }],
  }, { region: "US" });
  assert.match(html, /mi/);
  assert.doesNotMatch(html, /\d km/);
});

test("CSP, shell and routing config stay key-free and allow Overpass and HERE", () => {
  const index = readFileSync(new URL("../../app/index.html", import.meta.url), "utf8");
  const hosting = readFileSync(new URL("../firebase.hosting.json", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const cfg = readFileSync(new URL("../../app/route-config.js", import.meta.url), "utf8");
  for (const src of [index, hosting]) {
    assert.match(src, /https:\/\/overpass-api\.de/);
    assert.match(src, /https:\/\/overpass\.kumi\.systems/);
    assert.match(src, /https:\/\/router\.hereapi\.com/);
    assert.doesNotMatch(src, /unsafe-eval/);
    assert.match(src, /object-src 'none'/);
  }
  assert.match(sw, /callup-shell-v229-launch-first-5/);
  assert.match(sw, /features\/hazard-routing\.js/);
  assert.match(sw, /features\/vehicle-profile\.js/);
  assert.match(cfg, /hereApiKey: ""/);
  assert.match(cfg, /routingProvider: "osm"/);
  assert.doesNotMatch(cfg, /AIza|here-api-key|sk_live/);
});
