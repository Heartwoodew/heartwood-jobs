// Crew Today, job actions, completion feedback, and diary drafts.
// Pure HTML helpers plus small localStorage / speech wrappers. No Firebase.

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const NOTE_DRAFT_PREFIX = "callup.noteDraft.v1:";
export const CREW_EMPTY_TODAY = "No jobs today. Enjoy the break.";
export const OFFICE_EMPTY_JOBS = "No jobs yet — add one or forward a builder email.";
export const PHOTOS_TAB_SUB = "Add photos to a job. They're saved to the job.";
export const PHOTOS_TAB_HELP = "Add photos to a job. They're saved to the job.";
export const JOB_PHOTOS_HELP = "Photos are saved to this job.";

export function noteDraftKey(jobId) {
  return NOTE_DRAFT_PREFIX + String(jobId || "");
}

export function readNoteDraft(jobId, store = globalThis.localStorage) {
  if (!jobId || !store || typeof store.getItem !== "function") return "";
  try { return String(store.getItem(noteDraftKey(jobId)) || ""); } catch { return ""; }
}

export function writeNoteDraft(jobId, text, store = globalThis.localStorage) {
  if (!jobId || !store || typeof store.setItem !== "function") return;
  const value = String(text || "");
  try {
    if (!value.trim()) store.removeItem(noteDraftKey(jobId));
    else store.setItem(noteDraftKey(jobId), value.slice(0, 4000));
  } catch { /* private mode */ }
}

export function clearNoteDraft(jobId, store = globalThis.localStorage) {
  if (!jobId || !store || typeof store.removeItem !== "function") return;
  try { store.removeItem(noteDraftKey(jobId)); } catch { /* private mode */ }
}

export function speechSupported(root = globalThis) {
  return !!(root && (root.SpeechRecognition || root.webkitSpeechRecognition));
}

export function startSpeech(onText, root = globalThis) {
  const Ctor = root && (root.SpeechRecognition || root.webkitSpeechRecognition);
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = "en-AU";
  rec.interimResults = true;
  rec.continuous = false;
  rec.onresult = ev => {
    const bits = [];
    for (let i = 0; i < (ev.results || []).length; i++) {
      const piece = ev.results[i] && ev.results[i][0] && ev.results[i][0].transcript;
      if (piece) bits.push(piece);
    }
    if (bits.length && typeof onText === "function") onText(bits.join(" ").trim(), !!(ev.results[ev.results.length - 1] && ev.results[ev.results.length - 1].isFinal));
  };
  try { rec.start(); } catch { return null; }
  return rec;
}

export function thingsToDoHtml(parts) {
  const items = (parts || []).map(html => String(html || "").trim()).filter(Boolean);
  if (!items.length) return "";
  const n = items.length;
  return `<details class="todo-sum">
    <summary>${n} thing${n === 1 ? "" : "s"} to do</summary>
    <div class="todo-sum-body">${items.join("")}</div>
  </details>`;
}

export function nextStopOf(jobs) {
  const list = Array.isArray(jobs) ? jobs : [];
  return list.find(j => j && j.status === "In progress")
    || list.find(j => j && j.status !== "Done" && j.status !== "Cancelled")
    || null;
}

export function jobIsDone(job) {
  return !!(job && (job.status === "Done" || job.sm8Status === "Completed"));
}

export function nextStopCardHtml(job, opts = {}) {
  if (!job) return "";
  const started = job.status === "In progress";
  const done = jobIsDone(job);
  const title = opts.title || job.address || "Job";
  const when = opts.when || "";
  const nav = opts.navHref || "";
  const navTitle = opts.navTitle || "";
  const call = opts.callHref || "";
  const callLabel = opts.callLabel || "Call supervisor";
  const stop = opts.stop ? `<div class="run-stop">Stop ${esc(String(opts.stop))}</div>` : "";
  const primary = done
    ? `<span class="ns-done">Done</span>`
    : started
      ? `<button type="button" class="ns-btn ns-go" data-ns-act="done" data-ns-id="${esc(job.id)}">Complete</button>`
      : `<button type="button" class="ns-btn ns-go" data-ns-act="start" data-ns-id="${esc(job.id)}">Start</button>`;
  return `<article class="next-stop${done ? " is-done" : ""}${started ? " is-live" : ""}" data-id="${esc(job.id)}">
    <div class="ns-kicker">${done ? "Completed" : started ? "Now" : "Next stop"}</div>
    ${stop}
    <h2 class="ns-title">${esc(title)}</h2>
    ${when ? `<p class="ns-when">${esc(when)}</p>` : ""}
    ${opts.client ? `<p class="ns-client">${esc(opts.client)}</p>` : ""}
    <div class="ns-actions">
      ${nav ? `<a class="ns-btn ns-nav" href="${esc(nav)}" target="_blank" rel="noopener"${navTitle ? ` title="${esc(navTitle)}"` : ""}>Navigate</a>` : ""}
      ${primary}
      ${call ? `<a class="ns-btn ns-call" href="${esc(call)}">${esc(callLabel)}</a>` : ""}
    </div>
  </article>`;
}

