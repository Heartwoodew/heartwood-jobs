import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SHARE_MIN_METRES, SHARE_MIN_MS } from "../../app/features/live-location.js";
import {
  BACKGROUND_INTERVAL_MS, BACKGROUND_MIN_METRES, EXPLAINED_KEY, FIRST_RUN_TEXT, IOS_BUNDLE_ID, NOTIFICATION_TEXT,
  PACKAGE_ID, PLAY_BACKGROUND_DECLARATION, PLAY_PRIVACY_TEXT, PROJECT_ID, SERVER_URL, SHARE_TOGGLE_KEY,
  backgroundExplained, clockOffCommitWrite, gpsCommitWrite, liveDocResource, nativeExplainHtml, nativePlugin,
  nativeSession, permissionFromPlugin, permissionStep, shareDecision, shareStatusCopy, shareToggleHtml,
  shareToggleOn, shiftStillOpen, whoIsSharing, writeFlag,
} from "../../app/features/native-location.js";

const read = name => readFileSync(new URL(name, import.meta.url), "utf8");

test("background sharing is only while clocked on, and only 'always' starts the service", () => {
  assert.equal(BACKGROUND_INTERVAL_MS, SHARE_MIN_MS);
  assert.equal(BACKGROUND_MIN_METRES, SHARE_MIN_METRES);
  assert.equal(BACKGROUND_INTERVAL_MS, 60000);
  assert.equal(BACKGROUND_MIN_METRES, 50);
  const base = { clockedOn: true, toggleOn: true, explained: true, native: true };
  assert.deepEqual(shareDecision({ ...base, permission: "always" }), { track: true, background: true, mode: "background" });
  assert.deepEqual(shareDecision({ ...base, permission: "while-in-use" }), { track: true, background: false, mode: "foreground" });
  assert.equal(shareDecision({ ...base, permission: "denied" }).track, false);
  assert.equal(shareDecision({ ...base, permission: "always", clockedOn: false }).track, false);
  assert.equal(shareDecision({ ...base, permission: "always", toggleOn: false }).mode, "off");
  assert.equal(shareDecision({ ...base, permission: "always", explained: false }).mode, "explain");
  assert.equal(shareDecision({ clockedOn: true, native: false }).background, false);
  assert.equal(shareDecision({ clockedOn: true, native: false }).mode, "foreground");
});

test("the permission order is explain, while in use, notifications, then Allow all the time", () => {
  assert.equal(permissionStep({}), "explain");
  assert.equal(permissionStep({ explained: true }), "while-in-use");
  assert.equal(permissionStep({ explained: true, fine: true }), "notifications");
  assert.equal(permissionStep({ explained: true, fine: true, notifications: true }), "always");
  assert.equal(permissionStep({ explained: true, fine: true, notifications: true, background: true }), "ready");
  assert.equal(permissionFromPlugin({ fine: true, background: true }), "always");
  assert.equal(permissionFromPlugin({ fine: true, background: false }), "while-in-use");
  assert.equal(permissionFromPlugin({ fine: false, background: true }), "denied");
  assert.equal(permissionFromPlugin(null), "denied");
});

test("a closed shift, a manual row, or another person's entry does not keep tracking", () => {
  const open = { entries: { entry0001abcd: { source: "clock", status: "open" } } };
  const brk = { entries: { entry0001abcd: { source: "clock", status: "break" } } };
  const closed = { entries: { entry0001abcd: { source: "clock", status: "closed" } } };
  const manual = { entries: { entry0001abcd: { source: "manual", status: "open" } } };
  assert.equal(shiftStillOpen(open, "entry0001abcd"), true);
  assert.equal(shiftStillOpen(brk, "entry0001abcd"), true);
  assert.equal(shiftStillOpen(closed, "entry0001abcd"), false);
  assert.equal(shiftStillOpen(manual, "entry0001abcd"), false);
  assert.equal(shiftStillOpen(open, "someoneelse"), false);
  assert.equal(shiftStillOpen(null, "entry0001abcd"), false);
  assert.equal(shiftStillOpen({ entries: {} }, "entry0001abcd"), false);
});

