// Company tip / dump sites for the dispatch best-route view.
// A site is a name, an address and a pin. No price, fee or tonnes.
// Nothing here is seeded into Firestore. Receipt suppliers such as
// Veolia Wattleglen and Remondis are named in the app, but no street
// address is stored for them, so the company list starts empty.

export const DUMP_NAME_HINTS = Object.freeze(["Veolia Wattleglen", "Remondis"]);

export const WASTE_TYPES = Object.freeze([
  { id: "spoil", label: "Spoil" },
  { id: "clean-fill", label: "Clean fill" },
  { id: "green", label: "Green waste" },
  { id: "concrete", label: "Concrete" },
  { id: "mixed", label: "Mixed" },
]);

const WASTE_IDS = new Set(WASTE_TYPES.map(row => row.id));
const TYPE_WASTE = {
  spoil: "spoil",
  "clean-fill": "clean-fill",
  cleanfill: "clean-fill",
  green: "green",
  "green-waste": "green",
  concrete: "concrete",
  mixed: "mixed",
};

const MONEY_KEY = /price|fee|amount|cost|rate|gst|total|tonne|dollar/i;

/** Nothing in this repo has a street address and a pin, so the company list starts empty. */
export function seedDumpSites() {
  return [];
}

export function wasteLabel(id) {
  const row = WASTE_TYPES.find(item => item.id === id);
  return row ? row.label : "";
}

/** A job type that implies a load. Site clean does not. Blank means do not filter sites. */
export function wasteTypeForJob(job) {
  const ids = Array.isArray(job && job.types) && job.types.length ? job.types : [job && job.type || ""];
  for (const raw of ids) {
    const id = String(raw || "").trim().toLowerCase();
    if (!id) continue;
    if (TYPE_WASTE[id]) return TYPE_WASTE[id];
    if (id.startsWith("cc-")) return "concrete";
  }
  const kind = String((job && (job.kind || job.type)) || "").toLowerCase();
  if (/clean\s*fill/.test(kind)) return "clean-fill";
  if (/\bspoil\b/.test(kind)) return "spoil";
  if (/green/.test(kind)) return "green";
  if (/\bconcrete\b/.test(kind)) return "concrete";
  if (/\bmixed\b/.test(kind)) return "mixed";
  return "";
}

export function newDumpId() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let id = "d";
  for (let i = 0; i < 12; i++) id += alphabet[Math.floor(Math.random() * alphabet.length)];
  return id;
}

function cleanText(value, max) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function cleanDumpSite(input) {
  const src = input && typeof input === "object" ? input : {};
  for (const key of Object.keys(src)) {
    if (MONEY_KEY.test(key)) return { ok: false, reason: "A tip site stores a name, an address and a pin." };
  }
  const name = cleanText(src.name, 80);
  const address = cleanText(src.address, 160);
  const lat = Number(src.lat);
  const lng = Number(src.lng);
  const source = src.source === "qld-globe" ? "qld-globe" : "geocode";
  const hours = cleanText(src.hours, 80);
  if (/\$|fee|gst/i.test(hours)) return { ok: false, reason: "Opening hours are a time, not a price." };
  const accepts = [];
  const rawAccepts = Array.isArray(src.accepts) ? src.accepts : [];
  for (const item of rawAccepts) {
    const id = String(item || "").trim().toLowerCase();
    if (!WASTE_IDS.has(id) || accepts.includes(id)) continue;
    accepts.push(id);
    if (accepts.length >= 5) break;
  }
  if (!name) return { ok: false, reason: "Add a name." };
  if (!address) return { ok: false, reason: "Add an address." };
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { ok: false, reason: "That address has no pin yet." };
  }
  const id = /^d[A-Za-z0-9]{6,20}$/.test(String(src.id || "")) ? String(src.id) : newDumpId();
  return {
    ok: true,
    id,
    data: {
      companyId: cleanText(src.companyId, 40),
      name,
      address,
      lat,
      lng,
      source,
      query: cleanText(src.query || address, 160),
      accepts,
      hours,
    },
  };
}

/** A JSON list of sites. Rows without a pin are skipped. Nothing is written here. */
export function importDumpSites(list, companyId) {
  if (!Array.isArray(list)) return { ok: false, reason: "The file should be a list of sites.", sites: [], skipped: [] };
  const sites = [];
  const skipped = [];
  for (const row of list) {
    const cleaned = cleanDumpSite({ ...(row || {}), companyId });
    if (!cleaned.ok) skipped.push({ name: cleanText(row && row.name, 80), reason: cleaned.reason });
    else sites.push({ id: cleaned.id, ...cleaned.data, companyId: cleanText(companyId, 40) || cleaned.data.companyId });
  }
  return { ok: sites.length > 0, reason: sites.length ? "" : "No site in that file had a pin.", sites, skipped };
}

export function dumpSiteFromDoc(id, data) {
  const cleaned = cleanDumpSite({ ...(data || {}), id });
  if (!cleaned.ok) return null;
  return { id: cleaned.id, ...cleaned.data };
}
