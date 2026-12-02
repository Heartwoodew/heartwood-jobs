// Jobber completion queue.
//
// Some Heartwood jobs are imported from Alex's Joyful Drops Jobber schedule.
// They are ordinary CallUp jobs (source "app"). There is no separate Jobber id
// column yet. An imported job is recognised by:
//   - a Firestore id prefix j_jobber_ (j_jobber_909_royal, j_jobber_966_cma), or
//   - a Jobber job number in notes, such as "From Jobber #909" or "Jobber job #966".
//
// Optional map `jobber` on the job (office may fill this in; old imports omit it):
//   number         string  Jobber job number, digits only ("909", "966")
//   kind           "assessment" | "visit"
//                  Assessments are the calendar items whose title ends in Assessment
//                  and whose Jobber popup has a Completed checkbox. A visit is the
//                  other Jobber kind. When kind is omitted, "assessment" is used
//                  if the title, description or notes say Assessment.
//   url            string  Jobber page for that item, when known
//   title          string  Jobber title, for example
//                  "Site Clean 1 - PO LKY211371-144SIT-O04 ... Assessment"
//   scheduledDate  string  YYYY-MM-DD on the Jobber calendar. The job date is the fallback.
//
// `jobberComplete` is the tick queue. The app sets it when a Jobber job becomes Done.
// A Grok Bot routine ticks Completed in Jobber's web app, then marks this record.
//   state            "pending" | "done" | "failed" | "cancelled"
//   requestedAt      when CallUp asked for the tick
//   requestedBy      uid
//   requestedByName  display name
//   doneAt           when the bot finished (done or failed)
//   note             bot note. Failed shows as "needs attention".
//
// pending  -> chip "Jobber: waiting to tick"
// done     -> chip "Jobber: ticked complete <time>"
// failed   -> chip "Jobber: needs attention - <note>"
// cancelled-> no chip. Set when a still-pending job leaves Done.
// Crew never see the chip. This module does not read or write prices.
// poAmount, invoiceAmount, quoteAmount, xeroCheck and dumpedWeight stay where they are.

const NOTE_NUMBER = /jobber(?:\s+job)?\s*#\s*(\d+)/i;
const ID_NUMBER = /^j_jobber_(\d+)/;
const PO_IN_TEXT = /\bPO[\s#:]+([A-Za-z0-9][A-Za-z0-9-]{3,})/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function storedJobber(job) {
  const raw = job && job.jobber;
  return raw && typeof raw === "object" ? raw : null;
}

function cleanNumber(value) {
  const digits = String(value == null ? "" : value).match(/\d+/);
  return digits ? digits[0] : "";
}

function numberFromId(id) {
  const match = ID_NUMBER.exec(String(id || ""));
  return match ? match[1] : "";
}

function numberFromNotes(notes) {
  const match = NOTE_NUMBER.exec(String(notes || ""));
  return match ? match[1] : "";
}

function dayOf(value) {
  const text = String(value == null ? "" : value).trim();
  return DAY.test(text) ? text : "";
}

function textOf(job, key) {
  return String(job && job[key] || "");
}

/** True for a Joyful Drops import, or a job that already stores a jobber map. */
export function isJobberJob(job) {
  if (!job || typeof job !== "object") return false;
  const stored = storedJobber(job);
  if (stored) {
    if (cleanNumber(stored.number)) return true;
    if (stored.kind === "assessment" || stored.kind === "visit") return true;
    if (typeof stored.url === "string" && stored.url.trim()) return true;
  }
  if (String(job.id || "").startsWith("j_jobber_")) return true;
  return NOTE_NUMBER.test(textOf(job, "notes"));
}

function kindOf(job, stored, title) {
  const explicit = String(stored && stored.kind || "").toLowerCase();
  if (explicit === "assessment" || explicit === "visit") return explicit;
  const blob = [title, textOf(job, "description"), textOf(job, "notes"), stored && stored.title].join("\n");
  if (/\bassessment\b/i.test(blob)) return "assessment";
  if (/\bvisit\b/i.test(blob)) return "visit";
  return "";
}

