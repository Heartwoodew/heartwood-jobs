import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ESTIMATE_NOTE, ORS_CREDIT, ROUTE_CHOICE, bestRouteHtml, canPlanRoute, chooseTipGap, crewRoute, decorateGaps, estimateNote, formatKm, rankDumpSites, wasteForGap,
  endTipGap, fetchRoadCosts, fetchRoadLine, googleMapsDirUrl, jobsForRoute, placeTip, planDayRoute, routePoint, stopFromJob, straightLeg,
} from "../../app/features/best-route.js";
import { DUMP_NAME_HINTS, cleanDumpSite, importDumpSites, seedDumpSites, wasteTypeForJob } from "../../app/features/dump-sites.js";
import { crewDayNote, crewMapModel, jobKindLabel } from "../../app/features/live-location.js";

const geo = (lat, lng, source = "nominatim") => ({ lat, lng, query: "", source });

function job(partial) {
  const address = partial.address || "1 Creek Rd, Chuwar";
  const g = partial.geo === null ? null : { ...(partial.geo || geo(-27.5, 152.9)), query: partial.geo && partial.geo.query != null ? partial.geo.query : address };
  return {
    id: partial.id,
    date: partial.date || "2026-12-01",
    status: partial.status || "Scheduled",
    address,
    client: partial.client || "Orbit",
    time: partial.time || "",
    timeSource: partial.timeSource || "",
    type: partial.type || "clean",
    assigned: partial.assigned || [],
    assignedNames: partial.assignedNames || [],
    geo: g,
    invoiceAmount: 8800,
    poAmount: 1200,
  };
}

function costOf(points) {
  const byId = new Map(points.map(p => [p.id, p]));
  return (a, b) => straightLeg(byId.get(a), byId.get(b));
}

test("a verified QLD Globe pin wins, a matching geocode is used, and a stale pin is not on the route", () => {
  const verified = routePoint({
    address: "10 Oak St",
    geo: { lat: -27.4, lng: 152.8, query: "10 Oak St", source: "qld-globe" },
  });
  assert.equal(verified.source, "qld-globe");
  assert.equal(verified.lat, -27.4);
  const coded = routePoint({
    address: "10 Oak St",
    geo: { lat: -27.41, lng: 152.81, query: "10 Oak St", source: "nominatim" },
  });
  assert.equal(coded.source, "nominatim");
  assert.equal(routePoint({
    address: "10 Oak St",
    geo: { lat: -27.4, lng: 152.8, query: "9 Other St", source: "qld-globe" },
  }), null);
  assert.equal(routePoint({ address: "10 Oak St" }), null);
  const stop = stopFromJob({
    id: "lot",
    address: "Lot 63 (54) Peony Lane, Suburb",
    geo: { lat: -27.68, lng: 152.76, query: "Lot 63 (54) Peony Lane, Suburb", source: "manual", lot: "63", plan: "SP1", lotPlan: "63SP1" },
  });
  assert.equal(stop.source, "manual");
  assert.match(stop.label, /Lot 63 on SP1/);
  const maps = googleMapsDirUrl([stop, { lat: -27.5, lng: 153 }]);
  assert.match(maps.url, /origin=-27\.680000%2C152\.760000|origin=-27\.680000,152\.760000/);
  assert.doesNotMatch(decodeURIComponent(maps.url), /Peony/);
});

test("timed jobs keep time order and an anytime job slots into the shorter gap", () => {
  const stops = [
    { id: "early", lat: -27.60, lng: 153, label: "Early", time: "08:00", timed: true },
    { id: "late", lat: -27.40, lng: 153, label: "Late", time: "15:00", timed: true },
    { id: "any", lat: -27.50, lng: 153, label: "Any", time: "", timed: false },
  ];
  const plan = planDayRoute({
    stops,
    base: { lat: -27.62, lng: 153, address: "208-220 Holdsworth Rd, Chuwar QLD 4306" },
    cost: costOf([{ id: "base", lat: -27.62, lng: 153 }, ...stops]),
    estimate: true,
  });
  assert.deepEqual(plan.orderIds, ["early", "any", "late"]);
  assert.equal(plan.hasBase, true);
  assert.equal(plan.baseHint, "");
  assert.ok(plan.total.minutes > 0);
  assert.ok(plan.total.km > 0);
  assert.equal(plan.legs.every(leg => leg.estimate), true);
});

