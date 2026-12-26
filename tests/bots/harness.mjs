// Local Playwright harness for CallUp functional bots.
// Serves the static app on 127.0.0.1 so firebase-config.js uses the emulator.
// Refuses to run unless Auth and Firestore point at the local demo-heartwood project.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const pw = await import(pathToFileURL(join(fileURLToPath(new URL("../../", import.meta.url)), "cloud/node_modules/playwright-core/index.mjs")).href);
const rules = await import(pathToFileURL(join(fileURLToPath(new URL("../../", import.meta.url)), "cloud/node_modules/@firebase/rules-unit-testing/dist/esm/index.esm.js")).href);
const { chromium } = pw;
const { initializeTestEnvironment } = rules;

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const PROJECT = "demo-heartwood";
export const TODAY = "2026-12-25";
export const DESKTOP = { width: 1280, height: 900 };
export const MOBILE = { width: 390, height: 844 };
export const PASSWORD = "bot-pass-123";

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const LIVE_FIREBASE = /heartwood-9f37f|firebaseio\.com|firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebasestorage\.googleapis\.com/i;

export function assertSafeEmulator() {
  const fsHost = process.env.FIRESTORE_EMULATOR_HOST || "";
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "";
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(fsHost)) {
    throw new Error("Refusing to run: FIRESTORE_EMULATOR_HOST must be a local emulator.");
  }
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(authHost)) {
    throw new Error("Refusing to run: FIREBASE_AUTH_EMULATOR_HOST must be a local emulator.");
  }
  const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || PROJECT;
  if (!/^demo-/.test(project)) {
    throw new Error("Refusing to run: emulator project id must start with demo-.");
  }
}

export function chromePath() {
  return process.env.CHROME_PATH
    || ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"].find(p => existsSync(p))
    || "/usr/bin/google-chrome";
}

export async function startStatic() {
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
      res.writeHead(200, {
        "content-type": TYPES[extname(path)] || "application/octet-stream",
        "cache-control": "no-store",
      });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("missing");
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, origin: `http://127.0.0.1:${port}` };
}

export async function openRulesEnv() {
  assertSafeEmulator();
  return initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(join(ROOT, "cloud/firestore.production.rules"), "utf8") },
  });
}

export async function clearEmulator() {
  assertSafeEmulator();
  const fsHost = process.env.FIRESTORE_EMULATOR_HOST;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  await fetch(`http://${fsHost}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  await fetch(`http://${authHost}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
}

export async function createAuthUser({ uid, email, password = PASSWORD }) {
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
  const made = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer owner" },
    body: JSON.stringify({ email, password, localId: uid, emailVerified: true }),
  });
  if (!made.ok) {
    const text = await made.text();
    if (!/already exists|DUPLICATE/i.test(text)) throw new Error("auth user: " + text);
  }
  return uid;
}

export async function launchBrowser() {
  return chromium.launch({
    executablePath: chromePath(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
}

export async function newPage(browser, { viewport = DESKTOP, today = TODAY } = {}) {
  const context = await browser.newContext({
    viewport,
    geolocation: { latitude: -27.47, longitude: 153.03, accuracy: 12 },
    permissions: ["geolocation"],
    locale: "en-AU",
  });
  await context.addInitScript(day => {
    window.HW_TODAY = day;
    try { localStorage.setItem("hwTsLocConsent", "1"); } catch { /* private mode */ }
  }, today);
  await context.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", ev => {
      window.__cspViolations.push(String(ev.violatedDirective || "") + " " + String(ev.blockedURI || ""));
    });
  });
  const page = await context.newPage();
  const errors = [];
  const liveHits = [];
  page.on("pageerror", err => errors.push(String(err && err.message || err)));
  page.on("console", msg => {
    if (msg.type() === "error") errors.push("console: " + msg.text());
  });
  page.on("requestfailed", req => {
    const fail = req.failure();
    const text = String(fail && fail.errorText || "");
    if (/cors|access-control/i.test(text)) errors.push("cors: " + req.url() + " " + text);
  });
  await page.route("**/*", route => {
    const url = route.request().url();
    if (LIVE_FIREBASE.test(url) && !/127\.0\.0\.1|localhost/.test(url)) {
      liveHits.push(url);
      return route.abort();
    }
    return route.continue();
  });
  page._botErrors = errors;
  page._liveHits = liveHits;
  page._botContext = context;
  return page;
}

