// Best driving path for one day on the dispatch board. View only.
// Job dates, times and order are not written.
//
// Road times and the road line use OpenRouteService (HeiGIT) when
// routeConfig.orsApiKey is set. HeiGIT's Standard plan allows commercial
// use. Results are CC BY-SA 4.0:
//   © openrouteservice by HeiGIT · data © OpenStreetMap contributors
//   https://openrouteservice.org
// The public OSRM demo (router.project-osrm.org) is not called. That server
// is a demo and is not licensed for commercial use. Quote travel and
// Optimise order still use it; this screen does not.
// With no key, or if OpenRouteService does not answer, distances are a
// straight-line estimate at 40 km/h and the map says so.
// Nothing in this file reads or prints a price.

import { wasteTypeForJob } from "./dump-sites.js";
import { isManualStart, normaliseTime } from "./dispatch-times.js";
import { haversineMetres } from "./live-location.js";
import { qldVerifiedPoint } from "./qld-globe.js";
import { resolveConfig } from "./route-order.js";

export const ESTIMATE_KMH = 40;
export const ESTIMATE_NOTE = "Straight-line estimate, not a road route. Minutes assume 40 km/h.";
export const ORS_CREDIT = "© openrouteservice by HeiGIT · data © OpenStreetMap contributors";
export const ROUTE_CHOICE = "Road times use OpenRouteService when a key is set. HeiGIT's Standard plan allows commercial use and the results are CC BY-SA 4.0. The public OSRM demo is not used here. With no key, or if OpenRouteService does not answer, the line and the times are a straight-line estimate.";
export const MAPS_WAYPOINT_LIMIT = 9;

const ROUTE_ROLES = new Set(["admin", "manager", "supervisor", "operator", "labourer"]);
const OFFICE = new Set(["admin", "manager", "supervisor"]);

export function canPlanRoute(me) {
  if (!me) return false;
  const role = String(me.staffRole || me.role || "");
  const top = String(me.role || "");
  return ROUTE_ROLES.has(role) || ROUTE_ROLES.has(top);
}

/** Crew plan only the jobs assigned to them. Office can choose All or one person. */
export function crewRoute(me) {
  if (!me) return false;
  const top = String(me.role || "");
  if (OFFICE.has(top)) return false;
  const role = String(me.staffRole || top);
  return role === "operator" || role === "labourer";
}

function norm(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Verified QLD Globe pin when the address still matches, otherwise a stored geocode. */
export function routePoint(job) {
  const verified = qldVerifiedPoint(job);
  if (verified) return { lat: verified.lat, lng: verified.lng, source: "qld-globe" };
  const g = job && job.geo;
  if (!g || g.lat == null || g.lng == null) return null;
  const addr = norm(job.address);
  const query = norm(g.query || "");
  if (!addr || query !== addr) return null;
  const lat = +g.lat, lng = +g.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, source: String(g.source || "geocode") };
}

export function jobsForRoute(jobs, date, person) {
  const spec = !person || person === "all" || person.mode === "all" ? { mode: "all" } : person;
  const mode = spec.mode || "one";
  return (jobs || []).filter(job => {
    if (!job || job.date !== date) return false;
    if (job.status === "Cancelled" || job.sm8Status === "Unsuccessful") return false;
    if (mode === "all") return true;
    const ids = Array.isArray(job.assigned) ? job.assigned : [];
    const names = (Array.isArray(job.assignedNames) ? job.assignedNames : []).map(n => norm(n));
    if (mode === "none") return !ids.length && !names.length;
    if (spec.uid && ids.includes(spec.uid)) return true;
    const name = norm(spec.name);
    return !!(name && names.includes(name));
  });
}

