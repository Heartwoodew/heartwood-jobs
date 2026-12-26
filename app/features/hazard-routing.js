// Hybrid truck hazard routing. Default path is free OpenStreetMap:
// OpenRouteService driving-hgv when a proxy/key is available, otherwise
// OSRM geometry, then an Overpass corridor query and pure-JS tight-turn
// analysis. HERE Routing API v8 is a switch when a key is configured.
// Clearance data can be incomplete. Drivers must obey posted signs.

import { routeConfig } from "../route-config.js";
import { companyRegion, displayDistance, displayLength } from "./region.js";
import {
  formatHeight, formatLength, formatWeight, isHeavyVehicle, loadRoutingConfig,
  normalizeVehicleProfile,
} from "./vehicle-profile.js";

export const SAFETY_BANNER = "Map and OSM clearance data can be incomplete. Always obey posted signs, and do not rely on this screen as a substitute for a route survey.";
export const OVERPASS_URLS = Object.freeze([
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
]);
export const HERE_ROUTER = "https://router.hereapi.com/v8/routes";
export const HAZARD_CORRIDOR_M = 45;

const EARTH_M = 6371000;

function rad(deg) {
  return deg * Math.PI / 180;
}

function deg(radValue) {
  return radValue * 180 / Math.PI;
}