test("with no base the route starts at a job and says to set a company address", () => {
  const stops = [
    { id: "a", lat: -27.6, lng: 153.1, label: "A", timed: false },
    { id: "b", lat: -27.5, lng: 153.2, label: "B", timed: false },
  ];
  const plan = planDayRoute({ stops, base: null, estimate: true });
  assert.equal(plan.hasBase, false);
  assert.match(plan.baseHint, /Company settings/);
  assert.equal(plan.sequence[0].role, "job");
  assert.equal(plan.sequence.some(s => s.role === "base"), false);
});

test("the person filter keeps one crew member's jobs", () => {
  const rows = [
    job({ id: "a", assigned: ["pat"], assignedNames: ["Pat"] }),
    job({ id: "b", assigned: ["sam"], assignedNames: ["Sam"] }),
    job({ id: "c", assigned: [], assignedNames: [] }),
    job({ id: "d", date: "2026-12-02", assigned: ["pat"], assignedNames: ["Pat"] }),
    job({ id: "x", status: "Cancelled", assigned: ["pat"], assignedNames: ["Pat"] }),
  ];
  assert.deepEqual(jobsForRoute(rows, "2026-12-01", { mode: "one", uid: "pat", name: "Pat" }).map(j => j.id), ["a"]);
  assert.deepEqual(jobsForRoute(rows, "2026-12-01", { mode: "none" }).map(j => j.id), ["c"]);
  assert.equal(jobsForRoute(rows, "2026-12-01", "all").some(j => j.id === "x"), false);
});

test("a tip-off goes between jobs, defaults to the cheapest gap, and the end of the day is explicit", () => {
  const stops = [
    { id: "a", lat: -27.60, lng: 153, label: "A", timed: true, time: "08:00" },
    { id: "b", lat: -27.50, lng: 153, label: "B", timed: true, time: "10:00" },
    { id: "c", lat: -27.00, lng: 153, label: "C", timed: true, time: "14:00" },
  ];
  const tip = { id: "tip", lat: -26.95, lng: 153, name: "Veolia Wattleglen" };
  const points = [{ id: "base", lat: -27.7, lng: 153 }, ...stops, tip, { ...tip, id: "tip2" }];
  const raw = costOf(points);
  const cost = (a, b) => raw(String(a).split("@")[0], String(b).split("@")[0]);
  const plan = planDayRoute({ stops, base: { lat: -27.7, lng: 153, address: "Yard" }, cost, estimate: true });
  const best = chooseTipGap(plan.orderIds, tip.id, cost);
  assert.equal(best.end, false);
  assert.equal(best.afterId, "b");
  const end = endTipGap(plan.orderIds, "base");
  const endAdd = straightLeg(stops[2], tip);
  const between = best.added;
  assert.ok(endAdd.metres < between.metres);
  const placed = placeTip([], plan.orderIds, tip, best);
  assert.equal(placed.ok, true);
  assert.equal(placed.tips[0].end, false);
  const again = placeTip(placed.tips, plan.orderIds, { ...tip, id: "tip2" }, best);
  assert.equal(again.ok, false);
  const ended = placeTip(placed.tips, plan.orderIds, { ...tip, id: "tip2" }, end);
  assert.equal(ended.ok, true);
  assert.equal(ended.tips.filter(t => t.end).length, 1);
  const first = placeTip([], plan.orderIds, tip, { afterId: "c", end: false });
  assert.equal(first.ok, false);
  assert.match(first.reason, /between two jobs/);
  const withTips = planDayRoute({
    stops, base: { lat: -27.7, lng: 153, address: "Yard" }, cost, estimate: true, tips: ended.tips,
  });
  const roles = withTips.sequence.map(s => s.role);
  assert.equal(roles[0], "base");
  assert.ok(roles.indexOf("tip") > 1);
  assert.equal(roles.filter(r => r === "tip").length, 2);
  const shown = withTips.tips.find(t => !t.end);
  assert.ok(shown.detourMinutes >= 0);
  assert.ok(shown.detourKm > 0);
  assert.match(shown.gapLabel, /After/);
  const maps = googleMapsDirUrl(withTips.sequence);
  const url = decodeURIComponent(maps.url);
  assert.match(url, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=/);
  assert.match(url, /destination=/);
  assert.match(url, /waypoints=/);
  assert.match(url, /travelmode=driving/);
  assert.match(url, /-26\.950000,153\.000000/);
  assert.doesNotMatch(url, /Oak|Peony|address/i);
  const gaps = decorateGaps(withTips, tip, cost);
  assert.equal(gaps[0].best, true);
  assert.equal(gaps[gaps.length - 1].end, true);
  assert.match(gaps[0].label, /adds/);
});

