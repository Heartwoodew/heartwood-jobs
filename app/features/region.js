// Company region. Missing or unknown values stay Australia so existing
// companies, including Heartwood Earthworx, keep today's copy and formats.
// United States is opt-in on the company record.

export const REGIONS = Object.freeze(["AU", "US"]);
export const DEFAULT_REGION = "AU";

export const AU_STATES = Object.freeze([
  ["ACT", "Australian Capital Territory"],
  ["NSW", "New South Wales"],
  ["NT", "Northern Territory"],
  ["QLD", "Queensland"],
  ["SA", "South Australia"],
  ["TAS", "Tasmania"],
  ["VIC", "Victoria"],
  ["WA", "Western Australia"],
]);

export const US_STATES = Object.freeze([
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"],
  ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"],
  ["DC", "District of Columbia"], ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"],
  ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"],
  ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"],
  ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"],
  ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"],
  ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"], ["NM", "New Mexico"],
  ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"],
  ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"],
  ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"],
  ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"],
  ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
]);

const AU_STATE_CODES = new Set(AU_STATES.map(([code]) => code));
const US_STATE_CODES = new Set(US_STATES.map(([code]) => code));

const US_TIMEZONES = new Set([
  "America/New_York", "America/Detroit", "America/Kentucky/Louisville", "America/Kentucky/Monticello",
  "America/Indiana/Indianapolis", "America/Indiana/Vincennes", "America/Indiana/Winamac",
  "America/Indiana/Marengo", "America/Indiana/Petersburg", "America/Indiana/Vevay",
  "America/Indiana/Tell_City", "America/Indiana/Knox", "America/Chicago", "America/Menominee",
  "America/North_Dakota/Center", "America/North_Dakota/New_Salem", "America/North_Dakota/Beulah",
  "America/Denver", "America/Boise", "America/Phoenix", "America/Los_Angeles", "America/Anchorage",
  "America/Juneau", "America/Sitka", "America/Metlakatla", "America/Yakutat", "America/Nome",
  "America/Adak", "Pacific/Honolulu", "America/Puerto_Rico",
]);

const LABELS = Object.freeze({
  AU: Object.freeze({
    regionName: "Australia",
    taxId: "ABN",
    taxIdHint: "Required, including on a trial. The company record needs an ABN. 11 digits, spaces allowed (for example 51 824 753 556).",
    taxIdPlaceholder: "00 000 000 000",
    taxIdError: "Enter an 11-digit ABN. Spaces are allowed.",
    taxIdSignupError: "Enter an 11-digit ABN. Spaces are allowed. A trial company still needs an ABN.",
    tax: "GST",
    taxPlus: "+ GST",
    taxEx: "ex GST",
    taxInc: "inc GST",
    currency: "AUD",
    locale: "en-AU",
    htmlLang: "en-AU",
    suburb: "Suburb",
    postcode: "Postcode",
    postcodeError: "Enter a 4-digit postcode.",
    suburbError: "Enter the suburb.",
    phonePlaceholder: "04xx xxx xxx",
    phoneHint: "+61",
    safetyDoc: "SWMS",
    safetyDocLong: "Safe Work Method Statement",
    safetyLaw: "WHS",
    siteCard: "White Card",
    runSheet: "Run sheet",
    runSheets: "Run sheets",
    prestart: "Prestart",
    prestarts: "Prestarts",
    registration: "Registration",
    ute: "Ute",
    subbie: "Subbie",
    tradie: "Tradie",
    distance: "km",
    length: "m",
    volume: "L",
    datePattern: "DD/MM/YYYY",
    defaultTimeZone: "Australia/Brisbane",
    countryCode: "au",
    mapsSuffix: "QLD",
  }),
  US: Object.freeze({
    regionName: "United States",
    taxId: "EIN (optional)",
    taxIdHint: "Optional. Leave blank if you do not have one. 9 digits if you enter it (for example 12-3456789).",
    taxIdPlaceholder: "12-3456789",
    taxIdError: "Enter a 9-digit EIN. A hyphen is allowed.",
    taxIdSignupError: "Enter a 9-digit EIN. A hyphen is allowed.",
    tax: "Sales tax",
    taxPlus: "+ sales tax",
    taxEx: "plus sales tax",
    taxInc: "with sales tax",
    currency: "USD",
    locale: "en-US",
    htmlLang: "en-US",
    suburb: "City",
    postcode: "ZIP code",
    postcodeError: "Enter a 5-digit ZIP code.",
    suburbError: "Enter the city.",
    phonePlaceholder: "(xxx) xxx-xxxx",
    phoneHint: "+1",
    safetyDoc: "JSA",
    safetyDocLong: "Job Safety Analysis",
    safetyLaw: "OSHA",
    siteCard: "OSHA Card",
    runSheet: "Daily schedule",
    runSheets: "Daily schedules",
    prestart: "Daily inspection",
    prestarts: "Daily inspections",
    registration: "License plate",
    ute: "Pickup",
    subbie: "Subcontractor",
    tradie: "Contractor",
    distance: "mi",
    length: "ft",
    volume: "gal",
    datePattern: "MM/DD/YYYY",
    defaultTimeZone: "America/New_York",
    countryCode: "us",
    mapsSuffix: "",
  }),
});

