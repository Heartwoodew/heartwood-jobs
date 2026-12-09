// The functions folder is what Cloud Functions uploads. It must load with no
// files outside that folder, and the vendored civil-mode copy must match the app.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chatPushAllowed as appChatPushAllowed } from "../../../app/features/civil-mode.js";
import { chatPushAllowed as vendoredChatPushAllowed } from "../shared/civil-mode.js";

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");

function specifiers(src) {
  const out = [];
  for (const match of src.matchAll(/from\s+["'](\.[^"']+)["']/g)) out.push(match[1]);
  for (const match of src.matchAll(/import\s*\(\s*["'](\.[^"']+)["']/g)) out.push(match[1]);
  return out;
}

function resolveSpec(fromFile, spec) {
  const target = resolve(dirname(fromFile), spec);
  if (target.endsWith(".js") || target.endsWith(".mjs") || target.endsWith(".cjs") || target.endsWith(".json")) return target;
  return target + ".js";
}

function walk(file, seen, outside) {
  if (seen.has(file)) return;
  seen.add(file);
  let src;
  try { src = readFileSync(file, "utf8"); }
  catch { outside.push(file + " (missing)"); return; }
  for (const spec of specifiers(src)) {
    const next = resolveSpec(file, spec);
    const rel = relative(ROOT, next);
    if (rel.startsWith("..") || rel.startsWith("/")) outside.push(relative(ROOT, file) + " -> " + spec);
    else walk(next, seen, outside);
  }
}

function exportedNames(src) {
  const names = new Set();
  for (const match of src.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z0-9_]+)/g)) names.add(match[1]);
  for (const match of src.matchAll(/export\s+(?:const|let|var|class)\s+([A-Za-z0-9_]+)/g)) names.add(match[1]);
  for (const match of src.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of match[1].split(",")) {
      const bit = part.replace(/\/\*[\s\S]*?\*\//g, "").trim();
      if (!bit || bit.startsWith("type ")) continue;
      const alias = bit.split(/\s+as\s+/);
      const name = (alias[1] || alias[0]).trim();
      if (/^[A-Za-z0-9_]+$/.test(name)) names.add(name);
    }
  }
  return [...names];
}

test("vendored civil-mode matches the app, including chat push", () => {
  const app = readFileSync(new URL("../../../app/features/civil-mode.js", import.meta.url), "utf8");
  const copy = readFileSync(new URL("../shared/civil-mode.js", import.meta.url), "utf8");
  assert.equal(copy, app);
  assert.equal(vendoredChatPushAllowed(true), appChatPushAllowed(true));
  assert.equal(vendoredChatPushAllowed(false), appChatPushAllowed(false));
  assert.equal(vendoredChatPushAllowed(true), false);
  const schedule = readFileSync(new URL("../push-schedule.js", import.meta.url), "utf8");
  assert.match(schedule, /import \{ chatPushAllowed \} from "\.\/shared\/civil-mode\.js"/);
  assert.doesNotMatch(schedule, /from ["'][^"']*app\/features\/civil-mode/);
});

test("no function file imports outside this folder", () => {
  const outside = [];
  const seen = new Set();
  walk(join(ROOT, "index.js"), seen, outside);
  assert.deepEqual(outside, []);
  assert.ok(seen.has(join(ROOT, "xero-queue-worker.js")));
  assert.ok(seen.has(join(ROOT, "tomorrow-jobs.js")));
  assert.ok(seen.has(join(ROOT, "push-schedule.js")));
  assert.ok(seen.has(join(ROOT, "shared/civil-mode.js")));
  const index = readFileSync(join(ROOT, "index.js"), "utf8");
  assert.doesNotMatch(index, /from "\.\/pro\/xero-queue\.js"/);
});

test("every export in index.js loads from an isolated copy of this folder", { timeout: 120000 }, async () => {
  const indexSrc = readFileSync(join(ROOT, "index.js"), "utf8");
  const names = exportedNames(indexSrc);
  assert.ok(names.includes("xeroQueueWorker"));
  assert.ok(names.includes("tomorrowJobsPush"));
  const parent = mkdtempSync(join(tmpdir(), "callup-fn-"));
  const dir = join(parent, "functions");
  try {
    cpSync(ROOT, dir, {
      recursive: true,
      filter: src => {
        const rel = relative(ROOT, src);
        if (!rel) return true;
        if (rel === "node_modules" || rel.startsWith("node_modules/")) return false;
        if (rel === ".env" || rel.startsWith(".env.")) return false;
        return true;
      },
    });
    assert.equal(statSync(join(ROOT, "node_modules")).isDirectory(), true);
    symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
    process.env.NODE_TEST_CONTEXT = "1";
    delete process.env.ADMIN_MAIL_ALERT;
    delete process.env.INBOUND_EMAIL_WEBHOOK;
    const loaded = await import(pathToFileURL(join(dir, "index.js")).href);
    const optional = new Set(["adminMailAlert", "inboundEmailWebhook"]);
    const missing = names.filter(name => !optional.has(name) && typeof loaded[name] !== "function");
    assert.deepEqual(missing, []);
    assert.equal(loaded.adminMailAlert, undefined);
    assert.equal(loaded.inboundEmailWebhook, undefined);
    assert.equal(typeof loaded.xeroQueueWorker, "function");
    assert.equal(typeof loaded.tomorrowJobsPush, "function");
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