export function haversineM(a, b) {
  if (!a || !b) return Infinity;
  const lat1 = rad(+a.lat), lat2 = rad(+b.lat);
  const dLat = lat2 - lat1;
  const dLng = rad(+b.lng - +a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function asPoint(pair) {
  if (!pair) return null;
  if (Array.isArray(pair) && pair.length >= 2) {
    const lat = +pair[0], lng = +pair[1];
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  const lat = +pair.lat, lng = +pair.lng;
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  return null;
}

export function linePoints(line) {
  return (line || []).map(asPoint).filter(Boolean);
}

function bearing(a, b) {
  const φ1 = rad(a.lat), φ2 = rad(b.lat);
  const Δλ = rad(b.lng - a.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

function headingDelta(a, b) {
  let d = Math.abs(a - b) % 360;
  if (d > 180) d = 360 - d;
  return d;
}

function triangleRadiusM(a, b, c) {
  const ab = haversineM(a, b);
  const bc = haversineM(b, c);
  const ca = haversineM(c, a);
  if (!(ab > 0 && bc > 0 && ca > 0)) return Infinity;
  const s = (ab + bc + ca) / 2;
  const areaSq = s * (s - ab) * (s - bc) * (s - ca);
  if (!(areaSq > 0)) return Infinity;
  return (ab * bc * ca) / (4 * Math.sqrt(areaSq));
}

export function turnLimitsForVehicle(profile) {
  const v = normalizeVehicleProfile(profile);
  const length = v.lengthM;
  const trailer = v.trailerAttached ? 1.25 : 1;
  return {
    minRadiusM: Math.max(8, length * 0.72 * trailer),
    sharpDeg: v.trailerAttached || length >= 12 ? 38 : length >= 8 ? 48 : 62,
    hairpinDeg: v.trailerAttached || length >= 12 ? 95 : 120,
    comboWindowM: Math.max(28, length * 2.4),
  };
}

function turnRadiusText(metres, region) {
  if (!Number.isFinite(metres)) return "?";
  return displayLength(Math.round(metres), region) || `${Math.round(metres)} m`;
}

/** Flag hairpins, short-radius corners and consecutive sharp turns, scaled to vehicle length. */
export function detectTightTurns(line, profile, region = "AU") {
  const pts = linePoints(line);
  const limits = turnLimitsForVehicle(profile);
  const hazards = [];
  const turns = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const inBear = bearing(a, b);
    const outBear = bearing(b, c);
    const delta = headingDelta(inBear, outBear);
    if (delta < 18) continue;
    const radius = triangleRadiusM(a, b, c);
    const sharp = delta >= limits.sharpDeg || radius < limits.minRadiusM;
    const hairpin = delta >= limits.hairpinDeg;
    turns.push({ i, delta, radius, sharp, hairpin, at: b });
    if (!sharp && !hairpin) continue;
    const kind = hairpin ? "hairpin" : "tight-turn";
    hazards.push({
      id: `turn-${i}`,
      kind,
      group: "tight-turn",
      lat: b.lat,
      lng: b.lng,
      severity: hairpin || radius < limits.minRadiusM * 0.7 ? "violation" : "warning",
      title: hairpin ? "Hairpin bend" : "Tight turn",
      detail: `${Math.round(delta)}° turn, about ${turnRadiusText(radius, region)} radius. This vehicle needs about ${turnRadiusText(limits.minRadiusM, region)}.`,
      limit: limits.minRadiusM,
      vehicle: normalizeVehicleProfile(profile).lengthM,
    });
  }
  for (let i = 0; i < turns.length - 1; i++) {
    const first = turns[i], second = turns[i + 1];
    if (!first.sharp || !second.sharp) continue;
    if (haversineM(first.at, second.at) > limits.comboWindowM) continue;
    hazards.push({
      id: `combo-${first.i}-${second.i}`,
      kind: "consecutive-turns",
      group: "tight-turn",
      lat: first.at.lat,
      lng: first.at.lng,
      severity: "warning",
      title: "Consecutive sharp turns",
      detail: "Two sharp turns close together. A long truck and trailer may not recover between them.",
      limit: limits.comboWindowM,
      vehicle: normalizeVehicleProfile(profile).lengthM,
    });
  }
  return hazards;
}

export function parseOsmMeasure(raw, kind = "length") {
  const text = String(raw || "").trim().toLowerCase();
  if (!text || text === "default" || text === "none" || text === "unsigned" || text === "below_default") return null;
  const feetIn = text.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet)\s*(\d+(?:\.\d+)?)?\s*(?:''|"|in|inch|inches)?$/);
  if (feetIn) {
    const feet = Number(feetIn[1]);
    const inches = Number(feetIn[2] || 0);
    return (feet * 12 + inches) * 0.0254;
  }
  const num = text.match(/-?\d+(?:\.\d+)?/);
  if (!num) return null;
  const n = Number(num[0]);
  if (!Number.isFinite(n)) return null;
  if (kind === "weight") {
    if (/\bkg\b/.test(text)) return n / 1000;
    if (/\blbs?\b/.test(text)) return n / 2204.6226218;
    if (/\bst\b/.test(text)) return n * 0.90718474;
    return n; // OSM maxweight is tonnes
  }
  if (/\bft\b|'$/.test(text) && !/"/.test(text)) return n * 0.3048;
  if (/\bcm\b/.test(text)) return n / 100;
  if (/\bmm\b/.test(text)) return n / 1000;
  return n; // metres
}

export function parseInclinePercent(raw) {
  const text = String(raw || "").trim().toLowerCase();
  if (!text) return null;
  const n = Number((text.match(/-?\d+(?:\.\d+)?/) || [])[0]);
  if (!Number.isFinite(n)) return null;
  if (text.includes("°") || text.includes("deg")) return Math.tan(n * Math.PI / 180) * 100;
  return n;
}

function restrictionPoint(el) {
  if (!el) return null;
  if (Number.isFinite(+el.lat) && Number.isFinite(+el.lon)) return { lat: +el.lat, lng: +el.lon };
  if (el.center && Number.isFinite(+el.center.lat)) return { lat: +el.center.lat, lng: +el.center.lon };
  if (Array.isArray(el.geometry) && el.geometry[0]) return { lat: +el.geometry[0].lat, lng: +el.geometry[0].lon };
  return null;
}

export function restrictionsFromOverpass(json) {
  const elements = json && Array.isArray(json.elements) ? json.elements : [];
  const out = [];
  for (const el of elements) {
    const tags = el && el.tags ? el.tags : {};
    const at = restrictionPoint(el);
    if (!at) continue;
    const name = String(tags.name || tags.ref || tags.bridge || "").trim();
    const push = (kind, group, value, title) => {
      out.push({ id: `${el.type || "way"}-${el.id}-${kind}`, kind, group, lat: at.lat, lng: at.lng, value, title, name, tags });
    };
    if (tags.maxheight || tags["maxheight:physical"]) {
      push("maxheight", "clearance", tags["maxheight:physical"] || tags.maxheight, "Low bridge");
    }
    if (tags.maxweight) push("maxweight", "weight", tags.maxweight, "Weight limit");
    if (tags.maxaxleload) push("maxaxleload", "weight", tags.maxaxleload, "Axle load limit");
    if (tags.maxwidth) push("maxwidth", "width", tags.maxwidth, "Width limit");
    if (tags.maxlength) push("maxlength", "length", tags.maxlength, "Length limit");
    if (tags.hgv === "no" || tags.hgv === "destination") push("hgv", "access", tags.hgv, "No trucks");
    if (tags.surface && /unpaved|gravel|dirt|ground|compacted|fine_gravel|earth|sand|mud/i.test(tags.surface)) {
      push("surface", "surface", tags.surface, "Unsealed road");
    }
    if (tags.incline) push("incline", "grade", tags.incline, "Steep grade");
  }
  return out;
}

function distToSegmentM(point, a, b) {
  if (!point || !a || !b) return Infinity;
  const lat0 = ((+a.lat + +b.lat) / 2) * Math.PI / 180;
  const kx = EARTH_M * Math.cos(lat0) * Math.PI / 180;
  const ky = EARTH_M * Math.PI / 180;
  const ax = +a.lng * kx, ay = +a.lat * ky;
  const bx = +b.lng * kx, by = +b.lat * ky;
  const px = +point.lng * kx, py = +point.lat * ky;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function nearLine(point, line, metres = HAZARD_CORRIDOR_M) {
  const pts = linePoints(line);
  if (!pts.length) return true;
  if (pts.length === 1) return haversineM(point, pts[0]) <= metres;
  for (let i = 1; i < pts.length; i++) {
    if (distToSegmentM(point, pts[i - 1], pts[i]) <= metres) return true;
  }
  return false;
}

function sampleCorridorPoints(line, stepM = 40, maxPts = 220) {
  const pts = linePoints(line);
  if (pts.length <= 1) return pts;
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const span = haversineM(a, b);
    if (!(span > 0)) continue;
    let used = stepM - carry;
    while (used < span) {
      const t = used / span;
      out.push({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
      used += stepM;
    }
    carry = span - (used - stepM);
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (!tail || tail.lat !== last.lat || tail.lng !== last.lng) out.push(last);
  if (out.length <= maxPts) return out;
  const sampled = [];
  const stride = (out.length - 1) / (maxPts - 1);
  for (let i = 0; i < maxPts; i++) sampled.push(out[Math.round(i * stride)]);
  return sampled;
}

export function matchHazards(restrictions, profile, { line = null, region = "AU" } = {}) {
  const v = normalizeVehicleProfile(profile);
  const heavy = isHeavyVehicle(v);
  const hazards = [];
  for (const row of restrictions || []) {
    if (line && !nearLine(row, line)) continue;
    if (row.kind === "maxheight") {
      const limit = parseOsmMeasure(row.value, "length");
      if (limit == null) continue;
      if (v.heightM > limit + 0.02) {
        hazards.push(hazardFrom(row, "violation", `Low bridge ${formatHeight(limit, region)} — vehicle is ${formatHeight(v.heightM, region)}`, limit, v.heightM));
      } else if (v.heightM > limit - 0.15) {
        hazards.push(hazardFrom(row, "warning", `Clearance ${formatHeight(limit, region)} — vehicle is ${formatHeight(v.heightM, region)}`, limit, v.heightM));
      }
    } else if (row.kind === "maxweight") {
      const tonnes = parseOsmMeasure(row.value, "weight");
      if (tonnes == null) continue;
      const limitKg = tonnes * 1000;
      if (v.weightKg > limitKg + 20) {
        hazards.push(hazardFrom(row, "violation", `Weight limit ${formatWeight(limitKg, region)} — vehicle is ${formatWeight(v.weightKg, region)}`, limitKg, v.weightKg));
      }
    } else if (row.kind === "maxaxleload") {
      const tonnes = parseOsmMeasure(row.value, "weight");
      if (tonnes == null || !v.axleCount) continue;
      const axleKg = v.weightKg / v.axleCount;
      const limitKg = tonnes * 1000;
      if (axleKg > limitKg + 20) {
        hazards.push(hazardFrom(row, "violation", `Axle limit ${formatWeight(limitKg, region)} — estimated axle load ${formatWeight(axleKg, region)}`, limitKg, axleKg));
      }
    } else if (row.kind === "maxwidth") {
      const limit = parseOsmMeasure(row.value, "length");
      if (limit == null) continue;
      if (v.widthM > limit + 0.02) {
        hazards.push(hazardFrom(row, "violation", `Width limit ${formatLength(limit, region)} — vehicle is ${formatLength(v.widthM, region)}`, limit, v.widthM));
      }
    } else if (row.kind === "maxlength") {
      const limit = parseOsmMeasure(row.value, "length");
      if (limit == null) continue;
      if (v.lengthM > limit + 0.05) {
        hazards.push(hazardFrom(row, "violation", `Length limit ${formatLength(limit, region)} — vehicle is ${formatLength(v.lengthM, region)}`, limit, v.lengthM));
      }
    } else if (row.kind === "hgv" && heavy) {
      hazards.push(hazardFrom(row, row.value === "no" ? "violation" : "warning", "Trucks are restricted on this road.", null, null));
    } else if (row.kind === "surface" && heavy) {
      hazards.push(hazardFrom(row, "warning", `Unsealed surface (${row.value}). Check the truck and trailer before using it.`, null, null));
    } else if (row.kind === "incline") {
      const pct = parseInclinePercent(row.value);
      if (pct == null) continue;
      const steep = Math.abs(pct);
      const threshold = heavy ? 8 : 12;
      if (steep >= threshold) {
        hazards.push(hazardFrom(row, steep >= threshold + 4 ? "violation" : "warning", `Steep grade ${Math.round(steep)}%.`, steep, null));
      }
    }
  }
  return hazards;
}

function hazardFrom(row, severity, detail, limit, vehicle) {
  return {
    id: row.id,
    kind: row.kind,
    group: row.group,
    lat: row.lat,
    lng: row.lng,
    severity,
    title: row.title,
    detail,
    limit,
    vehicle,
    name: row.name || "",
  };
}

export function hazardBadges(hazards) {
  const counts = { clearance: 0, tightTurns: 0, limits: 0, grades: 0, access: 0, surface: 0, violations: 0 };
  for (const row of hazards || []) {
    if (row.severity === "violation") counts.violations += 1;
    if (row.group === "clearance") counts.clearance += 1;
    else if (row.group === "tight-turn") counts.tightTurns += 1;
    else if (row.group === "weight" || row.group === "width" || row.group === "length") counts.limits += 1;
    else if (row.group === "grade") counts.grades += 1;
    else if (row.group === "access") counts.access += 1;
    else if (row.group === "surface") counts.surface += 1;
  }
  return counts;
}

export function corridorQuery(line, padM = HAZARD_CORRIDOR_M) {
  const pts = sampleCorridorPoints(line);
  if (!pts.length) return "";
  let spacing = 0;
  for (let i = 1; i < pts.length; i++) spacing = Math.max(spacing, haversineM(pts[i - 1], pts[i]));
  const hazardPad = Math.min(90, Math.max(padM, Math.ceil(spacing / 2) + 5));
  const around = pts.map(p => `${p.lat},${p.lng}`).join(",");
  const roadPad = Math.max(60, hazardPad);
  const padMUsed = hazardPad;
  return `[out:json][timeout:25];
(
  way["maxheight"](around:${padMUsed},${around});
  way["maxheight:physical"](around:${padMUsed},${around});
  way["maxweight"](around:${padMUsed},${around});
  way["maxaxleload"](around:${padMUsed},${around});
  way["maxwidth"](around:${padMUsed},${around});
  way["maxlength"](around:${padMUsed},${around});
  way["hgv"="no"](around:${padMUsed},${around});
  way["hgv"="destination"](around:${padMUsed},${around});
  way["surface"](around:${roadPad},${around});
  way["incline"](around:${padMUsed},${around});
  way["highway"~"motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|track"](around:${roadPad},${around});
);
out tags center;`;
}

const HARD_GATE_KINDS = new Set(["maxheight", "maxweight", "maxaxleload", "maxwidth", "maxlength", "hgv"]);
const HIGHWAY_EASE = Object.freeze({
  motorway: 100, trunk: 96, primary: 90, secondary: 78, tertiary: 66,
  unclassified: 54, residential: 40, living_street: 32, service: 30, track: 12,
});
const SEALED_SURFACE = /^(asphalt|paved|concrete|concrete:plates|chipseal|metal|paving_stones)$/i;
const UNSEALED_SURFACE = /unpaved|gravel|dirt|ground|compacted|fine_gravel|earth|sand|mud|grass/i;

export function isHardGateHazard(hazard) {
  if (!hazard || hazard.severity !== "violation") return false;
  if (HARD_GATE_KINDS.has(hazard.kind)) return true;
  return hazard.group === "clearance" || hazard.group === "weight" || hazard.group === "width" || hazard.group === "length" || hazard.group === "access";
}

export function hardGateCount(hazards) {
  return (hazards || []).filter(isHardGateHazard).length;
}

export function roadsFromOverpass(json, line) {
  const elements = json && Array.isArray(json.elements) ? json.elements : [];
  const roads = [];
  for (const el of elements) {
    const tags = el && el.tags ? el.tags : {};
    if (!tags.highway && !tags.surface) continue;
    const at = restrictionPoint(el);
    if (!at) continue;
    if (line && !nearLine(at, line, 60)) continue;
    roads.push({
      id: `${el.type || "way"}-${el.id}`,
      lat: at.lat,
      lng: at.lng,
      highway: String(tags.highway || ""),
      surface: String(tags.surface || ""),
    });
  }
  return roads;
}

function clampScore(n) {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function clearanceFactor(route) {
  const hazards = route.hazards || [];
  if (hardGateCount(hazards) > 0) return 0;
  let score = 100;
  for (const row of hazards) {
    if (row.group === "clearance" || row.group === "weight" || row.group === "width" || row.group === "length") score -= row.severity === "warning" ? 12 : 8;
    if (row.kind === "hgv") score -= 18;
  }
  return clampScore(score);
}

function gradeFactor(route) {
  let score = 100;
  const gain = Number(route.elevationGainM);
  const km = Math.max(0.2, (Number(route.distanceM) || 0) / 1000);
  if (Number.isFinite(gain) && gain > 0) score -= Math.min(55, (gain / km) * 1.4);
  for (const row of route.hazards || []) {
    if (row.group !== "grade") continue;
    const pct = Number(row.limit) || 8;
    score -= Math.min(28, pct * 1.6);
  }
  return clampScore(score);
}

function turnFactor(route, vehicle) {
  const limits = turnLimitsForVehicle(vehicle);
  let score = 100;
  const turns = (route.hazards || []).filter(row => row.group === "tight-turn");
  if (!turns.length && route.line) {
    const detected = detectTightTurns(route.line, vehicle);
    turns.push(...detected);
  }
  for (const row of turns) {
    if (row.kind === "hairpin") score -= 22;
    else if (row.kind === "consecutive-turns") score -= 12;
    else score -= 10;
  }
  if (limits.minRadiusM > 14 && turns.length) score -= 4;
  return clampScore(score);
}

function surfaceFactor(route) {
  const roads = Array.isArray(route.roads) ? route.roads : [];
  if (!roads.length) {
    const unsealed = (route.hazards || []).filter(row => row.group === "surface").length;
    return clampScore(78 - unsealed * 18);
  }
  let total = 0;
  for (const road of roads) {
    let piece = HIGHWAY_EASE[road.highway] != null ? HIGHWAY_EASE[road.highway] : 58;
    if (UNSEALED_SURFACE.test(road.surface || "")) piece = Math.min(piece, 22);
    else if (SEALED_SURFACE.test(road.surface || "")) piece = Math.min(100, piece + 6);
    if (road.highway === "residential" || road.highway === "living_street" || road.highway === "service") piece -= 8;
    total += Math.max(0, piece);
  }
  return clampScore(total / roads.length);
}

/** Inverted ease score: 100 is the easiest path for a loaded truck and trailer. */
export function scoreRouteEase(route, vehicle) {
  const factors = {
    clearance: clearanceFactor(route || {}),
    grades: gradeFactor(route || {}),
    turns: turnFactor(route || {}, vehicle),
    surface: surfaceFactor(route || {}),
  };
  const easeScore = clampScore(
    factors.clearance * 0.34
    + factors.grades * 0.24
    + factors.turns * 0.24
    + factors.surface * 0.18
  );
  const restricted = hardGateCount(route && route.hazards) > 0;
  return {
    easeScore: restricted ? Math.min(easeScore, 39) : easeScore,
    factors,
    restricted,
    hardGates: hardGateCount(route && route.hazards),
  };
}

export function rankAlternativeRoutes(routes, { preference = "easiest", vehicle = null } = {}) {
  const pref = preference === "fastest" ? "fastest" : "easiest";
  const list = (routes || []).map((route, index) => {
    const scored = route.easeScore != null && route.easeFactors
      ? { easeScore: route.easeScore, factors: route.easeFactors, restricted: !!route.restricted, hardGates: route.hardGates || hardGateCount(route.hazards) }
      : scoreRouteEase(route, vehicle);
    return {
      ...route,
      index,
      badges: route.badges || hazardBadges(route.hazards),
      violationCount: scored.hardGates,
      hazardCount: (route.hazards || []).length,
      distanceM: Number(route.distanceM) || 0,
      durationS: Number(route.durationS) || 0,
      easeScore: scored.easeScore,
      easeFactors: scored.factors,
      restricted: scored.restricted,
      hardGates: scored.hardGates,
    };
  });
  list.sort((a, b) => {
    if (a.restricted !== b.restricted) return a.restricted ? 1 : -1;
    if (a.hardGates !== b.hardGates) return a.hardGates - b.hardGates;
    if (pref === "fastest") {
      return (a.durationS - b.durationS) || (b.easeScore - a.easeScore) || (a.distanceM - b.distanceM) || (a.index - b.index);
    }
    return (b.easeScore - a.easeScore) || (a.durationS - b.durationS) || (a.distanceM - b.distanceM) || (a.index - b.index);
  });
  const clear = list.filter(row => !row.restricted);
  const easiest = (clear.length ? clear : list).slice().sort((a, b) => b.easeScore - a.easeScore || a.durationS - b.durationS)[0];
  const fastest = (clear.length ? clear : list).slice().sort((a, b) => a.durationS - b.durationS || b.easeScore - a.easeScore)[0];
  return list.map((route, i) => {
    let label = `Alternative ${i + 1}`;
    if (route.restricted) label = `Restricted${i ? ` ${i + 1}` : ""}`;
    else if (pref === "easiest" && easiest && route.id === easiest.id) label = "Easiest path";
    else if (pref === "fastest" && fastest && route.id === fastest.id) label = "Fastest";
    else if (easiest && route.id === easiest.id) label = "Easiest path";
    else if (fastest && route.id === fastest.id) label = "Fastest";
    return { ...route, rank: i + 1, label, preference: pref };
  });
}

export function hereVehicleParams(profile) {
  const v = normalizeVehicleProfile(profile);
  return {
    heightCm: Math.round(v.heightM * 100),
    widthCm: Math.round(v.widthM * 100),
    lengthCm: Math.round(v.lengthM * 100),
    grossWeightKg: Math.round(v.weightKg),
    axleCount: v.axleCount,
    trailerCount: v.trailerAttached ? 1 : 0,
  };
}

export function hereRoutingUrl({ origin, destination, via = [], vehicle, apiKey, alternatives = 2 } = {}) {
  const start = asPoint(origin);
  const end = asPoint(destination);
  if (!start || !end) return "";
  const spec = hereVehicleParams(vehicle);
  const params = new URLSearchParams();
  params.set("transportMode", "truck");
  params.set("origin", `${start.lat},${start.lng}`);
  params.set("destination", `${end.lat},${end.lng}`);
  for (const point of via) {
    const p = asPoint(point);
    if (p) params.append("via", `${p.lat},${p.lng}`);
  }
  params.set("vehicle[height]", String(spec.heightCm));
  params.set("vehicle[width]", String(spec.widthCm));
  params.set("vehicle[length]", String(spec.lengthCm));
  params.set("vehicle[grossWeight]", String(spec.grossWeightKg));
  params.set("vehicle[axleCount]", String(spec.axleCount));
  params.set("vehicle[trailerCount]", String(spec.trailerCount));
  params.set("alternatives", String(alternatives));
  params.set("return", "summary,polyline,actions,instructions,notices");
  if (apiKey) params.set("apiKey", apiKey);
  return `${HERE_ROUTER}?${params.toString()}`;
}

const FLEX_TABLE = (() => {
  const table = new Int16Array(128).fill(-1);
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  for (let i = 0; i < chars.length; i++) table[chars.charCodeAt(i)] = i;
  return table;
})();

function decodeUnsigned(chars, index) {
  let result = 0;
  let shift = 0;
  let i = index;
  while (i < chars.length) {
    const value = FLEX_TABLE[chars.charCodeAt(i++)];
    if (value < 0) break;
    result |= (value & 0x1f) << shift;
    if ((value & 0x20) === 0) return { value: result, index: i };
    shift += 5;
  }
  return { value: result, index: i };
}

function decodeSigned(chars, index) {
  const next = decodeUnsigned(chars, index);
  let value = next.value;
  if (value & 1) value = ~value;
  return { value: value >> 1, index: next.index };
}

export function decodeFlexiblePolyline(encoded) {
  const chars = String(encoded || "");
  if (!chars) return [];
  let index = 0;
  const header = decodeUnsigned(chars, index);
  index = header.index;
  const header2 = decodeUnsigned(chars, index);
  index = header2.index;
  const precision = header2.value & 15;
  const thirdDim = (header2.value >> 4) & 7;
  const factor = 10 ** precision;
  const points = [];
  let lat = 0, lng = 0;
  while (index < chars.length) {
    const dLat = decodeSigned(chars, index);
    index = dLat.index;
    const dLng = decodeSigned(chars, index);
    index = dLng.index;
    lat += dLat.value;
    lng += dLng.value;
    if (thirdDim) {
      const skip = decodeSigned(chars, index);
      index = skip.index;
    }
    points.push([lat / factor, lng / factor]);
  }
  return points;
}

export function parseHereNotices(route, profile, region = "AU") {
  const v = normalizeVehicleProfile(profile);
  const notices = [];
  const sections = route && Array.isArray(route.sections) ? route.sections : [];
  for (const section of sections) {
    for (const notice of section.notices || []) {
      notices.push(notice);
    }
  }
  for (const notice of route && route.notices || []) notices.push(notice);
  const hazards = [];
  notices.forEach((notice, i) => {
    const code = String(notice.code || notice.title || "").toLowerCase();
    const title = String(notice.title || notice.code || "Truck restriction");
    const details = Array.isArray(notice.details) ? notice.details.map(d => d.cause || d.type || d.note || "").filter(Boolean).join(" · ") : String(notice.details || "");
    let group = "access";
    let kind = "here-notice";
    if (/height|bridge|clearance/.test(code + title + details)) { group = "clearance"; kind = "maxheight"; }
    else if (/weight|axle/.test(code + title + details)) { group = "weight"; kind = "maxweight"; }
    else if (/width/.test(code + title + details)) { group = "width"; kind = "maxwidth"; }
    else if (/length/.test(code + title + details)) { group = "length"; kind = "maxlength"; }
    else if (/turn/.test(code + title + details)) { group = "tight-turn"; kind = "tight-turn"; }
    const violated = /violat/.test(code) || notice.severity === "critical" || notice.severity === "violation";
    const at = notice.location || notice.position || {};
    hazards.push({
      id: `here-${i}`,
      kind,
      group,
      lat: Number(at.lat) || null,
      lng: Number(at.lng) || null,
      severity: violated ? "violation" : "warning",
      title,
      detail: details || `${title}. Vehicle ${formatHeight(v.heightM, region)} high, ${formatWeight(v.weightKg, region)}.`,
      source: "here",
    });
  });
  return hazards;
}

export function hereRouteToLine(route) {
  const sections = route && Array.isArray(route.sections) ? route.sections : [];
  const line = [];
  for (const section of sections) {
    const decoded = decodeFlexiblePolyline(section.polyline || "");
    for (const pair of decoded) line.push(pair);
  }
  return line;
}

function osrmLine(route) {
  const coords = route && route.geometry && route.geometry.coordinates;
  if (!Array.isArray(coords)) return [];
  return coords.map(pair => [pair[1], pair[0]]);
}

function coordPath(points) {
  return (points || []).map(p => `${p.lng},${p.lat}`).join(";");
}

async function readJson(fetchImpl, url, options) {
  const res = await fetchImpl(url, options);
  if (!res || !res.ok) throw new Error("routing");
  return res.json();
}

export async function fetchOsrmAlternatives(points, { fetchImpl = fetch, baseUrl = routeConfig.osrmUrl } = {}) {
  const list = (points || []).map(asPoint).filter(Boolean);
  if (list.length < 2) return [];
  const url = `${String(baseUrl).replace(/\/$/, "")}/route/v1/driving/${coordPath(list)}?overview=full&geometries=geojson&alternatives=3&steps=false`;
  const data = await readJson(fetchImpl, url);
  return (data.routes || []).slice(0, 3).map((route, i) => ({
    id: `osrm-${i}`,
    source: "osrm",
    line: osrmLine(route),
    distanceM: Number(route.distance) || 0,
    durationS: Number(route.duration) || 0,
  })).filter(route => route.line.length > 1);
}

export async function fetchOrsHgvLine(points, { proxy, profile = "driving-hgv" } = {}) {
  const list = (points || []).map(asPoint).filter(Boolean);
  if (typeof proxy !== "function" || list.length < 2) return null;
  try {
    const data = await proxy({
      kind: "directions",
      profile,
      coordinates: list.map(p => [p.lng, p.lat]),
    });
    const coords = data && data.features && data.features[0] && data.features[0].geometry && data.features[0].geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;
    const props = data.features[0].properties || {};
    const summary = props.summary || {};
    return {
      id: "ors-0",
      source: "openrouteservice",
      line: coords.map(pair => [pair[1], pair[0]]),
      distanceM: Number(summary.distance) || 0,
      durationS: Number(summary.duration) || 0,
    };
  } catch {
    return null;
  }
}

function chunkLineByMetres(line, maxM = 25000) {
  const pts = linePoints(line);
  if (pts.length < 2) return pts.length ? [pts] : [];
  const chunks = [];
  let cur = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += haversineM(pts[i - 1], pts[i]);
    cur.push(pts[i]);
    if (acc >= maxM) {
      chunks.push(cur);
      cur = [pts[i]];
      acc = 0;
    }
  }
  if (cur.length > 1) chunks.push(cur);
  return chunks;
}

async function fetchOverpassJson(query, { fetchImpl = fetch, urls = OVERPASS_URLS, timeoutMs = 18000 } = {}) {
  for (const url of urls) {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: `data=${encodeURIComponent(query)}`,
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (!res || !res.ok) continue;
      return await res.json();
    } catch { /* try the next public Overpass instance */ }
    finally { if (timer) clearTimeout(timer); }
  }
  return null;
}

export async function fetchOverpassCorridor(line, { fetchImpl = fetch, urls = OVERPASS_URLS } = {}) {
  const chunks = chunkLineByMetres(line).slice(0, 10);
  if (!chunks.length) return { restrictions: [], roads: [] };
  const restrictions = [];
  const roads = [];
  const seenR = new Set();
  const seenW = new Set();
  for (const chunk of chunks) {
    const query = corridorQuery(chunk);
    if (!query) continue;
    const json = await fetchOverpassJson(query, { fetchImpl, urls });
    if (!json) continue;
    for (const row of restrictionsFromOverpass(json)) {
      if (seenR.has(row.id)) continue;
      seenR.add(row.id);
      restrictions.push(row);
    }
    for (const row of roadsFromOverpass(json, line)) {
      if (seenW.has(row.id)) continue;
      seenW.add(row.id);
      roads.push(row);
    }
  }
  return { restrictions, roads };
}

export async function fetchOverpassRestrictions(line, options = {}) {
  const corridor = await fetchOverpassCorridor(line, options);
  return corridor.restrictions;
}

export async function fetchElevationGain(line, { fetchImpl = fetch } = {}) {
  const pts = linePoints(line);
  if (pts.length < 2) return null;
  const sample = [];
  const step = Math.max(1, Math.floor((pts.length - 1) / 11));
  for (let i = 0; i < pts.length; i += step) sample.push(pts[i]);
  if (sample[sample.length - 1] !== pts[pts.length - 1]) sample.push(pts[pts.length - 1]);
  const lat = sample.map(p => p.lat.toFixed(5)).join(",");
  const lng = sample.map(p => p.lng.toFixed(5)).join(",");
  try {
    const res = await fetchImpl(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`);
    if (!res || !res.ok) return null;
    const json = await res.json();
    const elev = Array.isArray(json.elevation) ? json.elevation.map(Number) : [];
    if (elev.length < 2) return null;
    let gain = 0;
    for (let i = 1; i < elev.length; i++) {
      const delta = elev[i] - elev[i - 1];
      if (delta > 0) gain += delta;
    }
    return Math.round(gain);
  } catch {
    return null;
  }
}

export async function fetchHereAlternatives(points, vehicle, apiKey, { fetchImpl = fetch } = {}) {
  const list = (points || []).map(asPoint).filter(Boolean);
  if (!apiKey || list.length < 2) return [];
  const url = hereRoutingUrl({
    origin: list[0],
    destination: list[list.length - 1],
    via: list.slice(1, -1),
    vehicle,
    apiKey,
    alternatives: 2,
  });
  const data = await readJson(fetchImpl, url);
  return (data.routes || []).slice(0, 3).map((route, i) => {
    const section = (route.sections || [])[0] || {};
    const summary = route.summary || section.summary || {};
    return {
      id: `here-${i}`,
      source: "here",
      line: hereRouteToLine(route),
      distanceM: Number(summary.length) || 0,
      durationS: Number(summary.duration) || 0,
      notices: parseHereNotices(route, vehicle),
    };
  }).filter(route => route.line.length > 1);
}

function fallbackRoute(line, points) {
  const draw = linePoints(line).length > 1 ? linePoints(line).map(p => [p.lat, p.lng]) : (points || []).map(p => [p.lat, p.lng]);
  let distanceM = 0;
  const pts = linePoints(draw);
  for (let i = 1; i < pts.length; i++) distanceM += haversineM(pts[i - 1], pts[i]);
  return {
    id: "geom-0",
    source: "geometry",
    line: draw,
    distanceM,
    durationS: distanceM / (40 * 1000 / 3600),
  };
}

function uniqueRoutes(routes) {
  const out = [];
  for (const route of routes) {
    if (!route || !route.line || route.line.length < 2) continue;
    const key = `${Math.round(route.distanceM)}:${route.line.length}:${route.line[0]}:${route.line[route.line.length - 1]}`;
    if (out.some(row => row._key === key)) continue;
    out.push({ ...route, _key: key });
  }
  return out.slice(0, 3).map(({ _key, ...route }) => route);
}

export async function analyseRouteHazards(route, vehicle, { fetchImpl = fetch, region = "AU", overpass = true } = {}) {
  const profile = normalizeVehicleProfile(vehicle);
  const turns = detectTightTurns(route.line, profile, region);
  let osm = [];
  let roads = Array.isArray(route.roads) ? route.roads : [];
  if (overpass) {
    const corridor = await fetchOverpassCorridor(route.line, { fetchImpl });
    osm = matchHazards(corridor.restrictions, profile, { line: route.line, region });
    if (corridor.roads.length) roads = corridor.roads;
  }
  const here = Array.isArray(route.notices) ? route.notices : [];
  const hazards = [...here, ...osm, ...turns];
  let elevationGainM = route.elevationGainM;
  if (elevationGainM == null) elevationGainM = await fetchElevationGain(route.line, { fetchImpl });
  const analysed = {
    ...route,
    hazards,
    roads,
    elevationGainM,
    badges: hazardBadges(hazards),
    violationCount: hardGateCount(hazards),
  };
  const scored = scoreRouteEase(analysed, profile);
  return { ...analysed, easeScore: scored.easeScore, easeFactors: scored.factors, restricted: scored.restricted, hardGates: scored.hardGates };
}

export async function planHazardRoutes({
  points, vehicle, existingLine = null, proxy = null, fetchImpl = fetch, region = "AU", config = null, preference = "easiest",
} = {}) {
  const list = (points || []).map(asPoint).filter(Boolean);
  const profile = normalizeVehicleProfile(vehicle);
  const cfg = config || loadRoutingConfig();
  const heavy = isHeavyVehicle(profile);
  let routes = [];
  let source = "geometry";
  if (cfg.routingProvider === "here" && cfg.hereApiKey && list.length >= 2) {
    try {
      routes = await fetchHereAlternatives(list, profile, cfg.hereApiKey, { fetchImpl });
      if (routes.length) source = "here";
    } catch {
      routes = [];
    }
  }
  if (!routes.length && list.length >= 2) {
    if (heavy && typeof proxy === "function") {
      const ors = await fetchOrsHgvLine(list, { proxy, profile: "driving-hgv" });
      if (ors) {
        routes.push(ors);
        source = "openrouteservice";
      }
    }
    try {
      const osrm = await fetchOsrmAlternatives(list, { fetchImpl });
      if (osrm.length) {
        routes = uniqueRoutes([...routes, ...osrm]);
        if (source === "geometry") source = "osrm";
      }
    } catch { /* keep ORS or geometry */ }
  }
  if (!routes.length) {
    routes = [fallbackRoute(existingLine, list)];
    source = existingLine && linePoints(existingLine).length > 1 ? "geometry" : source;
  }
  const analysed = [];
  for (const route of uniqueRoutes(routes)) {
    analysed.push(await analyseRouteHazards(route, profile, { fetchImpl, region }));
  }
  const ranked = rankAlternativeRoutes(analysed, { preference, vehicle: profile });
  return {
    ok: ranked.length > 0,
    source,
    vehicle: profile,
    preference: preference === "fastest" ? "fastest" : "easiest",
    routes: ranked,
    selectedId: ranked[0] ? ranked[0].id : "",
    banner: SAFETY_BANNER,
  };
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function formatRouteDistance(metres, region = "AU") {
  const km = (Number(metres) || 0) / 1000;
  if (companyRegion({ region }) === "US") return displayDistance(Math.round(km * 10) / 10, "US");
  return `${(Math.round(km * 10) / 10).toFixed(1)} km`;
}

export function formatRouteEta(seconds) {
  const min = Math.max(0, Math.round((Number(seconds) || 0) / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

function badgeText(badges) {
  const bits = [];
  if (badges.clearance) bits.push(`${badges.clearance} low bridge${badges.clearance === 1 ? "" : "s"}`);
  if (badges.tightTurns) bits.push(`${badges.tightTurns} tight turn${badges.tightTurns === 1 ? "" : "s"}`);
  if (badges.limits) bits.push(`${badges.limits} weight/width limit${badges.limits === 1 ? "" : "s"}`);
  if (badges.grades) bits.push(`${badges.grades} steep grade${badges.grades === 1 ? "" : "s"}`);
  if (badges.access) bits.push(`${badges.access} truck ban${badges.access === 1 ? "" : "s"}`);
  if (badges.surface) bits.push(`${badges.surface} unsealed`);
  return bits.join(" · ") || "No tagged hazards";
}

function factorText(route) {
  const f = route.easeFactors || {};
  return `Clearance ${f.clearance ?? "—"} · Grades ${f.grades ?? "—"} · Turns ${f.turns ?? "—"} · Surface ${f.surface ?? "—"}`;
}

export function hazardRouteHtml(plan, { region = "AU", selectedId = "", checklistOpen = true, preference = "" } = {}) {
  const routes = (plan && plan.routes) || [];
  const selected = routes.find(r => r.id === selectedId) || routes[0] || null;
  const pref = preference === "fastest" || (plan && plan.preference) === "fastest" ? "fastest" : "easiest";
  let html = `<aside class="hazard-panel" id="hazardpanel">
    <p class="hazard-banner" role="status">${esc(SAFETY_BANNER)}</p>
    <div class="hazard-pref" role="group" aria-label="Route preference">
      <button type="button" class="sm-btn${pref === "easiest" ? " on" : ""}" data-route-pref="easiest">Easiest for rig</button>
      <button type="button" class="sm-btn${pref === "fastest" ? " on" : ""}" data-route-pref="fastest">Fastest clear</button>
    </div>`;
  if (routes.length) {
    html += `<div class="hazard-routes" role="list">`;
    for (const route of routes) {
      const on = selected && route.id === selected.id;
      const score = Number.isFinite(+route.easeScore) ? `${Math.round(route.easeScore)}/100` : "";
      html += `<button type="button" class="hazard-card${on ? " on" : ""}${route.restricted ? " restricted" : ""}" data-hazard-route="${esc(route.id)}" role="listitem">
        <b>${esc(route.label || "Route")}${score ? ` · ${esc(score)}` : ""}</b>
        <span>${esc(formatRouteDistance(route.distanceM, region))} · ${esc(formatRouteEta(route.durationS))}</span>
        <small>${esc(badgeText(route.badges || hazardBadges(route.hazards)))}</small>
        <small class="hazard-factors">${esc(factorText(route))}</small>
      </button>`;
    }
    html += `</div>`;
  }
  const hazards = (selected && selected.hazards) || [];
  html += `<details class="hazard-check"${checklistOpen ? " open" : ""}>
    <summary>Hazard checklist before departure (${hazards.length})</summary>`;
  if (!hazards.length) html += `<p class="route-note">No tagged clearance, weight or tight-turn hazards on this line. Still check posted signs.</p>`;
  else {
    html += `<ul class="hazard-list">${hazards.map(row => `<li class="hazard-${esc(row.severity || "warning")}" data-hazard-id="${esc(row.id)}"><b>${esc(row.title)}</b> ${esc(row.detail)}</li>`).join("")}</ul>`;
  }
  html += `</details></aside>`;
  return html;
}

export function hazardPopupHtml(hazard, region = "AU") {
  if (!hazard) return "";
  return `<b>${esc(hazard.title)}</b><br>${esc(hazard.detail)}`;
}
