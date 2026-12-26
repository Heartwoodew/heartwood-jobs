// Queensland Globe / QSpatial. Public ArcGIS services, no key.
// Cadastre, addresses and contours are State of Queensland open data (CC BY 4.0).
// The aerial basemap is the public Latest State Program service. Where the State
// photo is missing it fills with Planet satellite, which is not CC BY, so that
// layer stays off until an office user turns it on and the map shows both credits.
// Crew never search. A verified pin is only a geo field on the job, and the
// existing Get directions / address links use it.

export const QLD_SOURCE = "qld-globe";

let activeMapsSuffix = "QLD";
export function setAddressMapsSuffix(suffix) {
  activeMapsSuffix = suffix == null ? "QLD" : String(suffix);
}

export const QLD_ATTRIBUTION = "© State of Queensland (Department of Natural Resources and Mines, Manufacturing and Regional and Rural Development) 2026";
export const QLD_LICENCE_URL = "https://creativecommons.org/licenses/by/4.0/";
export const QLD_IMAGERY_ATTRIBUTION = "Includes material © State of Queensland (Department of Natural Resources and Mines, Manufacturing and Regional and Rural Development); © Planet Labs Netherlands B.V. reproduced under licence from Planet and Geoplex, all rights reserved, 2026";

const GIS = "https://spatial-gis.information.qld.gov.au/arcgis/rest/services";
const IMG = "https://spatial-img.information.qld.gov.au/arcgis/rest/services";
// Queensland Globe's own settings (December 2026) search the QSCF cadastre and the
// composite locator. The older LandParcelPropertyFramework / QldLocator services
// still answer; these are the ones Globe calls now. No key.
const CADASTRE = GIS + "/PlanningCadastre/QSCF_LandParcelPropertyFramework/MapServer";

export const QLD_LOCATOR = GIS + "/Location/QldCompositeLocator/GeocodeServer/findAddressCandidates";
export const QLD_ADDRESS_QUERY = CADASTRE + "/0/query";
export const QLD_PARCEL_QUERY = CADASTRE + "/115/query";
export const QLD_TIMEOUT_MS = 8000;
export const QLD_MAX_CANDIDATES = 5;
export const QLD_CADASTRE_EXPORT = CADASTRE + "/export";
export const QLD_CONTOURS_EXPORT = GIS + "/Elevation/Contours/MapServer/export";
export const QLD_FLOOD_EXPORT = GIS + "/FloodCheck/RapidHazardAssessment/MapServer/export";
export const QLD_IMAGERY_TILES = IMG + "/Basemaps/LatestStateProgram_AllUsers/ImageServer/tile/{z}/{y}/{x}";
export const QLD_LAYER_STORE = "callup-qld-layers";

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

const POINT_TYPES = new Set(["PointAddress", "StreetAddress", "Subaddress", "StreetAddressExt", "LotPlan", "LOTPLAN"]);
const LOTPLAN_RE = /\b(\d{1,5})([A-Za-z]{2,3})(\d{3,7})\b/;
const LOT_ON_PLAN_RE = /\blot\s*(?:no\.?\s*)?(\d{1,5}[a-z]?)\s*(?:on\s+)?([a-z]{2,3}\d{3,7})\b/i;
const PAREN_NUM_RE = /\((\d{1,5}[a-z]?)\)/i;
const HASH_NUM_RE = /#\s*(\d{1,5}[a-z]?)\b/i;
const ST_NO_RE = /\b(?:street|st)\.?\s+no\.?\s*(\d{1,5}[a-z]?)\b/i;
const COARSE_GEO = new Set(["road", "street", "suburb", "locality", "city", "town", "village", "hamlet", "municipality", "county", "state", "neighbourhood", "neighborhood", "quarter", "residential", "poi"]);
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
    layers: "115,0", exportUrl: QLD_CADASTRE_EXPORT, attribution: QLD_ATTRIBUTION,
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

