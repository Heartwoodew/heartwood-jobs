import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  HIDDEN_FEATURE_LIST, chatPushAllowed, civilNavHidden, civilNavLabel, invoiceAutomationAllowed,
  navGroupNextFlag, navGroupOpen, showHomeCrewMap, showReadyToInvoice,
} from "../../app/features/civil-mode.js";
import { describeRow, foremanBoardRows, jobOnRow, reassignBoard } from "../../app/features/foreman-dispatch.js";
import { sanitizeDirectory } from "../../app/features/foreman-people.js";
import { STARTER_CONTACTS, rosterPageHtml, sanitizeRosterEntry, startersToAdd } from "../../app/features/foreman-roster.js";
import {
  appendDiaryToNotes, brisbaneDate, diaryDocId, diaryHours, diaryPageHtml, diaryPeople, diarySummary, formatDiaryHours, sanitizeDiary,
} from "../../app/features/foreman-diary.js";
import { qaCsv, sanitizeQaRecord } from "../../app/features/foreman-qa.js";
import { runWorkedExamples } from "../../app/features/foreman/examples.js";
import { SWMS_AWAITING_TITLE, swmsLibraryEmpty, visibleSwmsIds } from "../../app/features/civil-safety.js";
import { staffViewHtml } from "../../app/features/staff-invites.js";
import {
  addressCacheKey, conditionFromSymbol, currentConditions, dayRainMm, fiveDayForecast, forecastAddressFrom,
  BRISBANE_PLACE, homeForecast, homeGeoCacheHit, homeWeatherCardHtml, MET_CREDIT, normalPlace, rainChanceFor, RAIN_MAP_TILES, reversePlaceUrl, WET_CHANCE, WIND_KMH, wxCacheState,
} from "../../app/features/site-weather.js";

const TODAY = "2026-12-02";

test("worked calculator examples match the hand calculations", () => {
  const failed = runWorkedExamples().filter(row => !row.ok);
  assert.deepEqual(failed, []);
});

test("foreman mode hides invoicing, inbox, clients, leave, capacity, quotes and chat", () => {
  for (const id of ["invoices", "inbox", "forward", "clients", "leave", "capacity", "quotes", "chat"]) {
    assert.equal(civilNavHidden(id, true), true, id);
    assert.equal(civilNavHidden(id, false), false, id);
  }
  assert.equal(civilNavHidden("dispatch", true), false);
  assert.equal(civilNavHidden("staff", true), false);
  assert.equal(civilNavLabel("staff", "Staff", true), "Subcontractors");
  assert.equal(civilNavLabel("staff", "Staff", false), "Staff");
  assert.equal(showHomeCrewMap(true), false);
  assert.equal(showReadyToInvoice(true), false);
  assert.equal(invoiceAutomationAllowed(true), false);
  assert.equal(chatPushAllowed(true), false);
  assert.equal(chatPushAllowed(false), true);
  const ids = HIDDEN_FEATURE_LIST.map(row => row.id);
  for (const id of ["invoices", "inbox", "forward", "clients", "leave", "capacity", "quotes", "chat", "home-map"]) {
    assert.ok(ids.includes(id), id);
  }
});

test("foreman mode does not add a new weather provider", () => {
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const weather = readFileSync(new URL("../../app/features/site-weather.js", import.meta.url), "utf8");
  assert.doesNotMatch(app, /open-meteo\.com|rainviewer\.com|weatherHomeHtml|weatherPageHtml/);
  assert.doesNotMatch(weather, /open-meteo\.com|rainviewer\.com/);
  assert.doesNotMatch(sw, /features\/foreman\/weather\.js|features\/foreman\/radar\.js/);
  assert.match(app, /site-weather\.js/);
  assert.match(app, /homeWeatherHtml/);
  assert.match(weather, /api\.met\.no/);
  assert.match(weather, /homeForecast/);
});

