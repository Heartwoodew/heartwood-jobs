// Rain for a job pin. MET Norway locationforecast is free for commercial use
// under CC BY 4.0. Open-Meteo and RainViewer free tiers are not.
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

/** Compact Home card. Pass a hint instead of a forecast for the quiet admin line. */
export function homeWeatherCardHtml(forecast, { hint = "" } = {}) {
  if (hint) {
    return `<section class="hsec home-wx" data-home-wx aria-label="Weather"><div class="hsec-h">Weather</div><p class="muted pad">${escapeHtml(hint)}</p></section>`;
  }
  if (!forecast) {
    return `<section class="hsec home-wx" data-home-wx aria-label="Weather"><div class="hsec-h">Weather <small>${escapeHtml(MET_CREDIT)}</small></div><p class="muted pad">Checking the forecast…</p></section>`;
  }
  const temp = forecast.temperature == null || forecast.temperature === "" ? "" : `${forecast.temperature}°`;
  const rain = Number(forecast.rainMm) > 0 ? `${forecast.rainMm} mm rain today` : "No rain today";
  return `<section class="hsec home-wx" data-home-wx aria-label="Weather"><div class="hsec-h">Weather <small>${escapeHtml(forecast.credit || MET_CREDIT)}</small></div><div class="home-wx-body"><p class="home-wx-now">${temp ? `<b>${escapeHtml(temp)}</b>` : ""}<span>${escapeHtml(forecast.condition || "")}</span></p><p class="home-wx-rain">${escapeHtml(rain)}</p><p class="home-wx-sum">${escapeHtml(forecast.summary || "")}</p></div></section>`;
}
