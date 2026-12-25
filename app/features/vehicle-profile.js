// Truck and trailer profiles for map, directions and best-route screens.
// Dimensions are stored in SI (metres, kilograms). Display follows the
// company AU/US region: metres and tonnes in Australia, feet-inches and
// pounds in the United States. This file never reads or shows a price.

import { companyRegion } from "./region.js";

export const VEHICLE_STORE_KEY = "callup.vehicleProfile.v1";
export const ROUTING_STORE_KEY = "callup.routingConfig.v1";

export const VEHICLE_PRESETS = Object.freeze([
  Object.freeze({
    id: "ute",
    nameAu: "Standard Car/Ute",
    nameUs: "Standard Car/Pickup",
    heightM: 1.8,
    lengthM: 5.4,
    widthM: 2.0,
    weightKg: 3500,
    axleCount: 2,
    trailerAttached: false,
  }),
  Object.freeze({
    id: "ute-plant",
    nameAu: "Ute + Plant Trailer",
    nameUs: "Pickup + Plant Trailer",
    heightM: 2.4,
    lengthM: 9.5,
    widthM: 2.4,
    weightKg: 6500,
    axleCount: 4,
    trailerAttached: true,
  }),
  Object.freeze({
    id: "rigid-tipper",
    nameAu: "Rigid Tipper",
    nameUs: "Rigid Dump Truck",
    heightM: 3.4,
    lengthM: 8.5,
    widthM: 2.5,
    weightKg: 22500,
    axleCount: 3,
    trailerAttached: false,
  }),
  Object.freeze({
    id: "rigid-tag",
    nameAu: "Rigid + Tag Trailer",
    nameUs: "Rigid + Tag Trailer",
    heightM: 4.1,
    lengthM: 19.0,
    widthM: 2.5,
    weightKg: 42500,
    axleCount: 6,
    trailerAttached: true,
  }),
  Object.freeze({
    id: "semi-low",
    nameAu: "Semi / Low Loader",
    nameUs: "Semi / Lowboy",
    heightM: 4.3,
    lengthM: 19.0,
    widthM: 2.5,
    weightKg: 45500,
    axleCount: 6,
    trailerAttached: true,
  }),
]);

const PRESET_BY_ID = new Map(VEHICLE_PRESETS.map(row => [row.id, row]));

export function presetById(id) {
  return PRESET_BY_ID.get(String(id || "")) || PRESET_BY_ID.get("ute");
}

export function presetLabel(preset, region = "AU") {
  const row = preset && preset.id ? preset : presetById(preset);
  return companyRegion({ region }) === "US" ? row.nameUs : row.nameAu;
}

function finite(n, fallback) {
  const v = Number(n);
  return Number.isFinite(v) ? v : fallback;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function metresToFeetInches(metres) {
  const m = Number(metres);
  if (!Number.isFinite(m)) return null;
  const totalIn = m / 0.0254;
  let feet = Math.floor(totalIn / 12);
  let inches = Math.round(totalIn - feet * 12);
  if (inches === 12) {
    feet += 1;
    inches = 0;
  }
  return { feet, inches };
}

export function feetInchesToMetres(feet, inches = 0) {
  const ft = Number(feet);
  const inch = Number(inches);
  if (!Number.isFinite(ft) || !Number.isFinite(inch)) return null;
  return (ft * 12 + inch) * 0.0254;
}

export function metresToFeet(metres) {
  const m = Number(metres);
  if (!Number.isFinite(m)) return null;
  return Math.round(m * 3.280839895 * 100) / 100;
}

export function feetToMetres(feet) {
  const n = Number(feet);
  if (!Number.isFinite(n)) return null;
  return n * 0.3048;
}

export function kgToTonnes(kg) {
  const n = Number(kg);
  if (!Number.isFinite(n)) return null;
  return Math.round(n / 10) / 100;
}

export function tonnesToKg(tonnes) {
  const n = Number(tonnes);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 1000);
}

