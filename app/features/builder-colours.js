// Builder colours for the planner, job lists and crew-map pins.
// One colour per builder, per company. The same builder name always gets the
// same automatic colour. An admin can store a hex override on the client.
// Nothing in this file reads a price, a quote or an invoice amount.

export const INK = "#1f2933";
export const CARD_SUB = "#3d4c5c";
export const PAST = "#8a4b08";
const WHITE = "#ffffff";
const NONE_EDGE = "#6b7684";
// Spreads the Heartwood builders (Torsion, Dixon, Orbit, Silkwood, Coral, hipages, Private)
// onto different palette slots. The salt is part of the key, so it never changes.
const HASH_SALT = "3";

// Dark edges on purpose: the card text sits on a light tint, and the stripe
// has to stay visible on a white board. Orange/brown is left out so the
// "Runs past finish time" ring stays a different colour.
export const PALETTE = [
  "#1d4e89", "#0f6e6b", "#1b7a3a", "#4d6b12",
  "#9d174d", "#6d28d9", "#3730a3", "#0e7490",
  "#9f1239", "#155e75", "#3f6212", "#7e22ce",
  "#1e3a8a", "#0f5132", "#334e68", "#86198f",
];

// Same folding as the client matcher in app.js (normCo): legal suffixes and
// the word "homes" / "built" do not make a second builder.
export function normBuilderName(name) {
  return String(name || "").toLowerCase().replace(/\(.*?\)|pty|ltd|homes?|built|[^a-z]/g, "");
}

// Colour matching also treats a trailing "qld" as the same builder, so
// "Coral Homes" and "Coral Homes Qld Pty Ltd" share a colour. The client
// contact matcher keeps the stricter name.
export function colourFold(name) {
  const folded = normBuilderName(name);
  if (folded.length > 6 && folded.endsWith("qld")) return folded.slice(0, -3);
  return folded;
}

export function builderNameOf(job) {
  if (!job || typeof job !== "object") return "";
  const client = String(job.client || "").trim();
  if (client) return client;
  return String(job.builder || "").trim();
}

export function builderKey(name, companyId) {
  const folded = colourFold(name);
  if (!folded) return "";
  const company = String(companyId || "").trim().toLowerCase() || "heartwood";
  return HASH_SALT + "|" + company + "|" + folded;
}

export function parseColour(value) {
  const s = String(value || "").trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(s) ? s : "";
}

function channel(hex, i) {
  return parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
}

function hexOf(r, g, b) {
  const c = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return "#" + c(r) + c(g) + c(b);
}

function mix(a, b, t) {
  return hexOf(
    channel(a, 0) + (channel(b, 0) - channel(a, 0)) * t,
    channel(a, 1) + (channel(b, 1) - channel(a, 1)) * t,
    channel(a, 2) + (channel(b, 2) - channel(a, 2)) * t,
  );
}

function linear(c) {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

export function contrast(a, b) {
  const L = hex => 0.2126 * linear(channel(hex, 0)) + 0.7152 * linear(channel(hex, 1)) + 0.0722 * linear(channel(hex, 2));
  const hi = Math.max(L(a), L(b));
  const lo = Math.min(L(a), L(b));
  return (hi + 0.05) / (lo + 0.05);
}

export function tintFor(edge) {
  // 22% of the edge colour is enough to tell builders apart. Lighten only
  // when the card text, the secondary line, or the late-job warning would
  // fall under 4.5:1.
  let tint = mix(edge, WHITE, 0.78);
  for (let i = 0; i < 6; i++) {
    if (contrast(INK, tint) >= 4.5 && contrast(CARD_SUB, tint) >= 4.5 && contrast(PAST, tint) >= 4.5) return tint;
    tint = mix(tint, WHITE, 0.35);
  }
  return tint;
}

// A saved pick that is too light to see on white is darkened. The stored
// value is the edge the board actually paints.
export function readableEdge(value) {
  let edge = parseColour(value);
  if (!edge) return "";
  for (let i = 0; i < 14 && contrast(edge, WHITE) < 3; i++) edge = mix(edge, "#000000", 0.16);
  return contrast(edge, WHITE) >= 3 ? edge : "";
}

function paint(edge, extra) {
  return { edge, tint: tintFor(edge), ink: INK, ...extra };
}

function hashKey(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function colourFor(name, { companyId = "heartwood", clients = [] } = {}) {
  const raw = String(name || "").trim();
  const key = builderKey(raw, companyId);
  if (!key) return paint(NONE_EDGE, { source: "none", label: "No client", key: "" });
  const folded = colourFold(raw);
  const client = (clients || []).find(c => c && colourFold(c.name) === folded) || null;
  const saved = client ? readableEdge(client.color) : "";
  const label = (client && String(client.name || "").trim()) || raw;
  if (saved) return paint(saved, { source: "saved", label, key });
  const edge = PALETTE[hashKey(key) % PALETTE.length];
  return paint(edge, { source: "auto", label, key });
}

export function colourStyle(paintRow) {
  if (!paintRow) return "";
  const edge = parseColour(paintRow.edge);
  const tint = parseColour(paintRow.tint);
  const ink = parseColour(paintRow.ink);
  if (!edge || !tint || !ink) return "";
  return "--bcol:" + edge + ";--btint:" + tint + ";--bink:" + ink;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function legendHtml(names, opts = {}) {
  const seen = new Map();
  for (const name of names || []) {
    const row = colourFor(name, opts);
    const id = row.key || "\0none";
    const prev = seen.get(id);
    if (!prev || (row.source === "saved" && prev.source !== "saved")) seen.set(id, row);
  }
  const rows = [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, "en"));
  if (!rows.length) return "";
  const items = rows.map(row => {
    const edge = parseColour(row.edge);
    if (!edge) return "";
    return `<span class="bleg-i"><i style="background:${edge}"></i>${esc(row.label)}</span>`;
  }).join("");
  return `<div class="bleg" aria-label="Builder colours">${items}</div>`;
}

export function legendForJobs(jobs, opts = {}) {
  return legendHtml((jobs || []).map(builderNameOf), opts);
}
