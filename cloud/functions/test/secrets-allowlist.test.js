// Source analysis asks Secret Manager for every defineSecret registered while
// index.js loads. A secret that is not on the allowlist fails this test, which
// is the same set a non-interactive deploy would demand.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
