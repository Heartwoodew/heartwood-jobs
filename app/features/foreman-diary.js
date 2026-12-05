// One diary for a job on a calendar day. Hours are finish minus start, minus a break.
// The plain-text summary is what gets copied and appended to the job's office notes.

function text(value, max) {
  return String(value ?? "").replace(/[\u0000]/g, "").trim().slice(0, max);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function brisbaneDate(now = new Date(), timeZone = "Australia/Brisbane") {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

export function diaryDocId(jobId, date) {
  const job = String(jobId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
  const day = String(date || "").trim();
  if (!job || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  return job + "_" + day;
}

function clock(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  if (!match) return "";
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return "";
  return String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
}

function minutes(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(clock(value));
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Net hours. Null when a time is missing or finish is earlier than start. */
export function diaryHours(start, finish, breakMinutes) {
  const from = minutes(start);
  const to = minutes(finish);
  if (from == null || to == null || to < from) return null;
  let gap = Number(breakMinutes);
  if (!Number.isFinite(gap) || gap < 0) gap = 0;
  if (gap > 600) gap = 600;
  const net = Math.max(0, to - from - gap);
  return Math.round((net / 60) * 100) / 100;
}

export function formatDiaryHours(hours) {
  if (hours == null || !Number.isFinite(hours)) return "";
  return String(Number(hours.toFixed(2))) + " hrs";
}

export function sanitizeDiary(raw) {
  const jobId = String(raw && raw.jobId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
  const date = String(raw && raw.date || "").trim();
  if (!jobId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const rows = (Array.isArray(raw && raw.rows) ? raw.rows : []).slice(0, 40).map(row => {
    const name = text(row && row.name, 80).replace(/[\r\n\t]+/g, " ");
    if (!name) return null;
    let breakMinutes = Math.round(Number(row && row.breakMinutes));
    if (!Number.isFinite(breakMinutes) || breakMinutes < 0) breakMinutes = 0;
    if (breakMinutes > 600) breakMinutes = 600;
    return {
      name,
      role: text(row && row.role, 80).replace(/[\r\n\t]+/g, " "),
      company: text(row && row.company, 120).replace(/[\r\n\t]+/g, " "),
      start: clock(row && row.start),
      finish: clock(row && row.finish),
      breakMinutes,
      did: text(row && row.did, 400).replace(/[\r\n\t]+/g, " "),
    };
  }).filter(Boolean);
  return {
    jobId,
    date,
    notes: text(raw && raw.notes, 2000),
    rows,
  };
}

export function personBits(row) {
  return [row && row.role, row && row.company].filter(Boolean).join(", ");
}

export function diarySummary(entry) {
  const date = String(entry && entry.date || "").trim();
  const lines = [`Daily report ${date}`];
  let any = false;
  for (const row of (entry && entry.rows) || []) {
    if (!row || !row.name) continue;
    any = true;
    const who = personBits(row) || "—";
    const span = row.start && row.finish ? `${row.start}–${row.finish}` : (row.start || row.finish || "–");
    const hrs = formatDiaryHours(diaryHours(row.start, row.finish, row.breakMinutes));
    const hrsBit = hrs ? ` (${hrs})` : "";
    const did = row.did ? ` – ${row.did}` : "";
    lines.push(`${row.name} – ${who} – ${span}${hrsBit}${did}`);
  }
  const notes = String(entry && entry.notes || "").trim();
  if (notes) {
    any = true;
    lines.push("");
    lines.push(notes);
  }
  if (!any) return "";
  return lines.join("\n");
}

/** Append a report. Leave existing office notes in place. Skip a second copy of the same block. */
export function appendDiaryToNotes(existing, summary) {
  const prev = String(existing || "").replace(/\s+$/, "");
  const block = String(summary || "").trim();
  if (!block) return prev;
  if (!prev) return block;
  if (prev === block || prev.endsWith("\n\n" + block) || prev.endsWith("\n" + block)) return prev;
  return prev + "\n\n" + block;
}

export function diaryPeople(roster, staffRows, profiles, me) {
  const out = [];
  const seen = new Set();
  const add = person => {
    const name = String(person && person.name || "").trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...person, name });
  };
  for (const row of roster || []) {
    if (!row || row.archived || !row.name) continue;
    add({ key: "roster:" + (row.id || row.name), name: row.name, role: row.role || "", company: row.company || "", source: "roster" });
  }
  const byUid = new Map((profiles || []).filter(row => row && row.uid).map(row => [row.uid, row]));
  for (const person of staffRows || []) {
    if (!person || !person.name) continue;
    const profile = byUid.get(person.uid) || {};
    add({
      key: person.uid || ("name:" + person.name),
      name: person.name,
      role: profile.trade || person.jobTitle || "",
      company: "",
      source: "staff",
    });
  }
  if (me && me.name) add({ key: "me:" + (me.uid || "me"), name: me.name, role: "", company: "", source: "me" });
  return out;
}

function rowHtml(row, index) {
  const line = [row.role, row.company].filter(Boolean).join(" · ");
  const hours = formatDiaryHours(diaryHours(row.start, row.finish, row.breakMinutes));
  return `<article class="card diary-card" data-diary-row data-name="${esc(row.name)}" data-role="${esc(row.role || "")}" data-company="${esc(row.company || "")}">
    <b>${esc(row.name)}</b>${line ? `<div class="sub">${esc(line)}</div>` : ""}
    <div class="diary-times">
      <label>Start<input type="time" data-f="start" value="${esc(row.start || "")}"></label>
      <label>Finish<input type="time" data-f="finish" value="${esc(row.finish || "")}"></label>
    </div>
    <label>Break minutes<input type="number" data-f="break" inputmode="numeric" min="0" max="600" step="5" placeholder="0" value="${row.breakMinutes ? esc(row.breakMinutes) : ""}"></label>
    <p class="diary-hrs" data-f="hours">${hours ? esc(hours) : "Hours show when start and finish are set"}</p>
    <label>What they did<textarea data-f="did" maxlength="400" rows="2">${esc(row.did || "")}</textarea></label>
    <button type="button" class="sm-btn" data-diary-remove="${index}">Remove</button>
  </article>`;
}

export function diaryPageHtml({ jobs, people, entry }) {
  const current = entry || { jobId: "", date: "", notes: "", rows: [] };
  const jobOpts = [`<option value="">Choose a job</option>`].concat((jobs || []).map(job => `<option value="${esc(job.id)}"${job.id === current.jobId ? " selected" : ""}>${esc(job.label || job.id)}</option>`)).join("");
  const peopleOpts = [`<option value="">Add a person</option>`].concat((people || []).map(person => {
    const line = [person.role, person.company].filter(Boolean).join(" · ");
    return `<option value="${esc(person.key)}">${esc(person.name)}${line ? " · " + esc(line) : ""}</option>`;
  })).join("");
  const cards = (current.rows || []).map(rowHtml).join("");
  const summary = diarySummary(current);
  return `<div class="sm-head"><h1>Daily diary</h1><button type="button" class="sm-btn" data-view="dispatch">Dispatch board</button></div>
    <p class="sub">One diary for a job on a day. Add people from the roster or from staff. Times are big so they are easy to set on site.</p>
    <form id="diaryform" class="diary-form">
      <label class="card">Job<select name="jobId">${jobOpts}</select></label>
      <label class="card">Date<input type="date" name="date" required value="${esc(current.date || "")}"></label>
      <div class="card diary-add"><label>Person<select name="person">${peopleOpts}</select></label><button type="button" class="sm-btn primary" id="diaryadd">Add</button></div>
      ${cards || `<p class="muted">No one on this day yet.</p>`}
      <label class="card diary-notes">Day notes<textarea name="notes" maxlength="2000" rows="3" placeholder="Building up level for slab T06–T15">${esc(current.notes || "")}</textarea></label>
      <p id="diarystatus" class="sub"></p>
      <div class="diary-actions">
        <button type="button" class="sm-btn primary" id="diarysave">Save</button>
        <button type="button" class="sm-btn" id="diarycopy">Copy as text</button>
        <button type="button" class="sm-btn" id="diarynotes">Save to job notes</button>
      </div>
      <section class="card"><h3>Plain text</h3><pre id="diarytext" class="diary-text">${esc(summary || "The summary appears here.")}</pre></section>
    </form>`;
}

/** Read the open diary form. People already on the day keep the name, role and company stored on the row. */
export function diaryFromForm(form) {
  if (!form) return { jobId: "", date: "", notes: "", rows: [] };
  const rows = [...form.querySelectorAll("[data-diary-row]")].map(card => ({
    name: card.dataset.name || "",
    role: card.dataset.role || "",
    company: card.dataset.company || "",
    start: (card.querySelector("[data-f=start]") || {}).value || "",
    finish: (card.querySelector("[data-f=finish]") || {}).value || "",
    breakMinutes: (card.querySelector("[data-f=break]") || {}).value || "",
    did: (card.querySelector("[data-f=did]") || {}).value || "",
  }));
  return {
    jobId: form.jobId ? form.jobId.value : "",
    date: form.date ? form.date.value : "",
    notes: form.notes ? form.notes.value : "",
    rows,
  };
}