test("OpenRouteService is the commercial road source and a failed proxy becomes a straight-line estimate", async () => {
  assert.match(ROUTE_CHOICE, /commercial use/);
  assert.match(ROUTE_CHOICE, /OSRM demo is not used/);
  assert.match(ROUTE_CHOICE, /key is not in the app/);
  assert.match(ORS_CREDIT, /openrouteservice\.org by HeiGIT/);
  assert.match(ORS_CREDIT, /OpenStreetMap contributors/);
  assert.match(ORS_CREDIT, /CC BY-SA 4\.0/);
  const points = [{ lat: -27.6, lng: 153 }, { lat: -27.5, lng: 153.1 }];
  const ids = ["base", "a"];
  const straight = await fetchRoadCosts(points, ids);
  assert.equal(straight.estimate, true);
  assert.equal(straight.source, "straight-line");
  assert.match(ESTIMATE_NOTE, /Straight-line estimate/);
  assert.equal(formatKm(10, "AU"), "10.0 km");
  assert.match(formatKm(10, "US"), /mi/);
  assert.match(estimateNote("US"), /25 mph/);
  assert.match(estimateNote("AU"), /40 km\/h/);
  const calls = [];
  const proxy = async payload => {
    calls.push(payload);
    if (payload.kind !== "matrix") throw new Error("kind");
    return { durations: [[0, 600], [600, 0]], distances: [[0, 8000], [8000, 0]] };
  };
  const road = await fetchRoadCosts(points, ids, { proxy });
  assert.equal(road.estimate, false);
  assert.equal(road.source, "openrouteservice");
  assert.equal(road.cost("base", "a").metres, 8000);
  assert.equal(calls[0].profile, "driving-car");
  assert.deepEqual(calls[0].locations[0], [153, -27.6]);
  assert.equal(JSON.stringify(calls).includes("orsApiKey"), false);
  const failed = await fetchRoadCosts(points, ids, { proxy: async () => { throw new Error("down"); } });
  assert.equal(failed.estimate, true);
  assert.equal(failed.source, "straight-line");
  assert.equal(failed.cost("base", "a").estimate, true);
  const line = await fetchRoadLine(points, {
    proxy: async payload => {
      assert.equal(payload.kind, "directions");
      return { features: [{ geometry: { coordinates: [[153, -27.6], [153.05, -27.55], [153.1, -27.5]] } }] };
    },
  });
  assert.deepEqual(line[0], [-27.6, 153]);
  assert.equal(await fetchRoadLine(points, { proxy: async () => { throw new Error("down"); } }), null);
  const credited = bestRouteHtml({ estimate: false, plan: { sequence: [], legs: [], total: {} } });
  assert.match(credited, /openrouteservice\.org by HeiGIT/);
  assert.match(credited, /CC BY-SA 4\.0/);
});

test("the route panel has no prices, numbers the stops, and offers Google Maps", () => {
  const plan = planDayRoute({
    stops: [
      stopFromJob(job({ id: "a", time: "09:00", timeSource: "manual", client: "Silkwood", type: "clean", geo: { lat: -27.55, lng: 152.95, source: "nominatim" } })),
      stopFromJob(job({ id: "b", client: "Dixon", type: "spoil", geo: { lat: -27.45, lng: 153.05, source: "nominatim" } })),
    ],
    base: { lat: -27.62, lng: 152.9, address: "208-220 Holdsworth Rd, Chuwar QLD 4306" },
    estimate: true,
  });
  const panel = {
    date: "2026-12-01",
    dateLabel: "Tue 1 Dec",
    people: [{ id: "all", name: "All" }, { id: "pat", name: "Pat" }],
    person: "all",
    hasBase: true,
    returnToBase: false,
    estimate: true,
    plan,
    skipped: [{ id: "c", label: "9 Bare St" }],
    sites: [{ id: "d123456", name: "Remondis" }],
    gaps: plan.gaps,
    canEditSites: true,
    hints: DUMP_NAME_HINTS,
  };
  const html = bestRouteHtml(panel);
  assert.match(html, /Best route/);
  assert.match(html, /1 ·/);
  assert.match(html, /Not on route: 9 Bare St/);
  assert.match(html, /Open in Google Maps/);
  assert.match(html, /Add tip-off/);
  assert.match(html, /Add site/);
  assert.match(html, /Veolia Wattleglen/);
  assert.match(html, /Straight-line estimate/);
  assert.doesNotMatch(html, /\$|tip fee|price|GST|8800|1200/i);
  assert.equal(canPlanRoute({ role: "admin" }), true);
  assert.equal(canPlanRoute({ role: "supervisor" }), true);
  assert.equal(canPlanRoute({ role: "manager" }), true);
  assert.equal(canPlanRoute({ role: "operator" }), true);
  assert.equal(canPlanRoute({ role: "labourer" }), true);
  assert.equal(canPlanRoute(null), false);
  assert.equal(crewRoute({ role: "operator" }), true);
  assert.equal(crewRoute({ role: "labourer" }), true);
  assert.equal(crewRoute({ role: "admin", staffRole: "operator" }), false);
  const crewHtml = bestRouteHtml({ ...panel, locked: true, people: [{ id: "all", name: "All" }, { id: "sam", name: "Sam" }] });
  assert.match(crewHtml, /Your jobs for this day/);
  assert.match(crewHtml, /Open in Google Maps/);
  assert.doesNotMatch(crewHtml, /id="bestwho"|All|Sam/);
  assert.doesNotMatch(crewHtml, /\$|tip fee|price|GST/i);
});

