// Rain for a job pin, and the Home five-day forecast.
// MET Norway locationforecast is free for commercial use under CC BY 4.0.
// Open-Meteo and RainViewer free tiers are not, so they are not used.
// The Home rain map is NASA GIBS IMERG (US government imagery, no key) on
// OpenStreetMap, which this app already uses. MET has no Australian radar.
// https://api.met.no/weatherapi/locationforecast/2.0/documentation
// Cache at least 3 hours outside the Nordic countries.

export const MET_FORECAST = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
export const MET_CREDIT = "Forecast from MET Norway";
export const MET_LICENCE = "https://creativecommons.org/licenses/by/4.0/";
export const RAIN_CACHE_MS = 3 * 60 * 60 * 1000;

export function forecastUrl(lat, lng) {
  const la = Number(lat), ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return "";
  return `${MET_FORECAST}?lat=${la.toFixed(4)}&lon=${ln.toFixed(4)}`;
}

export function rainCacheKey(lat, lng) {
  const la = Number(lat), ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return "";
  return `${la.toFixed(2)},${ln.toFixed(2)}`;
}

function zoneParts(iso, timeZone) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const fmt = new Intl.DateTimeFormat("en-AU", {
    timeZone: timeZone || "Australia/Brisbane",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hourCycle: "h23",
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  if (!parts.year || !parts.hour) return null;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

export function daytimeRainMm(timeseries, { date, timeZone = "Australia/Brisbane", fromHour = 6, toHour = 17 } = {}) {
  if (!date) return 0;
  let mm = 0;
  for (const row of timeseries || []) {
    const when = zoneParts(row && row.time, timeZone);
    if (!when || when.date !== date || when.hour < fromHour || when.hour > toHour) continue;
    const amount = row && row.data && row.data.next_1_hours && row.data.next_1_hours.details
      && row.data.next_1_hours.details.precipitation_amount;
    if (Number.isFinite(+amount) && +amount > 0) mm += +amount;
  }
  return Math.round(mm * 10) / 10;
}

export function rainLabel(mm) {
  const n = Number(mm) || 0;
  if (n >= 8) return { flag: "out", text: `Likely rained out · ${n} mm` };
  if (n >= 1) return { flag: "some", text: `Some rain · ${n} mm` };
  return { flag: "dry", text: "Dry" };
}

export function summariseForecast(json, opts) {
  const series = json && json.properties && json.properties.timeseries;
  const mm = daytimeRainMm(series, opts);
  return { ...rainLabel(mm), mm };
}

export function addDays(iso, n) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y || !m || !d) return "";
  const dt = new Date(Date.UTC(y, m - 1, d + (Number(n) || 0)));
  return dt.toISOString().slice(0, 10);
}

export function asksAboutRain(question) {
  return /\b(rain|rained|raining|wet|weather|shower)\b/i.test(String(question || ""));
}

/** Names jobs, never prices. Crew only see rows they are assigned to. */
export function rainHelpText({ question, jobs, today, office, uid } = {}) {
  if (!asksAboutRain(question)) return "";
  let rows = Array.isArray(jobs) ? jobs : [];
  if (!office && uid) rows = rows.filter(j => Array.isArray(j.assigned) && j.assigned.includes(uid));
  const q = String(question || "").toLowerCase();
  const day = /\btomorrow\b/.test(q) ? addDays(today, 1) : (/\btoday\b/.test(q) ? today : "");
  if (day) rows = rows.filter(j => j.date === day);
  const known = rows.filter(j => j.flag === "out" || j.flag === "some" || j.flag === "dry");
  if (!known.length) {
    return "Rain is checked from the MET Norway forecast once a job has a Queensland pin. Open the planner or the job and the flag appears there.";
  }
  const wet = known.filter(j => j.flag === "out" || j.flag === "some");
  if (!wet.length) return `None of those jobs are flagged for rain. ${MET_CREDIT}.`;
  const lines = wet.map(j => `${j.label || j.address || "Job"}: ${j.text || j.flag}`);
  const who = office ? "Jobs in the rain" : "Your jobs in the rain";
  return `${who}: ${lines.join("; ")}. ${MET_CREDIT}.`;
}

