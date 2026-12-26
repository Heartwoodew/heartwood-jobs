// Start local demo emulators if needed, then run one or all CallUp Playwright bots.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  PROJECT, ROOT, assertSafeEmulator, clearEmulator, launchBrowser, openRulesEnv, startStatic,
} from "./harness.mjs";
import { runBot1 } from "./bot1-au-office.mjs";
import { runBot2 } from "./bot2-us-region.mjs";
import { runBot3 } from "./bot3-crew-mobile.mjs";
import { runBot4 } from "./bot4-safety-timesheets.mjs";
import { runBot5 } from "./bot5-price-security.mjs";
import { runBot6 } from "./bot6-new-user.mjs";
import { runBot7 } from "./bot7-truck-hazard.mjs";

const BOTS = {
  bot1: { name: "Bot 1 — AU Office Admin & Dispatch", run: runBot1 },
  bot2: { name: "Bot 2 — US Owner & Region Mode", run: runBot2 },
  bot3: { name: "Bot 3 — Field Crew Operator", run: runBot3 },
  bot4: { name: "Bot 4 — Safety, Compliance & Timesheets", run: runBot4 },
  bot5: { name: "Bot 5 — Price isolation, security, edge cases", run: runBot5 },
  bot6: { name: "Bot 6 — New-user signup, onboarding, first job", run: runBot6 },
  bot7: { name: "Bot 7 — Truck hazard routing", run: runBot7 },
};

const which = (process.argv[2] || "all").toLowerCase();
const selected = which === "all" ? Object.keys(BOTS) : [which.replace(/^test:/, "")];
for (const id of selected) {
  if (!BOTS[id]) {
    console.error("Unknown bot. Use bot1, bot2, bot3, bot4, bot5, bot6, bot7, or all.");
    process.exit(2);
  }
}

async function portOpen(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    return res.status > 0;
  } catch {
    return false;
  }
}

async function waitFor(port, label, ms = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await portOpen(port)) return;
    await sleep(400);
  }
  throw new Error(label + " did not start on port " + port);
}

async function ensureEmulators() {
  process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
  process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
  process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= "127.0.0.1:9199";
  process.env.GCLOUD_PROJECT = PROJECT;
  process.env.GOOGLE_CLOUD_PROJECT = PROJECT;
  if (await portOpen(8080) && await portOpen(9099)) {
    assertSafeEmulator();
    return null;
  }
  const bin = join(ROOT, "cloud/node_modules/.bin/firebase");
  if (!existsSync(bin)) throw new Error("Install cloud dependencies first: npm --prefix cloud install");
  const child = spawn(bin, [
    "emulators:start",
    "--only", "auth,firestore,storage",
    "--project", PROJECT,
    "--config", "firebase.bots.json",
  ], {
    cwd: join(ROOT, "cloud"),
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GCLOUD_PROJECT: PROJECT },
  });
  child.stdout.on("data", chunk => process.stdout.write(chunk));
  child.stderr.on("data", chunk => process.stderr.write(chunk));
  await waitFor(8080, "Firestore emulator");
  await waitFor(9099, "Auth emulator");
  assertSafeEmulator();
  return child;
}

const started = await ensureEmulators();
const env = await openRulesEnv();
const { server, origin } = await startStatic();
const browser = await launchBrowser();
let failed = 0;
try {
  for (const id of selected) {
    const bot = BOTS[id];
    process.stdout.write(`\n== ${bot.name} ==\n`);
    await clearEmulator();
    try {
      await bot.run({ browser, origin, env });
      process.stdout.write(`PASS ${bot.name}\n`);
    } catch (err) {
      failed += 1;
      process.stderr.write(`FAIL ${bot.name}\n${err && err.stack || err}\n`);
    }
  }
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
  await env.cleanup().catch(() => {});
  if (started) started.kill("SIGTERM");
}

if (failed) {
  console.error(`\n${failed} bot(s) failed.`);
  process.exit(1);
}
console.log("\nAll selected bots passed.");