export function stopFromJob(job) {
  const point = routePoint(job);
  if (!point) return null;
  const address = String(job.address || "").replace(/\s+/g, " ").trim();
  const bits = address.split(",").map(s => s.trim()).filter(Boolean);
  return {
    id: String(job.id),
    lat: point.lat,
    lng: point.lng,
    source: point.source,
    label: bits[0] || address || String(job.client || "Job"),
    client: String(job.client || ""),
    kind: String(job.kind || ""),
    type: String(job.type || ""),
    types: Array.isArray(job.types) ? job.types.map(item => String(item || "")) : [],
    time: normaliseTime(job.time),
    timed: isManualStart(job),
    address,
  };
}

function pointOf(id, lookup) {
  if (id == null) return null;
  return lookup.get(id) || null;
}

export function straightLeg(a, b) {
  if (!a || !b || !Number.isFinite(a.lat) || !Number.isFinite(b.lat)) return null;
  const metres = haversineMetres(a, b);
  if (!Number.isFinite(metres)) return null;
  const seconds = metres / (ESTIMATE_KMH * 1000 / 3600);
  return { seconds, metres, estimate: true };
}

function timedRank(stops) {
  const timed = stops.filter(s => s.timed).slice().sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
  return new Map(timed.map((s, i) => [s.id, i]));
}

function orderOk(order, rank) {
  let prev = -1;
  for (const id of order) {
    if (!rank.has(id)) continue;
    const next = rank.get(id);
    if (next < prev) return false;
    prev = next;
  }
  return true;
}

function pathSeconds(order, cost, startId, returnId) {
  let total = 0;
  let prev = startId;
  for (const id of order) {
    if (prev == null) { prev = id; continue; }
    const leg = cost(prev, id);
    if (!leg || !Number.isFinite(leg.seconds)) return Infinity;
    total += leg.seconds;
    prev = id;
  }
  if (returnId && order.length) {
    const leg = cost(prev, returnId);
    if (!leg || !Number.isFinite(leg.seconds)) return Infinity;
    total += leg.seconds;
  }
  return total;
}

function nearestOrder(ids, cost, rank, startId) {
  const left = new Set(ids);
  const order = [];
  let prev = startId;
  while (left.size) {
    let best = null;
    let bestCost = Infinity;
    for (const id of left) {
      if (!orderOk([...order, id], rank)) continue;
      const leg = prev == null ? { seconds: 0 } : cost(prev, id);
      const seconds = leg && Number.isFinite(leg.seconds) ? leg.seconds : Infinity;
      if (seconds < bestCost) { bestCost = seconds; best = id; }
    }
    if (best == null) break;
    order.push(best);
    left.delete(best);
    prev = best;
  }
  return order;
}

function twoOpt(order, cost, rank, startId, returnId) {
  let best = order.slice();
  let guard = 0;
  let improved = true;
  while (improved && guard < 40) {
    improved = false;
    guard += 1;
    let bestSeconds = pathSeconds(best, cost, startId, returnId);
    for (let i = 0; i < best.length - 1; i++) {
      for (let k = i + 1; k < best.length; k++) {
        const next = best.slice();
        let a = i, b = k;
        while (a < b) {
          const tmp = next[a];
          next[a] = next[b];
          next[b] = tmp;
          a += 1;
          b -= 1;
        }
        if (!orderOk(next, rank)) continue;
        const seconds = pathSeconds(next, cost, startId, returnId);
        if (seconds < bestSeconds - 1e-6) {
          best = next;
          bestSeconds = seconds;
          improved = true;
        }
      }
    }
  }
  return best;
}

function exactOrder(ids, cost, rank, startId, returnId) {
  const cur = ids.slice();
  let best = null;
  let bestSeconds = Infinity;
  const visit = k => {
    if (k === cur.length) {
      if (!orderOk(cur, rank)) return;
      const seconds = pathSeconds(cur, cost, startId, returnId);
      if (seconds < bestSeconds - 1e-9) {
        bestSeconds = seconds;
        best = cur.slice();
      }
      return;
    }
    for (let i = k; i < cur.length; i++) {
      const tmp = cur[k];
      cur[k] = cur[i];
      cur[i] = tmp;
      visit(k + 1);
      cur[i] = cur[k];
      cur[k] = tmp;
    }
  };
  visit(0);
  return best || cur;
}