/** Any saved pin whose address still matches. QLD lookup, a manual pin, and a house geocode all count. */
export function savedPoint(job) {
  const g = job && job.geo;
  if (!g) return null;
  const lat = +g.lat, lng = +g.lng;
  if (!validPoint(lat, lng)) return null;
  const addr = normAddress(job.address);
  const query = normAddress(g.query || "");
  if (!addr || query !== addr) return null;
  const tipLat = +g.tipLat, tipLng = +g.tipLng;
  return {
    lat, lng,
    source: String(g.source || ""),
    lot: String(g.lot || ""),
    plan: String(g.plan || ""),
    lotPlan: String(g.lotPlan || ""),
    locality: String(g.locality || ""),
    label: String(g.label || ""),
    areaText: String(g.areaText || ""),
    accessNote: String(g.accessNote || "").replace(/\s+/g, " ").trim(),
    tipLat: validPoint(tipLat, tipLng) ? tipLat : null,
    tipLng: validPoint(tipLat, tipLng) ? tipLng : null,
  };
}

/** A pin counts only when this save came from QLD Globe and the address has not changed. */
export function qldVerifiedPoint(job) {
  const point = savedPoint(job);
  if (!point || point.source !== QLD_SOURCE) return null;
  return point;
}

export function jobLotLabel(job) {
  return lotPlanText(savedPoint(job));
}

/** Lot and address, for the job card. The map link itself uses the coordinates. */
export function jobPlaceLabel(job) {
  const lot = jobLotLabel(job);
  const address = String(job && job.address || "").replace(/\s+/g, " ").trim();
  return [lot, address].filter(Boolean).join(" · ");
}

export function verifiedStatus(job) {
  const point = qldVerifiedPoint(job);
  if (point) return { state: "verified", text: verifiedBadge(point) };
  const g = job && job.geo;
  const addr = normAddress(job && job.address);
  if (g && g.source === QLD_SOURCE && addr && normAddress(g.query) && normAddress(g.query) !== addr) {
    return { state: "changed", text: "Address changed since the QLD Globe check." };
  }
  return { state: "unchecked", text: "" };
}

export function verifiedNote(job) {
  const point = qldVerifiedPoint(job);
  return point ? verifiedBadge(point) : "";
}

/** Skip another lookup when this address already has a manual pin or a QLD Globe pin. A Nominatim pin is not verified. */
export function shouldAutoVerify(job, address) {
  const next = { ...(job || {}), address: address == null ? (job && job.address) : address };
  if (!normAddress(next.address)) return false;
  const point = savedPoint(next);
  if (!point) return true;
  return point.source !== QLD_SOURCE && point.source !== "manual";
}

/** Office badge and the crew "Verified by QLD Globe" line. Official label, then lot/plan. */
export function verifiedBadge(hit) {
  if (!hit) return "";
  const lot = lotPlanText(hit);
  const label = String(hit.label || "").replace(/\s+/g, " ").trim();
  const bits = ["Verified by QLD Globe"];
  if (label) bits.push(label);
  if (lot) bits.push(lot);
  return bits.join(" · ");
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
  for (const key of ["lot", "plan", "lotPlan", "locality", "label", "areaText"]) {
    const v = String(hit[key] || "").replace(/\s+/g, " ").trim();
    if (v) geo[key] = v.slice(0, 160);
  }
  const source = String(hit.source || "").trim();
  if (/^[a-z0-9-]{1,40}$/.test(source)) geo.source = source;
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
  const extra = activeMapsSuffix ? ", " + activeMapsSuffix : "";
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(String(address || "") + extra);
}

function pointOnJob(job) {
  const saved = savedPoint(job);
  if (saved) return saved;
  const lat = job && +job.lat, lng = job && +job.lng;
  if (validPoint(lat, lng)) return { lat, lng };
  return null;
}

/** Navigate. Saved coordinates win over the address text. */
export function jobNavHref(job) {
  const point = pointOnJob(job);
  if (point) return drivingDirectionsHref(point.lat, point.lng);
  return addressSearchHref(job && job.address);
}

/** Open the spot. Saved coordinates win over the address text. */
export function jobMapsHref(job) {
  const point = pointOnJob(job);
  if (point) return `https://www.google.com/maps/search/?api=1&query=${point.lat},${point.lng}`;
  return addressSearchHref(job && job.address);
}

export function jobNavTitle(job) {
  if (qldVerifiedPoint(job)) return "Directions to the entry pin";
  return savedPoint(job) || (job && validPoint(+job.lat, +job.lng)) ? "Directions to the saved pin" : "";
}

