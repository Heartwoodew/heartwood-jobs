// Performance and smoothness: startup bundle, paint preservation, listener caps, SW trim.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { readPaintState, writePaintState } from "../../app/features/paint-state.js";
import { sourceHash } from "../../tools/bundle-app.mjs";

const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../../app/index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
const bundle = readFileSync(new URL("../../app/app.bundle.js", import.meta.url), "utf8");
const hosting = readFileSync(new URL("../firebase.hosting.json", import.meta.url), "utf8");
const rootIndex = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

test("the page loads one startup bundle and keeps GoatCounter", () => {
  assert.match(index, /<script type="module" src="app\.bundle\.js"><\/script>/);
  assert.match(index, /rel="modulepreload" href="app\.bundle\.js"/);
  assert.match(index, /goatcounter\.js/);
  assert.match(index, /gc\.zgo\.at\/count\.js/);
  assert.equal(existsSync(new URL("../../app/app.bundle.js", import.meta.url)), true);
  assert.match(bundle, new RegExp(`callup-bundle ${sourceHash()}`));
  assert.match(bundle, /loadFeaturePack|import\("\.\/features\/quotes\.js"\)/);
  assert.match(app, /function loadFeaturePack\(/);
  assert.match(app, /import\("\.\/features\/quotes\.js"\)/);
});

test("paintApp skips identical HTML and restores scroll and focus", () => {
  assert.match(app, /if \(html === lastPaintHtml && root\.childNodes\.length\)/);
  assert.match(app, /readPaintState\(root\)/);
  assert.match(app, /writePaintState\(state, root\)/);
  assert.match(app, /function renderAdminSoon\(/);
  assert.match(app, /requestAnimationFrame/);

  const field = {
    id: "jq",
    tagName: "INPUT",
    selectionStart: 2,
    selectionEnd: 4,
    focused: false,
    focus() { this.focused = true; },
    setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; },
    getAttribute() { return ""; },
  };
  const root = {
    scrollTop: 40,
    childNodes: [{}],
    contains(el) { return el === field; },
    querySelector() { return field; },
  };
  const view = {
    scrollX: 0,
    scrollY: 180,
    document: { activeElement: field, getElementById: id => id === "jq" ? field : null },
    scrollTo(x, y) { this.scrollX = x; this.scrollY = y; },
  };
  const state = readPaintState(root, view);
  assert.equal(state.y, 180);
  assert.equal(state.id, "jq");
  assert.equal(state.start, 2);
  view.scrollY = 0;
  field.focused = false;
  writePaintState(state, root, view);
  assert.equal(view.scrollY, 180);
  assert.equal(root.scrollTop, 40);
  assert.equal(field.focused, true);
  assert.equal(field.selectionStart, 2);
  assert.equal(field.selectionEnd, 4);
});

test("uncapped admin listeners now have limit caps, and today/tomorrow stay complete", () => {
  assert.match(app, /const LISTENER_CAP = \{/);
  assert.match(app, /where\("date", ">=", todayStr\(\)\), where\("date", "<=", addDays\(todayStr\(\), 1\)\)/);
  assert.match(app, /limit\(LISTENER_CAP\.doneRecent\)/);
  assert.match(app, /limit\(LISTENER_CAP\.doneAll\)/);
  assert.match(app, /limit\(LISTENER_CAP\.incidents\)/);
  assert.match(app, /limit\(LISTENER_CAP\.jobMoney\)/);
  assert.match(app, /limit\(LISTENER_CAP\.inbox\)/);
  assert.match(app, /limit\(LISTENER_CAP\.swms\)/);
  assert.match(app, /limit\(LISTENER_CAP\.leave\)/);
  assert.match(app, /limit\(LISTENER_CAP\.claims\)/);
  assert.match(app, /limit\(LISTENER_CAP\.companies\)/);
  assert.match(app, /limit\(LISTENER_CAP\.friendInvites\)/);
  assert.match(app, /limit\(LISTENER_CAP\.tickets\)/);
  assert.doesNotMatch(app, /onSnapshot\(collection\(db, "companies"\)/);
  assert.doesNotMatch(app, /onSnapshot\(collection\(db, "friendInvites"\)/);
  assert.doesNotMatch(app, /onSnapshot\(collection\(db, "inbox"\)/);
});

test("the service worker drops pdf-lib and the duplicate shell entry", () => {
  assert.match(sw, /const VERSION = "callup-shell-v234-quote-company"/);
  assert.match(sw, /"app\.bundle\.js"/);
  assert.match(sw, /"features\/paint-state\.js"/);
  assert.doesNotMatch(sw, /vendor\/pdf-lib\.min\.js/);
  assert.doesNotMatch(sw, /const SHELL = \["\.\/"/);
  assert.match(app, /vendor\/pdf-lib\.min\.js/);
});

test("the /app/ hop stays, and hosting security headers stay in place", () => {
  assert.match(rootIndex, /url=\/app\//);
  assert.match(rootIndex, /location\.replace\('\/app\/'/);
  assert.match(hosting, /Content-Security-Policy/);
  assert.match(hosting, /X-Frame-Options/);
  assert.match(hosting, /X-Content-Type-Options/);
  assert.match(hosting, /Referrer-Policy/);
  assert.match(hosting, /Permissions-Policy/);
  assert.match(hosting, /https:\/\/gc\.zgo\.at/);
  assert.match(hosting, /Service-Worker-Allowed/);
  assert.match(hosting, /"value": "\/app\/"/);
});