/** Timed jobs stay in time order. Anytime jobs fill the gaps. Nearest-neighbour, then 2-opt. */
export function orderStops(stops, cost, { startId = null, returnId = null } = {}) {
  const ids = (stops || []).map(s => s.id);
  const rank = timedRank(stops || []);
  if (ids.length <= 8) return exactOrder(ids, cost, rank, startId, returnId);
  const seed = nearestOrder(ids, cost, rank, startId);
  return twoOpt(seed, cost, rank, startId, returnId);
}

function addedDrive(fromId, tipId, toId, cost) {
  const via = cost(fromId, tipId);
  if (!via) return null;
  if (!toId) return { seconds: via.seconds, metres: via.metres };
  const direct = cost(fromId, toId);
  const out = cost(tipId, toId);
  if (!direct || !out) return null;
  return {
    seconds: Math.max(0, via.seconds + out.seconds - direct.seconds),
    metres: Math.max(0, via.metres + out.metres - direct.metres),
  };
}

export function betweenGaps(orderIds) {
  const gaps = [];
  for (let i = 0; i < (orderIds || []).length - 1; i++) {
    gaps.push({ afterId: orderIds[i], beforeId: orderIds[i + 1], end: false });
  }
  return gaps;
}

export function endTipGap(orderIds, returnId) {
  if (!orderIds || !orderIds.length) return null;
  return { afterId: orderIds[orderIds.length - 1], beforeId: returnId || null, end: true };
}

/** The between-job gap where this tip adds the least drive. Never the first stop, and not the end of the day. */
export function chooseTipGap(orderIds, tipId, cost) {
  let best = null;
  let bestSeconds = Infinity;
  let bestMetres = Infinity;
  for (const gap of betweenGaps(orderIds)) {
    const add = addedDrive(gap.afterId, tipId, gap.beforeId, cost);
    if (!add) continue;
    if (add.seconds < bestSeconds - 1e-6 || (Math.abs(add.seconds - bestSeconds) < 1e-6 && add.metres < bestMetres)) {
      best = { ...gap, added: add };
      bestSeconds = add.seconds;
      bestMetres = add.metres;
    }
  }
  return best;
}

function gapKey(tip) {
  return tip && tip.end ? "end" : tip && tip.afterId;
}

export function placeTip(existing, orderIds, site, gap) {
  const tips = existing || [];
  if (!site || !site.id) return { ok: false, reason: "Choose a tip site." };
  if (!orderIds || !orderIds.length) return { ok: false, reason: "There is no job to tip off from." };
  if (!gap) return { ok: false, reason: "Choose the job this tip-off follows." };
  if (gap.end) {
    const end = endTipGap(orderIds, gap.beforeId || null);
    if (!end) return { ok: false, reason: "There is no job to tip off from." };
    if (tips.some(t => t.end)) return { ok: false, reason: "The end of the day already has a tip-off." };
    return {
      ok: true,
      tips: [...tips, { ...site, id: site.id + "@end", siteId: site.id, afterId: end.afterId, end: true }],
    };
  }
  const index = orderIds.indexOf(gap.afterId);
  if (index < 0) return { ok: false, reason: "That job is not on this route." };
  if (index >= orderIds.length - 1) {
    return { ok: false, reason: "A tip-off sits between two jobs. Choose the end of the day to tip off after the last job." };
  }
  if (tips.some(t => !t.end && t.afterId === gap.afterId)) return { ok: false, reason: "That gap already has a tip-off." };
  return {
    ok: true,
    tips: [...tips, { ...site, id: site.id + "@" + gap.afterId, siteId: site.id, afterId: gap.afterId, end: false }],
  };
}

function round1(metres) {
  return Math.round((metres / 1000) * 10) / 10;
}

function roundMin(seconds) {
  return Math.round(seconds / 60);
}