export async function cspViolations(page) {
  try {
    return await page.evaluate(() => window.__cspViolations || []);
  } catch {
    return [];
  }
}

export function unexpectedErrors(page) {
  const ignore = [
    /favicon/i,
    /Download the React DevTools/i,
    /net::ERR_FAILED/i,
    /Failed to load resource/i,
    /functions\/unavailable/i,
    /FirebaseError:.*functions/i,
    /installations/i,
    /messaging/i,
    /ResizeObserver/i,
    /chrome-extension/i,
    /Nominatim/i,
    /openstreetmap/i,
    /googleapis\.com\/maps/i,
    /ERR_BLOCKED_BY_CLIENT/i,
  ];
  return (page._botErrors || []).filter(text => !ignore.some(re => re.test(text)));
}

export function assertNoLiveFirebase(page) {
  if (page._liveHits && page._liveHits.length) {
    throw new Error("Blocked a production Firebase request: " + page._liveHits[0]);
  }
}

export async function gotoApp(page, origin, path = "/app/index.html") {
  await page.goto(origin + path, { waitUntil: "domcontentloaded", timeout: 30000 });
}

export async function waitForLogin(page) {
  await page.locator("#login").waitFor({ timeout: 25000 });
}

export async function signIn(page, email, password = PASSWORD) {
  await waitForLogin(page);
  await page.fill("#login input[name=e]", email);
  await page.fill("#login input[name=p]", password);
  await page.click("#login button.primary");
  await page.locator("#logout").waitFor({ timeout: 25000 });
}

export async function signOut(page) {
  const btn = page.locator("#logout");
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await waitForLogin(page);
  }
}

export async function openSignup(page, origin, query = "") {
  await gotoApp(page, origin, "/app/index.html" + query);
  await waitForLogin(page);
  await page.click("#opencreate");
  await page.locator("#signup").waitFor({ timeout: 15000 });
}

export async function fillSignup(page, fields) {
  const form = page.locator("#signup");
  if (fields.region) {
    await form.locator(`input[name=region][value="${fields.region}"]`).check();
    await page.locator("#signup").waitFor();
  }
  await page.fill("#signup input[name=ownerName]", fields.ownerName);
  await page.fill("#signup input[name=ownerEmail]", fields.ownerEmail);
  await page.fill("#signup input[name=password]", fields.password || PASSWORD);
  const trade = fields.trade || "earthworks";
  const box = page.locator(`#signup input[name=trades][value="${trade}"]`);
  if (!(await box.isChecked())) await box.check();
  await page.fill("#signup input[name=name]", fields.name);
  await page.fill("#signup input[name=legalName]", fields.legalName);
  await page.fill("#signup input[name=abn]", fields.abn);
  if (fields.taxRate != null && await page.locator("#signup input[name=taxRate]").count()) {
    await page.fill("#signup input[name=taxRate]", String(fields.taxRate));
  }
  await page.fill("#signup input[name=street]", fields.street);
  await page.fill("#signup input[name=suburb]", fields.suburb);
  await page.selectOption("#signup select[name=state]", fields.state);
  await page.fill("#signup input[name=postcode]", fields.postcode);
  if (fields.phone) await page.fill("#signup input[name=phone]", fields.phone);
  await page.fill("#signup input[name=email]", fields.email);
  await page.fill("#signup input[name=accountsEmail]", fields.accountsEmail || fields.email);
}

export async function submitSignup(page) {
  await page.click("#signup button[type=submit]");
  await page.locator("#logout").waitFor({ timeout: 30000 });
}

const NAV_GROUP = {
  dispatch: "jobs", capacity: "jobs", jobs: "jobs", unscheduled: "jobs", quotes: "jobs",
  completed: "jobs", cleanup: "jobs", myjobs: "jobs", crew: "jobs",
  invoices: "money", claims: "money", timesheet: "money", leave: "money",
  safety: "safety", swms: "safety", prestart: "safety", take5: "safety", compliance: "safety",
};