const US_PHRASES = Object.freeze([
  ["Safe Work Method Statements", "Job Safety Analyses"],
  ["Safe Work Method Statement", "Job Safety Analysis"],
  ["Queensland certificate of inspection", "state inspection certificate"],
  ["WorkCover (QLD)", "Workers' compensation"],
  ["Certificate of inspection (COI) is optional: it is the Queensland inspection certificate", "Certificate of inspection (COI) is optional: it is the state inspection certificate"],
  ["White Cards", "OSHA Cards"],
  ["White Card", "OSHA Card"],
  ["White card", "OSHA card"],
  ["OH&S", "OSHA"],
  ["OHS", "OSHA"],
  ["WHS", "OSHA"],
  ["SWMS", "JSA"],
  ["Run sheets", "Daily schedules"],
  ["Run sheet", "Daily schedule"],
  ["run sheets", "daily schedules"],
  ["run sheet", "daily schedule"],
  ["Prestarts", "Daily inspections"],
  ["Prestart", "Daily inspection"],
  ["prestarts", "daily inspections"],
  ["prestart", "daily inspection"],
  ["pre-start", "daily inspection"],
  ["Registration expiry", "License plate expiry"],
  ["Registration / serial", "License plate / serial"],
  ["Registration", "License plate"],
  ["registration", "license plate"],
  ["Ute / light vehicle", "Pickup / light vehicle"],
  ["Utes", "Pickups"],
  ["Ute", "Pickup"],
  ["ute", "pickup"],
  ["Subbies", "Subcontractors"],
  ["Subbie", "Subcontractor"],
  ["subbies", "subcontractors"],
  ["subbie", "subcontractor"],
  ["Tradies", "Contractors"],
  ["Tradie", "Contractor"],
  ["tradies", "contractors"],
  ["tradie", "contractor"],
  ["11-digit ABN", "9-digit EIN"],
  ["ABN", "EIN"],
  ["+ GST", "+ sales tax"],
  ["ex GST", "plus sales tax"],
  ["inc GST", "with sales tax"],
  ["incl GST", "with sales tax"],
  ["incl. GST", "with sales tax"],
  ["GST", "sales tax"],
  ["AUD", "USD"],
  ["A$", "$"],
  ["Postcodes", "ZIP codes"],
  ["Postcode", "ZIP code"],
  ["postcodes", "ZIP codes"],
  ["postcode", "ZIP code"],
  ["Suburbs", "Cities"],
  ["Suburb", "City"],
  ["suburb", "city"],
  ["DD/MM/YYYY", "MM/DD/YYYY"],
  ["04xx xxx xxx", "(xxx) xxx-xxxx"],
  ["+61", "+1"],
]);