export function kgToLbs(kg) {
  const n = Number(kg);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 2.2046226218);
}

export function lbsToKg(lbs) {
  const n = Number(lbs);
  if (!Number.isFinite(n)) return null;
  return n / 2.2046226218;
}

export function formatHeight(metres, region = "AU") {
  if (companyRegion({ region }) === "US") {
    const parts = metresToFeetInches(metres);
    if (!parts) return "";
    return `${parts.feet} ft ${parts.inches} in`;
  }
  const m = Number(metres);
  if (!Number.isFinite(m)) return "";
  return `${(Math.round(m * 100) / 100).toFixed(2).replace(/\.?0+$/, "")} m`;
}

export function formatLength(metres, region = "AU") {
  const m = Number(metres);
  if (!Number.isFinite(m)) return "";
  if (companyRegion({ region }) === "US") return `${metresToFeet(m)} ft`;
  return `${(Math.round(m * 10) / 10).toFixed(1).replace(/\.0$/, "")} m`;
}

export function formatWeight(kg, region = "AU") {
  const n = Number(kg);
  if (!Number.isFinite(n)) return "";
  if (companyRegion({ region }) === "US") return `${kgToLbs(n).toLocaleString("en-US")} lbs`;
  return `${kgToTonnes(n)} t`;
}

export function formatVehicleSummary(profile, region = "AU") {
  const v = normalizeVehicleProfile(profile);
  return `${formatHeight(v.heightM, region)} high · ${formatLength(v.lengthM, region)} long · ${formatLength(v.widthM, region)} wide · ${formatWeight(v.weightKg, region)} · ${v.axleCount} axles${v.trailerAttached ? " · trailer" : ""}`;
}

export function normalizeVehicleProfile(raw = {}) {
  const preset = presetById(raw.presetId || raw.id || "ute");
  const custom = raw.custom === true || raw.presetId === "custom";
  const base = custom ? presetById("ute") : preset;
  return {
    presetId: custom ? "custom" : (PRESET_BY_ID.has(raw.presetId) ? raw.presetId : (PRESET_BY_ID.has(raw.id) ? raw.id : base.id)),
    custom,
    name: String(raw.name || presetLabel(base)).slice(0, 80),
    heightM: clamp(finite(raw.heightM, base.heightM), 1, 6.5),
    lengthM: clamp(finite(raw.lengthM, base.lengthM), 2, 40),
    widthM: clamp(finite(raw.widthM, base.widthM), 1.2, 4.5),
    weightKg: clamp(finite(raw.weightKg, base.weightKg), 500, 120000),
    axleCount: Math.round(clamp(finite(raw.axleCount, base.axleCount), 2, 12)),
    trailerAttached: raw.trailerAttached == null ? !!base.trailerAttached : raw.trailerAttached === true,
  };
}

export function profileFromPreset(id, region = "AU") {
  const preset = presetById(id);
  return normalizeVehicleProfile({
    ...preset,
    presetId: preset.id,
    name: presetLabel(preset, region),
    custom: false,
  });
}

export function isHeavyVehicle(profile) {
  const v = normalizeVehicleProfile(profile);
  return v.trailerAttached || v.weightKg > 3500 || v.heightM > 2.5 || v.lengthM > 7.5 || v.presetId !== "ute";
}

export function vehicleFormValues(profile, region = "AU") {
  const v = normalizeVehicleProfile(profile);
  const us = companyRegion({ region }) === "US";
  const height = us ? metresToFeetInches(v.heightM) : { metres: Math.round(v.heightM * 100) / 100 };
  return {
    presetId: v.custom ? "custom" : v.presetId,
    heightM: us ? "" : String(height.metres),
    heightFt: us ? String(height.feet) : "",
    heightIn: us ? String(height.inches) : "",
    length: us ? String(metresToFeet(v.lengthM)) : String(Math.round(v.lengthM * 10) / 10),
    width: us ? String(metresToFeet(v.widthM)) : String(Math.round(v.widthM * 100) / 100),
    weight: us ? String(kgToLbs(v.weightKg)) : String(kgToTonnes(v.weightKg)),
    axleCount: String(v.axleCount),
    trailerAttached: v.trailerAttached,
  };
}