/** The Jobber reference, from the stored map or from the id and notes. */
export function jobberRef(job) {
  const stored = storedJobber(job) || {};
  const title = String(stored.title || textOf(job, "description") || textOf(job, "client") || "").trim();
  return {
    number: cleanNumber(stored.number) || numberFromId(job && job.id) || numberFromNotes(job && job.notes),
    kind: kindOf(job, stored, title),
    url: typeof stored.url === "string" ? stored.url.trim() : "",
    title,
    scheduledDate: dayOf(stored.scheduledDate) || dayOf(job && job.date),
  };
}

/** PO number for the bot. The job's own po wins. Otherwise the PO token in the title or notes. */
export function jobberPo(job) {
  const direct = String(job && job.po || "").trim();
  if (direct) return direct;
  const ref = jobberRef(job || {});
  const blob = [ref.title, textOf(job, "description"), textOf(job, "notes")].join("\n");
  const match = PO_IN_TEXT.exec(blob);
  return match ? match[1] : "";
}

function completeOf(job) {
  const raw = job && job.jobberComplete;
  return raw && typeof raw === "object" ? raw : null;
}

/**
 * Fields to merge when status changes. Empty when this is not a Jobber job,
 * or when the tick should be left alone. Never includes a price field.
 * requestedAt is whatever the caller passes (serverTimestamp() in the app).
 */
export function jobberStatusPatch(job, nextStatus, actor = {}) {
  if (!isJobberJob(job)) return {};
  const prev = String(job.status || "");
  const next = String(nextStatus || "");
  const current = completeOf(job);
  const state = current && current.state;
  if (next === "Done" && prev !== "Done") {
    if (state === "pending" || state === "done") return {};
    const requestedAt = Object.prototype.hasOwnProperty.call(actor, "requestedAt")
      ? actor.requestedAt
      : new Date().toISOString();
    return {
      jobberComplete: {
        state: "pending",
        requestedAt,
        requestedBy: String(actor.uid || actor.requestedBy || ""),
        requestedByName: String(actor.name || actor.requestedByName || ""),
      },
    };
  }
  if (next !== "Done" && prev === "Done" && state === "pending") {
    return {
      jobberComplete: {
        state: "cancelled",
        requestedAt: current.requestedAt ?? null,
        requestedBy: String(current.requestedBy || ""),
        requestedByName: String(current.requestedByName || ""),
      },
    };
  }
  return {};
}

/** One pending row for tools/jobber_complete_queue.py. Null when it should not be listed. */
export function jobberQueueItem(id, job) {
  if (!job || !isJobberJob(job)) return null;
  if (!completeOf(job) || completeOf(job).state !== "pending") return null;
  const ref = jobberRef(job);
  return {
    jobId: String(id || job.id || ""),
    number: ref.number,
    kind: ref.kind,
    title: ref.title,
    address: String(job.address || ""),
    date: ref.scheduledDate,
    po: jobberPo(job),
  };
}

export function jobberDoneAtDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value.toDate === "function") {
    try {
      const date = value.toDate();
      return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
    } catch { return null; }
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "object" && typeof value.seconds === "number") {
    const date = new Date(value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

export function formatJobberWhen(value) {
  const date = jobberDoneAtDate(value);
  if (!date) return "";
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** Office/admin chip text. Crew (office false) get an empty string. */
export function jobberChipText(job, { office = false } = {}) {
  if (!office || !job) return "";
  const current = completeOf(job);
  if (!current) return "";
  const tracked = isJobberJob(job) || current.state === "pending" || current.state === "done" || current.state === "failed";
  if (!tracked) return "";
  if (current.state === "pending") return "Jobber: waiting to tick";
  if (current.state === "done") {
    const when = formatJobberWhen(current.doneAt);
    return when ? `Jobber: ticked complete ${when}` : "Jobber: ticked complete";
  }
  if (current.state === "failed") {
    const note = String(current.note || "").replace(/\s+/g, " ").trim();
    return note ? `Jobber: needs attention - ${note}` : "Jobber: needs attention";
  }
  return "";
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

export function jobberChipHtml(job, opts) {
  const text = jobberChipText(job, opts);
  if (!text) return "";
  const state = String((completeOf(job) && completeOf(job).state) || "pending").replace(/[^a-z]/g, "") || "pending";
  return `<span class="qpill jobber-chip jobber-${state}">${esc(text)}</span>`;
}