const US_SPELLING = Object.freeze([
  ["Organisations", "Organizations"],
  ["Organisation", "Organization"],
  ["organisations", "organizations"],
  ["organisation", "organization"],
  ["Organising", "Organizing"],
  ["Organise", "Organize"],
  ["organising", "organizing"],
  ["organise", "organize"],
  ["Organised", "Organized"],
  ["organised", "organized"],
  ["Cancelled", "Canceled"],
  ["cancelled", "canceled"],
  ["Cancelling", "Canceling"],
  ["cancelling", "canceling"],
  ["Colours", "Colors"],
  ["Colour", "Color"],
  ["colours", "colors"],
  ["colour", "color"],
  ["Tyres", "Tires"],
  ["Tyre", "Tire"],
  ["tyres", "tires"],
  ["tyre", "tire"],
  ["Labourers", "Laborers"],
  ["Labourer", "Laborer"],
  ["labourers", "laborers"],
  ["labourer", "laborer"],
  ["Labour", "Labor"],
  ["labour", "labor"],
  ["Favourites", "Favorites"],
  ["Favourite", "Favorite"],
  ["favourites", "favorites"],
  ["favourite", "favorite"],
  ["Centres", "Centers"],
  ["Centre", "Center"],
  ["centres", "centers"],
  ["centre", "center"],
  ["Metres", "Meters"],
  ["metre", "meter"],
  ["Litres", "Liters"],
  ["Litre", "Liter"],
  ["litres", "liters"],
  ["litre", "liter"],
  ["Travelling", "Traveling"],
  ["travelling", "traveling"],
  ["Authorised", "Authorized"],
  ["authorised", "authorized"],
  ["Authorise", "Authorize"],
  ["authorise", "authorize"],
]);

let activeRegion = DEFAULT_REGION;
let activeTaxPercent = 10;
let activeTimeZone = LABELS.AU.defaultTimeZone;

export function normalizeRegion(value) {
  return String(value || "").trim().toUpperCase() === "US" ? "US" : DEFAULT_REGION;
}

export function companyRegion(company) {
  if (!company || typeof company !== "object") return DEFAULT_REGION;
  return normalizeRegion(company.region || company.country);
}

export function isUS(region = activeRegion) {
  return normalizeRegion(region) === "US";
}

export function regionConfig(region = activeRegion) {
  return LABELS[normalizeRegion(region)];
}

export function label(key, region = activeRegion) {
  const pack = regionConfig(region);
  return pack[key] != null ? pack[key] : String(key || "");
}

export function statesFor(region = activeRegion) {
  return normalizeRegion(region) === "US" ? US_STATES : AU_STATES;
}

export function stateCodesFor(region = activeRegion) {
  return statesFor(region).map(([code]) => code);
}

export function stateOk(code, region = activeRegion) {
  const value = String(code || "").trim().toUpperCase();
  return normalizeRegion(region) === "US" ? US_STATE_CODES.has(value) : AU_STATE_CODES.has(value);
}

export function postcodeOk(value, region = activeRegion) {
  const text = String(value || "").trim();
  return normalizeRegion(region) === "US" ? /^\d{5}(-\d{4})?$/.test(text) : /^\d{4}$/.test(text);
}

export function einOk(value) {
  return /^\d{2}-?\d{7}$/.test(String(value || "").replace(/\s+/g, ""));
}

export function einBlank(value) {
  return !String(value || "").trim();
}

export function einOkOrBlank(value) {
  return einBlank(value) || einOk(value);
}

export function einDigits(value) {
  return String(value || "").replace(/\D+/g, "");
}

export function formatEin(value) {
  const digits = einDigits(value);
  if (digits.length !== 9) return String(value || "").trim();
  return digits.slice(0, 2) + "-" + digits.slice(2);
}

export function taxPercentOf(company, region = companyRegion(company)) {
  if (normalizeRegion(region) !== "US") return 10;
  const n = Number(company && company.taxRate);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(100, Math.round(n * 1000) / 1000);
}

export function taxRateOf(company, region = companyRegion(company)) {
  return taxPercentOf(company, region) / 100;
}

