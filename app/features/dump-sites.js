// Company tip / dump sites for the dispatch best-route view.
// A site is a name, an address and a pin. No price, fee or tonnes.
// Nothing here is seeded into Firestore. Receipt suppliers such as
// Veolia Wattleglen and Remondis are named in the app, but no street
// address is stored for them, so the company list starts empty.

export const DUMP_NAME_HINTS = Object.freeze(["Veolia Wattleglen", "Remondis"]);

const MONEY_KEY = /price|fee|amount|cost|rate|gst|total|tonne|dollar/i;

/** No known site in this repo has an address and a pin, so nothing is seeded. */
export function seedDumpSites() {
  return [];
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
    },
  };
}

export function dumpSiteFromDoc(id, data) {
  const cleaned = cleanDumpSite({ ...(data || {}), id });
  if (!cleaned.ok) return null;
  return { id: cleaned.id, ...cleaned.data };
}