export async function goAdmin(page, view) {
  await page.locator(".sm-nav, .sm-layout").first().waitFor({ timeout: 20000 });
  if (await page.locator(".sm-burger").isVisible().catch(() => false)) {
    const layout = page.locator(".sm-layout");
    if (!(await layout.evaluate(el => el.classList.contains("navopen")).catch(() => false))) {
      await page.click(".sm-burger");
    }
  }
  const group = NAV_GROUP[view];
  if (group) {
    const head = page.locator(`.sm-gh[data-grp="${group}"]`);
    if (await head.count() && (await head.getAttribute("aria-expanded")) !== "true") await head.click();
  }
  const nav = page.locator(`.sm-nav[data-view="${view}"]`).first();
  await nav.waitFor({ state: "visible", timeout: 10000 });
  await nav.click();
  if (view === "settings") await page.locator("#orgform").waitFor({ timeout: 15000 });
  if (view === "staff") await page.locator("#skilleditor, #skilladd, .inviterow").first().waitFor({ timeout: 15000 });
  if (view === "swms") await page.locator("h1", { hasText: /SWMS|JSA/ }).waitFor({ timeout: 15000 });
}

export async function goCrewTab(page, tab) {
  await page.locator(`[data-tab="${tab}"]`).first().click();
}

export async function createJob(page, job) {
  await goAdmin(page, "jobs");
  await page.locator("#new").click();
  await page.locator("#jf").waitFor({ timeout: 10000 });
  await page.fill("#jf input[name=client]", job.client);
  await page.fill("#jf input[name=address]", job.address);
  if (job.description) await page.fill("#jf textarea[name=description]", job.description);
  await page.selectOption("#jf select[name=type]", job.type || "other");
  if (job.date) await page.fill("#jf input[name=date]", job.date);
  if (job.time) {
    await page.fill("#jf input[name=time]", job.time);
    await page.locator("#jf input[name=time]").dispatchEvent("input");
  }
  if (job.durationHrs != null) await page.fill("#jf input[name=durationHrs]", String(job.durationHrs));
  if (job.po) await page.fill("#jf input[name=po]", job.po);
  if (job.poAmount != null && await page.locator("#jf input[name=poAmount]").count()) {
    await page.fill("#jf input[name=poAmount]", String(job.poAmount));
  }
  if (job.assignName) {
    const box = page.locator("#jf input[name=assigned]").locator(`xpath=ancestor::label[contains(., "${job.assignName}")]`);
    if (await box.count()) await box.locator("input").check();
  }
  await page.click("#jf button[value=save]");
  await page.locator("#dlg").waitFor({ state: "hidden", timeout: 15000 }).catch(async () => {
    const err = await page.locator("#ferr").innerText().catch(() => "");
    throw new Error("Job form did not close" + (err ? ": " + err : ""));
  });
}

export async function openJobByClient(page, client) {
  const row = page.locator("tr.jr, [data-id]").filter({ hasText: client }).first();
  await row.waitFor({ timeout: 15000 });
  await row.click();
  await page.locator("#dlg[open] #jf, dialog[open] #jf").first().waitFor({ timeout: 10000 });
}

export async function pageText(page) {
  return page.locator("body").innerText();
}

export function moneyLeak(text) {
  const hits = [];
  const patterns = [
    /\$\s?\d/,
    /\bjobMoney\b/i,
    /\bpoAmount\b/,
    /\binvoiceAmount\b/,
    /\bquoteAmount\b/,
    /\bex GST\b/i,
    /\binc GST\b/i,
    /\bplus sales tax\b/i,
    /\bwith sales tax\b/i,
    /\bQuote rates\b/i,
    /\bA\$\d/,
  ];
  for (const re of patterns) {
    if (re.test(text)) hits.push(String(re));
  }
  return hits;
}

export const TINY_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==",
  "base64",
);

export async function attachPhoto(page) {
  const chooserPromise = page.waitForEvent("filechooser", { timeout: 8000 });
  await page.locator("#emailph").first().click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "site.jpg", mimeType: "image/jpeg", buffer: TINY_JPEG });
}

export async function completeTake5IfShown(page) {
  const form = page.locator("#take5form");
  try { await form.waitFor({ timeout: 4000 }); } catch { return false; }
  for (const name of ["stop", "look", "assess", "control", "proceed"]) {
    await form.locator(`input[name="${name}"]`).check();
  }
  await form.locator("textarea[name=note]").fill("Site clear. Spotter in place.");
  await form.locator("button[type=submit]").click();
  await form.waitFor({ state: "detached", timeout: 15000 });
  return true;
}

export async function closeContext(page) {
  try { await page._botContext.close(); } catch { /* already closed */ }
}