export function formatDrive(min) {
  if (min == null || !Number.isFinite(min)) return "—";
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function formatKm(km) {
  if (km == null || !Number.isFinite(km)) return "—";
  return `${(Math.round(km * 10) / 10).toFixed(1)} km`;
}

function legBetween(from, to, cost, estimate) {
  if (!from || !to) return null;
  const raw = cost(from.id, to.id);
  if (!raw) return { from, to, minutes: null, km: null, estimate: true, missing: true };
  return {
    from, to,
    minutes: roundMin(raw.seconds),
    km: round1(raw.metres),
    estimate: estimate || !!raw.estimate,
    missing: false,
  };
}

function expand(orderIds, tips) {
  const out = [];
  for (const id of orderIds) {
    out.push({ kind: "job", id });
    for (const tip of tips || []) {
      if (!tip.end && tip.afterId === id) out.push({ kind: "tip", id: tip.id });
    }
  }
  for (const tip of tips || []) {
    if (tip.end) out.push({ kind: "tip", id: tip.id });
  }
  return out;
}

export function googleMapsDirUrl(points) {
  const list = points || [];
  if (list.length < 2) return { url: "", truncated: false, omitted: 0 };
  const fmt = p => `${Number(p.lat).toFixed(6)},${Number(p.lng).toFixed(6)}`;
  const origin = fmt(list[0]);
  const destination = fmt(list[list.length - 1]);
  const mids = list.slice(1, -1).map(fmt);
  const used = mids.slice(0, MAPS_WAYPOINT_LIMIT);
  const parts = [
    "api=1",
    `origin=${encodeURIComponent(origin)}`,
    `destination=${encodeURIComponent(destination)}`,
    used.length ? `waypoints=${encodeURIComponent(used.join("|"))}` : "",
    "travelmode=driving",
  ].filter(Boolean);
  return {
    url: `https://www.google.com/maps/dir/?${parts.join("&")}`,
    truncated: mids.length > MAPS_WAYPOINT_LIMIT,
    omitted: Math.max(0, mids.length - MAPS_WAYPOINT_LIMIT),
  };
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function cell(matrix, i, j) {
  const row = matrix && matrix[i];
  const leg = row && row[j];
  if (!leg || !Number.isFinite(+leg.seconds) || !Number.isFinite(+leg.metres)) return null;
  return { seconds: +leg.seconds, metres: +leg.metres, estimate: false };
}

async function orsMatrix(points, cfg, fetchImpl) {
  const res = await fetchImpl("https://api.openrouteservice.org/v2/matrix/driving-car", {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: cfg.orsApiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      locations: points.map(p => [p.lng, p.lat]),
      metrics: ["duration", "distance"],
      units: "m",
    }),
  });
  if (!res.ok) throw new Error("openrouteservice");
  const data = await res.json();
  const durations = data && data.durations;
  const distances = data && data.distances;
  if (!Array.isArray(durations) || durations.length !== points.length) throw new Error("openrouteservice");
  const matrix = durations.map((row, i) => row.map((seconds, j) => {
    if (i === j) return { seconds: 0, metres: 0 };
    const metres = distances && distances[i] && distances[i][j];
    if (seconds == null || metres == null || !Number.isFinite(+seconds) || !Number.isFinite(+metres)) return null;
    return { seconds: +seconds, metres: +metres };
  }));
  const hole = matrix.some((row, i) => row.some((leg, j) => i !== j && !leg));
  if (hole) throw new Error("openrouteservice");
  return matrix;
}

export async function fetchRoadLine(points, options = {}) {
  const list = points || [];
  if (list.length < 2) return null;
  const fetchImpl = options.fetch || globalThis.fetch.bind(globalThis);
  const cfg = resolveConfig(options.config);
  if (!cfg.orsApiKey) return null;
  try { return await orsLine(list, cfg, fetchImpl); } catch { return null; }
}

async function orsLine(points, cfg, fetchImpl) {
  const res = await fetchImpl("https://api.openrouteservice.org/v2/directions/driving-car/geojson", {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: cfg.orsApiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ coordinates: points.map(p => [p.lng, p.lat]) }),
  });
  if (!res.ok) throw new Error("openrouteservice");
  const data = await res.json();
  const coords = data && data.features && data.features[0] && data.features[0].geometry && data.features[0].geometry.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) throw new Error("openrouteservice");
  return coords.map(pair => [pair[1], pair[0]]);
}

