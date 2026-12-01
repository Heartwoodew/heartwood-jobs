// Office map for one day. Live clocked-on crew, that day's jobs, planned routes,
// tip sites and dump sites. No prices. Crew do not open this screen.

import { jobsForRoute, planDayRoute, stopFromJob, straightLeg } from "./best-route.js";
import { jobNavHref, jobPlaceLabel, savedPoint } from "./qld-globe.js";
import { lastSeenLabel } from "./live-location.js";

export const EYE_REFRESH_MS = 30000;
const OFFICE = new Set(["admin", "manager", "supervisor"]);
const DONE = /^(done|complete|completed|invoiced)$/i;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function canOpenGodsEye(me) {
  if (!me) return false;
  return OFFICE.has(String(me.staffRole || me.role || ""));
}

export function assignedTo(job, person) {
  if (!job || !person) return false;
  const uid = String(person.uid || "");
  const name = String(person.name || "").trim().toLowerCase();
  if (uid && (job.assigned || []).some(id => String(id) === uid)) return true;
  if (name && (job.assignedNames || []).some(n => String(n).trim().toLowerCase() === name)) return true;
  return false;
}

function jobStatus(job) {
  const status = String(job.status || job.sm8Status || "Scheduled");
  if (job.sm8Status === "Unsuccessful" || status === "Cancelled") return "cancelled";
  if (DONE.test(status) || /complete|invoiced/i.test(status)) return "done";
  if (/progress/i.test(status)) return "progress";
  return "open";
}

function pointOf(job) {
  const saved = savedPoint(job);
  if (saved) return saved;
  const g = job && job.geo;
  if (g && Number.isFinite(+g.lat) && Number.isFinite(+g.lng)) return { lat: +g.lat, lng: +g.lng };
  if (Number.isFinite(+job.lat) && Number.isFinite(+job.lng)) return { lat: +job.lat, lng: +job.lng };
  return null;
}

/** The job they are on, or the next one that is not finished. */
export function currentOrNextJob(jobs, person, day) {
  const mine = (jobs || []).filter(job => job && job.date === day && jobStatus(job) !== "cancelled" && assignedTo(job, person));
  const live = mine.find(job => jobStatus(job) === "progress");
  if (live) return live;
  const open = mine.filter(job => jobStatus(job) !== "done");
  open.sort((a, b) => String(a.time || "99:99").localeCompare(String(b.time || "99:99")));
  return open[0] || null;
}

export function eyeCounts(jobs, day) {
  const rows = (jobs || []).filter(job => job && job.date === day && jobStatus(job) !== "cancelled");
  return {
    jobs: rows.length,
    done: rows.filter(job => jobStatus(job) === "done").length,
    progress: rows.filter(job => jobStatus(job) === "progress").length,
    unassigned: rows.filter(job => !(job.assigned || []).length && !(job.assignedNames || []).length && jobStatus(job) !== "done").length,
  };
}

function publicJob(job, colourOf) {
  const point = pointOf(job);
  const colour = typeof colourOf === "function" ? colourOf(job) : "#334e68";
  return {
    id: job.id,
    label: String(job.address || job.client || "Job").split(",")[0],
    kind: String(job.kind || job.type || ""),
    status: String(job.status || "Scheduled"),
    tone: jobStatus(job),
    client: String(job.client || ""),
    address: String(job.address || ""),
    time: String(job.time || ""),
    assigned: (job.assignedNames && job.assignedNames.length ? job.assignedNames : job.assigned || []).map(String),
    lat: point ? point.lat : null,
    lng: point ? point.lng : null,
    colour: /^#[0-9a-f]{6}$/i.test(colour) ? colour : "#334e68",
    nav: jobNavHref(job),
    place: jobPlaceLabel(job),
    photos: Array.isArray(job.photos) ? job.photos.length : (Number(job.photoCount) || 0),
    documents: Array.isArray(job.documents) ? job.documents.length : (Number(job.documentCount) || 0),
  };
}

export function godsEyeModel({
  day, today, jobs = [], locations = [], dumps = [], now = new Date(), colourOf, filters = {},
} = {}) {
  const when = day || today;
  const counts = eyeCounts(jobs, when);
  const pins = jobs.filter(job => job && job.date === when && jobStatus(job) !== "cancelled").map(job => publicJob(job, colourOf));
  const crew = [];
  for (const doc of locations || []) {
    if (!doc || doc.clockedOn !== true || doc.sharing !== "gps") continue;
    if (!Number.isFinite(+doc.lat) || !Number.isFinite(+doc.lng)) continue;
    const person = { uid: doc.uid || doc.id, name: doc.name };
    const next = currentOrNextJob(jobs, person, when);
    crew.push({
      uid: String(person.uid || ""),
      name: String(doc.name || "Staff"),
      lat: +doc.lat,
      lng: +doc.lng,
      lastSeen: lastSeenLabel(doc.updatedAt, now),
      jobLabel: next ? String(next.address || next.client || "Job").split(",")[0] : "No job on this day",
      jobId: next ? next.id : "",
    });
  }
  crew.sort((a, b) => a.name.localeCompare(b.name));
  const sites = (dumps || []).filter(site => site && Number.isFinite(+site.lat) && Number.isFinite(+site.lng)).map(site => ({
    id: site.id, name: String(site.name || "Dump"), lat: +site.lat, lng: +site.lng,
  }));
  return {
    day: when,
    isToday: when === today,
    counts,
    crew,
    jobs: pins,
    dumps: sites,
    filters: {
      crew: filters.crew !== false,
      jobs: filters.jobs !== false,
      routes: filters.routes !== false,
      dumps: filters.dumps !== false,
      roads: filters.roads === true,
      layers: filters.layers === true,
    },
  };
}

