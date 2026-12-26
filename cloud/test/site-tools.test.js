import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatMeasure, pathMetres, ringAreaSqm } from "../../app/features/site-measure.js";
import { straightRuns } from "../../app/features/site-routes.js";
import { daytimeRainMm, rainHelpText, rainLabel, summariseForecast, asksAboutRain, forecastUrl } from "../../app/features/site-weather.js";
import { COPERNICUS_CREDIT, lotBox, pickScene, searchBody } from "../../app/features/site-satellite.js";
import { imageryTileAt } from "../../app/features/qld-globe.js";

const square = [
  { lat: -27.678, lng: 152.759 },
  { lat: -27.678, lng: 152.760 },
  { lat: -27.677, lng: 152.760 },
  { lat: -27.677, lng: 152.759 },
];

test("measure reports length and area without a price", () => {
  const two = pathMetres(square.slice(0, 2));
  assert.ok(two > 80 && two < 120);
  const area = ringAreaSqm(square);
  assert.ok(area > 8000 && area < 14000);
  const text = formatMeasure(square);
  assert.match(text, /m/);
  assert.match(text, /ha|m²/);
  assert.doesNotMatch(text, /\$/);
  const us = formatMeasure(square, "US");
  assert.match(us, /ft|mi/);
  assert.match(us, /ac|ft²/);
  assert.doesNotMatch(us, /\bkm\b|\bha\b|m²/);
});

test("today's runs join pinned stops in time order and skip a changed address", () => {
  const runs = straightRuns([
    { id: "b", address: "60 Peony Lane", time: "09:00", assignedNames: ["Pat"], geo: { lat: -27.68, lng: 152.76, query: "60 Peony Lane" } },
    { id: "a", address: "61 Peony Lane", time: "07:00", assignedNames: ["Pat"], geo: { lat: -27.67, lng: 152.76, query: "61 Peony Lane" } },
    { id: "c", address: "Old", time: "08:00", assignedNames: ["Pat"], geo: { lat: -27.66, lng: 152.76, query: "somewhere else" } },
    { id: "d", address: "Alone", time: "08:00", assignedNames: ["Sam"], geo: { lat: -27.65, lng: 152.7, query: "Alone" } },
  ]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].name, "Pat");
  assert.deepEqual(runs[0].stops.map(s => s.id), ["a", "b"]);
});

test("daytime rain flags a wet job and the help answer has no prices", () => {
  const series = [
    { time: "2026-12-01T22:00:00Z", data: { next_1_hours: { details: { precipitation_amount: 3 } } } },
    { time: "2026-12-01T23:00:00Z", data: { next_1_hours: { details: { precipitation_amount: 6 } } } },
    { time: "2026-12-01T10:00:00Z", data: { next_1_hours: { details: { precipitation_amount: 20 } } } },
  ];
  const mm = daytimeRainMm(series, { date: "2026-12-02", timeZone: "Australia/Brisbane" });
  assert.equal(mm, 9);
  assert.equal(rainLabel(mm).flag, "out");
  assert.equal(summariseForecast({ properties: { timeseries: series } }, { date: "2026-12-02" }).flag, "out");
  assert.equal(asksAboutRain("which of tomorrow's jobs are in the rain?"), true);
  assert.equal(asksAboutRain("how do I add a job?"), false);
  const jobs = [
    { date: "2026-12-02", label: "60 Peony Lane", flag: "out", text: "Likely rained out · 9 mm", assigned: ["crew1"], address: "60 Peony Lane" },
    { date: "2026-12-02", label: "1 William Street", flag: "dry", text: "Dry", assigned: ["crew1"] },
    { date: "2026-12-01", label: "Today", flag: "out", text: "Likely rained out · 9 mm", assigned: ["crew1"] },
  ];
  const office = rainHelpText({ question: "which of tomorrow's jobs are in the rain?", jobs, today: "2026-12-01", office: true });
  assert.match(office, /60 Peony Lane/);
  assert.doesNotMatch(office, /William Street|\$|price/);
  const crew = rainHelpText({ question: "which of tomorrow's jobs are in the rain?", jobs, today: "2026-12-01", office: false, uid: "other" });
  assert.match(crew, /None of those jobs|Queensland pin/);
  assert.doesNotMatch(forecastUrl(-27.68, 152.76), /apikey|token/i);
  assert.match(forecastUrl(-27.68, 152.76), /api\.met\.no/);
});

test("Sentinel search uses the lot box and the newest clear scene", () => {
  const box = lotBox(-27.678, 152.76, [[[-27.679, 152.759], [-27.677, 152.759], [-27.677, 152.761]]]);
  assert.ok(box.west < 152.759 && box.east > 152.761);
  const body = searchBody(box);
  assert.deepEqual(body.collections, ["sentinel-2-l2a"]);
  assert.equal(body.query["eo:cloud_cover"].lt, 40);
  const scene = pickScene({ features: [
    { id: "old", properties: { datetime: "2026-10-01T00:00:00Z", "eo:cloud_cover": 5 }, assets: { thumbnail: { href: "https://example.com/old.jpg" } } },
    { id: "new-cloud", properties: { datetime: "2026-11-09T00:00:00Z", "eo:cloud_cover": 80 }, assets: { thumbnail: { href: "https://example.com/cloud.jpg" } } },
    { id: "new", properties: { datetime: "2026-11-09T00:04:00Z", "eo:cloud_cover": 4 }, assets: { thumbnail: { href: "https://example.com/new.jpg" } } },
  ]});
  assert.equal(scene.id, "new");
  assert.equal(scene.datetime, "2026-11-09");
  assert.equal(COPERNICUS_CREDIT, "Contains modified Copernicus Sentinel data");
  assert.match(imageryTileAt(-27.677817, 152.759898, 18), /LatestStateProgram_AllUsers\/ImageServer\/tile\/18\//);
});

test("the shell is v199 and the new tools are precached, not the tile hosts", () => {
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const help = readFileSync(new URL("../../app/features/help.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v229-launch-first-5/);
  for (const file of ["site-measure.js", "site-routes.js", "site-weather.js", "site-satellite.js"]) {
    assert.match(sw, new RegExp("features/" + file.replace(".", "\\.")));
  }
  assert.doesNotMatch(sw, /api\.met\.no|earth-search|elevation-tiles/);
  assert.match(app, /id="dayruns"/);
  assert.match(app, /data-qld-measure/);
  assert.match(app, /aerialThumbHtml/);
  assert.match(app, /function jobTabList\(site\)/);
  assert.match(app, /data-jtab="site"/);
  assert.doesNotMatch(app.slice(app.indexOf("function renderOpDetail"), app.indexOf("const logEntry")), /data-qld-3d|drawTerrain/);
  assert.match(help, /asksAboutRain/);
  assert.match(help, /not by helperAsk/);
  assert.match(app, /No recent clear Weather onsite scene for this lot\./);
  assert.match(app, /Weather onsite \$\{scene\.datetime\} · \$\{scene\.cloud\}% cloud\. \$\{COPERNICUS_CREDIT\}\./);
  assert.match(app, /Weather onsite is unavailable\. The aerial photo is still there\./);
  assert.doesNotMatch(app, /Latest Sentinel-2|Sentinel-2 \$\{scene|Sentinel-2 is unavailable|No recent clear Sentinel-2/);
});
