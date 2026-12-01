// Queensland Globe / QSpatial. Public ArcGIS services, no key.
// Cadastre, addresses and contours are State of Queensland open data (CC BY 4.0).
// The aerial basemap is the public Latest State Program service. Where the State
// photo is missing it fills with Planet satellite, which is not CC BY, so that
// layer stays off until an office user turns it on and the map shows both credits.
// Crew never search. A verified pin is only a geo field on the job, and the
// existing Get directions / address links use it.

export const QLD_SOURCE = "qld-globe";

export const QLD_ATTRIBUTION = "© State of Queensland (Department of Natural Resources and Mines, Manufacturing and Regional and Rural Development) 2026";
export const QLD_LICENCE_URL = "https://creativecommons.org/licenses/by/4.0/";
export const QLD_IMAGERY_ATTRIBUTION = "Includes material © State of Queensland (Department of Natural Resources and Mines, Manufacturing and Regional and Rural Development); © Planet Labs Netherlands B.V. reproduced under licence from Planet and Geoplex, all rights reserved, 2026";

const GIS = "https://spatial-gis.information.qld.gov.au/arcgis/rest/services";
const IMG = "https://spatial-img.information.qld.gov.au/arcgis/rest/services";

export const QLD_LOCATOR = GIS + "/Location/QldLocator/GeocodeServer/findAddressCandidates";
export const QLD_ADDRESS_QUERY = GIS + "/PlanningCadastre/LandParcelPropertyFramework/MapServer/0/query";
export const QLD_PARCEL_QUERY = GIS + "/PlanningCadastre/LandParcelPropertyFramework/MapServer/8/query";
export const QLD_CADASTRE_EXPORT = GIS + "/PlanningCadastre/LandParcelPropertyFramework/MapServer/export";
export const QLD_CONTOURS_EXPORT = GIS + "/Elevation/Contours/MapServer/export";
export const QLD_FLOOD_EXPORT = GIS + "/FloodCheck/RapidHazardAssessment/MapServer/export";
export const QLD_IMAGERY_TILES = IMG + "/Basemaps/LatestStateProgram_AllUsers/ImageServer/tile/{z}/{y}/{x}";

/** One aerial tile centred on a pin, for the photo strip. Img tags need no CORS. */
export function imageryTileAt(lat, lng, zoom = 18) {
  const la = +lat, ln = +lng, z = zoom | 0;
  if (!Number.isFinite(la) || !Number.isFinite(ln) || z < 1 || z > 20) return "";
  const n = 2 ** z;
  const x = Math.floor((ln + 180) / 360 * n);
  const rad = la * Math.PI / 180;
  const y = Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n);
  return QLD_IMAGERY_TILES.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
}
export const QLD_GLOBE_HREF = "https://qldglobe.information.qld.gov.au/?topic=property";

const POINT_TYPES = new Set(["PointAddress", "StreetAddress", "Subaddress", "StreetAddressExt"]);
const LOTPLAN_RE = /\b(\d{1,5})([A-Za-z]{2,3})(\d{3,7})\b/;
const LOT_WORD_RE = /\blot\s*(?:no\.?\s*)?(\d{1,5}[a-z]?)\b/i;
const STREET_TYPES = {
  road: "ROAD", rd: "ROAD", street: "STREET", st: "STREET", lane: "LANE", ln: "LANE",
  drive: "DRIVE", dr: "DRIVE", court: "COURT", ct: "COURT", crescent: "CRESCENT", cres: "CRESCENT",
  avenue: "AVENUE", ave: "AVENUE", place: "PLACE", pl: "PLACE", parade: "PARADE", pde: "PARADE",
  terrace: "TERRACE", tce: "TERRACE", circuit: "CIRCUIT", cct: "CIRCUIT", close: "CLOSE", cl: "CLOSE",
  way: "WAY", boulevard: "BOULEVARD", blvd: "BOULEVARD", highway: "HIGHWAY", hwy: "HIGHWAY",
  track: "TRACK", esplanade: "ESPLANADE", esp: "ESPLANADE",
};

