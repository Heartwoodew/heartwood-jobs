// GoatCounter is wired into the CallUp app shell, CSP, and SPA path tracking.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const index = readFileSync(new URL("../../app/index.html", import.meta.url), "utf8");
const hosting = readFileSync(new URL("../firebase.hosting.json", import.meta.url), "utf8");
const tracker = readFileSync(new URL("../../app/goatcounter.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");

test("the app shell loads GoatCounter and keeps the first hit from being counted twice", () => {
  assert.match(index, /<script data-goatcounter="https:\/\/callup\.goatcounter\.com\/count" data-goatcounter-settings='\{"no_onload": true\}' async src="https:\/\/gc\.zgo\.at\/count\.js"><\/script>/);
  assert.match(index, /<script src="goatcounter\.js"><\/script>/);
  assert.match(tracker, /window\.goatcounter\?\.count\?\.\(\{ path: path \}\)/);
  assert.match(tracker, /history\[name\]/);
  assert.match(sw, /"goatcounter\.js"/);
  assert.match(sw, /callup-shell-v234-quote-company/);
});

test("CSP allows the GoatCounter script and collector", () => {
  for (const src of [index, hosting]) {
    assert.match(src, /script-src[^;]*https:\/\/gc\.zgo\.at/);
    assert.match(src, /script-src[^;]*https:\/\/callup\.goatcounter\.com/);
    assert.match(src, /connect-src[^;]*https:\/\/gc\.zgo\.at/);
    assert.match(src, /connect-src[^;]*https:\/\/callup\.goatcounter\.com/);
  }
});

function loadTracker(href, view) {
  const counts = [];
  const parsed = new URL(href);
  const location = {
    pathname: parsed.pathname,
    search: parsed.search,
    hash: parsed.hash,
  };
  const history = {
    pushState() {},
    replaceState() {},
  };
  const document = {
    readyState: "complete",
    body: {},
    getElementById() { return document.body; },
    addEventListener() {},
    querySelector(sel) {
      if (!view) return null;
      if (sel.includes("data-view") && view.kind === "admin") {
        return { getAttribute: () => view.name };
      }
      if (sel.includes("data-tab") && view.kind === "crew") {
        return { getAttribute: () => view.name };
      }
      return null;
    },
  };
  const window = {
    goatcounter: {
      count(vars) { counts.push(vars.path); },
      filter() { return false; },
    },
    addEventListener() {},
  };
  vm.runInNewContext(tracker, {
    window,
    document,
    location,
    history,
    URLSearchParams,
    MutationObserver: function () { this.observe = () => {}; },
    setTimeout,
    Object,
  });
  return { counts, history, location, document, view };
}

test("SPA tracking counts the opening path once, then later screen and URL changes", () => {
  const page = loadTracker("https://app.callupapp.com.au/app/?invite=secret-token&signup=1", { kind: "admin", name: "home" });
  assert.deepEqual(page.counts, ["/app/home?signup=1"]);

  page.history.pushState({}, "", "/app/home?signup=1");
  assert.deepEqual(page.counts, ["/app/home?signup=1"]);

  page.location.search = "?adminView=1";
  page.history.pushState({}, "", "/app/?adminView=1");
  assert.deepEqual(page.counts, ["/app/home?signup=1", "/app/home?adminView=1"]);
});

test("invite and ticket tokens stay out of the tracked path", () => {
  const page = loadTracker("https://app.callupapp.com.au/app/?ticket=aaaaaaaaaaaaaaaaaaaa&open=chat");
  assert.deepEqual(page.counts, ["/app/?open=chat"]);
});
