// Dispatch tap-to-assign and inline crew capacity. No Firebase, no prices.

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function jobUnallocated(job) {
  const names = Array.isArray(job && job.assignedNames) ? job.assignedNames.filter(Boolean) : [];
  const ids = Array.isArray(job && job.assigned) ? job.assigned.filter(Boolean) : [];
  return !names.length && !ids.length;
}

export function tapAssignHintHtml(selected) {
  if (!selected) return "";
  const label = selected.address ? String(selected.address).split(",")[0] : ("#" + (selected.jobNo || selected.id || ""));
  return `<div class="tap-assign" role="status">
    <span>Assign <b>${esc(label)}</b> — tap a crew row</span>
    <button type="button" class="sm-btn" data-tap-cancel="1">Cancel</button>
  </div>`;
}

export function crewLoadLabel({ bookedHours, capacityHours, leave, clash }) {
  const booked = Number(bookedHours);
  const cap = Number(capacityHours);
  if (!Number.isFinite(booked) && !leave && !clash) return "";
  const hours = Number.isFinite(booked) ? (Math.round(booked * 10) / 10) : 0;
  const capText = Number.isFinite(cap) && cap > 0 ? `${hours} / ${cap} h` : `${hours} h`;
  const warn = leave ? "On leave" : clash ? "Clash" : (Number.isFinite(cap) && hours > cap ? "Over capacity" : "");
  return { text: capText, warn, over: !!(warn) };
}

export function crewLoadHtml(model) {
  if (!model || !model.text) return "";
  return `<span class="crew-load${model.over ? " warn" : ""}">${esc(model.text)}${model.warn ? ` · ${esc(model.warn)}` : ""}</span>`;
}

export function bookedHoursFor(jobs, hoursOf) {
  let total = 0;
  for (const job of jobs || []) {
    const h = typeof hoursOf === "function" ? Number(hoursOf(job)) : Number(job && (job.durationHrs || job.estHours));
    if (Number.isFinite(h) && h > 0) total += h;
  }
  return total;
}

export function dayCapacityHours(settings) {
  const start = String(settings && settings.dayStart || "07:00");
  const end = String(settings && settings.dayEnd || "17:00");
  const toMin = t => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t);
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  };
  const a = toMin(start), b = toMin(end);
  if (a == null || b == null || b <= a) return 10;
  return Math.round(((b - a) / 60) * 10) / 10;
}

export function jobsClash(jobs, hoursOf) {
  const rows = (jobs || []).map(job => {
    const start = String(job && job.time || "");
    const m = /^(\d{1,2}):(\d{2})/.exec(start);
    if (!m) return null;
    const from = (+m[1]) * 60 + (+m[2]);
    const hours = typeof hoursOf === "function" ? Number(hoursOf(job)) : Number(job.durationHrs || job.estHours) || 1;
    return { from, to: from + Math.max(1, hours) * 60 };
  }).filter(Boolean).sort((a, b) => a.from - b.from);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].from < rows[i - 1].to) return true;
  }
  return false;
}