test("home forecast reports temperature, conditions, today's rain and a short summary", () => {
  const series = [
    {
      time: "2026-12-01T22:00:00Z",
      data: {
        instant: { details: { air_temperature: 24.4 } },
        next_1_hours: { summary: { symbol_code: "lightrain" }, details: { precipitation_amount: 1.2 } },
        next_6_hours: { summary: { symbol_code: "rain" }, details: { precipitation_amount: 9 } },
      },
    },
    {
      time: "2026-12-01T23:00:00Z",
      data: {
        instant: { details: { air_temperature: 23 } },
        next_1_hours: { summary: { symbol_code: "rain" }, details: { precipitation_amount: 2 } },
      },
    },
    {
      time: "2026-12-03T02:00:00Z",
      data: {
        instant: { details: { air_temperature: 26 } },
        next_1_hours: { summary: { symbol_code: "fair_day" }, details: { precipitation_amount: 0 } },
      },
    },
  ];
  const json = { properties: { timeseries: series } };
  const now = new Date("2026-12-01T22:00:00Z");
  const current = currentConditions(json, { now, today: "2026-12-02", timeZone: "Australia/Brisbane" });
  assert.equal(current.temperature, 24);
  assert.equal(current.symbol, "lightrain");
  assert.equal(current.condition, "Light rain");
  assert.equal(current.rainMm, 3.2);
  assert.equal(conditionFromSymbol("heavyrainshowers_day"), "Heavy showers");
  const blocks = [
    { time: "2026-12-01T20:00:00Z", data: { next_6_hours: { details: { precipitation_amount: 4 } } } },
    { time: "2026-12-01T21:00:00Z", data: { next_6_hours: { details: { precipitation_amount: 4 } } } },
    { time: "2026-12-02T02:00:00Z", data: { next_6_hours: { details: { precipitation_amount: 1 } } } },
  ];
  assert.equal(dayRainMm(blocks, { date: "2026-12-02", timeZone: "Australia/Brisbane" }), 5);
  const home = homeForecast(json, { now, today: "2026-12-02", timeZone: "Australia/Brisbane" });
  assert.equal(home.rainMm, 3.2);
  assert.match(home.summary, /Today: Rain, 3\.2 mm/);
  assert.match(home.summary, /Tomorrow: Fair, dry/);
  assert.equal(home.credit, MET_CREDIT);
  assert.doesNotMatch(home.summary, /\$|price|civcorp/i);
  const card = homeWeatherCardHtml(home);
  assert.match(card, /24°/);
  assert.match(card, /Forecast from MET Norway/);
  assert.match(card, /3\.2 mm rain today/);
  assert.doesNotMatch(card, /\$/);
  const hint = homeWeatherCardHtml(null, { hint: "Set the company address to show the forecast." });
  assert.match(hint, /Set the company address/);
  assert.doesNotMatch(hint, /\$|24°/);
});

