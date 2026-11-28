// Scale tiers. Override any value with STRESS_<KEY> (e.g. STRESS_COMPANIES=4).
export const TIERS = {
  smoke:  { companies: 3,  staff: 6,  jobs: 60,   weeks: 2, bigListJobs: 1100, exports: 12,  hotWriters: 10, conc: 16, authUsers: 20,  photos: 10, quotes: 10 },
  medium: { companies: 10, staff: 20, jobs: 250,  weeks: 4, bigListJobs: 1500, exports: 60,  hotWriters: 40, conc: 48, authUsers: 100, photos: 40, quotes: 40 },
  heavy:  { companies: 25, staff: 40, jobs: 600,  weeks: 8, bigListJobs: 3000, exports: 200, hotWriters: 100, conc: 96, authUsers: 300, photos: 120, quotes: 100 },
};
export function tier(name) {
  const base = TIERS[name];
  if (!base) throw new Error("unknown tier " + name + " (smoke | medium | heavy)");
  const t = { name, ...base };
  for (const k of Object.keys(base)) { const v = process.env["STRESS_" + k.toUpperCase()]; if (v) t[k] = Number(v); }
  return t;
}
