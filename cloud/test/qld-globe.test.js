import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  QLD_ATTRIBUTION, QLD_IMAGERY_TILES, QLD_LAYERS, QLD_SOURCE, addressWhere, defaultLayerFlags, drivingDirectionsHref, exportTileUrl, formatArea, parsePlaceQuery, qldGlobeHref, savedPoint,
  geocodeIsPrecise, identifyCard, identifyCardHtml, identifyLabel, isSuburbOnlyAddress, jobLotLabel, jobMapsHref, jobNavHref, jobNavTitle, jobPlaceLabel, mergeMatches, parcelRingsLatLng, parcelUrl, pickAutoMatch, readLayerFlags, resolveSite, writeLayerFlags,
  qldOfficeUser, qldPanelHtml, qldVerifiedPoint, searchQld, searchStatusText, setAddressMapsSuffix, shouldAutoVerify,
  tileBbox3857, verifiedBadge, verifiedGeoPatch, verifiedNote, verifiedStatus,
} from "../../app/features/qld-globe.js";
import { geoPatch } from "../../app/features/route-order.js";
import { applyQldVerify, backfillSkip, buildVerifyPatch, needsQldCheck, protectedPin, tenantSkipped } from "../functions/shared/qld-verify.js";
import { runBackfill } from "../../tools/backfill-qld-geo.mjs";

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
  assert.equal(verifiedNote(job), "Verified by QLD Globe · 60 Peony Lane Deebing Heights QLD · Lot 60 on SP350906");
  assert.equal(verifiedStatus(job).text, verifiedNote(job));
  assert.equal(verifiedStatus(job).state, "verified");
  assert.match(verifiedStatus(job).text, /Lot 60 on SP350906/);
  const nominatim = { address: "Lot 60 Peony Lane, Deebing Heights", geo: { lat: -27.6, lng: 152.7, query: "Lot 60 Peony Lane, Deebing Heights", source: "nominatim" } };
  assert.equal(qldVerifiedPoint(nominatim), null);
  assert.equal(jobNavHref(nominatim), "https://www.google.com/maps/dir/?api=1&destination=-27.6,152.7&travelmode=driving");
  assert.equal(jobMapsHref(nominatim), "https://www.google.com/maps/search/?api=1&query=-27.6,152.7");
  assert.equal(jobLotLabel(nominatim), "");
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
  assert.match(calls[0], /spatial-gis\.information\.qld\.gov\.au\/arcgis\/rest\/services\/Location\/QldCompositeLocator/);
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
  assert.equal(shouldAutoVerify({ address: plain.geo.query, geo: plain.geo }, plain.geo.query), true);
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
  assert.match(parcelUrl("60SP350906"), /QSCF_LandParcelPropertyFramework\/MapServer\/115\/query/);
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
  assert.match(panel, /data-qld-sentinel>Weather onsite</);
  assert.match(panel, /alt="Weather onsite preview"/);
  assert.doesNotMatch(panel, /Latest Sentinel-2/);
  assert.match(panel, /Property boundaries/);
  assert.match(panel, /QLD aerial imagery/);
  assert.match(panel, /Contours/);
  assert.match(panel, /Flood hazard/);
  assert.match(panel, /CC BY 4.0/);
  assert.match(panel, /qldglobe\.information\.qld\.gov\.au\/\?topic=property/);
  const usPanel = qldPanelHtml({ office: true, region: "US", job: { address: "100 Congress Ave, Austin, TX 78701" } });
  assert.match(usPanel, /Check address/);
  assert.doesNotMatch(usPanel, /QLD Globe|Queensland Globe|QLD aerial|Flood hazard/);
  setAddressMapsSuffix("");
  assert.equal(jobNavHref({ address: "100 Congress Ave, Austin, TX 78701" }), "https://www.google.com/maps/search/?api=1&query=100%20Congress%20Ave%2C%20Austin%2C%20TX%2078701");
  setAddressMapsSuffix("QLD");
  assert.match(jobNavHref({ address: "60 Peony Lane" }), /QLD/);
  assert.doesNotMatch(panel, /\$|invoice|poAmount/);
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(app, /readLayerFlags/);
  assert.doesNotMatch(app, /jobQldOn = \{ imagery: true \}/);
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const op = app.slice(app.indexOf("function renderOpDetail"), app.indexOf("function opAction"));
  assert.match(op, /jobNavHref\(j\)/);
  assert.match(op, /Navigate/);
  assert.match(op, /data-jtab="site"/);
  assert.match(op, /class="job-site"/);
  assert.match(op, /verifiedNote\(j\)/);
  assert.doesNotMatch(op, /Check with QLD Globe/);
  assert.doesNotMatch(op, /Weather onsite|data-qld-sentinel|data-qld-3d|Mark tip/);
  const tabs = app.slice(app.indexOf("function jobTabList"), app.indexOf("// ------------------------------------------------------------------ invoicing"));
  assert.match(tabs, /\["site", "Site"\]/);
  assert.match(tabs, /jobTabList\(!!body\.querySelector\("\[data-qld-panel\]"\)\)/);
  assert.match(tabs, /t === "site" && P\.site/);
  assert.match(tabs, /ui\.jobSiteMap\.invalidateSize/);
  const form = app.slice(app.indexOf("<h4>Client &amp; Site</h4>"), app.indexOf("<h4>Job Description</h4>"));
  assert.ok(form.indexOf("Get directions") < form.indexOf("<h4>Site</h4>"), "directions stay ahead of the Site heading");
  assert.ok(form.indexOf("<h4>Site</h4>") < form.indexOf("qldPanelHtml"), "the site panel follows the Site heading");
  const mapHtml = app.slice(app.indexOf("function jobDetailMapHtml"), app.indexOf("function destroyDetailMap"));
  assert.match(mapHtml, /qldLayerBarHtml\(\)/);
  assert.match(app, /function confirmQldJob/);
  assert.match(app, /function confirmUsJobPin/);
  assert.match(app, /confirmUsJobPin\(savedId, data\.address\)/);
  assert.match(app, /shouldAutoVerify\(j, data\.address\)/);
  assert.match(app, /data-qld-layer/);
  assert.match(sw, /callup-shell-v230-us-pin-leaflet/);
  assert.match(sw, /features\/qld-globe\.js/);
  assert.doesNotMatch(sw, /spatial-gis|spatial-img|qldglobe|openstreetmap/i);
  assert.match(sw, /if \(!sameOrigin && !sdk\) return/);
  assert.match(op, /jobDetailMapHtml/);
  assert.doesNotMatch(op, /Open in Google Maps/);
  assert.match(app, /function opCard/);
  const card = app.slice(app.indexOf("function opCard"), app.indexOf("function bindOp"));
  assert.match(card, /jobNavHref\(j\)/);
  assert.match(card, /Navigate/);
  assert.match(card, /jobLotLabel\(j\)/);
  assert.doesNotMatch(card, /poAmount|invoice/);
});

