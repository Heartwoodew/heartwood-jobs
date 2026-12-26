// Floating Help? button: leaves the header, stays gated the same way, and
// does not cover the job-card action bar or the last list row.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
const ticket = readFileSync(new URL("../app/features/support-ticket.js", import.meta.url), "utf8");
const help = readFileSync(new URL("../app/features/help.js", import.meta.url), "utf8");

const SHELL = "callup-shell-v227-truck-hazard-routing";
function between(src, start, end) {
  const a = src.indexOf(start);
  const b = end ? src.indexOf(end, a + start.length) : src.length;
  assert.ok(a >= 0, `missing ${start}`);
  if (end) assert.ok(b > a, `missing ${end}`);
  return src.slice(a, end ? b : src.length);
}

test("Help? is a floating button, not in the top header, and still opens help", () => {
  const header = between(html, "<header class=\"top\">", "</header>");
  assert.doesNotMatch(header, /id="helpbtn"/);
  assert.match(header, /id="ticketbtn"/);
  assert.match(header, /id="logout"/);
  assert.match(html, /<button id="helpbtn" class="help-fab hidden" type="button" aria-label="Help\?">Help\?<\/button>/);
  assert.match(app, /\$\("#helpbtn"\)\?\.classList\.toggle\("hidden", !signedIn\)/);
  assert.match(app, /const signedIn = on && \(me \? helpVisible\(me\) : true\)/);
  assert.match(app, /\$\("#helpbtn"\)\?\.addEventListener\("click", \(\) => openHelp\(\)\)/);
  assert.match(help, /export function helpVisible\(me\) \{\n  return !!\(me && \(me\.uid \|\| me\.role \|\| me\.staffRole\)\);/);
});

test("Help? is a 44px olive and orange pill, above page content, below overlays, and respects the iOS safe area", () => {
  const fab = between(css, "#helpbtn.help-fab{", "body:has(#helppanel)");
  assert.match(fab, /position:fixed/);
  assert.match(fab, /right:max\(16px, env\(safe-area-inset-right, 0px\)\)/);
  assert.match(fab, /bottom:calc\(16px \+ env\(safe-area-inset-bottom, 0px\)\)/);
  assert.match(fab, /z-index:35/);
  assert.match(fab, /min-height:44px/);
  assert.match(fab, /border-radius:999px/);
  assert.match(fab, /background:#191b14/);
  assert.match(fab, /color:#f05a16/);
  assert.match(css, /body\.operator #helpbtn\.help-fab\{bottom:calc\(78px \+ env\(safe-area-inset-bottom, 0px\)\)\}/);
  // Help panel (z-index 80), photo gallery and chat sit above the button.
  assert.match(css, /\.callup-help\{[^}]*z-index:80/);
  assert.ok(35 < 80);
  // Hidden while the help panel, crew job actions, or an open Done pill need the corner.
  assert.match(css, /body:has\(#helppanel\) #helpbtn\.help-fab/);
  assert.match(css, /body\.operator:has\(\.mactions:not\(\[hidden\]\)\) #helpbtn\.help-fab/);
  // The job-card footer CSS belongs to the HEA-51 action bar change (PR 152, now on main); Help? leaves it alone.
  assert.doesNotMatch(fab, /jc-foot-secondary/);
});

test("scroll containers keep the last row clear of Help?", () => {
  assert.match(css, /\.sm-main\{padding-bottom:calc\(72px \+ env\(safe-area-inset-bottom, 0px\)\)\}/);
  assert.match(css, /body\.operator \.mob\{padding-bottom:calc\(144px \+ env\(safe-area-inset-bottom, 0px\)\)\}/);
});

test("the shell is callup-shell-v227-truck-hazard-routing", () => {  assert.match(sw, new RegExp(`const VERSION = "${SHELL}"`));
  assert.match(app, new RegExp(`let SHELL_VERSION = "${SHELL}"`));
  assert.match(ticket, new RegExp(`export const SHELL_VERSION = "${SHELL}"`));
});
