// Site inspect. A lot on the Queensland aerial, before a quote or a visit.
// Public layers that answered on 1 December 2026 are included. Powerlines did not.

import { pathMetres, ringAreaSqm, formatMeasure } from "./site-measure.js";
import { identifyUrl, lotPlanText, parcelUrl, qldGlobeHref, searchQld } from "./qld-globe.js";
import { planDocumentUpload } from "./job-documents.js";

const GIS = "https://spatial-gis.information.qld.gov.au/arcgis/rest/services";
const IMG = "https://spatial-img.information.qld.gov.au/arcgis/rest/services";
const OFFICE = new Set(["admin", "manager", "supervisor"]);

export const QLD_DEM_IDENTIFY = IMG + "/Elevation/QldDem/ImageServer/identify";
export const INSPECT_CREDIT = "© State of Queensland. Elevation from the public QldDem service. CC BY 4.0.";

export const INSPECT_OVERLAYS = Object.freeze([
  Object.freeze({
    id: "koala", label: "Koala habitat", layers: "1,3",
    exportUrl: GIS + "/Environment/KoalaPlan/MapServer/export",
    queryUrl: GIS + "/Environment/KoalaPlan/MapServer/1/query",
  }),
  Object.freeze({
    id: "acid", label: "Acid sulfate soils", layers: "1902",
    exportUrl: GIS + "/GeoscientificInformation/SoilsAndLandResource/MapServer/export",
    queryUrl: GIS + "/GeoscientificInformation/SoilsAndLandResource/MapServer/1902/query",
  }),
  Object.freeze({
    id: "easement", label: "Easements", layers: "9",
    exportUrl: GIS + "/PlanningCadastre/LandParcelPropertyFramework/MapServer/export",
    queryUrl: GIS + "/PlanningCadastre/LandParcelPropertyFramework/MapServer/9/query",
  }),
]);

