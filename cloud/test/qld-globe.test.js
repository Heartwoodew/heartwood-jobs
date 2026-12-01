import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  QLD_ATTRIBUTION, QLD_IMAGERY_TILES, QLD_SOURCE, addressWhere, drivingDirectionsHref, exportTileUrl,
  identifyLabel, jobNavHref, jobNavTitle, mergeMatches, parcelRingsLatLng, parcelUrl, pickAutoMatch,
  qldOfficeUser, qldPanelHtml, qldVerifiedPoint, searchQld, searchStatusText, shouldAutoVerify,
  tileBbox3857, verifiedGeoPatch, verifiedNote, verifiedStatus,
} from "../../app/features/qld-globe.js";
import { geoPatch } from "../../app/features/route-order.js";

const peony = {
  candidates: [{
    address: "60 Peony Lane, Deebing Heights, Queensland",
    score: 98.93,
    location: { x: 152.759898, y: -27.677817 },
    attributes: { Match_addr: "60 Peony Lane, Deebing Heights, Queensland", Addr_type: "PointAddress", Score: 98.93, City: "Deebing Heights" },
  }],
};
const peonyLot = {
  features: [{
    attributes: {
      lot: "60", plan: "SP350906", lotplan: "60SP350906",
      address: "60 Peony Lane Deebing Heights QLD", locality: "Deebing Heights",
      street_number: "60", latitude: -27.67781702, longitude: 152.75989626,
    },
  }],
};
const william = {
  candidates: [
    { address: "1 William Street, Brisbane City, Queensland", score: 100, location: { x: 153.02579, y: -27.4752 }, attributes: { Match_addr: "1 William Street, Brisbane City, Queensland", Addr_type: "PointAddress", Score: 100, City: "Brisbane City" } },
    { address: "1 William Close, Doolandella, Queensland", score: 97.01, location: { x: 152.9774, y: -27.61371 }, attributes: { Match_addr: "1 William Close, Doolandella, Queensland", Addr_type: "PointAddress", Score: 97.01, City: "Doolandella" } },
    { address: "1 Williams Street, Wakerley, Queensland", score: 95.96, location: { x: 153.15073, y: -27.4813 }, attributes: { Match_addr: "1 Williams Street, Wakerley, Queensland", Addr_type: "PointAddress", Score: 95.96, City: "Wakerley" } },
  ],
};
const helidon = {
  candidates: [{
    address: "Helidon Spa, Queensland", score: 76.67, location: { x: 152.08944, y: -27.54361 },
    attributes: { Match_addr: "Helidon Spa, Queensland", Addr_type: "Locality", Score: 76.67, City: "Helidon Spa" },
  }],
};

function jsonResponse(body, ok = true) {
  return { ok, json: async () => body };
}

