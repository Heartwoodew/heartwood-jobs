// Playwright coverage for the first-5 launch promo against local emulators only.
// The Functions emulator cannot load index.js here because that file has a
// top-level await for adminMailAlert. Signup still goes through the real UI.
// The claim uses the same Admin SDK transaction as claimLaunchPromo.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import {
  PASSWORD, ROOT, assertSafeEmulator, clearEmulator, fillSignup, goAdmin, launchBrowser,
  openRulesEnv, openSignup, signOut, submitSignup,
} from "./bots/harness.mjs";
import { claimLaunchPromo } from "../cloud/functions/billing/launch-promo.js";

const PROJECT = "demo-heartwood";
const require = createRequire(join(ROOT, "cloud/functions/package.json"));
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");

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

async function startFixedStatic() {
  const { createServer } = await import("node:http");
  const { readFile } = await import("node:fs/promises");
  const { extname, normalize } = await import("node:path");
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json" };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/app/index.html";
    const path = normalize(join(ROOT, pathname));
    if (!path.startsWith(ROOT)) {
      res.writeHead(403);
      return res.end();
    }
    try {
      const body = await readFile(path);
      res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream", "cache-control": "no-store" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("missing");
    }
  });
  await new Promise((resolve, reject) => {
    server.listen(5173, "127.0.0.1", resolve);
    server.on("error", reject);
  });
  return { server, origin: "http://127.0.0.1:5173" };
}

async function companyByName(env, name) {
  let found = null;
  await env.withSecurityRulesDisabled(async ctx => {
    const { collection, getDocs } = await import(pathToFileURL(join(ROOT, "cloud/node_modules/firebase/firestore/dist/esm/index.esm.js")).href);
    const snap = await getDocs(collection(ctx.firestore(), "companies"));
    const row = snap.docs.find(d => (d.data() || {}).name === name);
    found = row ? { id: row.id, ...row.data() } : null;
  });
  return found;
}

function daysBetween(company) {
  const start = company.signedUpAt && company.signedUpAt.toMillis ? company.signedUpAt.toMillis() : new Date(company.signedUpAt).getTime();
  const end = company.trialEndsAt && company.trialEndsAt.toMillis ? company.trialEndsAt.toMillis() : new Date(company.trialEndsAt).getTime();
  return (end - start) / 86400000;
}

const started = await ensureEmulators();
await clearEmulator();
if (!getApps().length) initializeApp({ projectId: PROJECT });
const adminDb = getFirestore();
const env = await openRulesEnv();
const { server, origin } = await startFixedStatic();
const browser = await launchBrowser();

const signups = [
  { region: "AU", name: "Founding Alpha", email: "alpha@founding.test", abn: "51 824 753 556", state: "QLD", postcode: "4000", suburb: "Brisbane" },
  { region: "US", name: "Founding Bravo", email: "bravo@founding.test", abn: "", state: "TX", postcode: "78701", suburb: "Austin" },
  { region: "AU", name: "Founding Charlie", email: "charlie@founding.test", abn: "51 824 753 556", state: "QLD", postcode: "4000", suburb: "Brisbane" },
  { region: "US", name: "Founding Delta", email: "delta@founding.test", abn: "", state: "TX", postcode: "78701", suburb: "Austin" },
  { region: "AU", name: "Founding Echo", email: "echo@founding.test", abn: "51 824 753 556", state: "QLD", postcode: "4000", suburb: "Brisbane" },
  { region: "US", name: "Founding Foxtrot", email: "foxtrot@founding.test", abn: "", state: "TX", postcode: "78701", suburb: "Austin" },
];

try {
  for (let i = 0; i < signups.length; i++) {
    const row = signups[i];
    const page = await (await import("./bots/harness.mjs")).newPage(browser);
    await openSignup(page, origin, row.region === "US" ? "?region=US" : "");
    const text = await page.locator("#signup").innerText();
    if (i < 5) assert.match(text, /first 5 companies get 6 months free/);
    else {
      assert.match(text, /14-day trial/);
      assert.doesNotMatch(text, /6 months free/);
    }
    await fillSignup(page, {
      region: row.region,
      ownerName: "Owner " + row.name,
      ownerEmail: row.email,
      password: PASSWORD,
      name: row.name,
      legalName: row.name + (row.region === "US" ? " LLC" : " Pty Ltd"),
      abn: row.abn,
      street: "1 Yard Street",
      suburb: row.suburb,
      state: row.state,
      postcode: row.postcode,
      phone: row.region === "US" ? "5125550100" : "0730001000",
      email: row.email.replace("@", ".office@"),
    });
    await submitSignup(page);
    await page.locator(".sm-layout").waitFor({ timeout: 20000 });
    let company = await companyByName(env, row.name);
    assert.ok(company, row.name + " saved");
    const claimed = await claimLaunchPromo({
      db: adminDb,
      uid: company.ownerUid,
      companyId: company.id,
      now: Date.now(),
      timestampFromMillis: ms => Timestamp.fromMillis(ms),
    });
    company = await companyByName(env, row.name);
    const days = daysBetween(company);
    if (i < 5) {
      assert.equal(claimed.claimed, true, row.name + " claimed");
      assert.equal(company.launchPromo && company.launchPromo.slot, i + 1, row.name + " slot");
      assert.ok(days > 179 && days < 181, row.name + " should have 6 months free, got " + days);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator(".sm-layout").waitFor({ timeout: 20000 });
      await goAdmin(page, "settings");
      const settings = await page.locator("body").innerText();
      assert.match(settings, /6 months free — Founding Crew promo/);
      if (row.region === "US") assert.doesNotMatch(settings, /\+ GST/);
      else assert.match(settings, /GST/);
    } else {
      assert.equal(claimed.claimed, false);
      assert.equal(company.launchPromo, undefined);
      assert.ok(days > 13 && days < 15, "signup 6 should keep the 14-day trial, got " + days);
      await goAdmin(page, "settings");
      const settings = await page.locator("body").innerText();
      assert.doesNotMatch(settings, /Founding Crew promo/);
      assert.match(settings, /14 days/);
    }
    await signOut(page);
    await page.context().close();
  }
  console.log("Launch promo Playwright checks passed.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
  await env.cleanup().catch(() => {});
  if (started) started.kill("SIGTERM");
}