export function profileFromForm(fields = {}, region = "AU") {
  const us = companyRegion({ region }) === "US";
  const presetId = String(fields.presetId || "ute");
  if (presetId !== "custom" && PRESET_BY_ID.has(presetId) && fields.fromPreset === true) {
    return profileFromPreset(presetId, region);
  }
  const heightM = us
    ? feetInchesToMetres(fields.heightFt, fields.heightIn)
    : Number(fields.heightM);
  const lengthM = us ? feetToMetres(fields.length) : Number(fields.length);
  const widthM = us ? feetToMetres(fields.width) : Number(fields.width);
  const weightKg = us ? lbsToKg(fields.weight) : tonnesToKg(fields.weight);
  return normalizeVehicleProfile({
    presetId: presetId === "custom" || !PRESET_BY_ID.has(presetId) ? "custom" : presetId,
    custom: presetId === "custom" || !PRESET_BY_ID.has(presetId),
    name: fields.name,
    heightM,
    lengthM,
    widthM,
    weightKg,
    axleCount: fields.axleCount,
    trailerAttached: fields.trailerAttached === true || fields.trailerAttached === "true" || fields.trailerAttached === "on",
  });
}

function storeGet(key) {
  try {
    if (typeof localStorage === "undefined") return null;
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function storeSet(key, value) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* private mode */ }
}

export function loadVehicleProfile(companyId, region = "AU") {
  const saved = storeGet(VEHICLE_STORE_KEY);
  if (saved && typeof saved === "object") {
    if (!companyId || !saved.companyId || saved.companyId === companyId) {
      return normalizeVehicleProfile(saved.profile || saved);
    }
  }
  return profileFromPreset("ute", region);
}

export function saveVehicleProfile(profile, companyId) {
  const next = normalizeVehicleProfile(profile);
  storeSet(VEHICLE_STORE_KEY, { companyId: companyId || "", profile: next });
  return next;
}

export function defaultRoutingConfig() {
  return { routingProvider: "osm", hereApiKey: "", orsApiKey: "" };
}

export function normalizeRoutingConfig(raw = {}) {
  const provider = raw.routingProvider === "here" ? "here" : "osm";
  return {
    routingProvider: provider,
    hereApiKey: String(raw.hereApiKey || "").trim().slice(0, 120),
    orsApiKey: String(raw.orsApiKey || "").trim().slice(0, 120),
  };
}

export function loadRoutingConfig() {
  return normalizeRoutingConfig(storeGet(ROUTING_STORE_KEY) || defaultRoutingConfig());
}