test("a single QLD point address becomes driving directions, and a guess does not", () => {
  const job = {
    address: "Lot 60 Peony Lane, Deebing Heights",
    geo: verifiedGeoPatch("Lot 60 Peony Lane, Deebing Heights", {
      lat: -27.677817, lng: 152.759898, lot: "60", plan: "SP350906", lotPlan: "60SP350906", label: "60 Peony Lane Deebing Heights QLD",
    }).geo,
  };
  assert.equal(jobNavHref(job), "https://www.google.com/maps/dir/?api=1&destination=-27.677817,152.759898&travelmode=driving");
  assert.equal(jobNavTitle(job), "Directions to the entry pin");
  assert.equal(verifiedNote(job), "Verified by QLD Globe");
  assert.equal(verifiedStatus(job).state, "verified");
  assert.match(verifiedStatus(job).text, /Lot 60 on SP350906/);
  const nominatim = { address: "Lot 60 Peony Lane, Deebing Heights", geo: { lat: -27.6, lng: 152.7, query: "Lot 60 Peony Lane, Deebing Heights", source: "nominatim" } };
  assert.equal(qldVerifiedPoint(nominatim), null);
  assert.equal(jobNavHref(nominatim), "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("Lot 60 Peony Lane, Deebing Heights, QLD"));
  const moved = { ...job, address: "61 Peony Lane, Deebing Heights" };
  assert.equal(qldVerifiedPoint(moved), null);
  assert.equal(verifiedStatus(moved).state, "changed");
  assert.match(jobNavHref(moved), /google\.com\/maps\/search/);
  assert.equal(drivingDirectionsHref(999, 10), "");
});

test("auto-verify takes one confident lot and leaves a rural road or a common street for the office", async () => {
  const parsedWhere = addressWhere({ locality: "Deebing Heights", streetName: "Peony", number: "", lotWord: "60", lotplan: "" });
  assert.equal(parsedWhere, "UPPER(locality)='DEEBING HEIGHTS' AND UPPER(street_name)='PEONY' AND (lot='60' OR street_number='60')");
  assert.equal(addressWhere({ locality: "", streetName: "Peony", lotplan: "" }), "");
  assert.equal(addressWhere({ lotplan: "60SP350906", locality: "", streetName: "" }), "lotplan='60SP350906'");
  assert.equal(addressWhere({ locality: "X", streetName: "Peony'; drop", lotplan: "" }), "");

  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    if (String(url).includes("findAddressCandidates")) return jsonResponse(peony);
    return jsonResponse(peonyLot);
  };
  const found = await searchQld("Lot 60 Peony Lane, Deebing Heights", fetchImpl);
  assert.equal(found.ok, true);
  assert.equal(found.matches.length, 1);
  assert.equal(found.auto.lotPlan, "60SP350906");
  assert.equal(found.auto.lat, -27.67781702);
  assert.match(searchStatusText(found), /Verified by QLD Globe/);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /spatial-gis\.information\.qld\.gov\.au\/arcgis\/rest\/services\/Location\/QldLocator/);
  assert.doesNotMatch(calls[0], /token|apiKey|api_key/i);
  assert.match(calls[1], /LandParcelPropertyFramework\/MapServer\/0\/query/);
  assert.match(calls[1], /DEEBING%20HEIGHTS|DEEBING\+HEIGHTS/);

  const many = await searchQld("1 William Street, Brisbane", async url => jsonResponse(String(url).includes("findAddressCandidates") ? william : { features: [] }));
  assert.equal(many.auto, null);
  assert.match(searchStatusText(many), /Several QLD matches/);

  const road = await searchQld("Portobello Road, Helidon Spa", async url => {
    if (String(url).includes("findAddressCandidates")) return jsonResponse(helidon);
    return jsonResponse({
      exceededTransferLimit: true,
      features: [1, 2, 3].map(n => ({
        attributes: { lot: String(n), plan: "SP191206", lotplan: n + "SP191206", address: n + " Portobello Road Helidon Spa QLD", locality: "Helidon Spa", street_number: String(20 + n), latitude: -27.54, longitude: 152.09 + n / 1000 },
      })),
    });
  });
  assert.equal(road.auto, null);
  assert.equal(road.more, true);
  assert.ok(road.matches.length >= 3);
  assert.equal(road.matches.some(m => m.kind === "locality"), false);
  const suburb = await searchQld("Helidon Spa", async () => jsonResponse(helidon));
  assert.equal(suburb.onlySuburb, true);
  assert.equal(suburb.auto, null);
  assert.match(searchStatusText(suburb), /found the suburb/);
  assert.equal(pickAutoMatch(mergeMatches([{ kind: "locality", score: 76.67, lat: -27.54, lng: 152.09, lotPlan: "" }])), null);

  const down = await searchQld("Lot 60 Peony Lane", async () => { throw new Error("offline"); });
  assert.equal(down.status, "unavailable");
  assert.match(searchStatusText(down), /unavailable/);
});

test("a verified pin is stored on geo without changing the nominatim cache shape", () => {
  const plain = geoPatch("1 Lumen St", { lat: -27.6, lng: 152.8, source: "nominatim" });
  assert.deepEqual(Object.keys(plain.geo).sort(), ["at", "lat", "lng", "query", "source"]);
  const patch = verifiedGeoPatch("Lot 60 Peony Lane, Deebing Heights", {
    lat: -27.677817, lng: 152.759898, lot: "60", plan: "SP350906", lotPlan: "60SP350906", locality: "Deebing Heights", label: "60 Peony Lane",
  });
  assert.equal(patch.geo.source, QLD_SOURCE);
  assert.equal(patch.geo.query, "Lot 60 Peony Lane, Deebing Heights");
  assert.equal(patch.geo.lotPlan, "60SP350906");
  const gate = verifiedGeoPatch("Lot 60 Peony Lane, Deebing Heights", {
    lat: -27.678, lng: 152.76, accessNote: "Enter off the back lane\n", tipLat: -27.6782, tipLng: 152.7604,
  });
  assert.equal(gate.geo.accessNote, "Enter off the back lane");
  assert.equal(gate.geo.tipLat, -27.6782);
  assert.equal(jobNavHref({ address: gate.geo.query, geo: gate.geo }), drivingDirectionsHref(-27.678, 152.76));
  assert.equal(qldVerifiedPoint({ address: gate.geo.query, geo: gate.geo }).accessNote, "Enter off the back lane");
  assert.equal(shouldAutoVerify({ address: patch.geo.query, geo: patch.geo }, patch.geo.query), false);
  assert.equal(shouldAutoVerify({ address: "Somewhere else", geo: patch.geo }, "Somewhere else"), true);
  assert.equal(shouldAutoVerify({ address: "" }, ""), false);
  assert.throws(() => verifiedGeoPatch("x", { lat: 999, lng: 0 }));
});

