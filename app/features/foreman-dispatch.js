// Dispatch rows for Civil Foreman mode.
// Crew stay on the existing staff keys. A subcontractor directory row uses sub:<id>
// and is stored on the job as a name plus subcontractorIds. No prices, tickets, or expiry flags.

/**
 * Board rows for foreman mode. staffRows are the existing dispatch roster.
 * directory rows are subcontractors who may not have a login.
 * roster rows are site contacts. A name already on the board is not repeated.
 */
export function foremanBoardRows(staffRows, directory, profiles, roster) {
  const byUid = new Map((profiles || []).filter(row => row && row.uid).map(row => [row.uid, row]));
  const crew = (staffRows || []).filter(person => person && person.name).map(person => {
    const profile = byUid.get(person.uid) || {};
    const kind = profile.personKind === "subcontractor" ? "subcontractor" : "crew";
    return {
      key: person.uid || "name:" + person.name,
      name: person.name,
      raw: person.name,
      uid: person.uid || "",
      directoryId: "",
      rosterId: "",
      personKind: kind,
      trade: profile.trade || person.jobTitle || "",
      company: "",
      plant: profile.plant || "",
    };
  });
  const taken = new Set(crew.map(row => row.name.toLowerCase()));
  const subs = (directory || []).filter(row => row && row.id && row.company && !taken.has(String(row.company).toLowerCase())).map(row => ({
    key: "sub:" + row.id,
    name: row.company,
    raw: row.company,
    uid: "",
    directoryId: row.id,
    rosterId: "",
    personKind: "subcontractor",
    trade: row.trade || "",
    company: "",
    plant: row.plant || "",
  }));
  for (const row of subs) taken.add(row.name.toLowerCase());
  const contacts = (roster || []).filter(row => row && row.id && row.name && row.archived !== true && !taken.has(String(row.name).toLowerCase())).map(row => ({
    key: "roster:" + row.id,
    name: row.name,
    raw: row.name,
    uid: "",
    directoryId: "",
    rosterId: row.id,
    personKind: "contact",
    trade: row.role || "",
    company: row.company || "",
    plant: "",
  }));
  return [...crew, ...subs, ...contacts];
}

export function jobOnRow(row, names, subcontractorIds, rosterIds) {
  const list = names || [];
  if (!row || !row.raw) return list.length === 0;
  if (row.directoryId && (subcontractorIds || []).includes(row.directoryId)) return true;
  if (row.rosterId && (rosterIds || []).includes(row.rosterId)) return true;
  return list.some(name => String(name).toLowerCase() === String(row.raw).toLowerCase());
}

export function describeRow(row) {
  if (!row || !row.raw) return { line: "" };
  if (row.rosterId) {
    const bits = [];
    if (row.trade) bits.push(row.trade);
    if (row.company) bits.push(row.company);
    return { line: bits.join(" · ") };
  }
  const bits = [row.personKind === "subcontractor" ? "Subcontractor" : "Crew"];
  if (row.trade) bits.push(row.trade);
  if (row.plant) bits.push(row.plant);
  return { line: bits.join(" · ") };
}

export function reassignBoard({ names, assigned, subcontractorIds, rosterIds, fromKey, toKey, rows }) {
  const from = (rows || []).find(row => row.key === fromKey);
  const to = (rows || []).find(row => row.key === toKey);
  let nextNames = (names || []).slice();
  let nextSubs = (subcontractorIds || []).slice();
  let nextRoster = (rosterIds || []).slice();
  if (from) {
    nextNames = nextNames.filter(name => name.toLowerCase() !== from.name.toLowerCase());
    if (from.directoryId) nextSubs = nextSubs.filter(id => id !== from.directoryId);
    if (from.rosterId) nextRoster = nextRoster.filter(id => id !== from.rosterId);
  }
  if (toKey === "_none") {
    return { assignedNames: [], assigned: [], subcontractorIds: [], rosterIds: [] };
  }
  if (to && !nextNames.some(name => name.toLowerCase() === to.name.toLowerCase())) nextNames.push(to.name);
  if (to && to.directoryId && !nextSubs.includes(to.directoryId)) nextSubs.push(to.directoryId);
  if (to && to.rosterId && !nextRoster.includes(to.rosterId)) nextRoster.push(to.rosterId);
  const uids = [];
  for (const name of nextNames) {
    const row = (rows || []).find(item => item.raw && item.uid && item.raw.toLowerCase() === name.toLowerCase());
    if (row && row.uid && !uids.includes(row.uid)) uids.push(row.uid);
  }
  if (Array.isArray(assigned)) {
    for (const uid of assigned) {
      if (from && from.uid === uid) continue;
      if (uid && !uids.includes(uid) && (rows || []).some(row => row.uid === uid && nextNames.some(name => name.toLowerCase() === row.name.toLowerCase()))) uids.push(uid);
    }
  }
  return { assignedNames: nextNames, assigned: uids, subcontractorIds: nextSubs, rosterIds: nextRoster };
}

export function chipAssigneeNote(job, rows) {
  const names = (job && job.assignedNames) || [];
  const notes = [];
  const seen = new Set();
  const push = row => {
    if (!row || seen.has(row.key)) return;
    seen.add(row.key);
    const desc = describeRow(row);
    notes.push(desc.line ? `${row.name} · ${desc.line}` : row.name);
  };
  for (const name of names) push((rows || []).find(item => item.raw && String(item.raw).toLowerCase() === String(name).toLowerCase()));
  for (const id of (job && job.rosterIds) || []) push((rows || []).find(item => item.rosterId === id));
  return { notes };
}