export function setActiveRegion(companyOrRegion, taxPercent) {
  if (companyOrRegion && typeof companyOrRegion === "object") {
    activeRegion = companyRegion(companyOrRegion);
    activeTaxPercent = taxPercentOf(companyOrRegion, activeRegion);
    activeTimeZone = regionTimeZone(companyOrRegion);
  } else {
    activeRegion = normalizeRegion(companyOrRegion);
    activeTaxPercent = activeRegion === "US"
      ? (Number.isFinite(Number(taxPercent)) ? Math.min(100, Math.max(0, Number(taxPercent))) : 0)
      : 10;
    activeTimeZone = regionConfig(activeRegion).defaultTimeZone;
  }
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = regionConfig(activeRegion).htmlLang;
  }
  return activeRegion;
}

export function activeCompanyRegion() {
  return activeRegion;
}

export function activeTaxPercentValue() {
  return activeTaxPercent;
}

export function activeTaxRate() {
  return activeTaxPercent / 100;
}

export function activeLocale() {
  return regionConfig(activeRegion).locale;
}

export function activeTimeZoneValue() {
  return activeTimeZone;
}

export function regionTimeZone(company) {
  const region = companyRegion(company);
  const set = company && typeof company.timeZone === "string" ? company.timeZone.trim() : "";
  if (set) return set;
  return regionConfig(region).defaultTimeZone;
}

export function regionFromQuery(search) {
  let params;
  try {
    params = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || "").replace(/^\?/, ""));
  } catch {
    return "";
  }
  const raw = String(params.get("region") || params.get("country") || "").trim().toUpperCase();
  if (raw === "US" || raw === "USA" || raw === "UNITED STATES") return "US";
  if (raw === "AU" || raw === "AUS" || raw === "AUSTRALIA") return "AU";
  return "";
}

export function isUsTimeZone(timeZone) {
  const tz = String(timeZone || "").trim();
  if (!tz) return false;
  if (US_TIMEZONES.has(tz)) return true;
  return tz.startsWith("America/Indiana/") || tz.startsWith("America/Kentucky/") || tz.startsWith("America/North_Dakota/");
}

export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

export function guessSignupRegion({ search, timeZone } = {}) {
  const fromQuery = regionFromQuery(search);
  if (fromQuery) return fromQuery;
  const tz = timeZone == null ? browserTimeZone() : timeZone;
  return isUsTimeZone(tz) ? "US" : DEFAULT_REGION;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceAllPhrases(text, pairs) {
  let out = String(text ?? "");
  for (const [from, to] of pairs) {
    if (!from || out.indexOf(from) < 0) continue;
    // Whole words only, so "route" does not become "ropickup" when "ute" is swapped.
    if (/^[A-Za-z][A-Za-z0-9]*$/.test(from)) {
      out = out.replace(new RegExp(`\\b${escapeRegExp(from)}\\b`, "g"), to);
    } else {
      out = out.split(from).join(to);
    }
  }
  return out;
}

export function localizeCopy(text, region = activeRegion) {
  const raw = String(text ?? "");
  if (normalizeRegion(region) !== "US" || !raw) return raw;
  return replaceAllPhrases(replaceAllPhrases(raw, US_PHRASES), US_SPELLING);
}

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE"]);

function skipNode(node) {
  const el = node && node.nodeType === 1 ? node : node && node.parentElement;
  if (!el) return false;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.closest && el.closest("textarea, [contenteditable='true'], [data-no-localize]")) return true;
  return false;
}

export function localizeDom(root, region = activeRegion) {
  if (!root || normalizeRegion(region) !== "US") return;
  const doc = root.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (!doc) return;
  const walker = doc.createTreeWalker(root, 4); // NodeFilter.SHOW_TEXT
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const node of texts) {
    if (skipNode(node)) continue;
    const next = localizeCopy(node.nodeValue, region);
    if (next !== node.nodeValue) node.nodeValue = next;
  }
  const attrs = ["placeholder", "title", "aria-label", "alt"];
  const scope = root.querySelectorAll ? root : null;
  if (!scope) return;
  const elements = root.nodeType === 1 ? [root, ...root.querySelectorAll("*")] : [...root.querySelectorAll("*")];
  for (const el of elements) {
    if (!el || !el.getAttribute || skipNode(el)) continue;
    for (const name of attrs) {
      const value = el.getAttribute(name);
      if (!value) continue;
      const next = localizeCopy(value, region);
      if (next !== value) el.setAttribute(name, next);
    }
  }
}