test("builder lot addresses and a device's layer choice", () => {
  const parsed = parsePlaceQuery("Lot 63 (54) Peony Lane, Suburb");
  assert.equal(parsed.lotWord, "63");
  assert.equal(parsed.number, "54");
  assert.equal(parsed.streetName, "Peony");
  assert.equal(parsed.locality, "Suburb");
  assert.equal(addressWhere(parsed), "UPPER(locality)='SUBURB' AND UPPER(street_name)='PEONY' AND lot='63' AND street_number='54'");
  assert.equal(parsePlaceQuery("Lot 63 on SP123456").lotplan, "63SP123456");
  assert.equal(parsePlaceQuery("Lot 63 SP123456").lotplan, "63SP123456");
  assert.equal(addressWhere(parsePlaceQuery("Lot 63 SP123456")), "lotplan='63SP123456'");
  const flags = defaultLayerFlags();
  assert.deepEqual(flags, { cadastre: false, imagery: false, contours: false, flood: false });
  const mem = { value: "", getItem() { return this.value; }, setItem(k, v) { this.value = v; } };
  writeLayerFlags(mem, { cadastre: true, imagery: false, flood: true });
  assert.deepEqual(readLayerFlags(mem), { cadastre: true, imagery: false, contours: false, flood: true });
  assert.equal(QLD_LAYERS.find(layer => layer.id === "cadastre").layers, "115,0");
  assert.equal(QLD_LAYERS.find(layer => layer.id === "contours").exportUrl.includes("Elevation/Contours"), true);
});

