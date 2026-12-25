import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CREW_EMPTY_TODAY, OFFICE_EMPTY_JOBS, PHOTOS_TAB_HELP, thingsToDoHtml, nextStopCardHtml,
  jobActionBarHtml, completionFeedbackModel, completionToastHtml, readyToInvoiceHtml,
  readNoteDraft, writeNoteDraft, clearNoteDraft, speechSupported,
} from "../../app/features/ux-crew.js";
import { jobUnallocated, tapAssignHintHtml, crewLoadLabel, dayCapacityHours, jobsClash } from "../../app/features/ux-dispatch.js";
import { prestartFormHtml, itemsFor } from "../../app/features/prestart.js";
import { photoGridHtml } from "../../app/features/photo-gallery.js";
import { fleetCardsHtml } from "../../app/features/compliance.js";

const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../../app/styles.css", import.meta.url), "utf8");

test("crew Today collapses reminders and shows a next-stop card", () => {
  assert.equal(thingsToDoHtml([]), "");
  assert.equal(thingsToDoHtml(["", "  "]), "");
  const bar = thingsToDoHtml(["<p>Fleet</p>", "<p>SWMS</p>"]);
  assert.match(bar, /2 things to do/);
  assert.match(bar, /Fleet/);
  const card = nextStopCardHtml({ id: "j1", status: "Scheduled", address: "Lot 1" }, { title: "Lot 1", navHref: "https://maps.example/1", callHref: "tel:0400111222" });
  assert.match(card, /Next stop/);
  assert.match(card, />Navigate</);
  assert.match(card, />Start</);
  assert.match(card, /Call supervisor/);
  const live = nextStopCardHtml({ id: "j1", status: "In progress" }, { title: "Lot 1" });
  assert.match(live, />Complete</);
  assert.match(app, /thingsToDoHtml/);
  assert.match(app, /nextStopCardHtml/);
  assert.match(app, /crewEmptyTodayHtml/);
  assert.equal(CREW_EMPTY_TODAY, "No jobs today. Enjoy the break.");
});

test("job action bar is Start or Complete, Navigate, Add photos, and overflow", () => {
  const html = jobActionBarHtml({ id: "j1", status: "Scheduled" }, { navHref: "https://maps.example/1", canInspect: true });
  assert.match(html, /Start job/);
  assert.doesNotMatch(html, /Complete job/);
  assert.match(html, />Navigate</);
  assert.match(html, /Add photos/);
  assert.match(html, /Email job/);
  assert.match(html, /Site inspect/);
  assert.match(html, /⋯/);
  assert.doesNotMatch(html, /Open in Google Maps/);
  assert.doesNotMatch(html, /Get directions/);
  const started = jobActionBarHtml({ id: "j1", status: "In progress" }, { navHref: "#" });
  assert.match(started, /Complete job/);
  assert.doesNotMatch(started, /Start job/);
});

test("prestart has All pass, last meter reading, and no negative photo line", () => {
  const html = prestartFormHtml({
    assets: [{ id: "ex", type: "plant", prestartKind: "excavator", name: "JCB", reading: 1200, readingUnit: "hours", rego: "EX1" }],
    assetId: "ex", kind: "excavator", items: itemsFor("excavator", []), signerName: "Sam", defects: [],
  });
  assert.match(html, /All pass/);
  assert.match(html, /value="1200"/);
  assert.match(html, /Last reading 1200/);
  assert.doesNotMatch(html, /Photos are not stored/);
  assert.match(html, /Your name and the time are saved/);
});

test("completion feedback counts the day and offers the next stop or clock off", () => {
  const mid = completionFeedbackModel({ doneCount: 1, totalToday: 2, nextJob: { id: "j2" }, nextTitle: "Cedar Court", clockedOn: true });
  assert.equal(mid.title, "Job done · 1 of 2 today");
  assert.equal(mid.nextId, "j2");
  const html = completionToastHtml(mid);
  assert.match(html, /Job done · 1 of 2 today/);
  assert.match(html, /Next stop: Cedar Court → Navigate/);
  const last = completionFeedbackModel({ doneCount: 2, totalToday: 2, clockedOn: true });
  assert.equal(last.title, "All done for today");
  assert.equal(last.clockOff, true);
  assert.match(completionToastHtml(last), /Clock off/);
  assert.match(app, /showCompletionFeedback/);
  assert.doesNotMatch(app, /"Marked done"/);
});

