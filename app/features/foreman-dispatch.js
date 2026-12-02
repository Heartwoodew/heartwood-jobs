// Dispatch rows for Civil Foreman mode.
// Crew stay on the existing staff keys. A subcontractor directory row uses sub:<id>
// and is stored on the job as a name plus subcontractorIds. No prices, tickets, or expiry flags.

/**
 * Board rows for foreman mode. staffRows are the existing dispatch roster.
 * directory rows are subcontractors who may not have a login.
 */
export function foremanBoardRows(staffRows, directory, profiles) {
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
      personKind: kind,
      trade: profile.trade || person.jobTitle || "",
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
    personKind: "subcontractor",
    trade: row.trade || "",
    plant: row.plant || "",
  }));
  return [...crew, ...subs];
}

export function jobOnRow(row, names, subcontractorIds) {
  const list = names || [];
  if (!row || !row.raw) return list.length === 0;
  if (row.directoryId && (subcontractorIds || []).includes(row.directoryId)) return true;
  return list.some(name => String(name).toLowerCase() === String(row.raw).toLowerCase());
}

export function describeRow(row) {
  if (!row || !row.raw) return { line: "" };
  const bits = [row.personKind === "subcontractor" ? "Subcontractor" : "Crew"];
  if (row.trade) bits.push(row.trade);
  if (row.plant) bits.push(row.plant);
  return { line: bits.join(" · ") };
}

export function reassignBoard({ names, assigned, subcontractorIds, fromKey, toKey, rows }) {
  const from = (rows || []).find(row => row.key === fromKey);
  const to = (rows || []).find(row => row.key === toKey);
  let nextNames = (names || []).slice();
  let nextSubs = (subcontractorIds || []).slice();
  if (from) {
    nextNames = nextNames.filter(name => name.toLowerCase() !== from.name.toLowerCase());
    if (from.directoryId) nextSubs = nextSubs.filter(id => id !== from.directoryId);
  }
  if (toKey === "_none") {
    return { assignedNames: [], assigned: [], subcontractorIds: [] };
  }
  if (to && !nextNames.some(name => name.toLowerCase() === to.name.toLowerCase())) nextNames.push(to.name);
  if (to && to.directoryId && !nextSubs.includes(to.directoryId)) nextSubs.push(to.directoryId);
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
  return { assignedNames: nextNames, assigned: uids, subcontractorIds: nextSubs };
}

export function chipAssigneeNote(job, rows) {
  const names = (job && job.assignedNames) || [];
  const notes = [];
  for (const name of names) {
    const row = (rows || []).find(item => item.raw && String(item.raw).toLowerCase() === String(name).toLowerCase());
    if (!row) continue;
    const desc = describeRow(row);
    notes.push(desc.line ? `${row.name} · ${desc.line}` : row.name);
  }
  return { notes };
}
