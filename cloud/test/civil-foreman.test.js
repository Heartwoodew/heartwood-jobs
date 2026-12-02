import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  HIDDEN_FEATURE_LIST, chatPushAllowed, civilNavHidden, civilNavLabel, invoiceAutomationAllowed,
  showHomeCrewMap, showHomeRadar, showReadyToInvoice,
} from "../../app/features/civil-mode.js";
import { allocationFlag, foremanBoardRows, jobOnRow, reassignBoard } from "../../app/features/foreman-dispatch.js";
import { expiryState, subcontractorAlerts, ticketAlerts } from "../../app/features/foreman-people.js";
import { qaCsv, sanitizeQaRecord } from "../../app/features/foreman-qa.js";
import { runWorkedExamples } from "../../app/features/foreman/examples.js";
import { earthworksFlags } from "../../app/features/foreman/weather.js";
import { selectRadarFrames } from "../../app/features/foreman/radar.js";
import { SWMS_AWAITING_TITLE, swmsLibraryEmpty, visibleSwmsIds } from "../../app/features/civil-safety.js";
import { weatherHomeHtml } from "../../app/features/civil-screens.js";
import { staffViewHtml } from "../../app/features/staff-invites.js";

const TODAY = "2026-12-02";

test("worked calculator examples match the hand calculations", () => {
  const failed = runWorkedExamples().filter(row => !row.ok);
  assert.deepEqual(failed, []);
});

test("wet and windy days use the earthworks cut-offs", () => {
  assert.deepEqual(earthworksFlags({ rainMm: 4.9, rainChance: 59, gustKmh: 39.9 }), { wet: false, windy: false });
  assert.deepEqual(earthworksFlags({ rainMm: 5, rainChance: 0, gustKmh: 0 }), { wet: true, windy: false });
  assert.deepEqual(earthworksFlags({ rainMm: 0, rainChance: 0, gustKmh: 40 }), { wet: false, windy: true });
});

test("foreman mode hides invoicing, inbox, clients, leave, capacity, quotes and chat", () => {
  for (const id of ["invoices", "inbox", "forward", "clients", "leave", "capacity", "quotes", "chat"]) {
    assert.equal(civilNavHidden(id, true), true, id);
    assert.equal(civilNavHidden(id, false), false, id);
  }
  assert.equal(civilNavHidden("dispatch", true), false);
  assert.equal(civilNavHidden("staff", true), false);
  assert.equal(civilNavLabel("staff", "Staff", true), "Subcontractors");
  assert.equal(civilNavLabel("staff", "Staff", false), "Staff");
  assert.equal(showHomeCrewMap(true), false);
  assert.equal(showHomeRadar(), false);
  assert.equal(showReadyToInvoice(true), false);
  assert.equal(invoiceAutomationAllowed(true), false);
  assert.equal(chatPushAllowed(true), false);
  assert.equal(chatPushAllowed(false), true);
  const ids = HIDDEN_FEATURE_LIST.map(row => row.id);
  for (const id of ["invoices", "inbox", "forward", "clients", "leave", "capacity", "quotes", "chat", "home-map"]) {
    assert.ok(ids.includes(id), id);
  }
});

test("the home forecast card has no map", () => {
  const html = weatherHomeHtml([]);
  assert.match(html, /wx-home/);
  assert.doesNotMatch(html, /radarmap|leaflet|crew-map/);
});

test("staff stays Staff until foreman labels are passed", () => {
  const normal = staffViewHtml([], { origin: "https://app.callupapp.com.au" });
  assert.match(normal, /<h1>Staff<\/h1>/);
  assert.match(normal, /Invite staff/);
  const foreman = staffViewHtml([], {
    origin: "https://app.callupapp.com.au",
    labels: { title: "Subcontractors", invite: "Invite crew or a subcontractor", empty: "No crew or subcontractors yet.", removed: "Removed people" },
  });
  assert.match(foreman, /<h1>Subcontractors<\/h1>/);
  assert.doesNotMatch(foreman, /<h1>Staff<\/h1>/);
});