test("the five-day home card shows rain, wind and notable days from MET Norway", () => {
  const series = [
    { time: "2026-12-05T20:00:00Z", data: { instant: { details: { air_temperature: 21, wind_speed: 5 } }, next_1_hours: { summary: { symbol_code: "cloudy" }, details: { precipitation_amount: 0 } } } },
    { time: "2026-12-05T23:00:00Z", data: { instant: { details: { air_temperature: 28, wind_speed: 12 } }, next_1_hours: { summary: { symbol_code: "heavyrain" }, details: { precipitation_amount: 2, probability_of_precipitation: 80 } } } },
    { time: "2026-12-06T04:00:00Z", data: { instant: { details: { air_temperature: 33, wind_speed: 8 } }, next_1_hours: { summary: { symbol_code: "heavyrainshowers_day" }, details: { precipitation_amount: 0 } } } },
    { time: "2026-12-06T16:00:00Z", data: { instant: { details: { air_temperature: 24, wind_speed: 3 } }, next_1_hours: { summary: { symbol_code: "clearsky_day" }, details: { precipitation_amount: 0 } } } },
    { time: "2026-12-07T02:00:00Z", data: { instant: { details: { air_temperature: 26, wind_speed: 5 } }, next_1_hours: { summary: { symbol_code: "fair_day" }, details: { precipitation_amount: 0 } } } },
    { time: "2026-12-07T06:00:00Z", data: { instant: { details: { air_temperature: 30, wind_speed: 4 } }, next_1_hours: { summary: { symbol_code: "fair_day" }, details: { precipitation_amount: 0 } } } },
  ];
  const forecast = fiveDayForecast({ properties: { timeseries: series } }, { today: "2026-12-06", timeZone: "Australia/Brisbane", now: new Date("2026-12-06T08:49:00Z") });
  assert.equal(forecast.days.length, 5);
  assert.equal(forecast.days[0].max, 33);
  assert.equal(forecast.days[0].min, 21);
  assert.equal(forecast.days[0].rainMm, 2);
  assert.equal(forecast.days[0].rainChance, 80);
  assert.equal(forecast.days[0].windKmh, 43);
  assert.equal(forecast.days[0].wet, true);
  assert.equal(forecast.days[0].windy, true);
  assert.equal(forecast.days[0].notable, true);
  assert.equal(forecast.days[1].wet, false);
  assert.equal(forecast.days[1].windy, false);
  assert.equal(forecast.credit, MET_CREDIT);
  const share = rainChanceFor([
    { data: { next_1_hours: { details: { precipitation_amount: 0.2 } } } },
    { data: { next_1_hours: { details: { precipitation_amount: 0 } } } },
  ]);
  assert.equal(share, 50);
  assert.equal(share >= WET_CHANCE, true);
  assert.equal(40 >= WIND_KMH, true);
  const card = homeWeatherCardHtml(forecast, { place: { lat: -27.47, lng: 153.03, label: "Brisbane" }, timeZone: "Australia/Brisbane" });
  assert.match(card, /Five-day forecast/);
  assert.match(card, /data-wx-refresh/);
  assert.match(card, /data-wx-place/);
  assert.match(card, /Brisbane/);
  assert.match(card, /Wet/);
  assert.match(card, /Wind/);
  assert.match(card, /33°/);
  assert.match(card, /80%/);
  assert.match(card, /43 km\/h/);
  assert.match(card, /data-wx-map/);
  assert.match(card, /NASA GIBS/);
  assert.doesNotMatch(card, /\$|price|open-meteo|rainviewer/i);
  assert.doesNotMatch(RAIN_MAP_TILES, /apikey|token/i);
  assert.match(RAIN_MAP_TILES, /gibs\.earthdata\.nasa\.gov/);
  assert.doesNotMatch(reversePlaceUrl(-27.47, 153.03), /apikey|token/i);
  assert.equal(normalPlace({ lat: "nope", lng: 1 }), null);
  assert.equal(normalPlace(BRISBANE_PLACE).label, "Brisbane");
  const fresh = wxCacheState({ at: Date.now(), forecast }, Date.now());
  assert.equal(fresh.stale, false);
  const old = wxCacheState({ at: Date.now() - 4 * 60 * 60 * 1000, forecast }, Date.now());
  assert.equal(old.stale, true);
  assert.equal(old.forecast.days.length, 5);
});

