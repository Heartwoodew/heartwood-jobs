// Source analysis asks Secret Manager for every defineSecret registered while
// index.js loads. A secret that is not on the allowlist fails this test, which
// is the same set a non-interactive deploy would demand.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const INDEX_URL = pathToFileURL(join(ROOT, "index.js")).href;

const PROBE = `
import { declaredParams } from "firebase-functions/params";
const mod = await import(${JSON.stringify(INDEX_URL)});
const specs = declaredParams.map(param => param.toSpec());
process.stdout.write(JSON.stringify({
  specs,
  adminMail: typeof mod.adminMailAlert,
  xero: typeof mod.xeroQueueWorker,
  tomorrow: typeof mod.tomorrowJobsPush,
}));
`;

function allowlist() {
  return readFileSync(join(ROOT, "secrets-allowlist.txt"), "utf8")
    .split("\n")
    .map(line => line.replace(/#.*/, "").trim())
    .filter(Boolean);
}

function projectStripeMode() {
  const text = readFileSync(join(ROOT, ".env.heartwood-9f37f"), "utf8");
  const line = text.split("\n").find(row => row.startsWith("STRIPE_MODE="));
  return line ? line.slice("STRIPE_MODE=".length).trim() : "";
}

function loadIndex(extra = {}) {
  const env = { ...process.env, NODE_TEST_CONTEXT: "1", ...extra };
  if (!Object.prototype.hasOwnProperty.call(extra, "ADMIN_MAIL_ALERT")) delete env.ADMIN_MAIL_ALERT;
  if (!Object.prototype.hasOwnProperty.call(extra, "INBOUND_EMAIL_WEBHOOK")) delete env.INBOUND_EMAIL_WEBHOOK;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", PROBE], {
    cwd: ROOT,
    env,
    encoding: "utf8",
  });
  assert.equal(child.status, 0, child.stderr || child.stdout);
  return JSON.parse(child.stdout);
}

test("a normal load does not register Gmail secrets, and every registered secret is allowlisted", () => {
  const mode = projectStripeMode();
  assert.equal(mode, "live", "heartwood deploy env selects the live Stripe secrets");
  const loaded = loadIndex({ STRIPE_MODE: mode });
  const secrets = loaded.specs.filter(spec => spec.type === "secret").map(spec => spec.name).sort();
  const allowed = allowlist().sort();
  assert.deepEqual(secrets, allowed);
  assert.equal(secrets.includes("GMAIL_CLIENT_SECRET"), false);
  assert.equal(secrets.includes("GMAIL_REFRESH_TOKEN"), false);
  assert.equal(secrets.includes("RESEND_INBOUND_WEBHOOK_SECRET"), false);
  assert.equal(secrets.includes("XERO_CLIENT_SECRET"), true);
  const prompts = loaded.specs.filter(spec => spec.type !== "secret" && spec.default === undefined).map(spec => spec.name);
  assert.deepEqual(prompts, []);
  assert.equal(loaded.adminMail, "undefined");
  assert.equal(loaded.xero, "function");
  assert.equal(loaded.tomorrow, "function");
  const index = readFileSync(join(ROOT, "index.js"), "utf8");
  assert.doesNotMatch(index, /export \{ adminMailAlert \} from "\.\/admin-mail-alert\.js"/);
  assert.match(index, /from "\.\/xero-queue-worker\.js"/);
  assert.match(index, /from "\.\/tomorrow-jobs\.js"/);
});

test("turning the admin mail flag on is what registers the secrets that are not allowlisted", () => {
  const loaded = loadIndex({ STRIPE_MODE: "live", ADMIN_MAIL_ALERT: "true" });
  const secrets = new Set(loaded.specs.filter(spec => spec.type === "secret").map(spec => spec.name));
  assert.equal(secrets.has("GMAIL_CLIENT_SECRET"), true);
  assert.equal(secrets.has("GMAIL_REFRESH_TOKEN"), true);
  assert.equal(loaded.adminMail, "function");
  const allowed = new Set(allowlist());
  const blocked = [...secrets].filter(name => !allowed.has(name)).sort();
  assert.deepEqual(blocked, ["GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"]);
});

test("turning the inbound webhook flag on is what registers the missing Resend inbound secret", () => {
  const loaded = loadIndex({ STRIPE_MODE: "live", INBOUND_EMAIL_WEBHOOK: "true" });
  const secrets = new Set(loaded.specs.filter(spec => spec.type === "secret").map(spec => spec.name));
  assert.equal(secrets.has("RESEND_INBOUND_WEBHOOK_SECRET"), true);
  assert.equal(loaded.specs.some(spec => spec.name === "GMAIL_CLIENT_SECRET"), false);
  assert.equal(loaded.adminMail, "undefined");
  const allowed = new Set(allowlist());
  const blocked = [...secrets].filter(name => !allowed.has(name)).sort();
  assert.deepEqual(blocked, ["RESEND_INBOUND_WEBHOOK_SECRET"]);
  const index = readFileSync(join(ROOT, "index.js"), "utf8");
  assert.match(index, /INBOUND_EMAIL_WEBHOOK === "true"/);
  assert.doesNotMatch(index, /const RESEND_INBOUND_WEBHOOK_SECRET = defineSecret\("RESEND_INBOUND_WEBHOOK_SECRET"\)/);
});