/**
 * One commercial road table when a key is set, otherwise a straight-line table.
 * `points` is the coordinate list in matrix order. `ids` are the matching ids.
 */
export async function fetchRoadCosts(points, ids, options = {}) {
  const fetchImpl = options.fetch || globalThis.fetch.bind(globalThis);
  const cfg = resolveConfig(options.config);
  const list = points || [];
  const keys = ids || list.map((_, i) => String(i));
  const straight = (a, b) => {
    const ia = keys.indexOf(a);
    const ib = keys.indexOf(b);
    if (ia < 0 || ib < 0) return null;
    return straightLeg(list[ia], list[ib]);
  };
  if (!cfg.orsApiKey || list.length < 2) {
    return { estimate: true, source: "straight-line", cost: straight, line: null };
  }
  try {
    const matrix = await orsMatrix(list, cfg, fetchImpl);
    const cost = (a, b) => {
      const ia = keys.indexOf(a);
      const ib = keys.indexOf(b);
      if (ia < 0 || ib < 0) return null;
      return cell(matrix, ia, ib);
    };
    return { estimate: false, source: "openrouteservice", cost, line: null };
  } catch {
    return { estimate: true, source: "straight-line", cost: straight, line: null };
  }
}

export function planDayRoute({
  stops, base, returnToBase = false, tips = [], cost, estimate = true, line = null,
} = {}) {
  const jobs = (stops || []).slice();
  const hasBase = !!(base && Number.isFinite(+base.lat) && Number.isFinite(+base.lng));
  const lookup = new Map();
  if (hasBase) lookup.set("base", { id: "base", role: "base", lat: +base.lat, lng: +base.lng, label: "Base", address: base.address || "" });
  for (const stop of jobs) lookup.set(stop.id, { ...stop, role: "job" });
  for (const tip of tips) lookup.set(tip.id, { ...tip, role: "tip", label: tip.name || tip.label || "Tip" });
  const pay = typeof cost === "function"
    ? cost
    : (a, b) => straightLeg(pointOf(a, lookup), pointOf(b, lookup));
  const startId = hasBase ? "base" : null;
  const returnId = hasBase && returnToBase ? "base" : null;
  const orderIds = orderStops(jobs, pay, { startId, returnId });
  const kept = (tips || []).filter(tip => tip.end ? orderIds.length > 0 : orderIds.indexOf(tip.afterId) >= 0 && orderIds.indexOf(tip.afterId) < orderIds.length - 1);
  const sequence = [];
  if (hasBase) sequence.push(lookup.get("base"));
  for (const step of expand(orderIds, kept)) {
    const row = lookup.get(step.id);
    if (row) sequence.push(row);
  }
  if (returnId) sequence.push({ ...lookup.get("base") });
  const legs = [];
  for (let i = 0; i < sequence.length - 1; i++) {
    const leg = legBetween(sequence[i], sequence[i + 1], pay, estimate);
    if (leg) legs.push(leg);
  }
  let minutes = 0;
  let km = 0;
  let missing = false;
  for (const leg of legs) {
    if (leg.missing) missing = true;
    else { minutes += leg.minutes; km = Math.round((km + leg.km) * 10) / 10; }
  }
  const placed = kept.map(tip => {
    const after = lookup.get(tip.afterId);
    const beforeId = tip.end ? returnId : orderIds[orderIds.indexOf(tip.afterId) + 1] || null;
    const add = addedDrive(tip.afterId, tip.id, beforeId, pay);
    return {
      ...tip,
      gapLabel: tip.end ? "At the end of the day" : `After ${after ? after.label : "job"}`,
      detourMinutes: add ? roundMin(add.seconds) : null,
      detourKm: add ? round1(add.metres) : null,
    };
  });
  const gapChoices = betweenGaps(orderIds).map(gap => {
    const after = lookup.get(gap.afterId);
    const taken = placed.some(t => !t.end && t.afterId === gap.afterId);
    return {
      value: "after:" + gap.afterId,
      afterId: gap.afterId,
      beforeId: gap.beforeId,
      end: false,
      taken,
      label: `After ${after ? after.label : "job"}`,
    };
  });
  const end = endTipGap(orderIds, returnId);
  if (end) {
    gapChoices.push({
      value: "end",
      afterId: end.afterId,
      beforeId: end.beforeId,
      end: true,
      taken: placed.some(t => t.end),
      label: "At the end of the day",
    });
  }
  const mapsPoints = sequence.filter(Boolean);
  const maps = googleMapsDirUrl(mapsPoints);
  const draw = Array.isArray(line) && line.length > 1
    ? line
    : mapsPoints.map(p => [p.lat, p.lng]);
  let n = 0;
  const markers = mapsPoints.map(p => {
    if (p.role === "job") n += 1;
    return { ...p, n: p.role === "job" ? n : 0 };
  });
  return {
    ok: jobs.length > 0,
    hasBase,
    baseHint: hasBase ? "" : "Set a base address in Company settings. This route starts at the first job.",
    estimate: !!estimate,
    returnToBase: !!returnId,
    orderIds,
    sequence: markers,
    legs,
    total: { minutes: missing ? null : minutes, km: missing ? null : km },
    tips: placed,
    gaps: gapChoices,
    mapsUrl: maps.url,
    mapsTruncated: maps.truncated,
    mapsOmitted: maps.omitted,
    line: draw,
  };
}