test("the phone writes the same one-position doc, with a server timestamp and no history", () => {
  const write = gpsCommitWrite({
    projectId: PROJECT_ID, companyId: "heartwood", uid: "op1", name: "Sam",
    weekStart: "2026-12-01", entryId: "entry0001abcd", lat: -27.47, lng: 153.025, accuracy: 12,
  });
  assert.equal(write.update.name, "projects/heartwood-9f37f/databases/(default)/documents/liveLocations/op1");
  assert.equal(write.update.fields.sharing.stringValue, "gps");
  assert.equal(write.update.fields.clockedOn.booleanValue, true);
  assert.equal(write.update.fields.lat.doubleValue, -27.47);
  assert.equal(write.update.fields.accuracy.doubleValue, 12);
  assert.deepEqual(write.updateTransforms, [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }]);
  assert.equal(write.update.fields.updatedAt, undefined);
  assert.equal(write.update.fields.trail, undefined);
  assert.equal(gpsCommitWrite({ companyId: "heartwood", uid: "op1", lat: 999, lng: 0 }), null);
  const other = gpsCommitWrite({
    companyId: "bravo", uid: "bOp", name: "Bo", weekStart: "2026-12-01", entryId: "entry0001abcd",
    lat: -27.5, lng: 153.0, accuracy: 8,
  });
  assert.equal(other.update.name, liveDocResource(PROJECT_ID, "bravo", "bOp"));
  assert.match(other.update.name, /companies\/bravo\/liveLocations\/bOp$/);
  const off = clockOffCommitWrite({ companyId: "heartwood", uid: "op1" });
  assert.deepEqual(off.updateMask.fieldPaths, ["clockedOn", "clockedOffAt"]);
  assert.equal(off.update.fields.lat, undefined);
  assert.equal(off.update.fields.clockedOn.booleanValue, false);
  assert.deepEqual(off.updateTransforms, [{ fieldPath: "clockedOffAt", setToServerValue: "REQUEST_TIME" }]);
  const session = nativeSession({
    uid: "op1", name: "Sam", companyId: "heartwood", weekStart: "2026-12-01", entryId: "entry0001abcd",
    idToken: "token", refreshToken: "refresh", apiKey: "key",
  });
  assert.equal(session.notificationText, NOTIFICATION_TEXT);
  assert.equal(session.intervalMs, 60000);
  assert.equal(nativeSession({ uid: "op1", weekStart: "2026-12-01", entryId: "short", idToken: "t" }), null);
  assert.equal(nativeSession({ uid: "op1", weekStart: "today", entryId: "entry0001abcd", idToken: "t" }), null);
});