// MET symbol codes are condition_day / condition_night / condition_polartwilight.
const SYMBOL_LABELS = {
  clearsky: "Clear",
  fair: "Fair",
  partlycloudy: "Partly cloudy",
  cloudy: "Cloudy",
  fog: "Fog",
  lightrainshowers: "Light showers",
  rainshowers: "Showers",
  heavyrainshowers: "Heavy showers",
  lightrainshowersandthunder: "Light showers and thunder",
  rainshowersandthunder: "Showers and thunder",
  heavyrainshowersandthunder: "Heavy showers and thunder",
  lightsleetshowers: "Light sleet showers",
  sleetshowers: "Sleet showers",
  heavysleetshowers: "Heavy sleet showers",
  lightsnowshowers: "Light snow showers",
  snowshowers: "Snow showers",
  heavysnowshowers: "Heavy snow showers",
  lightrain: "Light rain",
  rain: "Rain",
  heavyrain: "Heavy rain",
  lightrainandthunder: "Light rain and thunder",
  rainandthunder: "Rain and thunder",
  heavyrainandthunder: "Heavy rain and thunder",
  lightsleet: "Light sleet",
  sleet: "Sleet",
  heavysleet: "Heavy sleet",
  lightsnow: "Light snow",
  snow: "Snow",
  heavysnow: "Heavy snow",
};

export function conditionFromSymbol(symbol) {
  const raw = String(symbol || "").trim().toLowerCase();
  if (!raw) return "";
  const base = raw.replace(/_(day|night|polartwilight)$/, "");
  if (SYMBOL_LABELS[base]) return SYMBOL_LABELS[base];
  const words = base.replace(/_/g, " ");
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
}

function seriesOf(json) {
  const series = json && json.properties && json.properties.timeseries;
  return Array.isArray(series) ? series : [];
}

function forecastBlock(row) {
  const data = row && row.data;
  if (!data) return null;
  return data.next_1_hours || data.next_6_hours || data.next_12_hours || null;
}

function nearestRow(series, now) {
  if (!series.length) return null;
  if (now == null) return series[0];
  const target = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(target)) return series[0];
  let best = series[0];
  let bestDiff = Infinity;
  for (const row of series) {
    const t = Date.parse(row && row.time);
    if (!Number.isFinite(t)) continue;
    const diff = Math.abs(t - target);
    if (diff < bestDiff) { best = row; bestDiff = diff; }
  }
  return best;
}

/** Rain for one local calendar day. Hourly amounts are summed. A 6-hour block is used only when that step has no hourly amount, and not twice for the same block. */
export function dayRainMm(timeseries, { date, timeZone = "Australia/Brisbane" } = {}) {
  if (!date) return 0;
  let mm = 0;
  let lastSix = -Infinity;
  for (const row of timeseries || []) {
    const when = zoneParts(row && row.time, timeZone);
    if (!when || when.date !== date) continue;
    const one = row && row.data && row.data.next_1_hours && row.data.next_1_hours.details;
    if (one && Number.isFinite(+one.precipitation_amount)) {
      if (+one.precipitation_amount > 0) mm += +one.precipitation_amount;
      continue;
    }
    const six = row && row.data && row.data.next_6_hours && row.data.next_6_hours.details;
    if (!six || !Number.isFinite(+six.precipitation_amount)) continue;
    const stamp = Date.parse(row.time);
    if (!Number.isFinite(stamp) || stamp - lastSix < 5 * 60 * 60 * 1000) continue;
    lastSix = stamp;
    if (+six.precipitation_amount > 0) mm += +six.precipitation_amount;
  }
  return Math.round(mm * 10) / 10;
}

function symbolNearHour(series, date, timeZone, hour) {
  let best = "";
  let bestDist = 99;
  for (const row of series || []) {
    const when = zoneParts(row && row.time, timeZone);
    if (!when || when.date !== date) continue;
    const block = forecastBlock(row);
    const symbol = (block && block.summary && block.summary.symbol_code) || "";
    if (!symbol) continue;
    const dist = Math.abs(when.hour - hour);
    if (dist < bestDist) { best = symbol; bestDist = dist; }
  }
  return best;
}

export function currentConditions(json, { now, timeZone = "Australia/Brisbane", today } = {}) {
  const series = seriesOf(json);
  const row = nearestRow(series, now);
  const tempRaw = row && row.data && row.data.instant && row.data.instant.details && row.data.instant.details.air_temperature;
  const temperature = Number.isFinite(+tempRaw) ? Math.round(+tempRaw) : null;
  const block = forecastBlock(row);
  const symbol = (block && block.summary && block.summary.symbol_code) || "";
  const when = row ? zoneParts(row.time, timeZone) : null;
  const date = today || (when && when.date) || "";
  return {
    temperature,
    symbol,
    condition: conditionFromSymbol(symbol),
    rainMm: dayRainMm(series, { date, timeZone }),
  };
}

