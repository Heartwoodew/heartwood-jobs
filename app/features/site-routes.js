// Straight lines between today's stops. Not a road route, and not a paid router.

function pointOf(job) {
  const g = job && job.geo;
  if (!g) return null;
  const lat = +g.lat, lng = +g.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const addr = String(job.address || "").replace(/\s+/g, " ").trim().toLowerCase();
  const query = String(g.query || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (query && addr && query !== addr) return null;
  return { lat, lng };
}

function who(job) {
  const names = Array.isArray(job && job.assignedNames) ? job.assignedNames : [];
  const name = String(names[0] || "").trim();
  return name || "Unallocated";
}

/** One straight run per person, in start-time order, for jobs that already have a pin. */
export function straightRuns(jobs) {
  const groups = new Map();
  for (const job of jobs || []) {
    const at = pointOf(job);
    if (!at) continue;
    const name = who(job);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({
      id: String(job.id || ""),
      label: String(job.address || job.client || "Job").split(",")[0],
      time: String(job.time || ""),
      lat: at.lat,
      lng: at.lng,
    });
  }
  return [...groups.entries()].map(([name, stops]) => {
    stops.sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
    return { name, stops };
  }).filter(run => run.stops.length >= 2).sort((a, b) => a.name.localeCompare(b.name));
}