const WASTE_OK = new Set(["spoil", "clean-fill", "green", "concrete", "mixed"]);

export function wasteForGap(plan, gap) {
  if (!plan || !gap) return "";
  const stop = (plan.sequence || []).find(row => row && row.role === "job" && row.id === gap.afterId);
  return wasteTypeForJob(stop || {});
}

/** Rank sites by the extra drive for one gap. A set accepts list hides sites that do not take that load. */
export function rankDumpSites(sites, gap, cost, waste) {
  const list = (sites || []).slice();
  const wanted = WASTE_OK.has(waste) ? waste : "";
  const filtered = wanted
    ? list.filter(site => !site.accepts || !site.accepts.length || site.accepts.includes(wanted))
    : list;
  const widened = !!(wanted && !filtered.length && list.length);
  const used = filtered.length ? filtered : list;
  const rows = used.map(site => {
    const add = gap && cost ? addedDrive(gap.afterId, site.id, gap.beforeId || null, cost) : null;
    return {
      ...site,
      minutes: add ? roundMin(add.seconds) : null,
      km: add ? round1(add.metres) : null,
      seconds: add ? add.seconds : Infinity,
      best: false,
    };
  });
  rows.sort((a, b) => (a.seconds - b.seconds) || String(a.name || "").localeCompare(String(b.name || "")));
  if (rows[0] && Number.isFinite(rows[0].seconds)) rows[0].best = true;
  return { sites: rows, waste: wanted, widened };
}

export function decorateGaps(plan, site, cost) {
  const rows = (plan && plan.gaps) || [];
  const best = site && plan ? chooseTipGap(plan.orderIds, site.id, cost) : null;
  const decorated = rows.map(gap => {
    let extra = "";
    if (site && cost) {
      const before = gap.end ? (gap.beforeId || null) : gap.beforeId;
      const add = addedDrive(gap.afterId, site.id, before, cost);
      if (add) extra = ` · adds ${formatDrive(roundMin(add.seconds))} · ${formatKm(round1(add.metres))}`;
    }
    return {
      ...gap,
      label: gap.label + extra,
      best: !!(best && !gap.end && gap.afterId === best.afterId),
    };
  });
  decorated.sort((a, b) => Number(b.best) - Number(a.best) || Number(a.end) - Number(b.end));
  return decorated;
}