test("first run explains background sharing, then the staff toggle can pause it", () => {
  const store = { mem: {}, getItem(k) { return this.mem[k] || null; }, setItem(k, v) { this.mem[k] = v; } };
  assert.equal(shareToggleOn(store), true);
  assert.equal(backgroundExplained(store), false);
  assert.equal(writeFlag(store, EXPLAINED_KEY, "1"), true);
  assert.equal(writeFlag(store, SHARE_TOGGLE_KEY, "off"), true);
  assert.equal(backgroundExplained(store), true);
  assert.equal(shareToggleOn(store), false);
  const html = nativeExplainHtml();
  assert.match(html, /data-loc-always/);
  assert.match(html, /data-loc-foreground/);
  assert.match(html, /data-loc-never/);
  assert.match(html, /Allow all the time|while I'm clocked on/);
  assert.match(html, /does not keep a history/);
  assert.match(FIRST_RUN_TEXT, /notification stays/);
  assert.doesNotMatch(html + FIRST_RUN_TEXT, /\$|invoice|quoteAmount/);
  const toggle = shareToggleHtml({ on: false, native: true, background: false });
  assert.match(toggle, /id="loctoggle"/);
  assert.doesNotMatch(toggle, /checked/);
  assert.match(toggle, /Only while CallUp is open|while CallUp is open/);
  assert.match(shareStatusCopy({ native: true, background: true }), new RegExp(NOTIFICATION_TEXT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(shareToggleHtml({ on: true, native: true, background: true }), /checked/);
});

test("admins see who is sharing, and the list has no money and no trail", () => {
  const rows = whoIsSharing([
    { uid: "op1", name: "Sam", clockedOn: true, sharing: "gps", lat: -27.4, invoiceAmount: 900 },
    { uid: "lab1", name: "Lee", clockedOn: true, sharing: "off" },
    { uid: "idle", name: "Idle", clockedOn: false, sharing: "gps" },
    null,
  ]);
  assert.deepEqual(rows, [{ uid: "op1", name: "Sam", sharing: "gps" }]);
  assert.equal(JSON.stringify(rows).includes("900"), false);
  assert.equal(JSON.stringify(rows).includes("lat"), false);
});

test("the shell, the rules, and the phone project only share the latest position", () => {
  const app = read("../../app/app.js");
  const sw = read("../../app/sw.js");
  const rules = read("../firestore.production.rules");
  const feature = read("../../app/features/native-location.js");
  assert.match(sw, /features\/native-location\.js/);
  assert.match(app, /syncNativeShare/);
  assert.match(app, /shareRun\.native/);
  assert.match(app, /data-loc-always/);
  assert.equal((app.match(/\.watchPosition\(/g) || []).length, 1);
  assert.match(rules, /llClocked\(\)/);
  assert.doesNotMatch(rules, /liveLocations\/\{[^}]+\}\/history/);
  assert.doesNotMatch(feature, /collection\(["']locationHistory|trail:/);
  assert.match(read("../../cloud/functions/location-remind.js"), /phone app keeps sharing while you're clocked on/);
  assert.equal(PACKAGE_ID, "com.callupapp.app");
  assert.equal(IOS_BUNDLE_ID, PACKAGE_ID);
  assert.equal(SERVER_URL, "https://app.callupapp.com.au/app/");
  assert.match(PLAY_PRIVACY_TEXT, /only while a worker is clocked on/);
  assert.match(PLAY_PRIVACY_TEXT, /does not keep a location history/);
  assert.match(PLAY_BACKGROUND_DECLARATION, /while-in-use/);
  assert.equal(nativePlugin({}), null);
  assert.equal(nativePlugin({ Capacitor: { Plugins: {} } }), null);
  const plugin = { start() {} };
  assert.equal(nativePlugin({ Capacitor: { Plugins: { BackgroundLocation: plugin } } }), plugin);
  assert.equal(nativeSession({ uid: "op1", weekStart: "2026-12-01", entryId: "entry0001abcd", idToken: "t" }), null);
  const java = read("../../mobile/android/app/src/main/java/com/callupapp/app/LocationShareService.java");
  const pluginSrc = read("../../mobile/android/app/src/main/java/com/callupapp/app/BackgroundLocationPlugin.java");
  const manifest = read("../../mobile/android/app/src/main/AndroidManifest.xml");
  const swift = read("../../mobile/ios/App/App/BackgroundLocationPlugin.swift");
  const plist = read("../../mobile/ios/App/App/Info.plist");
  const readme = read("../../mobile/README.md");
  assert.match(java, /START_NOT_STICKY/);
  assert.match(java, /CallUp is sharing your location while you're clocked on/);
  assert.match(java, /PRIORITY_BALANCED_POWER_ACCURACY/);
  assert.match(java, /"open"\.equals\(status\) \|\| "break"\.equals\(status\)/);
  assert.doesNotMatch(java + pluginSrc, /locationHistory|storePassword\s*=|keystorePassword/);
  assert.match(manifest, /ACCESS_BACKGROUND_LOCATION/);
  assert.match(manifest, /foregroundServiceType="location"/);
  const gradle = read("../../mobile/android/app/build.gradle");
  assert.match(gradle, /applicationId "com\.callupapp\.app"/);
  assert.match(gradle, /versionCode 2/);
  assert.match(gradle, /versionName "1\.1\.0"/);
  assert.match(pluginSrc, /background-denied/);
  assert.match(swift, /allowsBackgroundLocationUpdates = true/);
  assert.match(swift, /shift-closed/);
  assert.match(plist, /NSLocationAlwaysAndWhenInUseUsageDescription/);
  assert.match(plist, /<string>location<\/string>/);
  assert.match(readme, /com\.callupapp\.app/);
  assert.match(readme, /Allow all the time/);
  assert.match(readme, /PLAY_PRIVACY_TEXT|precise location only while a worker is clocked on/);
  assert.match(readme, /Do not commit/);
  assert.match(readme, /iPhone SE/);
  assert.doesNotMatch(readme, /storePassword=\S+/);
});
