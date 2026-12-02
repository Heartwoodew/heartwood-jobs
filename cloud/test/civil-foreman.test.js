import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  HIDDEN_FEATURE_LIST, chatPushAllowed, civilNavHidden, civilNavLabel, invoiceAutomationAllowed,
  showHomeCrewMap, showReadyToInvoice,
} from "../../app/features/civil-mode.js";
import { describeRow, foremanBoardRows, jobOnRow, reassignBoard } from "../../app/features/foreman-dispatch.js";
import { sanitizeDirectory } from "../../app/features/foreman-people.js";
import { qaCsv, sanitizeQaRecord } from "../../app/features/foreman-qa.js";
import { runWorkedExamples } from "../../app/features/foreman/examples.js";
import { SWMS_AWAITING_TITLE, swmsLibraryEmpty, visibleSwmsIds } from "../../app/features/civil-safety.js";
import { staffViewHtml } from "../../app/features/staff-invites.js";

const TODAY = "2026-12-02";

test("worked calculator examples match the hand calculations", () => {
  const failed = runWorkedExamples().filter(row => !row.ok);
  assert.deepEqual(failed, []);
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
  assert.equal(showReadyToInvoice(true), false);
  assert.equal(invoiceAutomationAllowed(true), false);
  assert.equal(chatPushAllowed(true), false);
  assert.equal(chatPushAllowed(false), true);
  const ids = HIDDEN_FEATURE_LIST.map(row => row.id);
  for (const id of ["invoices", "inbox", "forward", "clients", "leave", "capacity", "quotes", "chat", "home-map"]) {
    assert.ok(ids.includes(id), id);
  }
});

test("foreman mode does not add a new weather provider", () => {
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  assert.doesNotMatch(app, /open-meteo\.com|rainviewer\.com|weatherHomeHtml|weatherPageHtml/);
  assert.doesNotMatch(sw, /features\/foreman\/weather\.js|features\/foreman\/radar\.js/);
  assert.match(app, /site-weather\.js/);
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

test("dispatch rows show name, trade and plant without tickets or rates", () => {
  const rows = foremanBoardRows(
    [{ uid: "crew1", name: "Sam", jobTitle: "Operator" }],
    [{ id: "acme", company: "Acme Pipes", trade: "Stormwater", plant: "Excavator" }],
    [{ uid: "crew1", personKind: "crew", trade: "Operator", plant: "Roller" }],
  );
  const sam = rows.find(row => row.uid === "crew1");
  const acme = rows.find(row => row.directoryId === "acme");
  assert.equal(describeRow(sam).line, "Crew · Operator · Roller");
  assert.equal(describeRow(acme).line, "Subcontractor · Stormwater · Excavator");
  assert.equal(jobOnRow(acme, [], ["acme"]), true);
  const moved = reassignBoard({
    names: ["Sam"], assigned: ["crew1"], subcontractorIds: [], fromKey: sam.key, toKey: acme.key, rows,
  });
  assert.deepEqual(moved.assignedNames, ["Acme Pipes"]);
  assert.deepEqual(moved.assigned, []);
  assert.deepEqual(moved.subcontractorIds, ["acme"]);
  assert.equal(moved.flag, undefined);
  const cleared = reassignBoard({ names: ["Acme Pipes"], assigned: [], subcontractorIds: ["acme"], fromKey: acme.key, toKey: "_none", rows });
  assert.deepEqual(cleared.assignedNames, []);
  assert.deepEqual(cleared.subcontractorIds, []);
  const saved = sanitizeDirectory({ company: "Acme", trade: "Pipes", plant: "Excavator", hourly: 90, qbccExpiry: "2026-01-01" });
  assert.equal(saved.hourly, undefined);
  assert.equal(saved.qbccExpiry, undefined);
  assert.equal(saved.trade, "Pipes");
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

test("the shell version is the civil foreman shell", () => {
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v211-civil-foreman/);
  assert.match(app, /callup-shell-v211-civil-foreman/);
  assert.match(sw, /features\/foreman-dispatch\.js/);
  assert.match(app, /foremanBoardRows/);
  assert.doesNotMatch(app, /Expired ticket or insurance/);
});
