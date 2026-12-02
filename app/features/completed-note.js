// Finish note shown on a completed dispatch-board card.
// Complete job writes the optional note onto the job diary at the same time as
// status Done: log is an array of { text, by, byName, at }. The last diary line
// is that finish note, or a later note added on the same job.
// A job that already stores the note on its own field wins over the diary.
// Office notes (job.notes) are not a finish note. They can exist before the job is done.
// Crew never see prices. Callers pass showMoney from the existing canSeeMoney() check.

const NAMED_FIELDS = Object.freeze([
  "completionNote",
  "completionNotes",
  "finishNote",
  "completeNote",
  "completionSummary",
]);

const MONEY_TEXT = /(?:(?:A|AU)?\$\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:ex|inc|incl)\.?\s?GST)?)|(?:\b(?:aud|usd)\s*\$?\s*\d[\d,]*(?:\.\d+)?)|(?:\b\d[\d,]*(?:\.\d+)?\s*(?:dollars|ex\s*gst|inc(?:l(?:uding)?)?\.?\s*gst|plus\s*gst)\b)/gi;

export function stripMoney(text) {
  return String(text == null ? "" : text).replace(MONEY_TEXT, "[price removed]").replace(/\$/g, "");
}

export function jobCompleted(job) {
  if (!job || typeof job !== "object") return false;
  if (job.status === "Done" || job.status === "Completed") return true;
  return job.sm8Status === "Completed" || job.sm8Status === "Done";
}

function namedNote(job) {
  for (const key of NAMED_FIELDS) {
    if (typeof job[key] === "string" && job[key].trim()) return { field: key, text: job[key].trim() };
  }
  return null;
}

function diaryLine(entry) {
  if (entry == null) return "";
  if (typeof entry === "string") return entry.trim();
  if (typeof entry !== "object") return "";
  const raw = entry.text ?? entry.note ?? entry.t ?? "";
  return String(raw).trim();
}

function lastDiaryNote(job) {
  const log = Array.isArray(job.log) ? job.log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const text = diaryLine(log[i]);
    if (text) return { field: "log", text };
  }
  return null;
}

/** Which stored field the board note came from. Empty when the job is not finished or has no note. */
export function completionNoteField(job) {
  if (!jobCompleted(job)) return "";
  const named = namedNote(job);
  if (named) return named.field;
  const diary = lastDiaryNote(job);
  return diary ? diary.field : "";
}

/** Full finish note. Prices stay in the text only when showMoney is true. */
export function completionNoteText(job, { showMoney = false } = {}) {
  if (!jobCompleted(job)) return "";
  const found = namedNote(job) || lastDiaryNote(job);
  if (!found) return "";
  return showMoney ? found.text : stripMoney(found.text);
}