/** Documented Globe share link. lat/lng are decimal degrees so the spot is in the URL. */
export function qldGlobeHref(lat, lng) {
  const la = +lat, ln = +lng;
  if (!validPoint(la, ln)) return QLD_GLOBE_HREF;
  const q = new URLSearchParams({
    topic: "property",
    lat: la.toFixed(6),
    lng: ln.toFixed(6),
    zoom: "18",
  });
  return "https://qldglobe.information.qld.gov.au/?" + q.toString();
}

export function defaultLayerFlags() {
  return { cadastre: false, imagery: false, contours: false, flood: false };
}

export function readLayerFlags(storage) {
  const flags = defaultLayerFlags();
  try {
    const raw = storage && storage.getItem ? storage.getItem(QLD_LAYER_STORE) : "";
    const parsed = JSON.parse(raw || "null");
    if (!parsed || typeof parsed !== "object") return flags;
    for (const layer of QLD_LAYERS) flags[layer.id] = parsed[layer.id] === true;
  } catch { /* private mode or bad json */ }
  return flags;
}

export function writeLayerFlags(storage, flags) {
  if (!storage || !storage.setItem) return;
  const out = defaultLayerFlags();
  for (const layer of QLD_LAYERS) out[layer.id] = !!(flags && flags[layer.id]);
  try { storage.setItem(QLD_LAYER_STORE, JSON.stringify(out)); } catch { /* private mode */ }
}