test("a nominatim house pin does not block a QLD lot, and is only a fallback", async () => {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(String(url));
    if (String(url).includes("findAddressCandidates")) return jsonResponse(peony);
    return jsonResponse(peonyLot);
  };
  const house = await resolveSite("Lot 60 Peony Lane, Deebing Heights", {
    fetch: fetchImpl,
    geocode: async () => ({ lat: -27.67, lng: 152.76, source: "nominatim", precision: "point", addresstype: "house" }),
  });
  assert.equal(house.pin.source, "qld-globe");
  assert.equal(house.pin.lotPlan, "60SP350906");
  assert.equal(house.fallback, null);
  assert.ok(calls.some(url => url.includes("QldCompositeLocator")));
  assert.equal(geocodeIsPrecise({ lat: -27.5, lng: 153, addresstype: "road", class: "highway", place_rank: 26 }), false);
  assert.equal(geocodeIsPrecise({ lat: -27.5, lng: 153, kind: "locality" }), false);
  const onlyHouse = await resolveSite("Lot 900 New Estate Boulevard, Ripley", {
    fetch: async () => jsonResponse({ candidates: [], features: [] }),
    geocode: async () => ({ lat: -27.6, lng: 152.8, source: "nominatim", precision: "point", addresstype: "house" }),
  });
  assert.equal(onlyHouse.pin, null);
  assert.equal(onlyHouse.auto, null);
  assert.equal(onlyHouse.fallback.source, "nominatim");
  assert.equal(onlyHouse.fallback.source === "qld-globe", false);
  const down = await resolveSite("Lot 60 Peony Lane", {
    fetch: async () => { throw new Error("offline"); },
    geocode: async () => null,
  });
  assert.equal(down.status, "unavailable");
  assert.equal(down.pin, null);
});

test("identify names the lot, area and locality, and Globe opens on that spot", () => {
  const card = identifyCard({
    features: [{ attributes: { lot: "60", plan: "SP350906", lotplan: "60SP350906", locality: "Deebing Heights", statedarea: 203, statedareaunit: "Square Meter" } }],
  }, -27.677817, 152.759898);
  assert.equal(card.lotPlan, "60SP350906");
  assert.equal(card.locality, "Deebing Heights");
  assert.equal(formatArea(203, "Square Meter"), "203 m²");
  const html = identifyCardHtml(card);
  assert.match(html, /Lot 60 on SP350906/);
  assert.match(html, /203 m²/);
  assert.match(html, /Deebing Heights/);
  assert.match(html, /Open in Queensland Globe/);
  assert.match(html, /lat=-27\.677817/);
  assert.match(html, /lng=152\.759898/);
  assert.match(qldGlobeHref(-27.677817, 152.759898), /topic=property/);
  assert.doesNotMatch(html, /\$|invoice/);
  const manual = verifiedGeoPatch("Lot 63 (54) Peony Lane, Suburb", { lat: -27.68, lng: 152.76, source: "manual", lot: "63", plan: "SP1", lotPlan: "63SP1" });
  assert.equal(manual.geo.source, "manual");
  const job = { address: manual.geo.query, geo: manual.geo };
  assert.equal(savedPoint(job).lotPlan, "63SP1");
  assert.equal(jobPlaceLabel(job), "Lot 63 on SP1 · Lot 63 (54) Peony Lane, Suburb");
  assert.match(jobNavHref(job), /destination=-27\.68,152\.76/);
  assert.match(jobMapsHref(job), /query=-27\.68,152\.76/);
  assert.doesNotMatch(jobMapsHref(job), /Peony/);
});

const williamAddress = {
  features: [{
    attributes: {
      lot: "1", plan: "SP287539", lotplan: "1SP287539",
      address: "1 William Street Brisbane City QLD", locality: "Brisbane City",
      street_number: "1", street_name: "William",
      latitude: -27.47520376, longitude: 153.02579034, local_authority: "Brisbane City",
    },
  }],
};
const adelaide = {
  candidates: ["Brisbane City", "Carina", "Clayfield"].map((city, i) => ({
    address: `64 Adelaide Street, ${city}, QLD`,
    score: 96.67,
    location: { x: 153.02 + i / 50, y: -27.46 - i / 50 },
    attributes: { Match_addr: `64 Adelaide Street, ${city}, QLD`, Addr_type: "PointAddress", Score: 96.67, City: city },
  })),
};
const lot57Locator = {
  candidates: [{
    address: "Peony Lane", score: 78.57, location: { x: 152.76000283, y: -27.67765399 },
    attributes: { Match_addr: "Peony Lane", Addr_type: "POI", Score: 78.57, City: "Deebing Heights" },
  }],
};
const lot57Address = {
  features: [{
    attributes: {
      lot: "57", plan: "SP350906", lotplan: "57SP350906",
      address: "66 Peony Lane Deebing Heights QLD", locality: "Deebing Heights",
      street_number: "66", street_name: "Peony",
      latitude: -27.67800005, longitude: 152.76003885, local_authority: "Ipswich City",
    },
  }],
};

