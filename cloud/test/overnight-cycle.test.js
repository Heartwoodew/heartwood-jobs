// Overnight cycle regressions. Fake data only. Does not touch production Firebase.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../../app/index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
const rules = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
const emu = readFileSync(new URL("../emulator/firestore.rules", import.meta.url), "utf8");

test("GoatCounter loads over HTTPS so localhost CSP does not block it", () => {
  assert.match(index, /src="https:\/\/gc\.zgo\.at\/count\.js"/);
  assert.doesNotMatch(index, /src="\/\/gc\.zgo\.at\/count\.js"/);
});

test("maps load only vendored Leaflet, and the service worker caches those files", () => {
  assert.match(app, /const LEAFLET_CSS = \["vendor\/leaflet\/leaflet\.css"\]/);
  assert.match(app, /const LEAFLET_JS = \["vendor\/leaflet\/leaflet\.js"\]/);
  assert.doesNotMatch(app, /unpkg\.com\/leaflet/);
  assert.match(sw, /vendor\/leaflet\/leaflet\.css/);
  assert.match(sw, /vendor\/leaflet\/leaflet\.js/);
});

test("saving a US job geocodes a map pin without QLD Globe", () => {
  assert.match(app, /function confirmUsJobPin\(/);
  assert.match(app, /confirmUsJobPin\(savedId, data\.address\)/);
  assert.match(app, /if \(!id \|\| !deviceOnline\(\) \|\| qldMapsEnabled\(\)\) return;/);
});

test("late startup callbacks bail out after sign-out", () => {
  assert.match(app, /queueStartup\(\(\) => \{\n    if \(!me\) return;/);
  assert.match(app, /ui\.prestartNotices = next;\n    if \(!me\) return;/);
  assert.match(app, /ui\.locationNotice = data && data\.companyId === companyId \? data : null;\n    if \(!me\) return;/);
  assert.match(app, /if \(ui\.civilForeman\) watchForemanRecords\(\);\n    if \(!me\) return;/);
  assert.match(app, /if \(document\.querySelector\("\.incdlg"\)\) return;\n  if \(!me\) return;/);
});

test("Heartwood admin staff rename fails the title-edit path before the expression cap", () => {
  const staff = rules.slice(rules.indexOf("function staffEditOk"), rules.indexOf("function staffEditOk") + 700);
  assert.match(staff, /affectedKeys\(\)\.hasOnly\(\["jobTitle", "jobTitleId", "skills"\]\)/);
  assert.ok(staff.indexOf("affectedKeys()") < staff.indexOf("hasProfile()"));
  assert.match(rules, /request\.auth\.token\.email == "alex@heartwoodew.com"/);
  assert.match(emu, /request\.auth\.token\.email == "alex@heartwoodew.com"/);
});

test("US and AU weather clocks follow the company region time zone", () => {
  assert.match(app, /regionTimeZone\(orgSettings\(\)\)/);
  assert.doesNotMatch(app, /companyTimeZone\(orgSettings\(\)\)/);
});