export function parsePlaceQuery(raw) {
  const text = String(raw || "").replace(/\s+/g, " ").trim();
  const cleaned = text
    .replace(/,?\s*\b(?:QLD|Queensland)\b\.?/ig, " ")
    .replace(/\b\d{4}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const lotplanMatch = cleaned.match(LOTPLAN_RE);
  const spacedPlan = cleaned.match(LOT_ON_PLAN_RE);
  const lotplan = lotplanMatch
    ? (lotplanMatch[1] + lotplanMatch[2] + lotplanMatch[3]).toUpperCase()
    : spacedPlan ? (spacedPlan[1] + spacedPlan[2]).toUpperCase() : "";
  const parenNumber = (cleaned.match(PAREN_NUM_RE) || [])[1];
  const hashNumber = (cleaned.match(HASH_NUM_RE) || [])[1];
  const stNoNumber = (cleaned.match(ST_NO_RE) || [])[1];
  const lotMatch = cleaned.match(LOT_WORD_RE);
  const lotWord = lotMatch ? lotMatch[1].toUpperCase() : "";
  const parts = cleaned.split(",").map(s => s.trim()).filter(Boolean);
  let locality = "";
  let street = parts[0] || cleaned;
  if (parts.length >= 2) {
    locality = parts[parts.length - 1];
    street = parts.slice(0, -1).join(" ");
  }
  street = street.replace(LOT_ON_PLAN_RE, " ").replace(LOT_WORD_RE, " ").replace(LOTPLAN_RE, " ").replace(PAREN_NUM_RE, " ").replace(HASH_NUM_RE, " ").replace(ST_NO_RE, " ").replace(/\s+/g, " ").trim();
  let number = "";
  const num = street.match(/^(\d{1,5}[a-z]?)\s+(.+)$/i);
  if (num) {
    number = num[1].toUpperCase();
    street = num[2];
  } else if (parenNumber) number = String(parenNumber).toUpperCase();
  else if (hashNumber) number = String(hashNumber).toUpperCase();
  else if (stNoNumber) number = String(stNoNumber).toUpperCase();
  const words = street.split(" ").filter(Boolean);
  let typeAt = -1;
  for (let i = 0; i < words.length; i++) {
    if (STREET_TYPES[words[i].toLowerCase()]) typeAt = i;
  }
  let streetWords = words;
  if (typeAt >= 0) {
    if (!locality && typeAt < words.length - 1) locality = words.slice(typeAt + 1).join(" ");
    streetWords = words.slice(0, typeAt);
  }
  return {
    text,
    locality: tidyName(locality),
    streetName: tidyName(streetWords.join(" ")),
    number,
    lotWord,
    lotplan,
  };
}

const STREET_TYPE_RE = new RegExp("\\b(" + Object.keys(STREET_TYPES).join("|") + ")\\b", "i");

/** Hipages-style "Springfield Lakes QLD 4300": a locality, no lot and no street. */
export function isSuburbOnlyAddress(raw) {
  const parsed = parsePlaceQuery(raw);
  if (!parsed.text) return false;
  if (parsed.number || parsed.lotWord || parsed.lotplan) return false;
  if (STREET_TYPE_RE.test(parsed.text)) return false;
  return true;
}

/** Attribute query for the address layer. Empty when it would scan the whole state. */
export function addressWhere(parsed) {
  if (!parsed) return "";
  if (parsed.lotplan && /^[0-9]{1,5}[A-Z]{2,3}[0-9]{3,7}$/.test(parsed.lotplan)) {
    return `lotplan='${parsed.lotplan}'`;
  }
  const loc = sqlQuote(parsed.locality);
  const name = sqlQuote(parsed.streetName);
  const lot = sqlQuote(parsed.lotWord);
  const num = sqlQuote(parsed.number);
  // "Lot 57 Peony Lane" with no suburb: street name and lot number only.
  if (!loc && name && lot && !num) return `UPPER(street_name)=${name} AND lot=${lot}`;
  // "Lot 59 (62) Peony Lane" has no suburb either. Keep both numbers.
  // "Lot 60 (60) Peony Lane" repeats one number: lot 60 or street number 60.
  if (!loc && name && lot && num) {
    const filter = lot === num ? `(lot=${lot} OR street_number=${num})` : `lot=${lot} AND street_number=${num}`;
    return `UPPER(street_name)=${name} AND ${filter}`;
  }
  if (!loc || !name) return "";
  let where = `UPPER(locality)=${loc} AND UPPER(street_name)=${name}`;
  if (lot && num && lot !== num) where += ` AND lot=${lot} AND street_number=${num}`;
  // The same number in both places is still that number. Dropping both
  // searches the whole street and a neighbour can be saved as the pin.
  else if (lot && num) where += ` AND (lot=${lot} OR street_number=${num})`;
  else if (lot && !num) where += ` AND (lot=${lot} OR street_number=${lot})`;
  else if (num && !lot) where += ` AND street_number=${num}`;
  return where;
}

export function locatorUrl(text) {
  const q = new URLSearchParams({
    SingleLine: String(text || "").slice(0, 200),
    outSR: "4326",
    maxLocations: String(QLD_MAX_CANDIDATES),
    f: "json",
    outFields: "Match_addr,Addr_type,Score,ShortLabel,LongLabel,City,Nbrhd,StName,AddNum",
  });
  return QLD_LOCATOR + "?" + q.toString();
}

export function addressQueryUrl(where) {
  const q = new URLSearchParams({
    where: String(where || ""),
    outFields: "lot,plan,lotplan,address,locality,local_authority,street_full,street_name,street_number,latitude,longitude",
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
    outFields: "lot,plan,lotplan,locality,statedarea,statedareaunit",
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
  const q = new URLSearchParams({
    geometry: `${ln},${la}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "lot,plan,lotplan,locality,statedarea,statedareaunit",
    returnGeometry: "false",
    resultRecordCount: "1",
    f: "json",
  });
  return QLD_PARCEL_QUERY + "?" + q.toString();
}

export function formatArea(value, unit) {
  const n = +value;
  if (!Number.isFinite(n) || n <= 0) return "";
  const u = String(unit || "Square Meter").toLowerCase();
  const num = n >= 100 ? Math.round(n).toLocaleString("en-AU") : String(Math.round(n * 10) / 10);
  if (u.includes("hectare")) return `${num} ha`;
  if (u.includes("kilometre") || u.includes("kilometer")) return `${num} km²`;
  return `${num} m²`;
}

export function identifyCard(json, lat, lng) {
  const f = json && json.features && json.features[0];
  if (!f) return null;
  const a = f.attributes || {};
  const lot = String(a.lot || "").trim();
  const plan = String(a.plan || "").trim();
  const lotPlan = String(a.lotplan || "").trim();
  if (!lot && !plan && !lotPlan) return null;
  return {
    lat: +lat, lng: +lng,
    lot, plan, lotPlan,
    locality: String(a.locality || "").trim(),
    address: String(a.address || "").trim(),
    areaText: formatArea(a.statedarea != null ? a.statedarea : a.lot_area, a.statedareaunit),
  };
}

export function ringCentroid(rings) {
  let lat = 0, lng = 0, n = 0;
  for (const ring of rings || []) {
    const pts = ring || [];
    const end = pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? pts.length - 1 : pts.length;
    for (let i = 0; i < end; i++) {
      lat += pts[i][0];
      lng += pts[i][1];
      n += 1;
    }
  }
  if (!n) return null;
  return { lat: lat / n, lng: lng / n };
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
    const label = String(attrs.Match_addr || c.address || "").trim();
    const addNum = String(attrs.AddNum || attrs.AddNumFrom || "").trim();
    const fromLabel = (label.match(/^(\d{1,5}[a-z]?)\b/i) || [])[1] || "";
    out.push({
      label,
      lat, lng,
      score: Number(c.score != null ? c.score : attrs.Score) || 0,
      kind,
      lot: "", plan: "", lotPlan: "",
      streetNumber: addNum || fromLabel,
      locality: String(attrs.Nbrhd || attrs.City || "").replace(/,.*$/, "").trim(),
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
    const streetNumber = String(a.street_number || "").trim();
    const exactNumber = !!(wanted && (lot.toUpperCase() === wanted || streetNumber.toUpperCase() === wanted));
    const exactLotPlan = !!(wantedPlan && lotPlan.toUpperCase() === wantedPlan);
    let score = 50;
    if (exactLotPlan) score = 100;
    else if (exactNumber) score = 96;
    out.push({
      label: String(a.address || "").trim(),
      lat, lng, score, kind: "point",
      lot, plan, lotPlan, streetNumber,
      locality: String(a.locality || "").trim(),
      source: QLD_SOURCE,
      exactNumber, exactLotPlan,
    });
  }
  return out;
}

export function matchesFromParcel(json) {
  const out = [];
  for (const f of (json && json.features) || []) {
    const a = f.attributes || {};
    const rings = parcelRingsLatLng({ features: [f] });
    const c = ringCentroid(rings);
    if (!c || !validPoint(c.lat, c.lng)) continue;
    const lot = String(a.lot || "").trim();
    const plan = String(a.plan || "").trim();
    const lotPlan = String(a.lotplan || (lot && plan ? lot + plan : "")).trim();
    out.push({
      label: lotPlanText({ lot, plan, lotPlan }) || lotPlan,
      lat: c.lat, lng: c.lng, score: 100, kind: "point",
      lot, plan, lotPlan,
      locality: String(a.locality || "").trim(),
      areaText: formatArea(a.statedarea, a.statedareaunit),
      source: QLD_SOURCE,
      exactNumber: false,
      exactLotPlan: true,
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
    if (m.streetNumber && (m.lotPlan || !prev.streetNumber)) prev.streetNumber = m.streetNumber;
    if (m.exactLotPlan) prev.exactLotPlan = true;
    if (m.exactNumber) prev.exactNumber = true;
    if (m.exactPlace) prev.exactPlace = true;
    if (m.kind === "point") prev.kind = "point";
    if (m.label && (m.lotPlan || !prev.label)) prev.label = m.label;
    if (!prev.locality && m.locality) prev.locality = m.locality;
  }
  return out.sort((a, b) => (b.score || 0) - (a.score || 0) || String(a.label).localeCompare(String(b.label)));
}

function requestedNumbers(parsed) {
  const lot = String(parsed && parsed.lotWord || "").trim().toUpperCase();
  const num = String(parsed && parsed.number || "").trim().toUpperCase();
  const out = [];
  if (lot) out.push(lot);
  if (num && num !== lot) out.push(num);
  return out;
}

/** A hit whose lot and street number are both some other number. */
function differentNumber(parsed, match) {
  const wanted = requestedNumbers(parsed);
  if (!wanted.length || !match) return false;
  const have = [String(match.lot || "").trim().toUpperCase(), String(match.streetNumber || "").trim().toUpperCase()].filter(Boolean);
  if (!have.length) return false;
  return !have.some(value => wanted.includes(value));
}

/**
 * A confident match is one of:
 * a single point at 90 or above with nothing else at 85 or above,
 * one lot-on-plan, or one lot (or street number) on that street and locality.
 * A road with several houses is not. A different house number is not.
 */
export function pickAutoMatch(matches, parsed) {
  const list = (matches || []).filter(m => !differentNumber(parsed, m));
  const exact = list.filter(m => m.exactLotPlan && m.kind === "point");
  if (exact.length === 1) return exact[0];
  const place = list.filter(m => m.exactPlace && m.kind === "point");
  if (place.length === 1) return place[0];
  const points = list.filter(m => m.kind === "point" && (m.score || 0) >= 90);
  if (points.length !== 1) return null;
  const best = points[0];
  if (list.some(m => m !== best && (m.score || 0) >= 85)) return null;
  return best;
}

async function fetchJson(url, fetchImpl) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), QLD_TIMEOUT_MS) : null;
  try {
    const res = await fetchImpl(url, { headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined });
    if (!res || !res.ok) throw new Error("qld-http");
    return res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function searchQld(query, fetchImpl) {
  const parsed = parsePlaceQuery(query);
  if (!parsed.text) return { ok: true, status: "empty", matches: [], auto: null, more: false };
  if (isSuburbOnlyAddress(query)) {
    return { ok: true, status: "suburb-only", matches: [], auto: null, more: false, onlySuburb: true };
  }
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
  if (where) {
    await pull(addressQueryUrl(where), json => {
      const rows = matchesFromAddress(json, parsed);
      const features = (json && json.features) || [];
      const specific = !!(parsed.lotWord || parsed.number || parsed.lotplan);
      if (specific && rows.length === 1 && features.length === 1 && !(json && json.exceededTransferLimit) && !differentNumber(parsed, rows[0])) rows[0].exactPlace = true;
      return rows;
    });
  }
  if (parsed.lotplan) {
    const url = parcelUrl(parsed.lotplan);
    if (url) await pull(url, matchesFromParcel);
  }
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
    auto: pickAutoMatch(matches, parsed),
    more,
    onlySuburb,
  };
}

const PRECISE_KIND = new Set(["house", "building", "address", "yes", "residential", "farm", "isolated_dwelling", "premise", "point", "subpremise"]);

/** A house, building, or QLD point. A street, suburb, or bare coordinate is not. */
export function geocodeIsPrecise(hit) {
  if (!hit || !validPoint(+hit.lat, +hit.lng)) return false;
  if (hit.kind === "point" || hit.exactLotPlan) return true;
  if (hit.kind === "street" || hit.kind === "locality" || hit.kind === "other") return false;
  const precision = String(hit.precision || hit.addresstype || hit.type || hit.layer || "").toLowerCase();
  const cls = String(hit.class || "").toLowerCase();
  if (COARSE_GEO.has(precision) || cls === "highway" || cls === "boundary") return false;
  if (cls === "place" && !PRECISE_KIND.has(precision)) return false;
  const rank = hit.place_rank == null ? null : +hit.place_rank;
  if (rank != null && rank < 27) return false;
  if (precision === "point" || PRECISE_KIND.has(precision)) return true;
  if (rank != null && rank >= 30) return true;
  return false;
}

/**
 * Verification always searches QLD Globe. A confident QLD point is `pin` with source qld-globe.
 * Nominatim is only `fallback`, for the crew map, and never counts as verified.
 */
export async function resolveSite(address, options = {}) {
  const fetchImpl = options.fetch || fetch;
  const qld = await searchQld(address, fetchImpl);
  let fallback = null;
  if ((!qld.ok || !qld.auto) && typeof options.geocode === "function") {
    try {
      const hit = await options.geocode(address);
      if (hit && validPoint(+hit.lat, +hit.lng)) fallback = { ...hit, source: hit.source || "nominatim" };
    } catch { fallback = null; }
  }
  if (!qld.ok) return { ok: false, status: "unavailable", pin: null, matches: [], auto: null, onlySuburb: false, fallback };
  const pin = qld.auto ? { ...qld.auto, source: QLD_SOURCE } : null;
  return {
    ok: true,
    status: qld.onlySuburb ? "suburb-only" : qld.status,
    pin,
    matches: qld.matches || [],
    auto: pin,
    onlySuburb: !!qld.onlySuburb,
    more: !!qld.more,
    fallback,
  };
}

export function searchStatusText(result) {
  if (!result || result.status === "unavailable") return "QLD Globe is unavailable. The address is saved as typed.";
  if (result && result.onlySuburb) return "QLD Globe found the suburb, not a lot. The address is saved as typed.";
  if (!result || result.status === "not-found" || result.status === "empty") return "Not found in QLD Globe. The address is saved as typed.";
  if (result.auto) return verifiedBadge(result.auto);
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
  return `<details class="qld-layers"><summary>Layers</summary>${boxes}<p class="qld-attrib">${attributionHtml()}</p></details>`;
}

export function identifyCardHtml(card) {
  const globe = qldGlobeHref(card && card.lat, card && card.lng);
  const link = `<a href="${esc(globe)}" target="_blank" rel="noopener">Open in Queensland Globe</a>`;
  const lot = lotPlanText(card);
  if (!lot) return `<p class="qld-card-miss">No lot at that point.</p>${link}`;
  const bits = [card.areaText, card.locality, card.address].map(s => String(s || "").trim()).filter(Boolean);
  return `<p class="qld-card-lot"><b>${esc(lot)}</b></p>${bits.length ? `<p>${esc(bits.join(" · "))}</p>` : ""}${link}`;
}

export function matchesHtml(matches) {
  return (matches || []).map((m, i) => {
    const lot = lotPlanText(m);
    return `<button type="button" class="qld-match" data-qld-pick="${i}"><b>${esc(m.label || "QLD place")}</b>${lot ? `<span class="sub"> · ${esc(lot)}</span>` : ""}</button>`;
  }).join("");
}

function linksHtml(point, region = "AU") {
  const us = String(region || "").toUpperCase() === "US";
  const globe = us ? "" : `<a href="${esc(qldGlobeHref(point && point.lat, point && point.lng))}" target="_blank" rel="noopener">Open in Queensland Globe</a>`;
  const dirs = point ? `<a href="${esc(drivingDirectionsHref(point.lat, point.lng))}" target="_blank" rel="noopener">Get directions</a>` : "";
  const maps = point ? `<a href="${esc(jobMapsHref({ address: "pin", lat: point.lat, lng: point.lng }))}" target="_blank" rel="noopener">Open in Google Maps</a>` : "";
  return [globe, dirs, maps].filter(Boolean).join(" · ");
}

/** Search UI for the office job form. Crew get an empty string. */
export function qldPanelHtml({ office, job, region = "AU" } = {}) {
  if (!office) return "";
  const us = String(region || "").toUpperCase() === "US";
  const status = verifiedStatus(job || {});
  const point = qldVerifiedPoint(job || {}) || savedPoint(job || {});
  const klass = status.state === "verified" || (us && point) ? "qld-status ok" : "qld-status";
  const statusText = us
    ? (point ? "Map pin from the address search." : "Check the address to drop a pin.")
    : status.text;
  return `<div class="qld-check" data-qld-panel>
    <p class="${klass}" data-qld-status>${esc(statusText)}</p>
    <button type="button" class="sm-btn" data-qld-check>${us ? "Check address" : "Check with QLD Globe"}</button>
    <div data-qld-matches></div>
    <div class="qld-map" data-qld-map${point ? "" : " hidden"}></div>
    <p class="sub">${us ? "Drag the pin to the gate, or drop a new one. Navigate uses that pin." : "Aerial shows the lot. Drag the pin to the gate, or drop a new one. Navigate uses that pin."}</p>
    <button type="button" class="sm-btn" data-qld-drop>Drop a pin</button>
    <p class="qld-card" data-qld-card hidden></p>
    <label class="qld-note">Access note<input data-qld-note maxlength="160" value="${esc(point && point.accessNote || "")}" placeholder="Enter off the back lane"></label>
    <button type="button" class="sm-btn" data-qld-tip>${point && point.tipLat != null ? "Clear tip / stockpile" : "Mark tip / stockpile"}</button>
    <button type="button" class="sm-btn" data-qld-measure>Measure</button>
    <button type="button" class="sm-btn" data-qld-sentinel>Weather onsite</button>
    <button type="button" class="sm-btn" data-qld-3d>3D site</button>
    <canvas class="qld-3d" data-qld-3d-view hidden width="480" height="280"></canvas>
    <p class="qld-tool" data-qld-tool></p>
    <p class="qld-rain" data-qld-rain></p>
    <img class="qld-sentinel" data-qld-sentinel-img alt="Weather onsite preview" hidden>
    ${us ? "" : qldLayerBarHtml()}
    <p class="qld-links" data-qld-links>${point ? linksHtml(point, region) : qldLinksHtml(null, region)}</p>
  </div>`;
}

export function qldLinksHtml(point, region = "AU") {
  if (String(region || "").toUpperCase() === "US") return point ? linksHtml(point, region) : "";
  return point ? linksHtml(point, region) : `<a href="${esc(qldGlobeHref())}" target="_blank" rel="noopener">Open in Queensland Globe</a>`;
}