test("live-shaped QLD results auto-verify one property and leave a tie or a missing lot", async () => {
  assert.equal(addressWhere(parsePlaceQuery("1 William Street, Brisbane City")), "UPPER(locality)='BRISBANE CITY' AND UPPER(street_name)='WILLIAM' AND street_number='1'");
  assert.equal(parsePlaceQuery("1 William Street Brisbane City").locality, "Brisbane City");
  assert.equal(addressWhere(parsePlaceQuery("Lot 57 Peony Lane")), "UPPER(street_name)='PEONY' AND lot='57'");
  assert.equal(parsePlaceQuery("64 Adelaide Street Brisbane").locality, "Brisbane");
  assert.equal(isSuburbOnlyAddress("Springfield Lakes QLD 4300"), true);
  assert.equal(isSuburbOnlyAddress("Lot 57 Peony Lane"), false);

  const williamHit = await searchQld("1 William Street, Brisbane City", async url => {
    const text = String(url);
    if (text.includes("findAddressCandidates")) return jsonResponse(william);
    if (text.includes("/0/query")) return jsonResponse(williamAddress);
    return jsonResponse({ features: [] });
  });
  assert.equal(williamHit.auto.lotPlan, "1SP287539");
  assert.equal(williamHit.auto.label, "1 William Street Brisbane City QLD");
  assert.match(verifiedBadge(williamHit.auto), /1 William Street Brisbane City QLD/);
  assert.match(verifiedBadge(williamHit.auto), /Lot 1 on SP287539/);
  const williamPatch = buildVerifyPatch("1 William Street, Brisbane City", williamHit, "2026-12-02T00:00:00.000Z");
  assert.equal(williamPatch.geoStatus, "verified");
  assert.equal(williamPatch.geo.source, "qld-globe");
  assert.equal(williamPatch.geo.query, "1 William Street, Brisbane City");
  assert.equal("geo" in williamPatch && williamPatch.geo.lat, -27.47520376);

  const tie = await searchQld("64 Adelaide Street Brisbane", async url => {
    if (String(url).includes("findAddressCandidates")) return jsonResponse(adelaide);
    return jsonResponse({ features: [] });
  });
  assert.equal(tie.auto, null);
  assert.equal(tie.matches.length, 3);
  assert.ok(tie.matches.every(row => row.score === 96.67));
  const tiePatch = buildVerifyPatch("64 Adelaide Street Brisbane", tie, "2026-12-02T00:00:00.000Z");
  assert.equal(tiePatch.geoStatus, "several");
  assert.equal(tiePatch.geo, undefined);

  const lot60 = await searchQld("Lot 60 Peony Lane, Deebing Heights", async url => {
    if (String(url).includes("findAddressCandidates")) return jsonResponse(peony);
    return jsonResponse(peonyLot);
  });
  assert.equal(lot60.auto.lot, "60");
  assert.equal(lot60.auto.plan, "SP350906");
  assert.equal(buildVerifyPatch("Lot 60 Peony Lane, Deebing Heights", lot60, "2026-12-02T00:00:00.000Z").geo.lotPlan, "60SP350906");

  const lot57 = await searchQld("Lot 57 Peony Lane", async url => {
    if (String(url).includes("findAddressCandidates")) return jsonResponse(lot57Locator);
    return jsonResponse(lot57Address);
  });
  assert.equal(lot57.auto.lot, "57");
  assert.equal(lot57.auto.plan, "SP350906");
  assert.equal(lot57.auto.lotPlan, "57SP350906");
  assert.equal(lot57.auto.label, "66 Peony Lane Deebing Heights QLD");
  assert.equal(lot57.auto.locality, "Deebing Heights");
  const lotPatch = buildVerifyPatch("Lot 57 Peony Lane", lot57, "2026-12-02T00:00:00.000Z");
  assert.equal(lotPatch.geo.query, "Lot 57 Peony Lane");
  assert.equal(lotPatch.geo.label, "66 Peony Lane Deebing Heights QLD");
  assert.equal(lotPatch.geo.lot, "57");
  assert.equal(lotPatch.geo.plan, "SP350906");
  assert.equal(lotPatch.geo.source, "qld-globe");
  assert.equal(verifiedNote({ address: lotPatch.geo.query, geo: lotPatch.geo }), "Verified by QLD Globe · 66 Peony Lane Deebing Heights QLD · Lot 57 on SP350906");

  const missing = await searchQld("Lot 900 New Estate Boulevard, Ripley", async () => jsonResponse({ candidates: [], features: [] }));
  assert.equal(missing.status, "not-found");
  assert.equal(missing.auto, null);
  const missingPatch = buildVerifyPatch("Lot 900 New Estate Boulevard, Ripley", missing, "2026-12-02T00:00:00.000Z");
  assert.equal(missingPatch.geoStatus, "not-found");
  assert.equal(missingPatch.geo, undefined);

  let suburbFetched = false;
  const suburb = await searchQld("Springfield Lakes QLD 4300", async () => { suburbFetched = true; return jsonResponse({ candidates: [] }); });
  assert.equal(suburbFetched, false);
  assert.equal(suburb.onlySuburb, true);
  assert.equal(suburb.auto, null);
  const suburbPatch = buildVerifyPatch("Springfield Lakes QLD 4300", suburb, "2026-12-02T00:00:00.000Z");
  assert.equal(suburbPatch.geoStatus, "suburb-only");
  assert.equal(suburbPatch.geo, undefined);
});

