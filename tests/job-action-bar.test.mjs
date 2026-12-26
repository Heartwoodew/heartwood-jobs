import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
const ticket = readFileSync(new URL("../app/features/support-ticket.js", import.meta.url), "utf8");
const take5 = readFileSync(new URL("../app/features/take5.js", import.meta.url), "utf8");

const SHELL = "callup-shell-v227-truck-hazard-routing";
const invoiceAt = app.indexOf("// ------------------------------------------------------------------ invoicing (admin only)");
const modal = app.slice(app.indexOf("d.className = \"jobcard\""), invoiceAt);

test("the job card footer keeps role and status gates and wraps secondary actions", () => {
  assert.match(modal, /<div class="btns jc-foot"><div class="jc-foot-secondary">/);
  assert.match(modal, /\$\{n \? "" : `<button type="button" class="sm-btn" id="emailjob">Email job<\/button>`\}/);
  assert.match(modal, /\$\{!n && take5EntryVisible\(\{ enabled: ui\.take5On !== false \}\) \? take5StartButtonHtml\(\{ enabled: true, done: hasTake5\(ui\.take5s, me && me\.uid, j\.id\) \}\) : ""\}/);
  assert.match(modal, /\$\{canQuote\(\) \? `<button type="button" class="sm-btn" id="quotethis">Quote this job<\/button>` : ""\}/);
  assert.match(modal, /<\/div><button value="cancel" formnovalidate class="sm-btn">Close<\/button><button value="save" class="sm-btn primary">Save Job<\/button><\/div><\/form>`/);
  // Email job and Take 5 stay off a new job; Quote this job still follows canQuote().
  assert.match(app, /const canQuote = \(\) => canSeeMoney\(\)/);
});

test("Start Take 5 stays an mbtn for the crew job screen and is compacted only in the job card bar", () => {
  assert.match(take5, /return `<button type="button" class="mbtn" id="starttake5">Start Take 5<\/button>`/);
  assert.match(css, /dialog\.jobcard form\.jc:not\(\.qw\) > \.jc-foot \.mbtn\{/);
  // Crew mobile job screen still has its own Email job button, now in the overflow menu.
  const crewAt = app.indexOf("class=\"mob-bar det");
  assert.ok(crewAt > 0);
  const ux = readFileSync(new URL("../app/features/ux-crew.js", import.meta.url), "utf8");
  assert.match(ux, /id="emailjob">Email job/);
  assert.match(app.slice(crewAt, crewAt + 8000), /jobActionBarHtml/);
});

test("phone CSS wraps the action bar, keeps Save Job prominent, and does not overflow", () => {
  assert.match(css, /dialog\.jobcard form\.jc:not\(\.qw\) > \.jc-foot\{/);
  assert.match(css, /overflow-x:hidden/);
  assert.match(css, /@media \(max-width:760px\)\{\s*dialog\.jobcard form\.jc:not\(\.qw\) > \.jc-foot\{/);
  assert.match(css, /grid-template-columns:minmax\(0,1fr\) minmax\(0,1\.35fr\)/);
  assert.match(css, /grid-template-columns:repeat\(auto-fit,minmax\(102px,1fr\)\)/);
  assert.match(css, /padding:8px max\(8px, env\(safe-area-inset-right\)\) calc\(8px \+ env\(safe-area-inset-bottom\)\) max\(8px, env\(safe-area-inset-left\)\)/);
  assert.match(css, /dialog\.jobcard form\.jc:not\(\.qw\) > \.jc-foot > button\.primary\{/);
  assert.match(css, /min-height:48px;\s*font-size:16px;\s*font-weight:700/);
  assert.match(css, /width:auto!important/);
  assert.match(css, /min-width:0/);
  assert.match(css, /\.jc-foot-secondary:empty\{display:none\}/);
  assert.match(css, /@media \(min-width:761px\)\{\s*dialog\.jobcard form\.jc:not\(\.qw\) > \.jc-foot > \.jc-foot-secondary\{display:contents\}/);
  assert.match(css, /@media \(max-width:360px\)\{/);
  assert.match(css, /button:last-child:nth-child\(odd\)\{\s*grid-column:1\/-1/);
});

test("tablet job cards pin the action bar below the scroll area so it cannot cover the form", () => {
  assert.match(css, /@media \(min-width:761px\) and \(max-width:1400px\) and \(pointer:coarse\)\{/);
  assert.match(css, /dialog\.jobcard\{\s*max-height:calc\(100dvh - 24px - env\(safe-area-inset-top\) - env\(safe-area-inset-bottom\)\);overflow:hidden/);
  assert.match(css, /dialog\.jobcard \.jc-scroll\{display:block;flex:1 1 auto;min-height:0;overflow-y:auto/);
  assert.match(css, /dialog\.jobcard \.jc-foot\{position:static;flex:0 0 auto/);
  // The old overlaying sticky rule on this query must be gone.
  const tablet = css.split("@media (min-width:761px) and (max-width:1400px) and (pointer:coarse){")[1].split("\n}")[0];
  assert.doesNotMatch(tablet, /dialog\.jobcard \.jc-foot\{position:sticky/);
});

test("the quote wizard keeps its own footer layout", () => {
  assert.match(css, /\.qw \.jc-foot\{display:flex;flex-wrap:wrap/);
  assert.match(css, /\.qw \.jc-foot #qwnext\{order:1;flex:1 1 100%/);
  assert.match(css, /\.qw \.jc-foot #qwsave\{order:2;flex:1 1 100%/);
});

test(`the shell is ${SHELL}`, () => {
  assert.match(sw, new RegExp(`const VERSION = "${SHELL}"`));
  assert.match(app, new RegExp(`SHELL_VERSION = "${SHELL}"`));
  assert.match(ticket, new RegExp(`SHELL_VERSION = "${SHELL}"`));
});