export const SKIPPED_OVERLAYS = Object.freeze([
  Object.freeze({
    id: "power",
    label: "Powerlines",
    reason: "Queensland's public energy service lists cathodic protection points only, not powerlines. Type overhead lines in the access notes.",
  }),
]);

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function clean(value, max) {
  return String(value || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function inspectRole(me) {
  if (!me) return "";
  return String(me.staffRole || me.role || "");
}

export function assignedToJob(job, me) {
  if (!job || !me) return false;
  const uid = String(me.uid || "");
  const name = String(me.name || "").trim().toLowerCase();
  if (uid && (job.assigned || []).some(id => String(id) === uid)) return true;
  return !!(name && (job.assignedNames || []).some(n => String(n).trim().toLowerCase() === name));
}

/** "edit" for office, "read" for crew on their job, "none" otherwise. */
export function inspectAccess(me, job) {
  const role = inspectRole(me);
  if (OFFICE.has(role)) return "edit";
  if ((role === "operator" || role === "labourer") && job && assignedToJob(job, me)) return "read";
  return "none";
}

export function demIdentifyUrl(lat, lng) {
  const la = +lat, ln = +lng;
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return "";
  const q = new URLSearchParams({
    geometry: JSON.stringify({ x: ln, y: la, spatialReference: { wkid: 4326 } }),
    geometryType: "esriGeometryPoint",
    returnGeometry: "false",
    returnCatalogItems: "false",
    f: "json",
  });
  return QLD_DEM_IDENTIFY + "?" + q.toString();
}

export function metresFromDem(json) {
  const value = json && json.value != null ? +json.value : NaN;
  return Number.isFinite(value) ? value : null;
}

/** Points along a straight line, including both ends. */
export function profilePoints(a, b, steps = 8) {
  const n = Math.max(2, Math.min(20, steps | 0));
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    out.push({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
  }
  return out;
}

export function slopeFromSamples(samples) {
  const rows = (samples || []).filter(row => row && Number.isFinite(+row.metres) && Number.isFinite(+row.lat) && Number.isFinite(+row.lng));
  if (rows.length < 2) return null;
  let high = rows[0], low = rows[0];
  for (const row of rows) {
    if (row.metres > high.metres) high = row;
    if (row.metres < low.metres) low = row;
  }
  const run = pathMetres(rows);
  const fall = Math.round((high.metres - low.metres) * 10) / 10;
  const percent = run > 1 ? Math.round((fall / run) * 1000) / 10 : null;
  const oneIn = percent ? Math.max(1, Math.round(100 / percent)) : null;
  return {
    fall,
    run: Math.round(run),
    high: Math.round(high.metres * 10) / 10,
    low: Math.round(low.metres * 10) / 10,
    percent,
    oneIn,
    text: percent == null ? `About ${fall} m of fall` : `About ${fall} m of fall over ${Math.round(run)} m, roughly 1 in ${oneIn}`,
  };
}

export function lotSummary(card, rings) {
  const area = ringAreaSqm((rings || []).map(pair => ({ lat: pair[0], lng: pair[1] })));
  return {
    lotPlan: lotPlanText(card || {}),
    areaText: card && card.areaText ? card.areaText : (area >= 1 ? formatMeasure((rings || []).map(pair => ({ lat: pair[0], lng: pair[1] }))) : ""),
    areaSqm: area >= 1 ? Math.round(area) : null,
    locality: card && card.locality ? card.locality : "",
  };
}

export function cleanAccess(input) {
  const src = input || {};
  return {
    gate: clean(src.gate, 200),
    truck: clean(src.truck, 200),
    overhead: clean(src.overhead, 200),
  };
}

export function cleanPins(pins) {
  return (pins || []).slice(0, 12).map((pin, index) => ({
    id: clean(pin && pin.id, 24) || "p" + (index + 1),
    lat: Number(pin && pin.lat),
    lng: Number(pin && pin.lng),
    note: clean(pin && pin.note, 200),
  })).filter(pin => Number.isFinite(pin.lat) && Number.isFinite(pin.lng) && Math.abs(pin.lat) <= 90 && Math.abs(pin.lng) <= 180);
}

export function inspectLookupUrls(query) {
  return { search: "searchQld", parcel: parcelUrl(query), identify: identifyUrl };
}

export async function lookupInspect(query, fetchImpl) {
  const found = await searchQld(query, fetchImpl);
  return found;
}

function pdfEscape(text) {
  return String(text || "").replace(/[^\x20-\x7e]/g, " ").replace(/[()\\]/g, ch => "\\" + ch);
}

/** A one-page PDF. Text only, so it fits the job-document types. No prices. */
export function snapshotPdf(input = {}) {
  const access = cleanAccess(input.access);
  const lines = [
    "CallUp site check",
    input.address || "",
    input.lotPlan || "",
    input.areaText ? "Area " + input.areaText : "",
    input.slope || "",
    access.gate ? "Gate: " + access.gate : "",
    access.truck ? "Truck access: " + access.truck : "",
    access.overhead ? "Overhead lines: " + access.overhead : "",
    input.notes || "",
    ...(cleanPins(input.pins).map(pin => "Pin " + pin.note + " (" + pin.lat.toFixed(5) + ", " + pin.lng.toFixed(5) + ")")),
    input.measure ? "Measure " + input.measure : "",
    INSPECT_CREDIT,
  ].map(line => clean(line, 180)).filter(Boolean).slice(0, 36);
  const commands = lines.map((line, i) => `BT /F1 11 Tf 48 ${760 - i * 18} Td (${pdfEscape(line)}) Tj ET`).join("\n");
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${commands.length} >> stream\n${commands}\nendstream endobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const xref = [0];
  for (const obj of objects) {
    xref.push(pdf.length);
    pdf += obj;
  }
  const start = pdf.length;
  pdf += `xref\n0 ${xref.length}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < xref.length; i++) pdf += String(xref[i]).padStart(10, "0") + " 00000 n \n";
  pdf += `trailer << /Size ${xref.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  const bytes = new TextEncoder().encode(pdf);
  return { name: "Site check.pdf", contentType: "application/pdf", bytes, text: lines.join("\n") };
}

export function jobSnapshotPlan({ companyId, jobId, uid, name, pdf }) {
  const file = { name: (pdf && pdf.name) || "Site check.pdf", type: "application/pdf", size: pdf && pdf.bytes ? pdf.bytes.length : 0 };
  return planDocumentUpload({
    companyId, jobId, uid, uploaderName: name, file,
    visibility: "crew", displayName: "Site check",
  });
}

export function siteCheckBody({ companyId, clientId, clientName, address, lotPlan, areaText, slope, access, notes, pins, createdBy, createdByName } = {}) {
  const id = "s" + Math.random().toString(36).slice(2, 12).replace(/[^a-z0-9]/g, "a").padEnd(10, "a").slice(0, 10);
  const body = {
    companyId: String(companyId || ""),
    clientId: clean(clientId, 80),
    clientName: clean(clientName, 80) || "Client",
    address: clean(address, 160),
    lotPlan: clean(lotPlan, 40),
    areaText: clean(areaText, 40),
    slope: clean(slope, 160),
    accessGate: cleanAccess(access).gate,
    accessTruck: cleanAccess(access).truck,
    accessOverhead: cleanAccess(access).overhead,
    notes: clean(notes, 500),
    pinsText: cleanPins(pins).map(pin => pin.note).filter(Boolean).join("; ").slice(0, 500),
    createdBy: String(createdBy || ""),
    createdByName: clean(createdByName, 80) || "Staff",
  };
  return { id, body };
}

export function inspectHtml({ access = "edit", address = "", summary = {}, slope = "", accessNotes = {}, notes = "", credit = INSPECT_CREDIT } = {}) {
  const read = access !== "edit";
  const lock = read ? " disabled" : "";
  const acc = accessNotes || {};
  return `<div class="inspect-screen">
    <div class="eye-map-wrap"><div id="inspectmap" class="eye-map"></div></div>
    <aside class="eye-side">
      <div class="eye-head"><button type="button" data-inspect-back>Back</button><h1>Site inspect</h1></div>
      <p>${esc(summary.lotPlan || "Lot not loaded yet")}${summary.areaText ? " · " + esc(summary.areaText) : ""}${summary.locality ? " · " + esc(summary.locality) : ""}</p>
      <form id="inspectform">
        <label>Address or lot/plan<input name="address" value="${esc(address)}"${lock}></label>
        <label>Client<input name="client" value="${esc(summary.client || "")}"${lock}></label>
        <button type="button" data-inspect-find${lock}>Look up</button>
        <p class="sub">${esc(slope || "Draw a line across the lot for the fall.")}</p>
        <p class="sub">Measure: draw for distance. Close the shape for area.</p>
        <label>Gate<input name="gate" value="${esc(acc.gate || "")}"${lock}></label>
        <label>Truck access<input name="truck" value="${esc(acc.truck || "")}"${lock}></label>
        <label>Overhead lines<input name="overhead" value="${esc(acc.overhead || "")}"${lock}></label>
        <label>Notes<textarea name="notes"${lock}>${esc(notes)}</textarea></label>
        ${read ? "" : `<button type="button" data-inspect-save>Save site check</button>`}
      </form>
      <p class="sub">${INSPECT_OVERLAYS.map(layer => esc(layer.label)).join(" · ")}</p>
      <p class="sub">${esc(SKIPPED_OVERLAYS[0].reason)}</p>
      <p class="sub">${esc(credit)}</p>
      ${summary.globe ? `<p><a href="${esc(summary.globe)}" target="_blank" rel="noopener">Open in Queensland Globe</a></p>` : ""}
    </aside>
  </div>`;
}

export function globeLink(lat, lng) {
  return qldGlobeHref(lat, lng);
}