test("the same lot and street number still requires that number, and a neighbour is not pinned", async () => {
  assert.equal(
    addressWhere(parsePlaceQuery("Lot 60 (60) Peony Lane, Deebing Heights")),
    "UPPER(locality)='DEEBING HEIGHTS' AND UPPER(street_name)='PEONY' AND (lot='60' OR street_number='60')",
  );
  assert.equal(
    addressWhere(parsePlaceQuery("Lot 59 (62) Peony Lane")),
    "UPPER(street_name)='PEONY' AND lot='59' AND street_number='62'",
  );
  assert.equal(
    addressWhere(parsePlaceQuery("Lot 3 (7) Eagle St")),
    "UPPER(street_name)='EAGLE' AND lot='3' AND street_number='7'",
  );
  assert.equal(
    addressWhere(parsePlaceQuery("Lot 63 (54) Peony Lane, Suburb")),
    "UPPER(locality)='SUBURB' AND UPPER(street_name)='PEONY' AND lot='63' AND street_number='54'",
  );

  const neighbour = {
    candidates: [{
      address: "62 Peony Lane, Deebing Heights, Queensland",
      score: 98.5,
      location: { x: 152.7601, y: -27.6781 },
      attributes: { Match_addr: "62 Peony Lane, Deebing Heights, Queensland", Addr_type: "PointAddress", Score: 98.5, City: "Deebing Heights", AddNum: "62" },
    }],
  };
  const neighbourLot = {
    features: [{
      attributes: {
        lot: "66", plan: "SP350906", lotplan: "66SP350906",
        address: "62 Peony Lane Deebing Heights QLD", locality: "Deebing Heights",
        street_number: "62", street_name: "Peony",
        latitude: -27.6781, longitude: 152.7601,
      },
    }],
  };
  const wrong = await searchQld("Lot 60 (60) Peony Lane, Deebing Heights", async url => {
    if (String(url).includes("findAddressCandidates")) return jsonResponse(neighbour);
    return jsonResponse(neighbourLot);
  });
  assert.equal(wrong.auto, null);
  assert.equal(wrong.matches.some(row => row.lotPlan === "66SP350906"), true);
  assert.equal(buildVerifyPatch("Lot 60 (60) Peony Lane, Deebing Heights", wrong, "2026-12-02T00:00:00.000Z").geo, undefined);

  const sameNumber = await searchQld("Lot 60 (60) Peony Lane, Deebing Heights", async url => {
    if (String(url).includes("findAddressCandidates")) return jsonResponse({ candidates: [] });
    return jsonResponse({
      features: [{
        attributes: {
          lot: "60", plan: "SP350906", lotplan: "60SP350906",
          address: "60 Peony Lane Deebing Heights QLD", locality: "Deebing Heights",
          street_number: "60", latitude: -27.677817, longitude: 152.759898,
        },
      }],
    });
  });
  assert.equal(sameNumber.auto && sameNumber.auto.lotPlan, "60SP350906");

  const lot59 = await searchQld("Lot 59 (62) Peony Lane", async url => {
    if (String(url).includes("findAddressCandidates")) return jsonResponse({ candidates: [] });
    return jsonResponse({
      features: [{
        attributes: {
          lot: "59", plan: "SP350906", lotplan: "59SP350906",
          address: "62 Peony Lane Deebing Heights QLD", locality: "Deebing Heights",
          street_number: "62", street_name: "Peony",
          latitude: -27.6782, longitude: 152.7602,
        },
      }],
    });
  });
  assert.equal(lot59.auto.lotPlan, "59SP350906");
  assert.equal(lot59.auto.streetNumber, "62");
  assert.equal(lot59.auto.label, "62 Peony Lane Deebing Heights QLD");
  const lot59Patch = buildVerifyPatch("Lot 59 (62) Peony Lane", lot59, "2026-12-02T00:00:00.000Z");
  assert.equal(lot59Patch.geoStatus, "verified");
  assert.equal(lot59Patch.geo.lotPlan, "59SP350906");
  assert.equal(lot59Patch.geo.label, "62 Peony Lane Deebing Heights QLD");

  const eagle = await searchQld("Lot 3 (7) Eagle St", async url => {
    if (String(url).includes("findAddressCandidates")) return jsonResponse({ candidates: [] });
    return jsonResponse({
      features: [{
        attributes: {
          lot: "3", plan: "SP111", lotplan: "3SP111",
          address: "7 Eagle Street Brisbane QLD", locality: "Brisbane",
          street_number: "7", street_name: "Eagle",
          latitude: -27.47, longitude: 153.03,
        },
      }],
    });
  });
  assert.equal(eagle.auto.streetNumber, "7");
  assert.equal(eagle.auto.label, "7 Eagle Street Brisbane QLD");
  assert.equal(buildVerifyPatch("Lot 3 (7) Eagle St", eagle, "2026-12-02T00:00:00.000Z").geo.lotPlan, "3SP111");
});