export function jobActionBarHtml(job, opts = {}) {
  const done = jobIsDone(job);
  const started = job && job.status === "In progress";
  const nav = opts.navHref || "";
  const navTitle = opts.navTitle || "";
  const overflow = [];
  if (!opts.isNew) overflow.push(`<button type="button" class="mbtn outline" id="emailjob">Email job</button>`);
  if (opts.canInspect) overflow.push(`<button type="button" class="mbtn outline" data-inspect-job="${esc(job.id)}">Site inspect</button>`);
  if (opts.take5Html) overflow.push(opts.take5Html);
  const more = overflow.length
    ? `<details class="job-more"><summary class="mbtn outline" aria-label="More job actions">⋯</summary><div class="job-more-menu">${overflow.join("")}</div></details>`
    : "";
  const main = done
    ? `<div class="donebar">Completed${job.loads ? ` · ${esc(String(job.loads))} loads` : ""}</div>`
    : started
      ? `<button class="mbtn complete" type="button" data-act="done">Complete job</button>`
      : `<button class="mbtn start" type="button" data-act="start">${opts.playIcon || ""}<span>Start job</span></button>`;
  return `<div class="mactions job-actions"${opts.hidden ? " hidden" : ""}>
    <div class="job-actions-row">
      ${main}
      ${nav ? `<a class="mbtn outline ns-nav" href="${esc(nav)}" target="_blank" rel="noopener"${navTitle ? ` title="${esc(navTitle)}"` : ""}>${opts.pinIcon || ""}<span>${esc(opts.navLabel || "Navigate")}</span></a>` : ""}
      <button type="button" class="mbtn mnote op-photo" id="emailph">${opts.photosIcon || ""}<span>Add photos</span></button>
      ${more}
    </div>
  </div>`;
}

export function completionFeedbackModel({ doneCount, totalToday, nextJob, nextTitle, clockedOn }) {
  const done = Math.max(0, Number(doneCount) || 0);
  const total = Math.max(done, Number(totalToday) || 0);
  const last = total > 0 && done >= total;
  return {
    last,
    title: last ? "All done for today" : `Job done · ${done} of ${total} today`,
    nextId: !last && nextJob && nextJob.id ? nextJob.id : "",
    nextTitle: !last ? (nextTitle || (nextJob && nextJob.address) || "") : "",
    clockOff: last && !!clockedOn,
  };
}

export function completionToastHtml(model) {
  if (!model) return "";
  const next = model.nextId
    ? `<button type="button" class="done-next" data-done-next="${esc(model.nextId)}">Next stop: ${esc(model.nextTitle || "job")} → Navigate</button>`
    : "";
  const clock = model.clockOff
    ? `<button type="button" class="done-clock" data-done-clock="1">Clock off</button>`
    : "";
  return `<div class="done-toast" role="status">
    <div class="done-tick" aria-hidden="true">✓</div>
    <div class="done-copy"><b>${esc(model.title)}</b>${next}${clock}</div>
  </div>`;
}

export function diaryComposeHtml({ jobId, draft, speechOk }) {
  const mic = speechOk
    ? `<button type="button" class="note-mic" data-note-mic="${esc(jobId)}" aria-label="Dictate note">🎤</button>`
    : "";
  return `<div class="note-compose">
    <textarea name="note" rows="3" data-note-draft="${esc(jobId)}" required>${esc(draft || "")}</textarea>
    ${mic}
  </div>`;
}

export function readyToInvoiceHtml(jobs, { esc: escape = esc } = {}) {
  const list = (jobs || []).slice(0, 8);
  if (!list.length) return "";
  const rows = list.map(j => `<div class="rti-row" data-id="${escape(j.id)}">
    <div><b>${escape(j.client || "Job")}</b><div class="sub">${escape((j.address || "").split(",")[0] || "")}</div></div>
    <button type="button" class="sm-btn primary" data-invoice-job="${escape(j.id)}">Invoice</button>
  </div>`).join("");
  return `<section class="rti card" aria-label="Ready to invoice">
    <div class="rti-h"><h2>Ready to invoice</h2><button type="button" class="sm-btn" data-go="invoices">See all</button></div>
    ${rows}
  </section>`;
}

export function crewEmptyTodayHtml() {
  return `<p class="muted pad empty-warm">${esc(CREW_EMPTY_TODAY)}</p>`;
}

export function officeEmptyJobsHtml() {
  return `<p class="muted pad empty-warm">${esc(OFFICE_EMPTY_JOBS)}</p>`;
}