export function saveRoutingConfig(partial) {
  const next = normalizeRoutingConfig({ ...loadRoutingConfig(), ...(partial || {}) });
  storeSet(ROUTING_STORE_KEY, next);
  return next;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function vehicleProfileFormHtml(profile, { region = "AU", idPrefix = "veh" } = {}) {
  const v = normalizeVehicleProfile(profile);
  const values = vehicleFormValues(v, region);
  const us = companyRegion({ region }) === "US";
  const options = VEHICLE_PRESETS.map(row => {
    const selected = !v.custom && v.presetId === row.id ? " selected" : "";
    return `<option value="${esc(row.id)}"${selected}>${esc(presetLabel(row, region))}</option>`;
  }).join("") + `<option value="custom"${v.custom ? " selected" : ""}>Custom truck + trailer</option>`;
  const heightFields = us
    ? `<label>Height (ft)<input name="heightFt" id="${esc(idPrefix)}hft" inputmode="numeric" value="${esc(values.heightFt)}"></label>
       <label>Height (in)<input name="heightIn" id="${esc(idPrefix)}hin" inputmode="numeric" value="${esc(values.heightIn)}"></label>`
    : `<label>Height (m)<input name="heightM" id="${esc(idPrefix)}hm" inputmode="decimal" value="${esc(values.heightM)}"></label>`;
  return `<fieldset class="veh-profile" id="${esc(idPrefix)}form">
    <legend>Truck &amp; trailer</legend>
    <label>Vehicle profile<select name="presetId" id="${esc(idPrefix)}preset">${options}</select></label>
    <p class="route-note" id="${esc(idPrefix)}summary">${esc(formatVehicleSummary(v, region))}</p>
    <div class="veh-grid">
      ${heightFields}
      <label>Length (${us ? "ft" : "m"})<input name="length" id="${esc(idPrefix)}len" inputmode="decimal" value="${esc(values.length)}"></label>
      <label>Width (${us ? "ft" : "m"})<input name="width" id="${esc(idPrefix)}wid" inputmode="decimal" value="${esc(values.width)}"></label>
      <label>${us ? "Gross weight (lbs)" : "GVM + GCM (t)"}<input name="weight" id="${esc(idPrefix)}wt" inputmode="decimal" value="${esc(values.weight)}"></label>
      <label>Axles<input name="axleCount" id="${esc(idPrefix)}ax" inputmode="numeric" value="${esc(values.axleCount)}"></label>
    </div>
    <label class="ck route-return"><input type="checkbox" name="trailerAttached" id="${esc(idPrefix)}trailer"${v.trailerAttached ? " checked" : ""}> Trailer attached</label>
  </fieldset>`;
}

export function routingSettingsHtml(config, { canEdit = false, region = "AU" } = {}) {
  const cfg = normalizeRoutingConfig(config);
  const lock = canEdit ? "" : " disabled";
  const profile = loadVehicleProfile("", region);
  return `<section class="pad" id="routingset">
    <h3>Truck routing</h3>
    <p class="sub">Default vehicle profile and the optional HERE truck router. OpenStreetMap routing works with no API key. A HERE key stays on this device and is never committed.</p>
    <form id="routeform" class="card jf">
      <label>Routing provider
        <select name="routingProvider"${lock}>
          <option value="osm"${cfg.routingProvider === "osm" ? " selected" : ""}>OpenStreetMap (no key)</option>
          <option value="here"${cfg.routingProvider === "here" ? " selected" : ""}>HERE Routing API v8</option>
        </select>
      </label>
      <label>HERE API key<span class="sub">Optional. Leave blank to stay on OpenStreetMap.</span>
        <input name="hereApiKey" type="password" maxlength="120" autocomplete="off" value="${esc(cfg.hereApiKey)}"${lock} placeholder="Paste a HERE key">
      </label>
      ${vehicleProfileFormHtml(profile, { region, idPrefix: "setveh" })}
      ${canEdit ? `<div class="btns"><button type="submit" class="primary">Save truck routing</button></div>` : `<p class="sub">Only a company admin can change the company default. Crew can still pick a profile on Best route.</p>`}
    </form>
  </section>`;
}

export function readVehicleForm(root, region = "AU") {
  if (!root) return profileFromPreset("ute", region);
  const presetId = (root.querySelector("[name=presetId]") || {}).value || "ute";
  return profileFromForm({
    presetId,
    heightM: (root.querySelector("[name=heightM]") || {}).value,
    heightFt: (root.querySelector("[name=heightFt]") || {}).value,
    heightIn: (root.querySelector("[name=heightIn]") || {}).value,
    length: (root.querySelector("[name=length]") || {}).value,
    width: (root.querySelector("[name=width]") || {}).value,
    weight: (root.querySelector("[name=weight]") || {}).value,
    axleCount: (root.querySelector("[name=axleCount]") || {}).value,
    trailerAttached: !!(root.querySelector("[name=trailerAttached]") || {}).checked,
  }, region);
}