test("a hash or St No street number is not the lot, and still pins that house", async () => {
  const plainland = parsePlaceQuery("Lot 3 Eagle Street #7 Plainland");
  assert.equal(plainland.lotWord, "3");
  assert.equal(plainland.number, "7");
  assert.equal(plainland.streetName, "Eagle");
  assert.equal(plainland.locality, "Plainland");
  assert.equal(addressWhere(plainland), "UPPER(locality)='PLAINLAND' AND UPPER(street_name)='EAGLE' AND lot='3' AND street_number='7'");

  const golden = parsePlaceQuery("Lot No 69 St No 9 GOLDENRAY STREET REDBANK PLAINS");
  assert.equal(golden.lotWord, "69");
  assert.equal(golden.number, "9");
  assert.equal(golden.streetName, "GOLDENRAY");
  assert.equal(golden.locality, "REDBANK PLAINS");
  assert.equal(addressWhere(golden), "UPPER(locality)='REDBANK PLAINS' AND UPPER(street_name)='GOLDENRAY' AND lot='69' AND street_number='9'");

  const decode = url => decodeURIComponent(String(url).replace(/\+/g, " "));
  const plainlandHit = await searchQld("Lot 3 Eagle Street #7 Plainland", async url => {
    const text = decode(url);
    if (text.includes("findAddressCandidates")) {
      return jsonResponse({
        candidates: [{
          address: "7 Eagle Street, Plainland, Queensland",
          score: 98.2,
          location: { x: 152.416, y: -27.566 },
          attributes: { Match_addr: "7 Eagle Street, Plainland, Queensland", Addr_type: "PointAddress", Score: 98.2, City: "Plainland", AddNum: "7" },
        }],
      });
    }
    if (text.includes("UPPER(locality)='PLAINLAND'") && text.includes("street_number='7'") && text.includes("lot='3'") && !text.includes("7 PLAINLAND")) {
      return jsonResponse({
        features: [{
          attributes: {
            lot: "3", plan: "SP200", lotplan: "3SP200",
            address: "7 Eagle Street Plainland QLD", locality: "Plainland",
            street_number: "7", street_name: "Eagle",
            latitude: -27.566, longitude: 152.416,
          },
        }],
      });
    }
    return jsonResponse({ features: [] });
  });
  assert.equal(plainlandHit.auto.lot, "3");
  assert.equal(plainlandHit.auto.streetNumber, "7");
  assert.equal(plainlandHit.auto.lotPlan, "3SP200");
  assert.equal(buildVerifyPatch("Lot 3 Eagle Street #7 Plainland", plainlandHit, "2026-12-02T00:00:00.000Z").geoStatus, "verified");

  const goldenHit = await searchQld("Lot No 69 St No 9 GOLDENRAY STREET REDBANK PLAINS", async url => {
    const text = decode(url);
    if (text.includes("findAddressCandidates")) {
      return jsonResponse({
        candidates: [{
          address: "9 Goldenray Street, Redbank Plains, Queensland",
          score: 97.4,
          location: { x: 152.86, y: -27.65 },
          attributes: { Match_addr: "9 Goldenray Street, Redbank Plains, Queensland", Addr_type: "PointAddress", Score: 97.4, City: "Redbank Plains", AddNum: "9" },
        }],
      });
    }
    if (text.includes("UPPER(street_name)='GOLDENRAY'") && text.includes("street_number='9'") && text.includes("lot='69'") && !text.includes("ST NO 9")) {
      return jsonResponse({
        features: [{
          attributes: {
            lot: "69", plan: "SP300", lotplan: "69SP300",
            address: "9 Goldenray Street Redbank Plains QLD", locality: "Redbank Plains",
            street_number: "9", street_name: "Goldenray",
            latitude: -27.65, longitude: 152.86,
          },
        }],
      });
    }
    return jsonResponse({ features: [] });
  });
  assert.equal(goldenHit.auto.lot, "69");
  assert.equal(goldenHit.auto.streetNumber, "9");
  assert.equal(goldenHit.auto.lotPlan, "69SP300");
  assert.equal(buildVerifyPatch("Lot No 69 St No 9 GOLDENRAY STREET REDBANK PLAINS", goldenHit, "2026-12-02T00:00:00.000Z").geoStatus, "verified");
});

