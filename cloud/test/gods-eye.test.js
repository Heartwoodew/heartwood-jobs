import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crewRoutePlans, canOpenGodsEye, currentOrNextJob, eyeCounts, godsEyeHtml, godsEyeModel, reassignPatch } from "../../app/features/gods-eye.js";
import {
  INSPECT_OVERLAYS, SKIPPED_OVERLAYS, cleanAccess, demIdentifyUrl, globeLink, inspectAccess, inspectHtml,
  jobSnapshotPlan, lookupInspect, metresFromDem, profilePoints, siteCheckBody, slopeFromSamples, snapshotPdf,
} from "../../app/features/site-inspect.js";

const read = name => readFileSync(new URL(name, import.meta.url), "utf8");

const job = (over) => ({
  id: "job1", date: "2026-12-01", status: "Scheduled", client: "Orbit", address: "10 Creek Rd, Ipswich",
  time: "07:30", type: "Excavation", assigned: ["op1"], assignedNames: ["Sam"],
  geo: { lat: -27.6, lng: 152.76, query: "10 Creek Rd, Ipswich" }, invoiceAmount: 8800, ...over,
});

test("only office opens the eye, and the model has no money", () => {
  assert.equal(canOpenGodsEye({ role: "admin" }), true);
  assert.equal(canOpenGodsEye({ role: "manager" }), true);
  assert.equal(canOpenGodsEye({ role: "supervisor" }), true);
  assert.equal(canOpenGodsEye({ staffRole: "supervisor", role: "operator" }), true);
  assert.equal(canOpenGodsEye({ role: "operator" }), false);
  assert.equal(canOpenGodsEye({ role: "labourer" }), false);
  const model = godsEyeModel({
    day: "2026-12-01", today: "2026-12-01",
    jobs: [
      job(),
      job({ id: "done", status: "Completed", assigned: [], assignedNames: [], time: "09:00" }),
      job({ id: "live", status: "In progress", assigned: ["op1"], assignedNames: ["Sam"], time: "11:00", address: "4 Mill St" }),
      job({ id: "free", status: "Scheduled", assigned: [], assignedNames: [], time: "13:00", address: "8 Bare St", geo: null }),
      job({ id: "cancel", status: "Cancelled" }),
    ],
    locations: [
      { uid: "op1", name: "Sam", clockedOn: true, sharing: "gps", lat: -27.6, lng: 152.76, updatedAt: new Date("2026-12-01T08:00:00+10:00") },
      { uid: "off", name: "Idle", clockedOn: false, sharing: "gps", lat: -27.5, lng: 153 },
    ],
    dumps: [{ id: "d1", name: "Wattleglen", lat: -27.61, lng: 152.8 }],
    now: new Date("2026-12-01T08:05:00+10:00"),
  });
  assert.equal(model.counts.jobs, 4);
  assert.equal(model.counts.done, 1);
  assert.equal(model.counts.progress, 1);
  assert.equal(model.counts.unassigned, 1);
  assert.equal(model.crew.length, 1);
  assert.equal(model.crew[0].jobId, "live");
  assert.match(model.crew[0].lastSeen, /Last seen/);
  assert.equal(model.dumps[0].name, "Wattleglen");
  assert.doesNotMatch(JSON.stringify(model), /8800|invoice/);
  const html = godsEyeHtml(model, { canReassign: true, staff: [{ uid: "op2", name: "Lee" }] });
  assert.match(html, /God's eye/);
  assert.match(html, /<label class="eye-day-pick" for="eyeday">Date/);
  assert.match(html, /id="eyeday"/);
  assert.match(html, /aria-label="Date for God's eye"/);
  assert.match(html, />Previous</);
  assert.match(html, />Today</);
  assert.match(html, />Next</);
  assert.match(html, /data-eye-reassign/);
  assert.match(html, /Site inspect/);
  const dayAt = html.indexOf('class="eye-day"');
  const mapAt = html.indexOf('id="eyemap"');
  const sideAt = html.indexOf('class="eye-side"');
  assert.ok(dayAt >= 0 && mapAt > dayAt && sideAt > mapAt);
  assert.doesNotMatch(html, /8800|\$|invoice/);
  assert.equal(currentOrNextJob([job({ status: "Scheduled", time: "15:00", id: "later" }), job({ status: "In progress", id: "now", time: "06:00" })], { uid: "op1", name: "Sam" }, "2026-12-01").id, "now");
  assert.deepEqual(reassignPatch(job(), { uid: "op2", name: "Lee" }), { id: "job1", assigned: ["op2"], assignedNames: ["Lee"] });
  assert.equal(eyeCounts([job({ status: "Cancelled" })], "2026-12-01").jobs, 0);
});

test("a crew route can end at the nearest dump and still has no prices", () => {
  const plans = crewRoutePlans({
    day: "2026-12-01",
    jobs: [
      job({ id: "a", geo: { lat: -27.60, lng: 152.76, query: "10 Creek Rd, Ipswich" } }),
      job({ id: "b", address: "20 River Rd, Ipswich", time: "11:00", geo: { lat: -27.62, lng: 152.80, query: "20 River Rd, Ipswich" } }),
    ],
    locations: [{ uid: "op1", name: "Sam", clockedOn: true }],
    dumps: [{ id: "d1", name: "Wattleglen", lat: -27.63, lng: 152.82 }, { id: "d2", name: "Far", lat: -28.2, lng: 153.4 }],
  });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].tips[0].name, "Wattleglen");
  assert.ok(plans[0].line.length >= 2);
  assert.doesNotMatch(JSON.stringify(plans), /8800|invoice|\$/);
});