export function formatMoney(amount, region = activeRegion) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "";
  return "$" + n.toLocaleString(regionConfig(region).locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatDate(value, region = activeRegion, timeZone) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const us = normalizeRegion(region) === "US";
  return new Intl.DateTimeFormat(regionConfig(region).locale, {
    month: us ? "2-digit" : "2-digit",
    day: "2-digit",
    year: "numeric",
    timeZone: timeZone || activeTimeZoneValue() || regionConfig(region).defaultTimeZone,
  }).format(date);
}

export function formatIsoDate(iso, region = activeRegion) {
  const text = String(iso || "").slice(0, 10);
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return text;
  return normalizeRegion(region) === "US" ? `${match[2]}/${match[3]}/${match[1]}` : `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatPhone(value, region = activeRegion) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D+/g, "");
  if (normalizeRegion(region) === "US") {
    const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
    if (local.length === 10) return `(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}`;
    return raw;
  }
  const local = digits.length === 11 && digits.startsWith("61") ? "0" + digits.slice(2) : digits;
  if (local.length === 10 && local.startsWith("04")) return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  return raw;
}

export function kmToMiles(km) {
  const n = Number(km);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 0.621371 * 10) / 10;
}

export function metresToFeet(m) {
  const n = Number(m);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 3.28084 * 10) / 10;
}

export function litresToGallons(litres) {
  const n = Number(litres);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 0.264172 * 10) / 10;
}

export function displayDistance(km, region = activeRegion) {
  const n = Number(km);
  if (!Number.isFinite(n)) return "";
  if (normalizeRegion(region) === "US") return `${kmToMiles(n)} mi`;
  return `${n} km`;
}

/** Default Leaflet centre when a company has no pins yet. */
export function defaultMapCenter(region = activeRegion) {
  if (normalizeRegion(region) === "US") return { lat: 39.8283, lng: -98.5795 };
  return { lat: -27.47, lng: 153.03 };
}

export function qldMapsEnabled(region = activeRegion) {
  return normalizeRegion(region) !== "US";
}

export function displayLength(metres, region = activeRegion) {
  const n = Number(metres);
  if (!Number.isFinite(n)) return "";
  if (normalizeRegion(region) === "US") return `${metresToFeet(n)} ft`;
  return `${n} m`;
}

export function displayVolume(litres, region = activeRegion) {
  const n = Number(litres);
  if (!Number.isFinite(n)) return "";
  if (normalizeRegion(region) === "US") return `${litresToGallons(n)} gal`;
  return `${n} L`;
}

export function displayMeter(reading, unit, region = activeRegion) {
  const n = Number(reading);
  if (!Number.isFinite(n)) return "";
  const locale = regionConfig(region).locale;
  if (unit === "hours" || unit === "hrs") return `${n.toLocaleString(locale)} hours`;
  if (unit === "km" || unit === "mi") {
    if (normalizeRegion(region) === "US") return `${kmToMiles(n).toLocaleString(locale)} mi`;
    return `${n.toLocaleString(locale)} km`;
  }
  return `${n.toLocaleString(locale)} ${unit || ""}`.trim();
}

export function taxLineLabels(region = activeRegion, taxPercent = activeTaxPercent) {
  if (normalizeRegion(region) !== "US") {
    return { subtotal: "Subtotal ex GST", tax: "GST", total: "Total inc GST", ex: "ex GST", inc: "inc GST" };
  }
  const pct = Number(taxPercent);
  const shown = Number.isFinite(pct) ? pct : 0;
  if (shown <= 0) {
    return { subtotal: "Subtotal", tax: "Sales tax", total: "Total", ex: "", inc: "" };
  }
  return {
    subtotal: "Subtotal",
    tax: `Sales tax (${shown}%)`,
    total: "Total with sales tax",
    ex: "plus sales tax",
    inc: "with sales tax",
  };
}

export function mapsQuerySuffix(region = activeRegion) {
  return regionConfig(region).mapsSuffix;
}

export function geocodeCountry(region = activeRegion) {
  return regionConfig(region).countryCode;
}
