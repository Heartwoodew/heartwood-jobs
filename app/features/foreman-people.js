// Crew and subcontractors share the Staff screen.
// personKind "crew" is an own worker. "subcontractor" is a directory company.
// Rates live in a separate document so crew rules can refuse them.

export const EXPIRY_SOON_DAYS = 30;

export const TICKET_KINDS = Object.freeze([
  ["white-card", "White card"],
  ["truck", "Truck licence"],
  ["voc", "VOC"],
  ["traffic", "Traffic control"],
  ["first-aid", "First aid"],
  ["confined-space", "Confined space"],
  ["other", "Other ticket"],
]);

const KIND = new Set(["crew", "subcontractor"]);

function text(value, max) {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

function isoDate(value) {
  const raw = String(value ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : "";
}

export function addIsoDays(iso, days) {
  const d = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function personKind(row) {
  return row && row.personKind === "subcontractor" ? "subcontractor" : "crew";
}

/** expired, soon (within 30 days), ok, missing, or invalid. */
export function expiryState(iso, today, soonDays = EXPIRY_SOON_DAYS) {
  const day = isoDate(today);
  const value = isoDate(iso);
  if (!day) return "invalid";
  if (!String(iso ?? "").trim()) return "missing";
  if (!value) return "invalid";
  if (value < day) return "expired";
  const limit = addIsoDays(day, soonDays);
  if (value <= limit) return "soon";
  return "ok";
}

export function expiryLabel(state) {
  if (state === "expired") return "Expired";
  if (state === "soon") return "Expires within 30 days";
  if (state === "ok") return "Current";
  if (state === "missing") return "No date";
  return "Check the date";
}

export function sanitizeTicket(raw) {
  if (!raw || typeof raw !== "object") return null;
  const known = TICKET_KINDS.map(row => row[0]);
  const kind = known.includes(raw.kind) ? raw.kind : "other";
  const name = text(raw.name, 80);
  if (!name && kind === "other") return null;
  return {
    kind,
    name: name || TICKET_KINDS.find(row => row[0] === kind)[1],
    number: text(raw.number, 40),
    expires: isoDate(raw.expires),
  };
}

export function sanitizeCrewProfile(raw, uid) {
  const tickets = Array.isArray(raw && raw.tickets) ? raw.tickets.map(sanitizeTicket).filter(Boolean).slice(0, 24) : [];
  return {
    kind: "crew",
    companyId: text(raw && raw.companyId, 40),
    uid: text(uid || (raw && raw.uid), 128),
    personKind: personKind(raw),
    emergencyName: text(raw && raw.emergencyName, 80),
    emergencyPhone: text(raw && raw.emergencyPhone, 40),
    tickets,
  };
}

export function sanitizeDirectory(raw) {
  const docs = Array.isArray(raw && raw.docs) ? raw.docs.map(row => ({
    name: text(row && row.name, 80),
    note: text(row && row.note, 160),
  })).filter(row => row.name).slice(0, 12) : [];
  return {
    kind: "directory",
    companyId: text(raw && raw.companyId, 40),
    personKind: "subcontractor",
    company: text(raw && raw.company, 120),
    contact: text(raw && raw.contact, 80),
    phone: text(raw && raw.phone, 40),
    email: text(raw && raw.email, 120),
    trade: text(raw && raw.trade, 80),
    abn: text(raw && raw.abn, 20),
    qbcc: text(raw && raw.qbcc, 40),
    qbccExpiry: isoDate(raw && raw.qbccExpiry),
    plExpiry: isoDate(raw && raw.plExpiry),
    workcoverExpiry: isoDate(raw && raw.workcoverExpiry),
    plant: text(raw && raw.plant, 400),
    notes: text(raw && raw.notes, 1000),
    docs,
  };
}

/** Office only. Never stored on the directory document crew can read. */
export function sanitizeRates(raw) {
  const num = value => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 && n < 1e7 ? Math.round(n * 100) / 100 : null;
  };
  return {
    kind: "rates",
    companyId: text(raw && raw.companyId, 40),
    hourly: num(raw && raw.hourly),
    day: num(raw && raw.day),
    notes: text(raw && raw.notes, 400),
  };
}

function pushAlert(out, item) {
  if (item.state === "expired" || item.state === "soon") out.push(item);
}

export function ticketAlerts(profiles, today) {
  const out = [];
  for (const profile of profiles || []) {
    if (!profile || personKind(profile) === "subcontractor") continue;
    for (const ticket of profile.tickets || []) {
      const state = expiryState(ticket.expires, today);
      pushAlert(out, {
        who: profile.name || profile.uid || "Crew",
        what: ticket.name,
        expires: ticket.expires,
        state,
        personKind: "crew",
      });
    }
  }
  return out;
}

export function subcontractorAlerts(rows, today) {
  const out = [];
  const fields = [["qbccExpiry", "QBCC licence"], ["plExpiry", "Public liability"], ["workcoverExpiry", "WorkCover"]];
  for (const row of rows || []) {
    if (!row) continue;
    for (const [key, label] of fields) {
      const state = expiryState(row[key], today);
      pushAlert(out, {
        who: row.company || "Subcontractor",
        what: label,
        expires: row[key] || "",
        state,
        personKind: "subcontractor",
      });
    }
  }
  return out;
}

export function jobsForPerson(jobs, person) {
  const uid = person && person.uid ? String(person.uid) : "";
  const id = person && person.id ? String(person.id) : "";
  return (jobs || []).filter(job => {
    if (!job) return false;
    const assigned = Array.isArray(job.assigned) && uid && job.assigned.includes(uid);
    const linked = Array.isArray(job.subcontractorIds) && id && job.subcontractorIds.includes(id);
    return assigned || linked;
  });
}

export function personKindOk(value) {
  return KIND.has(value);
}