export const QLD_LAYERS = Object.freeze([
  Object.freeze({
    id: "cadastre", label: "Property boundaries", kind: "overlay", minZoom: 16, opacity: 0.95,
    layers: "8,0", exportUrl: QLD_CADASTRE_EXPORT, attribution: QLD_ATTRIBUTION,
  }),
  Object.freeze({
    id: "imagery", label: "QLD aerial imagery", kind: "basemap", minZoom: 0, maxZoom: 19,
    tileUrl: QLD_IMAGERY_TILES, attribution: QLD_IMAGERY_ATTRIBUTION,
  }),
  Object.freeze({
    id: "contours", label: "Contours", kind: "overlay", minZoom: 14, opacity: 0.85,
    layers: "10,20,30", exportUrl: QLD_CONTOURS_EXPORT, attribution: QLD_ATTRIBUTION,
  }),
  Object.freeze({
    id: "flood", label: "Flood hazard", kind: "overlay", minZoom: 12, opacity: 0.45,
    layers: "0", exportUrl: QLD_FLOOD_EXPORT, attribution: QLD_ATTRIBUTION,
  }),
]);

const OFFICE_ROLES = new Set(["admin", "manager", "supervisor"]);

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

export function normAddress(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function tidyName(value) {
  return String(value || "").replace(/[^A-Za-z0-9 '&./-]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
}

function sqlQuote(value) {
  const v = String(value || "").toUpperCase().replace(/'/g, "''");
  if (!/^[A-Z0-9 &'./-]{1,40}$/.test(v)) return "";
  return `'${v}'`;
}

function validPoint(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** Office only. Crew (labourer, operator) never get the search panel. */
export function qldOfficeUser(me) {
  if (!me) return false;
  const role = String(me.staffRole || me.role || "");
  return OFFICE_ROLES.has(role);
}

export function lotPlanText(match) {
  if (!match) return "";
  const lot = String(match.lot || "").trim();
  const plan = String(match.plan || "").trim();
  if (lot && plan) return `Lot ${lot} on ${plan}`;
  return String(match.lotPlan || "").trim();
}

/** A pin counts only when this save came from QLD Globe and the address has not changed. */
export function qldVerifiedPoint(job) {
  const g = job && job.geo;
  if (!g || g.source !== QLD_SOURCE) return null;
  const lat = +g.lat, lng = +g.lng;
  if (!validPoint(lat, lng)) return null;
  const addr = normAddress(job.address);
  if (!addr || normAddress(g.query) !== addr) return null;
  const tipLat = +g.tipLat, tipLng = +g.tipLng;
  return {
    lat, lng,
    lot: String(g.lot || ""),
    plan: String(g.plan || ""),
    lotPlan: String(g.lotPlan || ""),
    locality: String(g.locality || ""),
    label: String(g.label || ""),
    accessNote: String(g.accessNote || "").replace(/\s+/g, " ").trim(),
    tipLat: validPoint(tipLat, tipLng) ? tipLat : null,
    tipLng: validPoint(tipLat, tipLng) ? tipLng : null,
  };
}

export function verifiedStatus(job) {
  const point = qldVerifiedPoint(job);
  if (point) {
    const lot = lotPlanText(point);
    return { state: "verified", text: lot ? `Verified by QLD Globe · ${lot}` : "Verified by QLD Globe" };
  }
  const g = job && job.geo;
  const addr = normAddress(job && job.address);
  if (g && g.source === QLD_SOURCE && addr && normAddress(g.query) && normAddress(g.query) !== addr) {
    return { state: "changed", text: "Address changed since the QLD Globe check." };
  }
  return { state: "unchecked", text: "" };
}

export function verifiedNote(job) {
  return qldVerifiedPoint(job) ? "Verified by QLD Globe" : "";
}

/** Skip another lookup when this address is already verified. */
export function shouldAutoVerify(job, address) {
  const next = { ...(job || {}), address: address == null ? (job && job.address) : address };
  if (!normAddress(next.address)) return false;
  return !qldVerifiedPoint(next);
}

export function verifiedGeoPatch(address, hit) {
  const lat = +hit.lat, lng = +hit.lng;
  if (!validPoint(lat, lng)) throw new Error("qld-point");
  const geo = {
    lat, lng,
    query: String(address || "").replace(/\s+/g, " ").trim(),
    source: QLD_SOURCE,
    at: new Date().toISOString(),
  };
  for (const key of ["lot", "plan", "lotPlan", "locality", "label"]) {
    const v = String(hit[key] || "").replace(/\s+/g, " ").trim();
    if (v) geo[key] = v.slice(0, 160);
  }
  const note = String(hit.accessNote || "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  if (note) geo.accessNote = note;
  const tipLat = +hit.tipLat, tipLng = +hit.tipLng;
  if (validPoint(tipLat, tipLng)) { geo.tipLat = tipLat; geo.tipLng = tipLng; }
  return { geo };
}

/** Google Maps driving directions. Lat, lng. Opens the Maps app on a phone. */
export function drivingDirectionsHref(lat, lng) {
  const la = +lat, ln = +lng;
  if (!validPoint(la, ln)) return "";
  return `https://www.google.com/maps/dir/?api=1&destination=${la},${ln}&travelmode=driving`;
}

export function addressSearchHref(address) {
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(String(address || "") + ", QLD");
}

/** Verified jobs navigate to the pin. Everything else keeps the address search. */
export function jobNavHref(job) {
  const point = qldVerifiedPoint(job);
  if (point) return drivingDirectionsHref(point.lat, point.lng);
  return addressSearchHref(job && job.address);
}

export function jobNavTitle(job) {
  return qldVerifiedPoint(job) ? "Directions to the entry pin" : "";
}

export function qldGlobeHref() {
  return QLD_GLOBE_HREF;
}

export function parsePlaceQuery(raw) {
  const text = String(raw || "").replace(/\s+/g, " ").trim();
  const cleaned = text
    .replace(/,?\s*\b(?:QLD|Queensland)\b\.?/ig, " ")
    .replace(/\b\d{4}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const lotplanMatch = cleaned.match(LOTPLAN_RE);
  const lotplan = lotplanMatch ? (lotplanMatch[1] + lotplanMatch[2] + lotplanMatch[3]).toUpperCase() : "";
  const lotMatch = cleaned.match(LOT_WORD_RE);
  const lotWord = lotMatch ? lotMatch[1].toUpperCase() : "";
  const parts = cleaned.split(",").map(s => s.trim()).filter(Boolean);
  let locality = "";
  let street = parts[0] || cleaned;
  if (parts.length >= 2) {
    locality = parts[parts.length - 1];
    street = parts.slice(0, -1).join(" ");
  }
  street = street.replace(LOT_WORD_RE, " ").replace(LOTPLAN_RE, " ").replace(/\s+/g, " ").trim();
  let number = "";
  const num = street.match(/^(\d{1,5}[a-z]?)\s+(.+)$/i);
  if (num) {
    number = num[1].toUpperCase();
    street = num[2];
  }
  const words = street.split(" ").filter(Boolean);
  if (words.length >= 2 && STREET_TYPES[words[words.length - 1].toLowerCase()]) words.pop();
  return {
    text,
    locality: tidyName(locality),
    streetName: tidyName(words.join(" ")),
    number,
    lotWord,
    lotplan,
  };
}

/** Attribute query for the address layer. Empty when it would scan the whole state. */
export function addressWhere(parsed) {
  if (!parsed) return "";
  if (parsed.lotplan && /^[0-9]{1,5}[A-Z]{2,3}[0-9]{3,7}$/.test(parsed.lotplan)) {
    return `lotplan='${parsed.lotplan}'`;
  }
  const loc = sqlQuote(parsed.locality);
  const name = sqlQuote(parsed.streetName);
  if (!loc || !name) return "";
  let where = `UPPER(locality)=${loc} AND UPPER(street_name)=${name}`;
  const num = sqlQuote(parsed.number || parsed.lotWord);
  if (num) where += ` AND (lot=${num} OR street_number=${num})`;
  return where;
}

export function locatorUrl(text) {
  const q = new URLSearchParams({
    SingleLine: String(text || "").slice(0, 200),
    outSR: "4326",
    maxLocations: "5",
    f: "json",
    outFields: "Match_addr,Addr_type,Score,ShortLabel,LongLabel,City,StName,AddNum",
  });
  return QLD_LOCATOR + "?" + q.toString();
}

export function addressQueryUrl(where) {
  const q = new URLSearchParams({
    where: String(where || ""),
    outFields: "lot,plan,lotplan,address,locality,street_full,street_number,latitude,longitude",
    returnGeometry: "false",
    orderByFields: "address",
    resultRecordCount: "8",
    f: "json",
  });
  return QLD_ADDRESS_QUERY + "?" + q.toString();
}

export function parcelUrl(lotPlan) {
  const id = String(lotPlan || "").toUpperCase();
  if (!/^[0-9]{1,5}[A-Z]{2,3}[0-9]{3,7}$/.test(id)) return "";
  const q = new URLSearchParams({
    where: `lotplan='${id}'`,
    outFields: "lot,plan,lotplan",
    returnGeometry: "true",
    outSR: "4326",
    resultRecordCount: "1",
    f: "json",
  });
  return QLD_PARCEL_QUERY + "?" + q.toString();
}

export function identifyUrl(lat, lng) {
  const la = +lat, ln = +lng;
  if (!validPoint(la, ln)) return "";
  const d = 0.0004;
  const q = new URLSearchParams({
    geometry: `${ln - d},${la - d},${ln + d},${la + d}`,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "lot,plan,lotplan,address,locality",
    returnGeometry: "false",
    resultRecordCount: "1",
    f: "json",
  });
  return QLD_ADDRESS_QUERY + "?" + q.toString();
}

function lonToMerc(lon) {
  return lon * 20037508.342789244 / 180;
}

function latToMerc(lat) {
  const s = Math.sin(lat * Math.PI / 180);
  const clamped = Math.max(-0.9999, Math.min(0.9999, s));
  return Math.log((1 + clamped) / (1 - clamped)) * 20037508.342789244 / (2 * Math.PI);
}

function latFromTileY(y, z) {
  const n = 2 ** z;
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
}

export function tileBbox3857(z, x, y) {
  const n = 2 ** z;
  const west = x / n * 360 - 180;
  const east = (x + 1) / n * 360 - 180;
  const north = latFromTileY(y, z);
  const south = latFromTileY(y + 1, z);
  const minx = lonToMerc(west);
  const maxx = lonToMerc(east);
  const miny = latToMerc(south);
  const maxy = latToMerc(north);
  return [minx, miny, maxx, maxy].map(n => n.toFixed(2)).join(",");
}

export function exportTileUrl(exportUrl, layers, z, x, y) {
  const q = new URLSearchParams({
    bbox: tileBbox3857(z, x, y),
    bboxSR: "3857",
    imageSR: "3857",
    size: "256,256",
    layers: "show:" + layers,
    format: "png32",
    transparent: "true",
    f: "image",
    dpi: "96",
  });
  return exportUrl + "?" + q.toString();
}

export function matchesFromLocator(json) {
  const out = [];
  for (const c of (json && json.candidates) || []) {
    const loc = c.location || {};
    const lat = +loc.y, lng = +loc.x;
    if (!validPoint(lat, lng)) continue;
    const attrs = c.attributes || {};
    const type = String(attrs.Addr_type || "");
    const kind = POINT_TYPES.has(type) ? "point" : type === "StreetName" ? "street" : type === "Locality" ? "locality" : "other";
    out.push({
      label: String(attrs.Match_addr || c.address || "").trim(),
      lat, lng,
      score: Number(c.score != null ? c.score : attrs.Score) || 0,
      kind,
      lot: "", plan: "", lotPlan: "",
      locality: String(attrs.City || "").replace(/,.*$/, "").trim(),
      source: QLD_SOURCE,
      exactNumber: false,
      exactLotPlan: false,
    });
  }
  return out;
}

export function matchesFromAddress(json, parsed) {
  const out = [];
  const wanted = String((parsed && (parsed.number || parsed.lotWord)) || "").toUpperCase();
  const wantedPlan = String((parsed && parsed.lotplan) || "").toUpperCase();
  for (const f of (json && json.features) || []) {
    const a = f.attributes || {};
    const lat = +a.latitude, lng = +a.longitude;
    if (!validPoint(lat, lng)) continue;
    const lot = String(a.lot || "").trim();
    const plan = String(a.plan || "").trim();
    const lotPlan = String(a.lotplan || (lot && plan ? lot + plan : "")).trim();
    const exactNumber = !!(wanted && (lot.toUpperCase() === wanted || String(a.street_number || "").toUpperCase() === wanted));
    const exactLotPlan = !!(wantedPlan && lotPlan.toUpperCase() === wantedPlan);
    let score = 50;
    if (exactLotPlan) score = 100;
    else if (exactNumber) score = 96;
    out.push({
      label: String(a.address || "").trim(),
      lat, lng, score, kind: "point",
      lot, plan, lotPlan,
      locality: String(a.locality || "").trim(),
      source: QLD_SOURCE,
      exactNumber, exactLotPlan,
    });
  }
  return out;
}

function samePlace(a, b) {
  if (a.lotPlan && b.lotPlan && String(a.lotPlan).toUpperCase() === String(b.lotPlan).toUpperCase()) return true;
  return Math.abs((+a.lat) - (+b.lat)) < 0.0004 && Math.abs((+a.lng) - (+b.lng)) < 0.0004;
}

export function mergeMatches(list) {
  const out = [];
  for (const m of list || []) {
    const prev = out.find(p => samePlace(m, p));
    if (!prev) { out.push({ ...m }); continue; }
    if ((m.score || 0) > (prev.score || 0)) prev.score = m.score;
    if (!prev.lotPlan && m.lotPlan) {
      prev.lotPlan = m.lotPlan;
      prev.lot = m.lot || prev.lot;
      prev.plan = m.plan || prev.plan;
      if (Number.isFinite(+m.lat) && Number.isFinite(+m.lng)) { prev.lat = m.lat; prev.lng = m.lng; }
    }
    if (m.exactLotPlan) prev.exactLotPlan = true;
    if (m.exactNumber) prev.exactNumber = true;
    if (m.kind === "point") prev.kind = "point";
    if (m.label && (m.lotPlan || !prev.label)) prev.label = m.label;
    if (!prev.locality && m.locality) prev.locality = m.locality;
  }
  return out.sort((a, b) => (b.score || 0) - (a.score || 0) || String(a.label).localeCompare(String(b.label)));
}

/**
 * One point-address at 90 or above, with nothing else close, is saved on its own.
 * A single lot-on-plan hit is saved on its own. A road with several houses is not.
 */
export function pickAutoMatch(matches) {
  const list = matches || [];
  const exact = list.filter(m => m.exactLotPlan && m.kind === "point");
  if (exact.length === 1) return exact[0];
  const numbered = list.filter(m => m.exactNumber && m.kind === "point");
  if (numbered.length === 1 && list.length === 1) return numbered[0];
  const points = list.filter(m => m.kind === "point" && (m.score || 0) >= 90);
  if (points.length !== 1) return null;
  const best = points[0];
  if (list.some(m => m !== best && (m.score || 0) >= 85)) return null;
  return best;
}

async function fetchJson(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (!res || !res.ok) throw new Error("qld-http");
  return res.json();
}

export async function searchQld(query, fetchImpl) {
  const parsed = parsePlaceQuery(query);
  if (!parsed.text) return { ok: true, status: "empty", matches: [], auto: null, more: false };
  const fetchFn = fetchImpl || fetch;
  const found = [];
  let failures = 0;
  let attempts = 0;
  let more = false;
  const pull = async (url, parse) => {
    attempts += 1;
    try {
      const json = await fetchJson(url, fetchFn);
      if (json && json.error) throw new Error("qld");
      if (json && json.exceededTransferLimit) more = true;
      found.push(...parse(json));
    } catch {
      failures += 1;
    }
  };
  await pull(locatorUrl(parsed.text), matchesFromLocator);
  const where = addressWhere(parsed);
  if (where) await pull(addressQueryUrl(where), json => matchesFromAddress(json, parsed));
  if (attempts > 0 && failures === attempts) {
    return { ok: false, status: "unavailable", matches: [], auto: null, more: false };
  }
  let matches = mergeMatches(found);
  const places = matches.filter(m => m.kind === "point" || m.kind === "street");
  const onlySuburb = !places.length && matches.some(m => m.kind === "locality");
  matches = places;
  if (matches.length > 8) more = true;
  matches = matches.slice(0, 8);
  return {
    ok: true,
    status: matches.length ? "matches" : "not-found",
    matches,
    auto: pickAutoMatch(matches),
    more,
    onlySuburb,
  };
}

export function searchStatusText(result) {
  if (!result || result.status === "unavailable") return "QLD Globe is unavailable. The address is saved as typed.";
  if (result && result.onlySuburb) return "QLD Globe found the suburb, not a lot. The address is saved as typed.";
  if (!result || result.status === "not-found" || result.status === "empty") return "Not found in QLD Globe. The address is saved as typed.";
  const lot = result.auto ? lotPlanText(result.auto) : "";
  if (result.auto) return lot ? `Verified by QLD Globe · ${lot}` : "Verified by QLD Globe";
  if ((result.matches || []).length > 1) return "Several QLD matches. Pick one to save the pin.";
  return "QLD Globe found a place. Pick it to save the pin.";
}

export function identifyLabel(json) {
  const f = json && json.features && json.features[0];
  if (!f) return "";
  const a = f.attributes || {};
  const lot = lotPlanText({ lot: a.lot, plan: a.plan, lotPlan: a.lotplan });
  const addr = String(a.address || "").trim();
  return [lot, addr].filter(Boolean).join(" · ");
}

/** Leaflet rings: [lat, lng]. Empty when the service drew nothing. */
export function parcelRingsLatLng(json) {
  const out = [];
  for (const f of (json && json.features) || []) {
    const rings = (f.geometry && f.geometry.rings) || [];
    for (const ring of rings) {
      const line = [];
      for (const pair of ring || []) {
        if (!pair || pair.length < 2) continue;
        const lng = +pair[0], lat = +pair[1];
        if (validPoint(lat, lng)) line.push([lat, lng]);
      }
      if (line.length >= 3) out.push(line);
    }
  }
  return out;
}

export function attributionHtml() {
  return `${esc(QLD_ATTRIBUTION)}. <a href="${esc(QLD_LICENCE_URL)}" target="_blank" rel="noopener">CC BY 4.0</a>. Aerial imagery also includes Planet Labs where the State photo is not available.`;
}

export function qldLayerBarHtml() {
  const boxes = QLD_LAYERS.map(layer => `<label><input type="checkbox" data-qld-layer="${esc(layer.id)}"> ${esc(layer.label)}</label>`).join("");
  return `<fieldset class="qld-layers"><legend>Queensland layers</legend>${boxes}<p class="qld-attrib">${attributionHtml()}</p></fieldset>`;
}

export function matchesHtml(matches) {
  return (matches || []).map((m, i) => {
    const lot = lotPlanText(m);
    return `<button type="button" class="qld-match" data-qld-pick="${i}"><b>${esc(m.label || "QLD place")}</b>${lot ? `<span class="sub"> · ${esc(lot)}</span>` : ""}</button>`;
  }).join("");
}

function linksHtml(point) {
  const globe = `<a href="${esc(qldGlobeHref())}" target="_blank" rel="noopener">Open in QLD Globe</a>`;
  const dirs = point ? `<a href="${esc(drivingDirectionsHref(point.lat, point.lng))}" target="_blank" rel="noopener">Get directions</a>` : "";
  const coord = point ? `<span class="sub">${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}</span>` : "";
  return [globe, dirs, coord].filter(Boolean).join(" · ");
}

/** Search UI for the office job form. Crew get an empty string. */
export function qldPanelHtml({ office, job } = {}) {
  if (!office) return "";
  const status = verifiedStatus(job || {});
  const point = qldVerifiedPoint(job || {});
  const klass = status.state === "verified" ? "qld-status ok" : "qld-status";
  return `<div class="qld-check" data-qld-panel>
    <p class="${klass}" data-qld-status>${esc(status.text)}</p>
    <button type="button" class="sm-btn" data-qld-check>Check with QLD Globe</button>
    <div data-qld-matches></div>
    <div class="qld-map" data-qld-map${point ? "" : " hidden"}></div>
    <p class="sub">Aerial shows the lot. Drag the pin to the gate. Navigate uses that pin.</p>
    <label class="qld-note">Access note<input data-qld-note maxlength="160" value="${esc(point && point.accessNote || "")}" placeholder="Enter off the back lane"></label>
    <button type="button" class="sm-btn" data-qld-tip>${point && point.tipLat != null ? "Clear tip / stockpile" : "Mark tip / stockpile"}</button>
    <button type="button" class="sm-btn" data-qld-measure>Measure</button>
    <button type="button" class="sm-btn" data-qld-sentinel>Latest Sentinel-2</button>
    <button type="button" class="sm-btn" data-qld-3d>3D site</button>
    <canvas class="qld-3d" data-qld-3d-view hidden width="480" height="280"></canvas>
    <p class="qld-tool" data-qld-tool></p>
    <p class="qld-rain" data-qld-rain></p>
    <img class="qld-sentinel" data-qld-sentinel-img alt="Latest Sentinel-2 preview" hidden>
    ${qldLayerBarHtml()}
    <p class="qld-links" data-qld-links>${point ? linksHtml(point) : qldLinksHtml(null)}</p>
  </div>`;
}

export function qldLinksHtml(point) {
  return point ? linksHtml(point) : `<a href="${esc(qldGlobeHref())}" target="_blank" rel="noopener">Open in QLD Globe</a>`;
}