test("tip sites are not seeded, reject money, and crew can read them while only an admin writes", () => {
  assert.deepEqual(seedDumpSites(), []);
  assert.ok(DUMP_NAME_HINTS.includes("Veolia Wattleglen"));
  assert.ok(DUMP_NAME_HINTS.includes("Remondis"));
  const bad = cleanDumpSite({ name: "Remondis", address: "1 Tip Rd", lat: -27.6, lng: 152.8, tipFee: 40 });
  assert.equal(bad.ok, false);
  const good = cleanDumpSite({ name: "Remondis", address: "1 Tip Rd, Ipswich", lat: -27.6, lng: 152.8, source: "qld-globe" });
  assert.equal(good.ok, true);
  assert.equal(good.data.tipFee, undefined);
  assert.equal(good.data.source, "qld-globe");
  const rules = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
  const block = rules.slice(rules.indexOf("match /companies/{companyId}/dumpSites/{siteId}"));
  assert.ok(block.length > 100);
  assert.match(block, /allow get, list: if dumpRead\(\)/);
  assert.match(block, /allow create, update: if dumpWrite\(\)/);
  assert.match(block, /"supervisor"/);
  assert.match(block, /profile\(\)\.get\("role", ""\) == "admin"/);
  assert.match(block, /tipFee/);
  assert.match(block, /"operator", "labourer"/);
  assert.match(block, /clean-fill/);
  const write = block.slice(block.indexOf("function dumpWrite"), block.indexOf("allow get"));
  assert.match(write, /== "admin"/);
  assert.doesNotMatch(write, /"operator"|"labourer"/);
});

test("the closest dump site is suggested, and a spoil job hides a concrete-only site", () => {
  assert.equal(wasteTypeForJob({ type: "clean", kind: "Site clean" }), "");
  assert.equal(wasteTypeForJob({ type: "spoil", kind: "Spoil removal" }), "spoil");
  assert.equal(wasteTypeForJob({ type: "cc-floor", kind: "Floor sawing" }), "concrete");
  const stops = [
    { id: "a", lat: -27.6, lng: 153, label: "A", role: "job", type: "spoil", kind: "Spoil removal" },
    { id: "b", lat: -27.5, lng: 153, label: "B", role: "job", type: "clean", kind: "Site clean" },
  ];
  const plan = planDayRoute({ stops, base: null, estimate: true });
  const gap = plan.gaps.find(row => row.afterId === "a");
  assert.ok(gap);
  assert.equal(wasteForGap(plan, gap), "spoil");
  const near = { id: "dNearSite01", name: "Near", lat: -27.55, lng: 153, accepts: ["spoil"], hours: "Mon–Fri 6:30–17:00" };
  const far = { id: "dFarSite001", name: "Far", lat: -27.2, lng: 153, accepts: ["spoil", "mixed"], hours: "" };
  const concrete = { id: "dConcSite01", name: "Concrete only", lat: -27.54, lng: 153, accepts: ["concrete"], hours: "" };
  const cost = (a, b) => straightLeg(
    [stops[0], stops[1], near, far, concrete].find(row => row.id === String(a).split("@")[0]),
    [stops[0], stops[1], near, far, concrete].find(row => row.id === String(b).split("@")[0]),
  );
  const ranked = rankDumpSites([far, concrete, near], gap, cost, "spoil");
  assert.deepEqual(ranked.sites.map(row => row.name), ["Near", "Far"]);
  assert.equal(ranked.sites[0].best, true);
  assert.ok(ranked.sites[0].minutes <= ranked.sites[1].minutes);
  assert.equal(ranked.widened, false);
  const none = rankDumpSites([concrete], gap, cost, "spoil");
  assert.equal(none.widened, true);
  assert.equal(none.sites[0].name, "Concrete only");
  const imported = importDumpSites([
    { id: "dSeedSite01", name: "Remondis", address: "1 Tip Rd", lat: -27.6, lng: 152.8, accepts: ["spoil", "nope"], hours: "Mon–Fri 7–4" },
    { name: "No pin" },
    { name: "Priced", address: "2 Tip Rd", lat: -27.6, lng: 152.8, tipFee: 12 },
  ], "heartwood");
  assert.equal(imported.sites.length, 1);
  assert.deepEqual(imported.sites[0].accepts, ["spoil"]);
  assert.equal(imported.sites[0].hours, "Mon–Fri 7–4");
  assert.equal(imported.skipped.length, 2);
  const shown = bestRouteHtml({
    plan, estimate: true, hasBase: false, sites: ranked.sites, ranked: ranked.sites, siteId: ranked.sites[0].id,
    gaps: plan.gaps, siteNote: "Showing sites that take Spoil.",
  });
  assert.match(shown, /Near · adds/);
  assert.match(shown, /best/);
  assert.match(shown, /Mon–Fri 6:30–17:00/);
  assert.match(shown, /Far · adds/);
  assert.doesNotMatch(shown, /\$|tip fee|price/i);
});

