// Civil safety tools for foreman mode.
// SWMS documents are not written here. The employer PDFs are loaded later.
// Heartwood's official SWMS list in swms-sign.js is not changed by this file.

export const SWMS_AWAITING_TITLE = "Awaiting employer SWMS";
export const SWMS_AWAITING_BODY = "Civcorp's official SWMS PDFs are not loaded yet. When they arrive, add each one here: title, version, the activity it covers, the PDF, and who signed on. Nothing in this list is a SWMS until that file is attached.";

export const SAFETY_REFERENCES = Object.freeze([
  "Work Health and Safety Act 2011 (Qld)",
  "Work Health and Safety Regulation 2011 (Qld)",
  "Excavation work code of practice",
  "Managing the risks of plant in the workplace code of practice",
  "Confined spaces code of practice",
  "Traffic management for construction or maintenance work code of practice",
]);

/** Heartwood pack ids that are residential or landscaping site-clean, hidden only in foreman mode. */
export const LANDSCAPE_SWMS_IDS = Object.freeze(["site-cleaning"]);

export const PERMIT_KINDS = Object.freeze([
  ["excavate", "Permit to dig / excavation"],
  ["confined", "Confined space (pit or manhole)"],
]);

export const PLANT_CHECKS = Object.freeze([
  {
    id: "excavator",
    title: "Excavator",
    items: [
      ["walk", "Walk-around done. Tracks, pins, hoses and the quick hitch look right"],
      ["horn", "Horn, lights, camera or mirrors, and the isolation switch work"],
      ["bucket", "Bucket or attachment is pinned. The safety pin is in"],
      ["zone", "Exclusion zone is marked before the slew starts"],
    ],
  },
  {
    id: "skid",
    title: "Skid steer",
    items: [
      ["belt", "Seat belt and interlock work. Arms are down before anyone approaches"],
      ["attach", "Attachment is locked. The safety pin is in"],
      ["reverse", "Reverse alarm works"],
    ],
  },
  {
    id: "roller",
    title: "Roller",
    items: [
      ["brakes", "Brakes, steering and the horn work"],
      ["drum", "Drum scrapers and water spray checked"],
      ["edge", "No one is beside the drum or on the edge of a fill"],
    ],
  },
  {
    id: "tipper",
    title: "Tipper",
    items: [
      ["licence", "The driver has the right truck licence for this vehicle"],
      ["body", "Body, tailgate, lights and reversing alarm checked"],
      ["lines", "Powerlines and the tip zone checked before the body goes up"],
    ],
  },
  {
    id: "watercart",
    title: "Water cart",
    items: [
      ["spray", "Spray bar and hoses checked. No leaks at the pump"],
      ["path", "Spray path is clear of people and open trenches"],
      ["fill", "Fill point is the one the site allows"],
    ],
  },
]);

/** Daily hazard check. A field prompt, not a SWMS. */
export const DAILY_HAZARD_CHECKS = Object.freeze([
  ["trench", "Trench or excavation over 1.5 m: shoring, benching or batter matches the permit"],
  ["plant", "People are outside the mobile plant exclusion zone"],
  ["traffic", "Live-road traffic control matches today's approved scheme"],
  ["services", "Underground services: DBYD is current, potholing done where the permit says"],
  ["overhead", "Overhead powerlines marked. Tippers and excavators stay clear"],
  ["confined", "Pits and manholes: confined-space permit in place before entry"],
  ["water", "Dewatering discharge and water near the excavation checked"],
  ["ass", "Acid sulphate soils: the management plan is on site if the ground is ASS"],
  ["lift", "Pipe lifts: excavator lifting and slings checked before the pick"],
  ["concrete", "Concrete pits and headwalls: formwork and the lift plan checked"],
  ["heights", "Edges of pits and structures protected before work at height"],
  ["silica", "Silica dust: water or extraction on cutting and chasing"],
  ["manual", "Manual handling of pipes and lids planned"],
  ["heat", "Heat stress: water, shade and the roster checked"],
  ["lime", "Lime and other hazardous substances labelled, with the SDS on site"],
]);

export const HAZARD_TYPES = Object.freeze([
  ["near-miss", "Near miss"],
  ["hazard", "Hazard"],
  ["strike", "Service strike"],
  ["plant", "Plant contact"],
  ["trench", "Trench or excavation"],
  ["traffic", "Traffic"],
  ["other", "Other"],
]);

function text(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function swmsLibraryEmpty(rows) {
  return !Array.isArray(rows) || rows.filter(row => row && row.title && row.storagePath).length === 0;
}

export function sanitizeSwmsDoc(raw) {
  return {
    kind: "swms",
    companyId: text(raw && raw.companyId, 40),
    title: text(raw && raw.title, 120),
    version: text(raw && raw.version, 40),
    activity: text(raw && raw.activity, 160),
    fileName: text(raw && raw.fileName, 120),
    storagePath: text(raw && raw.storagePath, 240),
  };
}

export function sanitizeSignon(raw) {
  const who = raw && raw.who === "subcontractor" ? "subcontractor" : "crew";
  return {
    kind: "signon",
    companyId: text(raw && raw.companyId, 40),
    swmsId: text(raw && raw.swmsId, 80),
    uid: text(raw && raw.uid, 128),
    name: text(raw && raw.name, 80),
    who,
  };
}

export function sanitizePermit(raw) {
  const permitKind = PERMIT_KINDS.some(row => row[0] === raw?.permitKind) ? raw.permitKind : "excavate";
  return {
    kind: "permit",
    companyId: text(raw && raw.companyId, 40),
    jobId: text(raw && raw.jobId, 80),
    permitKind,
    location: text(raw && raw.location, 160),
    holder: text(raw && raw.holder, 80),
    starts: text(raw && raw.starts, 16),
    ends: text(raw && raw.ends, 16),
    notes: text(raw && raw.notes, 1000),
    uid: text(raw && raw.uid, 128),
  };
}

export function plantById(id) {
  return PLANT_CHECKS.find(row => row.id === id) || null;
}

export function ticketsReady(profile, required, today, expiryState) {
  const have = new Map((profile && profile.tickets || []).map(ticket => [ticket.kind, ticket]));
  return (required || []).map(kind => {
    const ticket = have.get(kind) || null;
    const state = ticket ? expiryState(ticket.expires, today) : "missing";
    const ok = !!ticket && state !== "expired" && state !== "invalid";
    return { kind, ok, state, name: ticket ? ticket.name : kind };
  });
}

export function visibleSwmsIds(ids, on) {
  const list = Array.isArray(ids) ? ids : [];
  if (on !== true) return list;
  return list.filter(id => !LANDSCAPE_SWMS_IDS.includes(id));
}
