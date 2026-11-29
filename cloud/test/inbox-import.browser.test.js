// UI check against the preview stub. No live Firebase project.
// Inbox is back for Heartwood office only. Crew do not see it. Job email stays.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUT = "/opt/cursor/artifacts";
const TYPES = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png",
  ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json",
};

function start() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const path = normalize(join(ROOT, decodeURIComponent(url.pathname)));
    if (!path.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    try {
      const body = await readFile(path);
      res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("missing");
    }
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

test("Inbox is visible to admin and supervisor, hidden from crew, and Job email stays", async () => {
  const server = await start();
  const { port } = server.address();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on("pageerror", err => errors.push(String(err)));
    await page.goto(`http://127.0.0.1:${port}/tests/phone-preview.html?role=admin&open=inbox`, { waitUntil: "domcontentloaded" });
    await page.locator(".sm-layout, .home").first().waitFor({ timeout: 15000 });
    await page.locator('[data-view="inbox"].on, .ilist').first().waitFor({ timeout: 8000 });
    const admin = await page.evaluate(() => ({
      nav: document.querySelectorAll('[data-view="inbox"]').length,
      badge: (document.querySelector('[data-view="inbox"] .nbadge') || {}).textContent || "",
      subject: document.body.innerText.includes("Purchase order J123456"),
      sender: document.body.innerText.includes("Pat"),
      price: ((document.querySelector(".isnip") || {}).innerText || "").includes("$"),
      create: document.querySelectorAll("[data-inew]").length,
      dismiss: document.querySelectorAll("[data-idismiss]").length,
      job: document.body.innerText.includes("Job #2401"),
      old: document.body.innerText.includes("Old read mail"),
      reply: document.body.innerText.includes("Reply"),
    }));
    assert.ok(admin.nav >= 1, "admin has an Inbox nav item");
    assert.equal(admin.badge, "1");
    assert.equal(admin.subject, true);
    assert.equal(admin.sender, true);
    assert.equal(admin.price, false, "snippet prices are stripped");
    assert.equal(admin.create, 1);
    assert.equal(admin.dismiss, 1);
    assert.equal(admin.job, true);
    assert.equal(admin.old, false, "a read email older than 30 days stays off the list");
    assert.equal(admin.reply, false);
    assert.ok(await page.locator('[data-view="forward"]').count() >= 1, "admin still has Job email");
    await page.locator("[data-inew]").click();
    await page.locator("#jf").waitFor({ timeout: 8000 });
    const prefill = await page.evaluate(() => {
      const f = document.querySelector("#jf");
      return {
        client: f.client.value,
        address: f.address.value,
        po: f.po.value,
        date: f.date.value,
        note: document.body.innerText.includes("Nothing is created until you save"),
      };
    });
    assert.match(prefill.client, /Orbit/);
    assert.match(prefill.address, /Wattle/);
    assert.match(prefill.po, /123456/);
    assert.equal(prefill.note, true);
    await mkdir(OUT, { recursive: true }).catch(() => {});
    await page.screenshot({ path: join(OUT, "inbox-admin.png"), fullPage: true }).catch(() => {});

    const staff = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await staff.goto(`http://127.0.0.1:${port}/tests/phone-preview.html?role=operator&open=inbox`, { waitUntil: "domcontentloaded" });
    await staff.locator(".mob").waitFor({ timeout: 15000 });
    await staff.locator('[data-tab="more"]').click();
    await staff.locator(".mob-menu").waitFor({ timeout: 8000 });
    assert.equal(await staff.locator('[data-go="inbox"]').count(), 0, "crew have no Inbox");
    assert.equal(await staff.locator("[data-inew]").count(), 0);
    await staff.screenshot({ path: join(OUT, "inbox-hidden-staff.png") }).catch(() => {});

    const sup = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await sup.goto(`http://127.0.0.1:${port}/tests/phone-preview.html?role=supervisor&open=inbox`, { waitUntil: "domcontentloaded" });
    await sup.locator(".mob").waitFor({ timeout: 15000 });
    await sup.locator(".ilist, [data-inew]").first().waitFor({ timeout: 8000 });
    assert.ok(await sup.locator("[data-inew]").count() >= 1, "supervisor sees Create job");
    assert.ok(await sup.locator('[data-go="forward"]').count() >= 1 || await sup.locator('[data-tab="more"]').count() >= 1, "supervisor still has the rest of the app");
    await sup.screenshot({ path: join(OUT, "inbox-supervisor.png"), fullPage: true }).catch(() => {});
    assert.equal(errors.length, 0, errors.join("\n"));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
