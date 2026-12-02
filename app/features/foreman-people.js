// Crew and subcontractors share the Staff screen.
// personKind "crew" is an own worker. "subcontractor" is a directory company.
// No ticket register and no rates. Prices stay off these documents.

const KIND = new Set(["crew", "subcontractor"]);

function text(value, max) {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

export function personKind(row) {
  return row && row.personKind === "subcontractor" ? "subcontractor" : "crew";
}

export function sanitizeCrewProfile(raw, uid) {
  return {
    kind: "crew",
    companyId: text(raw && raw.companyId, 40),
    uid: text(uid || (raw && raw.uid), 128),
    personKind: personKind(raw),
    emergencyName: text(raw && raw.emergencyName, 80),
    emergencyPhone: text(raw && raw.emergencyPhone, 40),
    trade: text(raw && raw.trade, 80),
    plant: text(raw && raw.plant, 400),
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
    plant: text(raw && raw.plant, 400),
    notes: text(raw && raw.notes, 1000),
    docs,
  };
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