test("sidebar groups start collapsed unless this device opened them or they hold the current page", () => {
  assert.equal(navGroupOpen({}, "jobs", ["dispatch"], "home"), false);
  assert.equal(navGroupOpen({ jobs: true }, "jobs", ["dispatch"], "home"), false);
  assert.equal(navGroupOpen({ jobs: false }, "jobs", ["dispatch"], "home"), true);
  assert.equal(navGroupOpen({}, "jobs", ["dispatch", "jobs"], "jobs"), true);
  assert.equal(navGroupNextFlag({}, "jobs"), false);
  assert.equal(navGroupNextFlag({ jobs: true }, "jobs"), false);
  assert.equal(navGroupNextFlag({ jobs: false }, "jobs"), true);
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(app, /navGroupOpen\(ui\.navCol/);
  assert.match(app, /hwNavCol/);
});

test("the home card prefers the company settings address and invalidates a stale pin", () => {
  assert.equal(forecastAddressFrom("12 Yard St, Ipswich QLD", "1 Signup Rd"), "12 Yard St, Ipswich QLD");
  assert.equal(forecastAddressFrom("  ", "1 Signup Rd"), "1 Signup Rd");
  assert.equal(forecastAddressFrom("", ""), "");
  assert.equal(addressCacheKey(" 12  Yard St "), addressCacheKey("12 Yard St"));
  const old = { query: "1 Old St", lat: -27.5, lng: 152.9 };
  assert.equal(homeGeoCacheHit(old, "2 New St").hit, null);
  assert.equal(homeGeoCacheHit(old, "2 New St").stale, true);
  assert.equal(homeGeoCacheHit(old, "1 Old St").hit.lat, -27.5);
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const fn = app.slice(app.indexOf("function forecastAddress"), app.indexOf("function readHomeGeo"));
  assert.match(fn, /orgSettings\(\)\.address/);
  assert.ok(fn.indexOf("orgSettings().address") < fn.indexOf("companyRecord"));
  assert.doesNotMatch(fn, /getDoc|doc\(db/);
  const card = app.slice(app.indexOf("function forecastAddress"), app.indexOf("function homeBody"));
  assert.doesNotMatch(card, /setDoc|updateDoc|addDoc|civcorp/i);
  assert.match(card, /localStorage\.removeItem\(HOME_GEO_KEY\)/);
  assert.doesNotMatch(card, /if \(!admin\) return ""/);
  assert.match(card, /data-wx-refresh/);
  assert.match(card, /WX_PLACE_KEY/);
  assert.match(app, /homeWeatherHtml\(admin\)/);
  assert.match(app, /homeWeatherHtml\(false\)/);
  const save = app.slice(app.indexOf("const prevAddressKey"), app.indexOf("function masterView"));
  assert.match(save, /clearHomeGeo\(\)/);
  assert.equal((save.match(/clearHomeGeo\(\)/g) || []).length, 2);
});

test("staff stays Staff until foreman labels are passed", () => {
  const normal = staffViewHtml([], { origin: "https://app.callupapp.com.au" });
  assert.match(normal, /<h1>Staff<\/h1>/);
  assert.match(normal, /Invite staff/);
  const foreman = staffViewHtml([], {
    origin: "https://app.callupapp.com.au",
    labels: { title: "Subcontractors", invite: "Invite crew or a subcontractor", empty: "No crew or subcontractors yet.", removed: "Removed people" },
  });
  assert.match(foreman, /<h1>Subcontractors<\/h1>/);
  assert.doesNotMatch(foreman, /<h1>Staff<\/h1>/);
});

test("dispatch rows show name, trade and plant without tickets or rates", () => {
  const rows = foremanBoardRows(
    [{ uid: "crew1", name: "Sam", jobTitle: "Operator" }],
    [{ id: "acme", company: "Acme Pipes", trade: "Stormwater", plant: "Excavator" }],
    [{ uid: "crew1", personKind: "crew", trade: "Operator", plant: "Roller" }],
  );
  const sam = rows.find(row => row.uid === "crew1");
  const acme = rows.find(row => row.directoryId === "acme");
  assert.equal(describeRow(sam).line, "Crew · Operator · Roller");
  assert.equal(describeRow(acme).line, "Subcontractor · Stormwater · Excavator");
  assert.equal(jobOnRow(acme, [], ["acme"]), true);
  const moved = reassignBoard({
    names: ["Sam"], assigned: ["crew1"], subcontractorIds: [], fromKey: sam.key, toKey: acme.key, rows,
  });
  assert.deepEqual(moved.assignedNames, ["Acme Pipes"]);
  assert.deepEqual(moved.assigned, []);
  assert.deepEqual(moved.subcontractorIds, ["acme"]);
  assert.equal(moved.flag, undefined);
  const cleared = reassignBoard({ names: ["Acme Pipes"], assigned: [], subcontractorIds: ["acme"], fromKey: acme.key, toKey: "_none", rows });
  assert.deepEqual(cleared.assignedNames, []);
  assert.deepEqual(cleared.subcontractorIds, []);
  const saved = sanitizeDirectory({ company: "Acme", trade: "Pipes", plant: "Excavator", hourly: 90, qbccExpiry: "2026-01-01" });
  assert.equal(saved.hourly, undefined);
  assert.equal(saved.qbccExpiry, undefined);
  assert.equal(saved.trade, "Pipes");
});

test("a QA log exports CSV without prices", () => {
  const row = sanitizeQaRecord({
    logId: "dewatering", date: TODAY, companyId: "civ", jobId: "job1", uid: "alex",
    fields: { ph: "7.2", turbidity: "12", withinLimits: "yes" }, ticks: {}, notes: "Pad A",
  });
  const csv = qaCsv("dewatering", [row]);
  assert.match(csv, /7\.2/);
  assert.match(csv, /job1/);
  assert.doesNotMatch(csv, /\$|invoice|quote/i);
});

test("foreman SWMS catalogue starts empty and does not rewrite the Heartwood list", () => {
  assert.equal(swmsLibraryEmpty([]), true);
  assert.equal(SWMS_AWAITING_TITLE, "Awaiting employer SWMS");
  const swms = readFileSync(new URL("../../app/features/swms-sign.js", import.meta.url), "utf8");
  assert.match(swms, /Site cleaning/);
  assert.equal(visibleSwmsIds(["mobile-plant", "site-cleaning"], true).includes("site-cleaning"), false);
  assert.equal(visibleSwmsIds(["mobile-plant", "site-cleaning"], false).includes("site-cleaning"), true);
});

test("the shell version is the roster and diary shell", () => {
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v219-invoice-open/);
  assert.match(app, /callup-shell-v219-invoice-open/);
  assert.match(sw, /features\/foreman-dispatch\.js/);
  assert.match(sw, /features\/foreman-roster\.js/);
  assert.match(sw, /features\/foreman-diary\.js/);
  assert.match(app, /foremanBoardRows/);
  assert.doesNotMatch(app, /Expired ticket or insurance/);
});

test("starter contacts are first names only and the seed can be run again", () => {
  assert.deepEqual(STARTER_CONTACTS.map(row => row.name), ["Connor", "Nick", "Jack", "Ryan", "Angus"]);
  const added = startersToAdd([]);
  assert.equal(added.length, 5);
  assert.equal(added.find(row => row.name === "Connor").role, "Contract pipelayer");
  assert.equal(added.find(row => row.name === "Nick").company, "Civcorp");
  assert.equal(added.find(row => row.name === "Jack").company, "Ultimate Trim");
  assert.equal(added.find(row => row.name === "Angus").notes, "Ryan's leading hand");
  for (const row of added) {
    assert.equal(row.phone, "");
    assert.equal(row.email, undefined);
    assert.equal(row.uid, undefined);
  }
  assert.equal(startersToAdd(added).length, 0);
  assert.equal(startersToAdd([{ id: "other", name: "Nick" }]).some(row => row.name === "Nick"), false);
  const saved = sanitizeRosterEntry({ name: "Pat", role: "Labourer", email: "pat@site.test", uid: "abc", hourly: 40 });
  assert.equal(saved.email, undefined);
  assert.equal(saved.uid, undefined);
  assert.equal(saved.hourly, undefined);
  assert.equal(saved.name, "Pat");
  const empty = rosterPageHtml([]);
  assert.match(empty, /Add starter contacts/);
  assert.match(empty, /No login, no email and no invite/);
  assert.doesNotMatch(empty, /type="email"|Invite staff|mailto:/);
  const filled = rosterPageHtml(added);
  assert.doesNotMatch(filled, /Add starter contacts/);
  assert.match(filled, /Connor/);
  assert.match(filled, /Angus/);
  assert.match(filled, /Leading hand/);
});

test("roster contacts sit on the dispatch board and the allocation is kept", () => {
  const rows = foremanBoardRows(
    [{ uid: "crew1", name: "Sam", jobTitle: "Operator" }],
    [],
    [],
    [{ id: "starter-nick", name: "Nick", role: "Excavator operator", company: "Civcorp" }, { id: "dup", name: "Sam", role: "Spare" }],
  );
  const nick = rows.find(row => row.rosterId === "starter-nick");
  assert.equal(describeRow(nick).line, "Excavator operator · Civcorp");
  assert.equal(rows.some(row => row.rosterId === "dup"), false);
  assert.equal(jobOnRow(nick, [], [], ["starter-nick"]), true);
  const moved = reassignBoard({
    names: ["Sam"], assigned: ["crew1"], subcontractorIds: [], rosterIds: [], fromKey: "crew1", toKey: nick.key, rows,
  });
  assert.deepEqual(moved.assignedNames, ["Nick"]);
  assert.deepEqual(moved.assigned, []);
  assert.deepEqual(moved.rosterIds, ["starter-nick"]);
  const cleared = reassignBoard({ names: moved.assignedNames, assigned: [], subcontractorIds: [], rosterIds: moved.rosterIds, fromKey: nick.key, toKey: "_none", rows });
  assert.deepEqual(cleared.rosterIds, []);
  assert.deepEqual(cleared.assignedNames, []);
});

test("a daily diary calculates hours, lists roster staff and the foreman, and appends the report", () => {
  assert.equal(brisbaneDate(new Date("2026-12-01T14:30:00Z")), "2026-12-02");
  assert.equal(brisbaneDate(new Date("2026-12-01T13:30:00Z")), "2026-12-01");
  assert.equal(diaryDocId("job1", "2026-12-02"), "job1_2026-12-02");
  assert.equal(diaryDocId("", "2026-12-02"), "");
  assert.equal(diaryHours("07:00", "15:30", 30), 8);
  assert.equal(diaryHours("06:30", "15:00", 0), 8.5);
  assert.equal(diaryHours("07:00", "15:00", 30), 7.5);
  assert.equal(diaryHours("07:00", "", 0), null);
  assert.equal(diaryHours("15:00", "07:00", 0), null);
  assert.equal(formatDiaryHours(8), "8 hrs");
  const clean = sanitizeDiary({
    jobId: "job1", date: "2026-12-02", notes: "Building up level for slab T06–T15",
    rows: [{ name: "Connor", role: "Contract pipelayer", start: "06:30", finish: "15:00", breakMinutes: 0, did: "Laid pipe", email: "c@x.test" }],
  });
  assert.equal(clean.rows[0].email, undefined);
  const summary = diarySummary(clean);
  assert.match(summary, /^Daily report 2026-12-02/);
  assert.match(summary, /Connor – Contract pipelayer – 06:30–15:00 \(8\.5 hrs\) – Laid pipe/);
  assert.match(summary, /Building up level for slab T06–T15/);
  assert.equal(appendDiaryToNotes("Existing note", summary), "Existing note\n\n" + summary);
  assert.equal(appendDiaryToNotes("Existing note\n\n" + summary, summary), "Existing note\n\n" + summary);
  assert.match(appendDiaryToNotes("Existing note", summary), /^Existing note/);
  const people = diaryPeople(
    [{ id: "starter-nick", name: "Nick", role: "Excavator operator", company: "Civcorp" }, { id: "old", name: "Gone", archived: true }],
    [{ uid: "sam", name: "Sam", jobTitle: "Operator" }],
    [{ uid: "sam", trade: "Operator" }],
    { uid: "foreman", name: "Alex" },
  );
  assert.deepEqual(people.map(row => row.name), ["Nick", "Sam", "Alex"]);
  assert.equal(people[0].company, "Civcorp");
  const page = diaryPageHtml({
    jobs: [{ id: "job1", label: "#HW-CESW · Yard St" }],
    people,
    entry: { jobId: "job1", date: "2026-12-02", notes: "", rows: [{ name: "Nick", role: "Excavator operator", company: "Civcorp", start: "07:00", finish: "15:30", breakMinutes: 30, did: "Trim" }] },
  });
  assert.match(page, /#HW-CESW/);
  assert.match(page, /type="time"/);
  assert.match(page, /Copy as text/);
  assert.match(page, /Save to job notes/);
  assert.match(page, /value="2026-12-02"/);
  assert.doesNotMatch(page, /type="email"|Invite staff/);
});