test("the background check does not overwrite a manual pin or a test company", async () => {
  const manual = {
    address: "1 William Street, Brisbane City",
    geo: { lat: -27.4752, lng: 153.0258, query: "1 William Street, Brisbane City", source: "manual" },
  };
  assert.equal(protectedPin(manual), true);
  assert.equal(needsQldCheck(null, manual), false);
  assert.equal(needsQldCheck({ address: "Old Street" }, manual), false);
  const left = await applyQldVerify({
    before: null, after: manual, company: { isTest: false },
    search: async () => { throw new Error("searched a manual pin"); },
  });
  assert.equal(left.action, "skip");
  const globe = {
    address: "Lot 60 Peony Lane, Deebing Heights", status: "Scheduled",
    geo: { lat: -27.6778, lng: 152.7599, query: "Lot 60 Peony Lane, Deebing Heights", source: "qld-globe" },
  };
  assert.equal(needsQldCheck(globe, { ...globe, status: "Done" }), false);
  assert.equal(needsQldCheck(null, { address: "Lot 57 Peony Lane" }), true);
  assert.equal(backfillSkip(manual), "manual");
  assert.equal(backfillSkip(globe), "qld-globe");
  assert.equal(backfillSkip({ address: "Lot 57 Peony Lane" }), "");
  assert.equal(tenantSkipped({ isTest: true }, { address: "12 Test Street" }), true);
  assert.equal(tenantSkipped(null, { demo: true, address: "12 Test Street" }), true);
  assert.equal(tenantSkipped({ isTest: false }, { address: "1 William Street, Brisbane City" }), false);
  const demo = await applyQldVerify({
    before: null, after: { address: "12 Test Street", demo: true, companyId: "yarddemo" }, company: { isTest: true },
    search: async () => { throw new Error("searched a test company"); },
  });
  assert.equal(demo.reason, "test");

  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const confirm = app.slice(app.indexOf("function confirmQldJob"), app.indexOf("function eyeDay"));
  assert.match(confirm, /result\.auto/);
  assert.match(confirm, /match\.source !== "qld-globe"/);
  assert.match(confirm, /QLD Globe verified this address/);
  assert.doesNotMatch(confirm, /geocoded/);
  const check = app.slice(app.indexOf("const runCheck"), app.indexOf("function confirmQldJob"));
  assert.match(check, /Not verified by QLD Globe/);
  const fn = readFileSync(new URL("../functions/qld-verify.js", import.meta.url), "utf8");
  assert.match(fn, /document: "jobs\/\{jobId\}"/);
  assert.match(fn, /region: REGION/);
  assert.match(fn, /australia-southeast1/);
  assert.match(fn, /NODE_TEST_CONTEXT/);
  assert.match(fn, /refuse-live-deploy/);
  assert.doesNotMatch(fn, /console\.log/);
  assert.doesNotMatch(fn, /updatedAt|assignedNames|description/);
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  assert.match(index, /export \{ qldGlobeVerify \}/);
  const appGlobe = readFileSync(new URL("../../app/features/qld-globe.js", import.meta.url), "utf8");
  const fnGlobe = readFileSync(new URL("../functions/shared/qld-globe.js", import.meta.url), "utf8");
  assert.equal(fnGlobe, appGlobe);
  assert.match(appGlobe, /QLD_TIMEOUT_MS = 8000/);
  assert.match(appGlobe, /maxLocations/);
  const guard = readFileSync(new URL("../scripts/refuse-live-deploy.js", import.meta.url), "utf8");
  assert.match(guard, /process\.exit\(1\)/);
});