function entryFiles(file, seen = new Set()) {
  const abs = resolve(file);
  if (seen.has(abs)) return seen;
  seen.add(abs);
  const src = readFileSync(abs, "utf8");
  for (const match of src.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
    let next = resolve(dirname(abs), match[1]);
    if (!next.endsWith(".js")) next += ".js";
    entryFiles(next, seen);
  }
  return seen;
}

function valueParams(src) {
  const found = [];
  const re = /define(String|Int|Boolean|Float)\(\s*["']([^"']+)["']\s*(?:,\s*(\{[\s\S]*?\}))?\s*\)/g;
  for (const match of src.matchAll(re)) {
    const options = match[3] || "";
    const def = options.match(/default:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|true|false|-?\d+(?:\.\d+)?)/);
    let value = null;
    if (def) {
      const raw = def[1];
      value = raw.startsWith('"') || raw.startsWith("'") ? raw.slice(1, -1) : raw;
    }
    found.push({ kind: match[1], name: match[2], default: value });
  }
  return found;
}

function heartwoodEnv() {
  const text = readFileSync(join(ROOT, ".env.heartwood-9f37f"), "utf8");
  const values = new Map();
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    values.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
  }
  return values;
}

test("every value param from the xero-push entry is set in the heartwood env file", () => {
  const files = entryFiles(join(ROOT, "entries/xero-push.js"));
  const params = [...files].flatMap(file => valueParams(readFileSync(file, "utf8")));
  assert.deepEqual(params, [{
    kind: "String",
    name: "XERO_CLIENT_ID",
    default: "730DD6D7B19C40AE8705B816885A1671",
  }]);
  const env = heartwoodEnv();
  for (const param of params) {
    assert.equal(env.get(param.name), param.default, param.name);
  }
});

test("xero-push discovery registers only XERO_CLIENT_SECRET", () => {
  const entry = readFileSync(join(ROOT, "entries/xero-push.js"), "utf8");
  const imports = [...entry.matchAll(/from\s+["']([^"']+)["']/g)].map(match => match[1]);
  assert.deepEqual(imports.sort(), ["../tomorrow-jobs.js", "../xero-queue-worker.js"]);
  const allowed = new Set(allowlist());
  const parent = mkdtempSync(join(tmpdir(), "xero-push-"));
  const dir = join(parent, "functions");
  try {
    cpSync(ROOT, dir, {
      recursive: true,
      filter: src => {
        const rel = src.slice(ROOT.length + 1);
        if (!rel) return true;
        return rel !== "node_modules" && !rel.startsWith("node_modules/");
      },
    });
    symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
    const pkgPath = join(dir, "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    pkg.main = "entries/xero-push.js";
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
    const manifest = join(parent, "functions.yaml");
    const child = spawnSync(process.execPath, [join(dir, "node_modules/.bin/firebase-functions"), dir], {
      cwd: dir,
      env: {
        PATH: process.env.PATH || "",
        HOME: process.env.HOME || "/tmp",
        NODE_TEST_CONTEXT: "1",
        FUNCTIONS_CONTROL_API: "true",
        FUNCTIONS_MANIFEST_OUTPUT_PATH: manifest,
      },
      encoding: "utf8",
    });
    assert.equal(child.status, 0, child.stderr || child.stdout);
    const wire = JSON.parse(readFileSync(manifest, "utf8"));
    const secrets = (wire.params || []).filter(spec => spec.type === "secret").map(spec => spec.name).sort();
    assert.deepEqual(secrets, ["XERO_CLIENT_SECRET"]);
    for (const name of secrets) assert.equal(allowed.has(name), true, name);
    assert.deepEqual(Object.keys(wire.endpoints || {}).sort(), ["tomorrowJobsPush", "xeroQueueWorker"]);
    const tomorrowSecrets = wire.endpoints.tomorrowJobsPush.secretEnvironmentVariables || [];
    const xeroSecrets = (wire.endpoints.xeroQueueWorker.secretEnvironmentVariables || []).map(row => row.secret || row.key);
    assert.deepEqual(tomorrowSecrets, []);
    assert.deepEqual(xeroSecrets, ["XERO_CLIENT_SECRET"]);
    const prompts = (wire.params || []).filter(spec => spec.type !== "secret" && spec.default === undefined).map(spec => spec.name);
    assert.deepEqual(prompts, []);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