test("copy uses Registration, warm empty states, and saved-to-job photos", () => {
  const cards = fleetCardsHtml([{ id: "a1", type: "vehicle", name: "Tipper", rego: "PRE001", regoExpiry: "2027-06-01", coiRequired: false }], "2026-11-06");
  assert.match(cards, /Registration/);
  assert.doesNotMatch(cards, />Rego</);
  assert.equal(OFFICE_EMPTY_JOBS, "No jobs yet — add one or forward a builder email.");
  assert.match(PHOTOS_TAB_HELP, /saved to the job/);
  assert.match(app, /PHOTOS_TAB_HELP/);
  const shipped = app + readFileSync(new URL("../../app/features/compliance.js", import.meta.url), "utf8") + readFileSync(new URL("../../app/features/prestart.js", import.meta.url), "utf8");
  assert.doesNotMatch(shipped, />Rego<|>rego<| regos /);
});

test("diary drafts persist by job id and speech hides when unsupported", () => {
  const store = new Map();
  const fake = { getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  writeNoteDraft("j1", "Gate code 12", fake);
  assert.equal(readNoteDraft("j1", fake), "Gate code 12");
  clearNoteDraft("j1", fake);
  assert.equal(readNoteDraft("j1", fake), "");
  assert.equal(speechSupported({}), false);
  assert.equal(speechSupported({ webkitSpeechRecognition: function () {} }), true);
  assert.match(app, /data-note-mic/);
  assert.match(app, /writeNoteDraft/);
});

test("dispatch tap-to-assign and crew load stay free of prices", () => {
  assert.equal(jobUnallocated({ assigned: [], assignedNames: [] }), true);
  assert.equal(jobUnallocated({ assigned: ["p"], assignedNames: ["Pat"] }), false);
  assert.match(tapAssignHintHtml({ id: "j1", address: "Lot 1, Street" }), /tap a crew row/);
  assert.equal(dayCapacityHours({ dayStart: "07:00", dayEnd: "17:00" }), 10);
  const load = crewLoadLabel({ bookedHours: 8, capacityHours: 10, leave: false, clash: true });
  assert.match(load.text, /8 \/ 10 h/);
  assert.equal(load.warn, "Clash");
  assert.equal(jobsClash([{ time: "07:00", durationHrs: 3 }, { time: "09:00", durationHrs: 2 }], j => j.durationHrs), true);
  assert.match(app, /bindTapAssign/);
  assert.match(app, /crewLoadHtml/);
  assert.doesNotMatch(tapAssignHintHtml({ id: "j1", address: "Lot 1" }), /\$|jobMoney|rate/i);
});

test("photo thumbnails show Saved, and office Ready to invoice stays office-only", () => {
  const grid = photoGridHtml({ photos: [{ path: "p1", thumb: "blob:x", status: "Saved" }] });
  assert.match(grid, /Saved/);
  assert.match(app, /Waiting to sync/);
  assert.match(app, /Uploading/);
  const office = readyToInvoiceHtml([{ id: "j9", client: "Orbit", address: "1 Creek St" }]);
  assert.match(office, /Ready to invoice/);
  assert.match(office, />Invoice</);
  assert.doesNotMatch(office, /\$|ex GST|jobMoney/);
  assert.match(app, /me.role !== "admin"/);
  assert.match(app, /readyToInvoiceHtml/);
  assert.match(app, /Access notes/);
  assert.match(css, /\.next-stop/);
  assert.match(sw, /callup-shell-v226-truck-hazard-routing/);
  assert.match(sw, /features\/ux-crew\.js/);
  assert.match(sw, /features\/ux-dispatch\.js/);
});