test("the backfill dry run lists an unpinned job and writes nothing", async () => {
  const lot57 = await searchQld("Lot 57 Peony Lane", async url => {
    if (String(url).includes("findAddressCandidates")) return jsonResponse(lot57Locator);
    return jsonResponse(lot57Address);
  });
  const writes = [];
  const backups = [];
  const sleeps = [];
  const jobs = [
    { id: "lot57", sm8JobNo: "HW-57", address: "Lot 57 Peony Lane" },
    { id: "manual", sm8JobNo: "HW-1", address: "1 William Street, Brisbane City", geo: { lat: -27.4752, lng: 153.0258, query: "1 William Street, Brisbane City", source: "manual" } },
    { id: "globe", sm8JobNo: "HW-60", address: "Lot 60 Peony Lane, Deebing Heights", geo: { lat: -27.6778, lng: 152.7599, query: "Lot 60 Peony Lane, Deebing Heights", source: "qld-globe" } },
  ];
  const dry = await runBackfill(jobs, {
    search: async () => lot57,
    apply: false,
    sleep: async ms => { sleeps.push(ms); },
    write: async () => { writes.push("write"); },
    backup: async () => { backups.push("backup"); },
    now: "2026-12-02T00:00:00.000Z",
  });
  assert.equal(writes.length, 0);
  assert.equal(backups.length, 0);
  assert.equal(dry.applied, false);
  assert.equal(dry.wrote, 0);
  assert.equal(dry.rows.length, 1);
  assert.equal(dry.rows[0].id, "lot57");
  assert.equal(dry.rows[0].number, "HW-57");
  assert.equal(dry.rows[0].address, "Lot 57 Peony Lane");
  assert.equal(dry.rows[0].status, "verified");
  assert.equal(dry.rows[0].source, "qld-globe");
  assert.equal(dry.rows[0].label, "66 Peony Lane Deebing Heights QLD");
  assert.deepEqual(sleeps, [300]);

  const order = [];
  const applied = await runBackfill([{ id: "lot57", sm8JobNo: "HW-57", address: "Lot 57 Peony Lane" }], {
    search: async () => lot57,
    apply: true,
    sleep: async () => {},
    now: "2026-12-02T00:00:00.000Z",
    backup: async docs => {
      order.push("backup");
      assert.equal(docs.length, 1);
      assert.equal(docs[0].id, "lot57");
      assert.equal(docs[0].data.address, "Lot 57 Peony Lane");
    },
    write: async (id, patch) => {
      order.push("write");
      assert.equal(id, "lot57");
      assert.equal(patch.geo.source, "qld-globe");
      assert.equal(patch.geoStatus, "verified");
      assert.equal(patch.geo.query, "Lot 57 Peony Lane");
    },
  });
  assert.deepEqual(order, ["backup", "write"]);
  assert.equal(applied.wrote, 1);
});