test("map layers use the public services, and a tap can name the lot", () => {
  const bbox = tileBbox3857(16, 60577, 38014);
  const parts = bbox.split(",").map(Number);
  assert.equal(parts.length, 4);
  assert.ok(parts[0] < parts[2] && parts[1] < parts[3]);
  const tile = exportTileUrl("https://spatial-gis.information.qld.gov.au/arcgis/rest/services/PlanningCadastre/LandParcelPropertyFramework/MapServer/export", "8,0", 16, 60577, 38014);
  assert.match(tile, /layers=show%3A8%2C0|layers=show:8,0/);
  assert.match(tile, /transparent=true/);
  assert.doesNotMatch(tile, /token|apiKey/i);
  assert.match(QLD_IMAGERY_TILES, /LatestStateProgram_AllUsers\/ImageServer\/tile\/\{z\}\/\{y\}\/\{x\}$/);
  assert.match(parcelUrl("60SP350906"), /MapServer\/8\/query/);
  assert.equal(parcelUrl("drop table"), "");
  assert.equal(identifyLabel({ features: [{ attributes: { lot: "60", plan: "SP350906", address: "60 Peony Lane Deebing Heights QLD" } }] }), "Lot 60 on SP350906 · 60 Peony Lane Deebing Heights QLD");
  const rings = parcelRingsLatLng({ features: [{ geometry: { rings: [[[152.76, -27.678], [152.761, -27.678], [152.761, -27.677], [152.76, -27.678]]] } }] });
  assert.deepEqual(rings[0][0], [-27.678, 152.76]);
  assert.match(QLD_ATTRIBUTION, /State of Queensland/);
});

test("only the office gets the check panel, and crew stay on the existing directions link", () => {
  assert.equal(qldOfficeUser({ role: "labourer" }), false);
  assert.equal(qldOfficeUser({ role: "operator" }), false);
  assert.equal(qldOfficeUser(null), false);
  assert.equal(qldOfficeUser({ role: "admin" }), true);
  assert.equal(qldOfficeUser({ role: "manager" }), true);
  assert.equal(qldOfficeUser({ role: "supervisor" }), true);
  assert.equal(qldPanelHtml({ office: false, job: { address: "Lot 60 Peony Lane" } }), "");
  const panel = qldPanelHtml({ office: true, job: { address: "Lot 60 Peony Lane" } });
  assert.match(panel, /Check with QLD Globe/);
  assert.match(panel, /Drag the pin to the gate/);
  assert.match(panel, /Access note/);
  assert.match(panel, /Mark tip \/ stockpile/);
  assert.match(panel, /Property boundaries/);
  assert.match(panel, /QLD aerial imagery/);
  assert.match(panel, /Contours/);
  assert.match(panel, /Flood hazard/);
  assert.match(panel, /CC BY 4.0/);
  assert.match(panel, /qldglobe\.information\.qld\.gov\.au\/\?topic=property/);
  assert.doesNotMatch(panel, /\$|invoice|poAmount/);
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(app, /imagery: true/);
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const op = app.slice(app.indexOf("function renderOpDetail"), app.indexOf("function opAction"));
  assert.match(op, /jobNavHref\(j\)/);
  assert.match(op, /Get directions/);
  assert.doesNotMatch(op, /Check with QLD Globe/);
  assert.match(app, /function confirmQldJob/);
  assert.match(app, /shouldAutoVerify\(j, data\.address\)/);
  assert.match(app, /data-qld-layer/);
  assert.match(sw, /callup-shell-v196-builder-colours/);
  assert.match(sw, /features\/qld-globe\.js/);
  assert.doesNotMatch(sw, /spatial-gis|spatial-img|qldglobe|openstreetmap/i);
});