/** One planned path per clocked-on person, using the same stop order as Best route. Straight legs until a road line is fetched. */
export function crewRoutePlans({ day, jobs = [], locations = [], dumps = [], base = null } = {}) {
  const plans = [];
  for (const doc of locations || []) {
    if (!doc || doc.clockedOn !== true) continue;
    const person = { uid: doc.uid || doc.id, name: doc.name };
    const mine = jobsForRoute(jobs, day, { mode: "one", uid: person.uid, name: person.name });
    const stops = mine.map(job => stopFromJob(job)).filter(Boolean);
    if (!stops.length) continue;
    let tip = null;
    const last = stops[stops.length - 1];
    for (const site of dumps || []) {
      const leg = straightLeg(last, site);
      if (!leg) continue;
      if (!tip || leg.metres < tip.metres) tip = { site, metres: leg.metres };
    }
    const tips = tip ? [{ id: tip.site.id, lat: +tip.site.lat, lng: +tip.site.lng, name: tip.site.name || "Tip", end: true }] : [];
    const pool = [...(base ? [{ ...base, id: "base" }] : []), ...stops, ...tips];
    const plan = planDayRoute({
      stops, base, returnToBase: false, tips,
      cost: (a, b) => straightLeg(pool.find(p => p.id === a), pool.find(p => p.id === b)),
    });
    const line = (plan.sequence || []).filter(stop => Number.isFinite(+stop.lat) && Number.isFinite(+stop.lng)).map(stop => [stop.lat, stop.lng]);
    plans.push({
      uid: String(person.uid || ""),
      name: String(doc.name || "Staff"),
      jobIds: stops.map(stop => stop.id),
      line,
      tips: (plan.sequence || []).filter(stop => stop.role === "tip").map(stop => ({ id: stop.id, name: stop.label || stop.name || "Tip", lat: stop.lat, lng: stop.lng })),
      estimate: plan.estimate !== false,
    });
  }
  return plans;
}

export function reassignPatch(job, person) {
  if (!job || !job.id || !person || !person.uid) return null;
  const name = String(person.name || "").trim();
  if (!name) return null;
  return { id: job.id, assigned: [String(person.uid)], assignedNames: [name] };
}

export function godsEyeHtml(model, { canReassign = false, staff = [] } = {}) {
  const m = model || { counts: {}, crew: [], jobs: [], filters: {} };
  const f = m.filters || {};
  const box = (key, label) => `<label class="ck"><input type="checkbox" data-eye-filter="${key}"${f[key] ? " checked" : ""}> ${esc(label)}</label>`;
  const people = (staff || []).map(person => `<option value="${esc(person.uid)}">${esc(person.name)}</option>`).join("");
  const cards = (m.jobs || []).map(job => `<article class="eye-job" data-eye-job="${esc(job.id)}">
      <b>${esc(job.label)}</b> <span class="sub">${esc(job.kind)}</span>
      <p class="sub">${esc(job.status)}${job.client ? " · " + esc(job.client) : ""}${job.time ? " · " + esc(job.time) : ""}</p>
      <p class="sub">${job.assigned.length ? esc(job.assigned.join(", ")) : "Unassigned"}${job.photos ? " · " + job.photos + " photos" : ""}${job.documents ? " · " + job.documents + " documents" : ""}</p>
      <p class="eye-acts">${job.nav ? `<a href="${esc(job.nav)}" target="_blank" rel="noopener">Navigate</a>` : ""}
        <button type="button" data-eye-open="${esc(job.id)}">Open job</button>
        <button type="button" data-inspect-job="${esc(job.id)}">Site inspect</button></p>
      ${canReassign ? `<label class="sub">Reassign <select data-eye-reassign="${esc(job.id)}"><option value="">Keep</option>${people}</select></label>` : ""}
    </article>`).join("");
  return `<div class="eye-screen">
    <div class="eye-day">
      <label class="eye-day-pick" for="eyeday">Date
        <input id="eyeday" type="date" value="${esc(m.day || "")}" aria-label="Date for God's eye">
      </label>
      <div class="eye-day-nav">
        <button type="button" data-eye-shift="-1">Previous</button>
        <button type="button" data-eye-shift="0">Today</button>
        <button type="button" data-eye-shift="1">Next</button>
      </div>
    </div>
    <div class="eye-map-wrap"><div id="eyemap" class="eye-map"></div><div id="eyelayers"></div></div>
    <aside class="eye-side">
      <div class="eye-head"><h1>God's eye</h1><p class="sub">${esc(m.day || "")}${m.isToday ? " · today" : ""}</p></div>
      <div class="eye-counts"><span>${m.counts.jobs || 0} jobs</span><span>${m.counts.done || 0} done</span><span>${m.counts.progress || 0} in progress</span><span>${m.counts.unassigned || 0} unassigned</span></div>
      <div class="eye-filters">
        ${box("crew", "Clocked-on crew")}
        ${box("jobs", "Jobs")}
        ${box("routes", "Planned routes")}
        ${box("dumps", "Dump sites")}
        ${box("roads", "Road routing")}
        ${box("layers", "QLD layers")}
      </div>
      <div class="eye-crew">${(m.crew || []).map(person => `<p><b>${esc(person.name)}</b> <span class="sub">${esc(person.lastSeen)}</span><br><span class="sub">${esc(person.jobLabel)}</span></p>`).join("") || `<p class="sub">Nobody is clocked on.</p>`}</div>
      <div class="eye-jobs">${cards || `<p class="sub">No jobs this day.</p>`}</div>
      <p class="sub"><button type="button" data-inspect-address>Site inspect an address</button></p>
    </aside>
  </div>`;
}
