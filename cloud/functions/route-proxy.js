// Best-route road times. The browser never sees the OpenRouteService key.
// HeiGIT's old host (api.openrouteservice.org) answers 410. The live base is
// https://api.heigit.org/openrouteservice. Directions geojson needs
// Accept: application/geo+json. A plain application/json Accept gets 406.
// Standard-plan quota: Directions 2000/day and 40/minute, Matrix 500/day and 40/minute.
// Results are CC BY-SA 4.0. © openrouteservice.org by HeiGIT, OpenStreetMap contributors.

export const ORS_BASE = "https://api.heigit.org/openrouteservice";
export const MAX_LOCATIONS = 25;
export const ROUTE_ROLES = Object.freeze(["admin", "manager", "supervisor", "operator", "labourer"]);
export const QUOTA = Object.freeze({
  matrix: { day: 500, minute: 40 },
  directions: { day: 2000, minute: 40 },
});

const ROLES = new Set(ROUTE_ROLES);
const PROFILES = new Set(["driving-car", "driving-hgv"]);

export function companyIdOf(profile) {
  if (!profile || typeof profile !== "object") return "";
  const company = typeof profile.companyId === "string" ? profile.companyId.trim() : "";
  if (company) return company;
  const tenant = typeof profile.tenantId === "string" ? profile.tenantId.trim() : "";
  return tenant || "heartwood";
}

export function authorizeRouteCaller({ uid, profile } = {}) {
  if (!uid) return { ok: false, code: "unauthenticated", message: "Sign in to plan a route." };
  if (!profile || profile.removedAt) return { ok: false, code: "permission-denied", message: "You need a company login to plan a route." };
  const role = String(profile.role || "");
  if (!ROLES.has(role)) return { ok: false, code: "permission-denied", message: "You need a company login to plan a route." };
  const companyId = companyIdOf(profile);
  if (!companyId) return { ok: false, code: "permission-denied", message: "You need a company login to plan a route." };
  return { ok: true, companyId, role };
}

function pointList(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 2) return null;
    const lng = Number(row[0]);
    const lat = Number(row[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    out.push([lng, lat]);
  }
  return out;
}

export function validateRouteRequest(data) {
  const body = data && typeof data === "object" ? data : {};
  const kind = body.kind === "matrix" || body.kind === "directions" ? body.kind : "";
  if (!kind || !PROFILES.has(body.profile)) return { ok: false, message: "That routing request is not allowed." };
  const points = pointList(kind === "matrix" ? body.locations : body.coordinates);
  if (!points || points.length < 2 || points.length > MAX_LOCATIONS) {
    return { ok: false, message: points && points.length > MAX_LOCATIONS ? "That route has too many stops." : "Those coordinates are not usable." };
  }
  return { ok: true, kind, profile: body.profile, points };
}

export function orsHttpRequest(checked, baseUrl) {
  const base = String(baseUrl || ORS_BASE).replace(/\/$/, "");
  if (checked.kind === "matrix") {
    return {
      url: `${base}/v2/matrix/${checked.profile}`,
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: { locations: checked.points, metrics: ["duration", "distance"], units: "m" },
    };
  }
  return {
    url: `${base}/v2/directions/${checked.profile}/geojson`,
    headers: { Accept: "application/geo+json", "Content-Type": "application/json" },
    body: { coordinates: checked.points },
  };
}

export function brisbaneKeys(now) {
  const date = now instanceof Date ? now : new Date(now);
  const fmt = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = {};
  for (const part of fmt.formatToParts(date)) parts[part.type] = part.value;
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  return { day, minute: `${day}T${parts.hour}:${parts.minute}` };
}

export function applyQuota(prev, kind, now) {
  const limits = QUOTA[kind];
  if (!limits) return { ok: false, code: "invalid-argument", message: "That routing request is not allowed." };
  const keys = brisbaneKeys(now);
  const sameDay = prev && prev.day === keys.day;
  const sameMinute = prev && prev.minute === keys.minute;
  const quota = {
    day: keys.day,
    minute: keys.minute,
    matrixDay: sameDay ? Number(prev.matrixDay) || 0 : 0,
    directionsDay: sameDay ? Number(prev.directionsDay) || 0 : 0,
    matrixMinute: sameMinute ? Number(prev.matrixMinute) || 0 : 0,
    directionsMinute: sameMinute ? Number(prev.directionsMinute) || 0 : 0,
  };
  const dayField = kind === "matrix" ? "matrixDay" : "directionsDay";
  const minuteField = kind === "matrix" ? "matrixMinute" : "directionsMinute";
  if (quota[dayField] >= limits.day || quota[minuteField] >= limits.minute) {
    return { ok: false, code: "resource-exhausted", message: "Road routing is busy. A straight-line estimate is used instead." };
  }
  quota[dayField] += 1;
  quota[minuteField] += 1;
  return { ok: true, quota };
}

export async function callOpenRoute(checked, { key, baseUrl, fetchImpl } = {}) {
  const spec = orsHttpRequest(checked, baseUrl);
  const res = await fetchImpl(spec.url, {
    method: "POST",
    headers: { ...spec.headers, Authorization: key },
    body: JSON.stringify(spec.body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return {
    ok: !!res.ok && json != null,
    status: res.status,
    json,
    sent: { url: spec.url, accept: spec.headers.Accept },
  };
}

/** Compose auth, validation, quota and the upstream call. `result` is the OpenRouteService JSON. */
export async function runRouteProxy(input = {}) {
  const gate = authorizeRouteCaller(input);
  if (!gate.ok) return { ok: false, code: gate.code, message: gate.message };
  const checked = validateRouteRequest(input.data);
  if (!checked.ok) return { ok: false, code: "invalid-argument", message: checked.message };
  const quota = applyQuota(input.quota, checked.kind, input.now || new Date());
  if (!quota.ok) return { ok: false, code: quota.code, message: quota.message };
  if (!input.key) return { ok: false, code: "failed-precondition", message: "Road routing is not configured.", quota: quota.quota };
  let called;
  try {
    called = await callOpenRoute(checked, { key: input.key, baseUrl: input.baseUrl, fetchImpl: input.fetchImpl });
  } catch {
    return { ok: false, code: "unavailable", message: "Road routing did not answer.", quota: quota.quota };
  }
  if (!called.ok) return { ok: false, code: "unavailable", message: "Road routing did not answer.", quota: quota.quota };
  return { ok: true, result: called.json, quota: quota.quota, sent: called.sent };
}