test("site inspect is office edit, crew read on their job, and never money", () => {
  assert.equal(inspectAccess({ role: "supervisor" }, null), "edit");
  assert.equal(inspectAccess({ role: "admin" }, null), "edit");
  assert.equal(inspectAccess({ role: "operator", uid: "op1", name: "Sam" }, job()), "read");
  assert.equal(inspectAccess({ role: "labourer", uid: "other", name: "Lee" }, job()), "none");
  assert.equal(inspectAccess({ role: "operator" }, null), "none");
  const html = inspectHtml({ access: "read", address: "10 Creek Rd", summary: { lotPlan: "Lot 1 on SP1", globe: globeLink(-27.6, 152.76) }, slope: "About 2 m of fall" });
  assert.match(html, /disabled/);
  assert.match(html, /Open in Queensland Globe/);
  assert.doesNotMatch(html, /data-inspect-save|\$|invoice/);
  const edit = inspectHtml({ access: "edit", address: "Lot 63 SP123456" });
  assert.match(edit, /data-inspect-save/);
  assert.match(edit, /Koala habitat/);
  assert.match(edit, /Acid sulfate soils/);
  assert.match(edit, /Easements/);
  assert.match(edit, /not powerlines/);
});

test("elevation, slope and the saved check stay on the public services", async () => {
  assert.match(demIdentifyUrl(-27.47, 153.025), /QldDem\/ImageServer\/identify/);
  assert.equal(metresFromDem({ value: "12.02" }), 12.02);
  assert.equal(metresFromDem({}), null);
  const line = profilePoints({ lat: -27.47, lng: 153.02 }, { lat: -27.471, lng: 153.021 }, 5);
  assert.equal(line.length, 5);
  assert.equal(line[0].lat, -27.47);
  assert.equal(line[4].lng, 153.021);
  const slope = slopeFromSamples([
    { ...line[0], metres: 20 },
    { ...line[2], metres: 14 },
    { ...line[4], metres: 16 },
  ]);
  assert.equal(slope.fall, 6);
  assert.match(slope.text, /1 in/);
  assert.equal(SKIPPED_OVERLAYS[0].id, "power");
  assert.ok(INSPECT_OVERLAYS.every(layer => layer.exportUrl.startsWith("https://spatial-gis.information.qld.gov.au/")));
  const pdf = snapshotPdf({
    address: "10 Creek Rd", lotPlan: "Lot 1 on SP1", areaText: "650 m²", slope: slope.text,
    access: { gate: "Left", truck: "Body truck", overhead: "Low wires" }, notes: "Soft after rain",
    pins: [{ lat: -27.6, lng: 152.76, note: "Gate" }], measure: "42 m",
  });
  assert.equal(pdf.contentType, "application/pdf");
  assert.match(pdf.text, /Soft after rain/);
  assert.match(pdf.text, /Overhead lines: Low wires/);
  assert.doesNotMatch(pdf.text, /\$|invoice/);
  const plan = jobSnapshotPlan({ companyId: "bravo", jobId: "job1", uid: "ada", name: "Ada", pdf });
  assert.equal(plan.ok, true);
  assert.equal(plan.visibility, "crew");
  assert.match(plan.path, /^tenants\/bravo\/jobs\/job1\/documents\//);
  const saved = siteCheckBody({ companyId: "bravo", clientName: "Orbit", address: "10 Creek Rd", createdBy: "ada", notes: "Pre quote" });
  assert.match(saved.id, /^s[a-z0-9]{8,24}$/);
  assert.equal(saved.body.clientName, "Orbit");
  assert.equal(saved.body.notes, "Pre quote");
  assert.deepEqual(cleanAccess({ gate: "  Side  " }), { gate: "Side", truck: "", overhead: "" });
  const found = await lookupInspect("Lot 1 SP1", async () => ({ ok: false, json: () => ({}) }));
  assert.equal(found.ok, false);
});

test("the shell wires the eye and the inspect screen", () => {
  const app = read("../../app/app.js");
  const sw = read("../../app/sw.js");
  const rules = read("../firestore.production.rules");
  assert.match(app, /canOpenGodsEye/);
  assert.match(app, /godsEyeScreen/);
  assert.match(app, /function bindEyeDay/);
  assert.match(app, /function applyEyeDay/);
  const css = read("../../app/styles.css");
  assert.match(css, /\.eye-day\{grid-column:1\/-1/);
  assert.match(css, /\.eye-day-pick/);
  assert.match(app, /inspectScreen/);
  assert.match(app, /data-inspect-job/);
  assert.match(sw, /features\/gods-eye\.js/);
  assert.match(sw, /features\/site-inspect\.js/);
  assert.match(sw, /callup-shell-v212-photo-restore-verify/);
  assert.match(rules, /match \/companies\/\{companyId\}\/siteChecks\/\{checkId\}/);
  assert.match(rules, /siteOffice\(\)/);
  assert.doesNotMatch(rules, /siteChecks\/\{checkId\}\/history/);
});