export function previewDetour(plan, site, gap, cost) {
  if (!plan || !site || !gap) return null;
  const tipId = "__preview__";
  const pay = (a, b) => {
    if (a === tipId) return straightLeg(site, pointById(plan, b));
    if (b === tipId) return straightLeg(pointById(plan, a), site);
    return cost ? cost(a, b) : straightLeg(pointById(plan, a), pointById(plan, b));
  };
  const add = addedDrive(gap.afterId, tipId, gap.end ? (gap.beforeId || null) : gap.beforeId, pay);
  if (!add) return null;
  return { minutes: roundMin(add.seconds), km: round1(add.metres) };
}

function pointById(plan, id) {
  if (!id) return null;
  return (plan.sequence || []).find(p => p.id === id) || null;
}

function legText(leg) {
  if (!leg || leg.missing) return "No distance for this leg";
  const tail = leg.estimate ? " · straight-line estimate" : "";
  return `${formatDrive(leg.minutes)} · ${formatKm(leg.km)}${tail}`;
}

export function bestRouteHtml(view) {
  const v = view || {};
  const people = v.people || [];
  const sites = v.sites || [];
  let html = `<div class="route-sheet best-sheet" role="dialog" aria-modal="true" aria-labelledby="besttitle">
    <div class="route-top"><button type="button" class="route-x" id="bestx" aria-label="Close">✕</button>
      <div><h2 id="besttitle">Best route</h2>
      <p class="route-note">A driving path for this day. Nothing on the jobs is changed.</p></div></div>
    <div class="route-pick">
      <p class="route-kicker">${esc(v.dateLabel || v.date || "")}</p>
      ${v.locked ? `<p class="route-note">Your jobs for this day.</p>` : `<label>Who<select id="bestwho">${people.map(p => `<option value="${esc(p.id)}"${p.id === v.person ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>`}
      <label class="ck route-return"><input type="checkbox" id="bestreturn"${v.returnToBase ? " checked" : ""}${v.hasBase ? "" : " disabled"}> Finish at the base</label>
    </div>`;
  if (v.baseHint) html += `<p class="route-warn">${esc(v.baseHint)}</p>`;
  if (v.error) html += `<p class="route-error">${esc(v.error)}</p>`;
  if (v.busy) html += `<p class="route-note">Working out the drive…</p>`;
  html += `<div id="bestmap" class="best-map" role="region" aria-label="Best route map"></div>`;
  if (v.estimate) html += `<p class="route-warn">${esc(ESTIMATE_NOTE)}</p>`;
  else if (v.lineEstimate) html += `<p class="route-warn">Drive times are from OpenRouteService. The line on the map is straight because the road shape did not load. ${esc(ORS_CREDIT)}</p>`;
  else html += `<p class="route-note">${esc(ORS_CREDIT)}</p>`;
  const plan = v.plan;
  if (plan && plan.sequence && plan.sequence.length) {
    html += `<div class="best-legs">`;
    let legAt = 0;
    for (const stop of plan.sequence) {
      if (legAt < (plan.legs || []).length && stop !== plan.sequence[0]) {
        html += `<p class="route-leg">${esc(legText(plan.legs[legAt]))}</p>`;
        legAt += 1;
      }
      if (stop.role === "base") {
        html += `<p class="route-depot"><b>Base</b><span>${esc(stop.address || "")}</span></p>`;
      } else if (stop.role === "tip") {
        const placed = (plan.tips || []).find(t => t.id === stop.id);
        const extra = placed && placed.detourMinutes != null ? `Adds ${formatDrive(placed.detourMinutes)} · ${formatKm(placed.detourKm)}` : "";
        html += `<div class="route-stop best-tip"><div class="route-stop-main"><b>Tip · ${esc(stop.label)}</b>${extra ? `<div class="sub">${esc(extra)}</div>` : ""}<div class="sub">${esc(placed ? placed.gapLabel : "")}</div></div></div>`;
      } else {
        const detail = [stop.time, stop.kind, stop.client].filter(Boolean).join(" · ");
        html += `<div class="route-stop"><div class="route-stop-main"><b>${stop.n} · ${esc(stop.label)}</b>${detail ? `<div class="sub">${esc(detail)}</div>` : ""}</div></div>`;
      }
    }
    html += `</div>`;
    html += `<div class="route-totals"><div><span>Day total</span><b>${esc(formatDrive(plan.total.minutes))} · ${esc(formatKm(plan.total.km))}</b></div></div>`;
    if (plan.mapsUrl) {
      html += `<p class="route-actions"><a class="sm-btn route-go" id="bestmaps" href="${esc(plan.mapsUrl)}" target="_blank" rel="noopener">Open in Google Maps</a></p>`;
      if (plan.mapsTruncated) html += `<p class="route-note">Google Maps opens the first ${MAPS_WAYPOINT_LIMIT} stops between the start and the finish. The full order is on this map.</p>`;
    }
  } else if (!v.busy) {
    html += `<p class="route-note">No pinned jobs for this day.</p>`;
  }
  const skipped = v.skipped || [];
  if (skipped.length) {
    html += `<p class="route-skip">Not on route: ${skipped.map(s => esc(s.label)).join("; ")}. No pin.</p>`;
  }
  html += `<section class="best-tips"><h3>Tip-off</h3>`;
  if (!sites.length) {
    html += `<p class="route-note">No tip sites yet.${v.canEditSites ? "" : " An admin can add one."}</p>`;
  } else if (plan && plan.orderIds && plan.orderIds.length) {
    const free = (v.gaps || plan.gaps || []).filter(g => !g.taken);
    const choices = v.ranked && v.ranked.length ? v.ranked : sites;
    html += `<p class="route-note">Suggested from the extra drive for this gap.</p>`;
    if (v.siteNote) html += `<p class="route-note">${esc(v.siteNote)}</p>`;
    html += `<label>Site<select id="bestsite">${choices.map(s => {
      const extra = s.minutes != null ? ` · adds ${formatDrive(s.minutes)} · ${formatKm(s.km)}` : "";
      const hours = s.hours ? ` · ${s.hours}` : "";
      const mark = s.best ? " · best" : "";
      const selected = s.id === v.siteId || (!v.siteId && s.best);
      return `<option value="${esc(s.id)}"${selected ? " selected" : ""}>${esc((s.name || "Site") + extra + hours + mark)}</option>`;
    }).join("")}</select></label>
      <label>Where<select id="bestgap">${free.map(g => `<option value="${esc(g.value)}"${g.best ? " selected" : ""}>${esc(g.label)}</option>`).join("")}</select></label>
      <button type="button" class="sm-btn" id="besttip">Add tip-off</button>`;
  }
  if (v.canEditSites) {
    html += `<form id="bestnewsite" class="best-new">
      <h3>Add site</h3>
      <label>Name<input name="name" list="dumpnames" required maxlength="80"></label>
      <datalist id="dumpnames">${(v.hints || []).map(n => `<option value="${esc(n)}"></option>`).join("")}</datalist>
      <label>Address<input name="address" required maxlength="160"></label>
      <fieldset class="best-accepts"><legend>Accepts</legend>
        ${(v.wasteTypes || []).map(row => `<label class="ck"><input type="checkbox" name="accepts" value="${esc(row.id)}"> ${esc(row.label)}</label>`).join("")}
      </fieldset>
      <label>Opening hours<input name="hours" maxlength="80" placeholder="Mon–Fri 6:30–17:00"></label>
      <button type="submit" class="sm-btn">Check address and save</button>
      <label>Import a JSON list<input type="file" id="dumpfile" accept="application/json,.json"></label>
    </form>`;
    if (sites.length) {
      html += `<ul class="best-sitelist">${sites.map(s => `<li><span>${esc(s.name)}</span> <button type="button" class="sm-btn" data-dump-remove="${esc(s.id)}">Remove</button></li>`).join("")}</ul>`;
    }
  }
  html += `</section></div>`;
  return html;
}