function outlookLine(label, rainMm, symbol) {
  const condition = conditionFromSymbol(symbol);
  const mm = Math.round((Number(rainMm) || 0) * 10) / 10;
  if (condition && mm > 0) return `${label}: ${condition}, ${mm} mm`;
  if (condition) return `${label}: ${condition}, dry`;
  return mm > 0 ? `${label}: ${mm} mm` : `${label}: dry`;
}

/** Current temperature, symbol and today's rain, plus a short today/tomorrow line. No prices. */
export function homeForecast(json, opts = {}) {
  const timeZone = opts.timeZone || "Australia/Brisbane";
  const series = seriesOf(json);
  const current = currentConditions(json, opts);
  const today = opts.today || "";
  const tomorrow = today ? addDays(today, 1) : "";
  const todayMm = today ? dayRainMm(series, { date: today, timeZone }) : current.rainMm;
  const tomorrowMm = tomorrow ? dayRainMm(series, { date: tomorrow, timeZone }) : 0;
  const todaySymbol = (today && symbolNearHour(series, today, timeZone, 12)) || current.symbol;
  const tomorrowSymbol = tomorrow ? symbolNearHour(series, tomorrow, timeZone, 12) : "";
  const todayText = outlookLine("Today", todayMm, todaySymbol);
  const tomorrowText = outlookLine("Tomorrow", tomorrowMm, tomorrowSymbol);
  return {
    temperature: current.temperature,
    symbol: current.symbol,
    condition: current.condition,
    rainMm: todayMm,
    today: { rainMm: todayMm, symbol: todaySymbol, condition: conditionFromSymbol(todaySymbol), text: todayText },
    tomorrow: { rainMm: tomorrowMm, symbol: tomorrowSymbol, condition: conditionFromSymbol(tomorrowSymbol), text: tomorrowText },
    summary: `${todayText}. ${tomorrowText}.`,
    credit: MET_CREDIT,
  };
}