test("dispatch rows allocate crew and subcontractors and flag expired cover", () => {
  const rows = foremanBoardRows(
    [{ uid: "crew1", name: "Sam", jobTitle: "Operator" }],
    [{ id: "acme", company: "Acme Pipes", trade: "Stormwater", plant: "Excavator", qbccExpiry: "2026-01-01", plExpiry: "2027-01-01", workcoverExpiry: "2026-12-10" }],
    [{ uid: "crew1", personKind: "crew", tickets: [{ name: "White card", kind: "white-card", expires: "2026-01-01" }] }],
    TODAY,
  );
  const sam = rows.find(row => row.uid === "crew1");
  const acme = rows.find(row => row.directoryId === "acme");
  assert.equal(sam.personKind, "crew");
  assert.ok(allocationFlag(sam).text.includes("White card"));
  assert.equal(acme.trade, "Stormwater");
  assert.equal(acme.plant, "Excavator");
  assert.ok(allocationFlag(acme).text.includes("QBCC"));
  assert.equal(jobOnRow(acme, [], ["acme"]), true);
  const moved = reassignBoard({
    names: ["Sam"], assigned: ["crew1"], subcontractorIds: [], fromKey: sam.key, toKey: acme.key, rows,
  });
  assert.deepEqual(moved.assignedNames, ["Acme Pipes"]);
  assert.deepEqual(moved.assigned, []);
  assert.deepEqual(moved.subcontractorIds, ["acme"]);
  assert.equal(moved.flag.expired, true);
  const cleared = reassignBoard({ names: ["Acme Pipes"], assigned: [], subcontractorIds: ["acme"], fromKey: acme.key, toKey: "_none", rows });
  assert.deepEqual(cleared.assignedNames, []);
  assert.deepEqual(cleared.subcontractorIds, []);
});

test("ticket and insurance alerts fire when expired or inside 30 days", () => {
  assert.equal(expiryState("2026-12-20", TODAY), "soon");
  assert.equal(expiryState("2026-11-01", TODAY), "expired");
  assert.equal(expiryState("2027-06-01", TODAY), "ok");
  const tickets = ticketAlerts([{ uid: "a", name: "Sam", personKind: "crew", tickets: [{ name: "White card", expires: "2026-11-01" }] }], TODAY);
  assert.equal(tickets[0].state, "expired");
  const subs = subcontractorAlerts([{ company: "Acme", plExpiry: "2026-12-20", qbccExpiry: "2027-01-01", workcoverExpiry: "" }], TODAY);
  assert.ok(subs.some(row => row.what === "Public liability" && row.state === "soon"));
});

test("a QA log exports CSV without prices", () => {
  const row = sanitizeQaRecord({
    logId: "dewatering", date: TODAY, companyId: "civ", jobId: "job1", uid: "alex",
    fields: { ph: "7.2", turbidity: "12", withinLimits: "yes" }, ticks: {}, notes: "Pad A",
  });
  const csv = qaCsv("dewatering", [row]);
  assert.match(csv, /7\.2/);
  assert.match(csv, /job1/);
  assert.doesNotMatch(csv, /\$|invoice|quote/i);
});

test("foreman SWMS catalogue starts empty and does not rewrite the Heartwood list", () => {
  assert.equal(swmsLibraryEmpty([]), true);
  assert.equal(SWMS_AWAITING_TITLE, "Awaiting employer SWMS");
  const swms = readFileSync(new URL("../../app/features/swms-sign.js", import.meta.url), "utf8");
  assert.match(swms, /Site cleaning/);
  assert.equal(visibleSwmsIds(["mobile-plant", "site-cleaning"], true).includes("site-cleaning"), false);
  assert.equal(visibleSwmsIds(["mobile-plant", "site-cleaning"], false).includes("site-cleaning"), true);
});

test("radar frames keep the last two hours then the nowcast", () => {
  const now = 1_700_000_000;
  const sequence = selectRadarFrames({
    host: "https://tilecache.rainviewer.com",
    radar: {
      past: [{ time: now - 3 * 3600, path: "/old" }, { time: now - 600, path: "/recent" }],
      nowcast: [{ time: now + 600, path: "/next" }],
    },
  });
  assert.deepEqual(sequence.frames.map(frame => frame.path), ["/recent", "/next"]);
});

test("the shell version is the civil foreman shell", () => {
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v211-civil-foreman/);
  assert.match(app, /callup-shell-v211-civil-foreman/);
  assert.match(sw, /features\/foreman-dispatch\.js/);
  assert.match(app, /foremanBoardRows/);
  assert.match(app, /Expired ticket or insurance/);
});
