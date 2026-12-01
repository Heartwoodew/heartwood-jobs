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
