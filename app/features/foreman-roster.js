// Site roster for Civil Foreman mode. A name is enough.
// No email, no phone required, no invite, and no login is created.

const STARTER_CONTACTS = Object.freeze([
  { id: "starter-connor", name: "Connor", role: "Contract pipelayer" },
  { id: "starter-nick", name: "Nick", role: "Excavator operator", company: "Civcorp" },
  { id: "starter-jack", name: "Jack", role: "Grader operator", company: "Ultimate Trim" },
  { id: "starter-ryan", name: "Ryan", role: "Site manager", company: "Civcorp" },
  { id: "starter-angus", name: "Angus", role: "Leading hand", company: "Civcorp", notes: "Ryan's leading hand" },
]);

function text(value, max) {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export { STARTER_CONTACTS };

export function sanitizeRosterEntry(raw) {
  const name = text(raw && raw.name, 80);
  if (!name) return null;
  return {
    name,
    role: text(raw && raw.role, 80),
    company: text(raw && raw.company, 120),
    phone: text(raw && raw.phone, 40),
    notes: text(raw && raw.notes, 1000),
    archived: !!(raw && raw.archived),
  };
}

/** Starters not already stored, matched by id or by name. Safe to run again. */
export function startersToAdd(existing) {
  const rows = Array.isArray(existing) ? existing : [];
  const ids = new Set(rows.map(row => row && row.id).filter(Boolean));
  const names = new Set(rows.map(row => String(row && row.name || "").trim().toLowerCase()).filter(Boolean));
  const out = [];
  for (const starter of STARTER_CONTACTS) {
    if (ids.has(starter.id) || names.has(starter.name.toLowerCase())) continue;
    const clean = sanitizeRosterEntry(starter);
    if (!clean) continue;
    out.push({ id: starter.id, ...clean });
  }
  return out;
}

function personLine(row) {
  return [row && row.role, row && row.company].filter(Boolean).join(" · ");
}

export function rosterPageHtml(rows, { editing } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const active = list.filter(row => row && !row.archived);
  const archived = list.filter(row => row && row.archived);
  const edit = editing && list.find(row => row.id === editing) || null;
  const cards = active.map(row => {
    const line = personLine(row);
    return `<article class="card diary-card" data-roster="${esc(row.id)}"><b>${esc(row.name)}</b>${line ? `<div class="sub">${esc(line)}</div>` : ""}${row.phone ? `<div class="sub">${esc(row.phone)}</div>` : ""}${row.notes ? `<p class="sub">${esc(row.notes)}</p>` : ""}<div class="diary-actions"><button type="button" class="sm-btn" data-roster-edit="${esc(row.id)}">Edit</button><button type="button" class="sm-btn" data-roster-archive="${esc(row.id)}">Archive</button></div></article>`;
  }).join("");
  const old = archived.map(row => `<article class="card" data-roster="${esc(row.id)}"><b>${esc(row.name)}</b><div class="sub">Archived</div><div class="diary-actions"><button type="button" class="sm-btn" data-roster-restore="${esc(row.id)}">Restore</button><button type="button" class="sm-btn" data-roster-delete="${esc(row.id)}">Delete</button></div></article>`).join("");
  const seed = list.length ? "" : `<p><button type="button" class="sm-btn primary" id="rosterseed">Add starter contacts</button></p>`;
  const value = edit || { name: "", role: "", company: "", phone: "", notes: "" };
  return `<div class="sm-head"><h1>Subcontractors &amp; contacts</h1><button type="button" class="sm-btn" data-view="dispatch">Dispatch board</button><button type="button" class="sm-btn" data-view="diary">Daily diary</button></div>
    <p class="sub">Site people for this list and the dispatch board. No login, no email and no invite.</p>
    ${seed}
    ${cards || (list.length ? "" : `<p class="muted">No one on the roster yet.</p>`)}
    <form id="rosterform" class="card invitef">
      <h3>${edit ? "Edit contact" : "Add a person"}</h3>
      <input type="hidden" name="id" value="${esc(edit ? edit.id : "")}">
      <label>Name<input name="name" required maxlength="80" value="${esc(value.name)}" autocomplete="name"></label>
      <label>Role or trade<input name="role" maxlength="80" value="${esc(value.role)}"></label>
      <label>Company<input name="company" maxlength="120" value="${esc(value.company)}"></label>
      <label>Phone<input name="phone" maxlength="40" inputmode="tel" value="${esc(value.phone)}"></label>
      <label>Notes<textarea name="notes" maxlength="1000" rows="3">${esc(value.notes)}</textarea></label>
      <div class="diary-actions"><button class="primary" type="submit">${edit ? "Save changes" : "Save"}</button>${edit ? `<button type="button" class="sm-btn" id="rostercancel">Cancel</button>` : ""}</div>
    </form>
    ${old ? `<section><h3>Archived</h3>${old}</section>` : ""}`;
}