test("the home map day keeps builder job pins, short type labels, and hides other people's jobs from crew", () => {
  assert.equal(jobKindLabel({ type: "clean" }, () => "Site clean"), "Site clean");
  assert.equal(jobKindLabel({ types: ["cc-floor"] }, () => "Concrete cutting and grinding"), "Concrete cutting…");
  const jobs = [
    { id: "mine", date: "2026-12-02", status: "Scheduled", client: "Orbit", address: "10 Creek Rd", type: "clean", assigned: ["crew1"], invoiceAmount: 8800, geo: { lat: -27.48, lng: 153.03, query: "10 Creek Rd" } },
    { id: "other", date: "2026-12-02", status: "Scheduled", client: "Dixon", address: "2 Hill St", type: "spoil", assigned: ["boss"], poAmount: 500, geo: { lat: -27.49, lng: 153.04, query: "2 Hill St" } },
  ];
  const locations = [{ uid: "pat", name: "Pat", clockedOn: true, sharing: "gps", lat: -27.6, lng: 153, updatedAt: "2026-12-01T01:00:00Z" }];
  const otherDay = crewMapModel({
    locations, jobs, today: "2026-12-01", day: "2026-12-02", now: new Date("2026-12-01T02:00:00Z"),
    viewer: { uid: "crew1", role: "operator", name: "Ada" },
    kindLookup: id => (id === "clean" ? "Site clean" : "Spoil removal"),
  });
  assert.equal(otherDay.liveDay, false);
  assert.equal(otherDay.people[0].muted, true);
  assert.equal(otherDay.people[0].lat, -27.6);
  assert.deepEqual(otherDay.jobs.map(j => j.id), ["mine"]);
  assert.equal(otherDay.jobs[0].kind, "Site clean");
  assert.equal(otherDay.jobs[0].invoiceAmount, undefined);
  assert.match(crewDayNote(otherDay), /grey/);
  assert.doesNotMatch(JSON.stringify(otherDay), /8800|500|\$|poAmount|invoiceAmount/);
  const today = crewMapModel({
    locations, jobs: jobs.map(j => ({ ...j, date: "2026-12-01" })), today: "2026-12-01",
    viewer: { uid: "admin1", role: "admin" },
    kindLookup: () => "Site clean",
  });
  assert.equal(today.liveDay, true);
  assert.equal(today.people[0].muted, false);
  assert.equal(today.jobs.length, 2);
});

test("the shell is callup-shell-v229-launch-first-5 and the dispatch board grows the route button", () => {
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v229-launch-first-5/);
  assert.match(sw, /features\/best-route\.js/);
  assert.match(sw, /features\/dump-sites\.js/);
  assert.match(app, /id="bestroute">Best route/);
  assert.match(app, /id="maproute">Best route/);
  const today = app.slice(app.indexOf('ui.opTab === "today"'), app.indexOf('opTabs("today")'));
  assert.match(today, /id="bestroute">Best route/);
  assert.match(app, /data-best-day/);
  assert.match(app, /id="crewday"/);
  assert.match(app, /job-type-tag/);
  assert.match(app, /canPlanRoute\(me\)/);
  assert.doesNotMatch(app.slice(app.indexOf("function paintBestRoute"), app.indexOf("function bindBestSheet")), /\$\{[^}]*amount/);
});