export function addressCacheKey(address) {
  return String(address || "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Company settings address wins. The company document address is used only when settings are blank. */
export function forecastAddressFrom(settingsAddress, companyDocAddress) {
  const settings = String(settingsAddress || "").replace(/\s+/g, " ").trim();
  if (settings) return settings;
  return String(companyDocAddress || "").replace(/\s+/g, " ").trim();
}

/** A stored pin is kept only for the same address. A different address is stale and must be geocoded again. */
export function homeGeoCacheHit(stored, address) {
  const key = addressCacheKey(address);
  if (!key || !stored || typeof stored !== "object") return { hit: null, stale: false };
  if (addressCacheKey(stored.query) !== key) return { hit: null, stale: true };
  const lat = +stored.lat, lng = +stored.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { hit: null, stale: false };
  return { hit: { lat, lng, source: stored.source || "cache", query: String(stored.query || "").trim() }, stale: false };
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// A day is notable when rain is likely or the wind is strong enough to matter on site.
export const WET_CHANCE = 40;
export const WET_MM = 1;
export const WIND_KMH = 40;
export const BRISBANE_PLACE = Object.freeze({ lat: -27.4698, lng: 153.0251, label: "Brisbane", source: "brisbane" });
export const WX_PLACE_KEY = "callup-wx-place:v1";
// IMERG is a 30-minute satellite rain rate. GIBS GoogleMapsCompatible is z/y/x, native zoom 6.
export const RAIN_MAP_TILES = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate_30min/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png";
export const RAIN_MAP_MAX_NATIVE_ZOOM = 6;
export const RAIN_MAP_CREDIT = "Satellite rain rate · NASA GIBS";

export function weatherKind(symbol) {
  const base = String(symbol || "").trim().toLowerCase().replace(/_(day|night|polartwilight)$/, "");
  if (!base) return "clear";
  if (base.includes("thunder")) return "thunder";
  if (base.includes("snow") || base.includes("sleet")) return "snow";
  if (base.includes("rain") || base.includes("shower")) return "rain";
  if (base.includes("fog")) return "fog";
  if (base.includes("cloud")) return "cloud";
  if (base === "fair" || base === "partlycloudy") return "fair";
  return "clear";
}

export function dayHeading(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y || !m || !d) return "";
  const weekday = new Intl.DateTimeFormat("en-AU", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
  return `${weekday} ${d}`;
}

export function forecastStamp(when, timeZone = "Australia/Brisbane") {
  const date = when instanceof Date ? when : new Date(when);
  if (Number.isNaN(date.getTime())) return "";
  const fmt = new Intl.DateTimeFormat("en-AU", {
    timeZone: timeZone || "Australia/Brisbane",
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hourCycle: "h12",
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  if (!parts.day || !parts.hour) return fmt.format(date);
  const minute = parts.minute || "00";
  const dayPeriod = parts.dayPeriod ? ` ${parts.dayPeriod}` : "";
  return `${parts.day} ${parts.month} at ${parts.hour}:${minute}${dayPeriod}`;
}

export function normalPlace(raw) {
  if (!raw || typeof raw !== "object") return null;
  const lat = +raw.lat, lng = +raw.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const label = String(raw.label || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const source = raw.source === "device" || raw.source === "brisbane" || raw.source === "place" ? raw.source : "place";
  return { lat, lng, label: label || "Saved place", source };
}

export function wxCacheState(packed, now = Date.now(), maxAge = RAIN_CACHE_MS) {
  if (!packed || typeof packed !== "object" || !packed.forecast || !Array.isArray(packed.forecast.days)) return { forecast: null, stale: false };
  const at = +packed.at;
  if (!Number.isFinite(at)) return { forecast: null, stale: false };
  return { forecast: packed.forecast, stale: now - at > maxAge };
}

export function reversePlaceUrl(lat, lng) {
  const la = Number(lat), ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return "";
  return `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${la.toFixed(4)}&lon=${ln.toFixed(4)}&zoom=12`;
}

export function placeLabelFromReverse(json) {
  const addr = json && json.address && typeof json.address === "object" ? json.address : {};
  const parts = [addr.suburb || addr.town || addr.village || addr.hamlet, addr.city || addr.municipality || addr.county, addr.state].filter(Boolean);
  const line = parts.join(", ") || (json && json.display_name) || "";
  return String(line).replace(/\s+/g, " ").trim().slice(0, 80);
}

function blockDetails(row, key) {
  const block = row && row.data && row.data[key];
  return block && block.details ? block.details : null;
}

function instantDetails(row) {
  return (row && row.data && row.data.instant && row.data.instant.details) || null;
}

function rowsOnDate(series, date, timeZone) {
  if (!date) return [];
  const out = [];
  for (const row of series || []) {
    const when = zoneParts(row && row.time, timeZone);
    if (when && when.date === date) out.push(row);
  }
  return out;
}

function asPercent(value) {
  if (value == null || value === "") return null;
  const n = +value;
  if (!Number.isFinite(n)) return null;
  const pct = n >= 0 && n <= 1 ? n * 100 : n;
  if (pct < 0 || pct > 100) return null;
  return pct;
}

/** MET sends probability_of_precipitation when it has one. Otherwise the chance is the share of that day's forecast steps with rain. */
export function rainChanceFor(rows) {
  const probs = [];
  let steps = 0;
  let wet = 0;
  for (const row of rows || []) {
    const one = blockDetails(row, "next_1_hours");
    const six = blockDetails(row, "next_6_hours");
    const prob = one && Object.prototype.hasOwnProperty.call(one, "probability_of_precipitation") ? asPercent(one.probability_of_precipitation) : null;
    const probSix = six && Object.prototype.hasOwnProperty.call(six, "probability_of_precipitation") ? asPercent(six.probability_of_precipitation) : null;
    if (prob != null) probs.push(prob);
    else if (probSix != null) probs.push(probSix);
    const hourly = one && Number.isFinite(+one.precipitation_amount);
    const block = hourly ? one : six;
    if (!block || !Number.isFinite(+block.precipitation_amount)) continue;
    steps += 1;
    if (+block.precipitation_amount > 0) wet += 1;
  }
  if (probs.length) return Math.round(Math.max(...probs));
  if (!steps) return 0;
  return Math.round((100 * wet) / steps);
}

function formatMm(mm) {
  const n = Math.round((Number(mm) || 0) * 10) / 10;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function fiveDayForecast(json, opts = {}) {
  const timeZone = opts.timeZone || "Australia/Brisbane";
  const today = opts.today || "";
  const series = seriesOf(json);
  const days = [];
  for (let i = 0; i < 5; i++) {
    const date = today ? addDays(today, i) : "";
    const rows = rowsOnDate(series, date, timeZone);
    let tMin = Infinity, tMax = -Infinity, wind = -Infinity;
    let sawTemp = false, sawWind = false;
    for (const row of rows) {
      const inst = instantDetails(row);
      if (inst && Number.isFinite(+inst.air_temperature)) {
        sawTemp = true;
        tMin = Math.min(tMin, +inst.air_temperature);
        tMax = Math.max(tMax, +inst.air_temperature);
      }
      if (inst && Number.isFinite(+inst.wind_speed)) {
        sawWind = true;
        wind = Math.max(wind, +inst.wind_speed * 3.6);
      }
      const six = blockDetails(row, "next_6_hours");
      if (six && Number.isFinite(+six.air_temperature_max)) {
        sawTemp = true;
        tMax = Math.max(tMax, +six.air_temperature_max);
      }
      if (six && Number.isFinite(+six.air_temperature_min)) {
        sawTemp = true;
        tMin = Math.min(tMin, +six.air_temperature_min);
      }
    }
    const rainMm = dayRainMm(series, { date, timeZone });
    const rainChance = rainChanceFor(rows);
    const windKmh = sawWind ? Math.round(wind) : null;
    const symbol = symbolNearHour(series, date, timeZone, 15) || symbolNearHour(series, date, timeZone, 12);
    const wet = rainChance >= WET_CHANCE || rainMm >= WET_MM;
    const windy = windKmh != null && windKmh >= WIND_KMH;
    days.push({
      date,
      label: dayHeading(date),
      symbol,
      condition: conditionFromSymbol(symbol),
      max: sawTemp && Number.isFinite(tMax) ? Math.round(tMax) : null,
      min: sawTemp && Number.isFinite(tMin) ? Math.round(tMin) : null,
      rainMm,
      rainChance,
      windKmh,
      wet,
      windy,
      notable: !!(wet || windy),
    });
  }
  const when = opts.now instanceof Date ? opts.now : (opts.now ? new Date(opts.now) : null);
  return {
    days,
    credit: MET_CREDIT,
    updatedAt: when && !Number.isNaN(when.getTime()) ? when.toISOString() : "",
  };
}

function weatherIconSvg(symbol) {
  const kind = weatherKind(symbol);
  const sun = `<circle cx="11" cy="11" r="4" fill="currentColor"/>`;
  const cloud = `<path fill="currentColor" d="M9.5 20.5h12.2a4.4 4.4 0 0 0 .3-8.8 5.6 5.6 0 0 0-10.7-1.4 3.8 3.8 0 0 0-1.8 10.2z"/>`;
  const drops = `<g fill="currentColor"><circle cx="11" cy="26" r="1.4"/><circle cx="16" cy="26" r="1.4"/><circle cx="21" cy="26" r="1.4"/></g>`;
  const body = {
    clear: `<g stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="16" y1="3" x2="16" y2="7"/><line x1="16" y1="25" x2="16" y2="29"/><line x1="3" y1="16" x2="7" y2="16"/><line x1="25" y1="16" x2="29" y2="16"/><line x1="6.2" y1="6.2" x2="9" y2="9"/><line x1="23" y1="23" x2="25.8" y2="25.8"/><line x1="6.2" y1="25.8" x2="9" y2="23"/><line x1="23" y1="9" x2="25.8" y2="6.2"/></g><circle cx="16" cy="16" r="5" fill="currentColor"/>`,
    fair: sun + cloud,
    cloud,
    rain: cloud + drops,
    thunder: `${cloud}<path fill="currentColor" d="M17 19.5h-2.6l1.8 3.4h-2.2L18.6 29l-1-4.2h2.4L17 19.5z"/>`,
    snow: `${cloud}<g fill="currentColor"><circle cx="12" cy="26" r="1.3"/><circle cx="17" cy="26" r="1.3"/><circle cx="22" cy="26" r="1.3"/></g>`,
    fog: `<g stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="6" y1="12" x2="26" y2="12"/><line x1="8" y1="17" x2="24" y2="17"/><line x1="6" y1="22" x2="26" y2="22"/></g>`,
  }[kind] || cloud;
  return `<svg class="wx-ico" viewBox="0 0 32 32" aria-hidden="true">${body}</svg>`;
}

function dayCardHtml(day) {
  const badges = `${day.wet ? `<span class="wx-badge wet">Wet</span>` : ""}${day.windy ? `<span class="wx-badge wind">Wind</span>` : ""}`;
  const max = day.max == null ? "—" : `${day.max}°`;
  const min = day.min == null ? "" : `${day.min}°`;
  const wind = day.windKmh == null ? "—" : `${day.windKmh} km/h`;
  const chance = day.rainChance == null ? "—" : `${day.rainChance}%`;
  return `<article class="wx-day${day.notable ? " wx-notable" : ""}"><b class="wx-dow">${escapeHtml(day.label || "")}</b>${weatherIconSvg(day.symbol)}<b class="wx-max">${escapeHtml(max)}</b><span class="wx-min">${escapeHtml(min)}</span><span class="wx-mm">${escapeHtml(formatMm(day.rainMm))} mm</span><span class="wx-pct">${escapeHtml(chance)}</span><span class="wx-wind">${escapeHtml(wind)}</span>${badges ? `<span class="wx-badges">${badges}</span>` : ""}</article>`;
}

function wxActions() {
  return `<button type="button" class="sm-btn wx-refresh" data-wx-refresh>Refresh</button>`;
}

function radarBlock(place) {
  if (!place || !Number.isFinite(+place.lat) || !Number.isFinite(+place.lng)) return "";
  const label = place.label || "This place";
  return `<section class="hsec home-radar" aria-label="Rain map"><div class="hsec-h">Rain radar</div><p class="wx-where">${escapeHtml(label)}</p><div class="radar-map" data-wx-map data-lat="${Number(place.lat)}" data-lng="${Number(place.lng)}" role="img" aria-label="Rain map for ${escapeHtml(label)}"></div><p class="wx-credit">${escapeHtml(RAIN_MAP_CREDIT)} · OpenStreetMap</p></section>`;
}

function stack(inner, place) {
  return `<div class="home-wx-stack" data-home-wx>${inner}${radarBlock(place)}</div>`;
}

/** Five-day Home card when the forecast has days. The older one-line card stays for a forecast that has no days. */
export function homeWeatherCardHtml(forecast, { hint = "", place = null, stale = false, timeZone = "Australia/Brisbane", loading = false } = {}) {
  const where = place && place.label ? place.label : "";
  if (forecast && Array.isArray(forecast.days) && forecast.days.length) {
    const stamp = forecastStamp(forecast.updatedAt, timeZone);
    const when = stale ? `Saved ${stamp || "on this phone"}` : (stamp || "");
    const meta = [where, when].filter(Boolean).join(" · ");
    return stack(`<section class="hsec home-wx" aria-label="Five-day forecast"><div class="hsec-h wx-head"><span>Five-day forecast</span>${wxActions()}</div><p class="wx-meta">${escapeHtml(meta)} <small>${escapeHtml(forecast.credit || MET_CREDIT)}</small></p><div class="wx-row">${forecast.days.map(dayCardHtml).join("")}</div><div class="wx-foot"><button type="button" class="sm-btn" data-wx-place>Place</button></div></section>`, place);
  }
  if (hint || loading || !forecast) {
    const text = hint || (loading ? "Finding a place…" : "Checking the forecast…");
    const titled = !(hint && !place);
    const foot = place ? `<div class="wx-foot"><button type="button" class="sm-btn" data-wx-place>Place</button></div>` : "";
    return stack(`<section class="hsec home-wx" aria-label="Five-day forecast"><div class="hsec-h wx-head"><span>${titled ? "Five-day forecast" : "Weather"}</span>${titled ? wxActions() : ""}</div><p class="muted pad">${escapeHtml(text)}</p>${where ? `<p class="wx-meta">${escapeHtml(where)}</p>` : ""}${foot}</section>`, place);
  }
  const temp = forecast.temperature == null || forecast.temperature === "" ? "" : `${forecast.temperature}°`;
  const rain = Number(forecast.rainMm) > 0 ? `${forecast.rainMm} mm rain today` : "No rain today";
  return `<section class="hsec home-wx" data-home-wx aria-label="Weather"><div class="hsec-h">Weather <small>${escapeHtml(forecast.credit || MET_CREDIT)}</small></div><div class="home-wx-body"><p class="home-wx-now">${temp ? `<b>${escapeHtml(temp)}</b>` : ""}<span>${escapeHtml(forecast.condition || "")}</span></p><p class="home-wx-rain">${escapeHtml(rain)}</p><p class="home-wx-sum">${escapeHtml(forecast.summary || "")}</p></div></section>`;
}
