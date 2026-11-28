// Bounded job lists (stress test F4, 29 Nov 2026). The office's Done listener, the crew's assigned-jobs listener and
// the series lookup used to read every matching job the company ever had, so app start-up cost kept growing.
// Done jobs: a live window of the last DONE_WINDOW_DAYS days (and anything dated later). Older Done jobs load only:
//   - when "Load older completed jobs" is pressed (Completed and Invoices screens), or a performance period needs them;
//   - automatically, when the server counts show an older Done job that may still need invoicing (not invoiced and
//     not removed from invoicing), so nothing waiting to be invoiced is ever hidden;
//   - automatically, as the old unbounded list, when the counts don't add up (a job with no date string) or a query
//     fails (offline, or a new index still building after a deploy).
// Crew: assigned jobs dated in the last CREW_WINDOW_DAYS days or later, plus undated and still-open assigned jobs.
// Pure helpers: no Firebase imports.
import { addDaysIso, OPEN_STATUSES } from "./job-window.js";

export const DONE_WINDOW_DAYS = 90;
export const CREW_WINDOW_DAYS = 45;

export const doneCutoff = (today, days = DONE_WINDOW_DAYS) => addDaysIso(today, -days);
export const crewCutoff = (today, days = CREW_WINDOW_DAYS) => addDaysIso(today, -days);

/** Merge lists by id. A later list doesn't replace an earlier copy. */
export function mergeById(...lists) {
  const seen = new Map();
  for (const list of lists) for (const j of list || []) if (j && j.id && !seen.has(j.id)) seen.set(j.id, j);
  return [...seen.values()];
}

/** A Firestore error that means "use the old query": a missing or building index, or the backend can't be reached. */
export function isFallbackError(e) {
  const code = String((e && e.code) || "");
  return code === "failed-precondition" || code === "unavailable" || code === "unimplemented" || /index/i.test(String((e && e.message) || ""));
}

/**
 * Decide whether older Done jobs must load at start-up, from server counts.
 * counts: { total, recent, older, olderInvoiced, olderRemoved } (numbers; anything else means the count failed).
 * Returns { load: false } or { load: true, mode: "older" | "all", reason }.
 */
export function olderDoneDecision(counts) {
  const c = counts || {};
  const nums = ["total", "recent", "older", "olderInvoiced", "olderRemoved"].map(k => c[k]);
  if (!nums.every(n => Number.isInteger(n) && n >= 0)) return { load: true, mode: "all", reason: "count-failed" };
  if (c.total !== c.recent + c.older) return { load: true, mode: "all", reason: "jobs-without-a-date" };
  const waiting = c.older - c.olderInvoiced - c.olderRemoved;
  if (waiting > 0) return { load: true, mode: "older", reason: `${waiting} older completed job${waiting === 1 ? "" : "s"} may still need invoicing` };
  return { load: false, reason: "all-older-invoiced" };
}

/** Earliest Done date a screen needs. "" means no date limit (everything). */
export function doneSinceFor(periodStart, today, days = DONE_WINDOW_DAYS) {
  const cut = doneCutoff(today, days);
  const s = String(periodStart || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && s < cut ? s : cut;
}

/** Crew: merge the windowed, undated and still-open assigned lists. */
export function crewJobs(windowed, undated, open) {
  return mergeById(windowed, undated, (open || []).filter(j => j && OPEN_STATUSES.includes(j.status)));
}

export function olderDoneNote(state) {
  if (state === "all") return "";
  if (state === "loading") return "Loading older completed jobs…";
  return `Showing completed jobs from the last ${DONE_WINDOW_DAYS} days.`;
}
