import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
const ticket = readFileSync(new URL("../app/features/support-ticket.js", import.meta.url), "utf8");

const helpersAt = app.indexOf("function jobFactWhenInner");
const tabsAt = app.indexOf("function jobTabs");
const invoiceAt = app.indexOf("// ------------------------------------------------------------------ invoicing (admin only)");
assert.ok(helpersAt > 0 && tabsAt > helpersAt && invoiceAt > tabsAt, "quick-edit helpers sit immediately before jobTabs");
const helpers = app.slice(helpersAt, tabsAt);
const tabs = app.slice(tabsAt, invoiceAt);

const SHELL = "callup-shell-v212-photo-restore-verify";
test("When and Staff tiles are tappable only when canUpdateJobs is true", () => {
  assert.match(tabs, /const q = queueOf\(j\), canEditFacts = canUpdateJobs\(\);/);
  assert.match(tabs, /jobFactTile\("when", jobFactWhenInner\(j\), canEditFacts, "Edit date, start time and hours"\)/);
  assert.match(tabs, /jobFactTile\("staff", jobFactStaffInner\(j\), canEditFacts, "Edit staff"\)/);
  assert.match(tabs, /wireJobFactsQuickEdit\(d, f, j\)/);
  assert.match(helpers, /function jobFactTile\(kind, inner, canEdit, aria\)/);
  assert.match(helpers, /if \(!canEdit\) return `<div class="kf kf-\$\{kind\}">\$\{inner\}<\/div>`/);
  assert.match(helpers, /data-quick="\$\{kind\}"/);
  assert.match(helpers, /function wireJobFactsQuickEdit/);
  assert.match(helpers, /if \(!canUpdateJobs\(\)\) return;/);
  assert.match(helpers, /openJobWhenEditor\(dialog, form, job\)/);
  assert.match(helpers, /openJobStaffEditor\(dialog, form, job\)/);
});

test("quick save uses writeJob, the Details form fields, and existing side effects", () => {
  assert.match(helpers, /async function saveJobQuickPatch/);
  assert.match(helpers, /if \(!canUpdateJobs\(\)\)/);
  assert.match(helpers, /if \(!confirmIfOnLeave\(date, names\)\) return false;/);
  assert.match(helpers, /const write = writeJob\(job\.id, data\)/);
  assert.match(helpers, /settleOrQueue\(write\)/);
  assert.match(helpers, /queueDispatchPersist\(/);
  assert.match(helpers, /timeSource: timeTouched \|\| isManualStart\(job\) \? "manual" : "auto"/);
  assert.match(helpers, /durationHrs: parseHoursInput\(quick\.durationHrs\.value\)/);
  assert.match(helpers, /assigned: picked\.filter\(s => s\.uid\)\.map\(s => s\.uid\)/);
  assert.match(helpers, /assignedNames: picked\.map\(s => s\.name\)/);
  assert.match(helpers, /editedInApp: true/);
  assert.match(helpers, /updatedAt: serverTimestamp\(\), updatedBy: me\.uid/);
  assert.match(helpers, /if \(job\.seriesRole === "occurrence"\) data\.seriesException = true;/);
  assert.match(helpers, /syncJobFormSchedule\(form, local, opts\.timeTouched\)/);
  assert.match(helpers, /paintJobFactTiles\(form, job\)/);
  assert.match(helpers, /dialog\.appendChild\(wrap\)/);
  assert.doesNotMatch(helpers, /document\.body\.appendChild\(wrap\)/);
  assert.match(helpers, /ev\.preventDefault\(\)/);
  assert.match(helpers, /dialog\.addEventListener\("cancel"/);
});

test("the staff picker lists active staff and the editors never show prices", () => {
  assert.match(helpers, /staff\.map\(s => `<label class="ck">/);
  assert.match(helpers, /name="assigned"/);
  assert.match(helpers, /No one ticked = Unallocated/);
  assert.match(helpers, /<input type="date" name="date"/);
  assert.match(helpers, /<input type="time" name="time"/);
  assert.match(helpers, /<input type="number" step="any" min="0" max="999" inputmode="decimal" name="durationHrs"/);
  // Template literals use ${...}; the editors must not mention money or prices.
  assert.doesNotMatch(helpers, /invoiceAmount|poAmount|canSeeMoney|invoiceNo|overpo|ex GST/);
  const editorHtml = helpers.split("wrap.innerHTML").slice(1).join("\n");
  assert.equal(/\$[0-9]/.test(editorHtml), false);
});

test("canUpdateJobs is unchanged: Heartwood admin only; other companies admin, manager or supervisor", () => {
  const start = app.indexOf("function canUpdateJobs()");
  const src = app.slice(start, app.indexOf("\nfunction ", start + 1));
  assert.match(src, /if \(myCompanyId\(\) === "heartwood"\) return me\.role === "admin"/);
  assert.match(src, /return me\.role === "admin" \|\| me\.role === "manager" \|\| me\.role === "supervisor"/);
  assert.doesNotMatch(src, /labourer|operator|crew/);
});

test("tiles have a subtle edit affordance and the overlay is phone-safe", () => {
  assert.match(css, /button\.kf-edit\{[^}]*cursor:pointer/);
  assert.match(css, /button\.kf-edit\{[^}]*-webkit-tap-highlight-color:transparent/);
  assert.match(css, /\.kf-affordance\{/);
  assert.match(css, /\.jc-quick\{[^}]*position:fixed/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /\.msheet input\{min-height:44px/);
  assert.match(css, /\.msheet \.ck\{min-height:44px/);
});

test(`the shell is ${SHELL}`, () => {
  assert.match(sw, new RegExp(`const VERSION = "${SHELL}"`));
  assert.match(app, new RegExp(`SHELL_VERSION = "${SHELL}"`));
  assert.match(ticket, new RegExp(`SHELL_VERSION = "${SHELL}"`));
});
