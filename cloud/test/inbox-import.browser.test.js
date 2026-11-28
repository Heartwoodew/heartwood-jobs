// UI check against the preview stub. No live Firebase project.
// Inbox was removed from the app; this confirms it is gone for every role and Job email stays.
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

async function noInbox(page) {
  const counts = await page.evaluate(() => ({
    view: document.querySelectorAll('[data-view="inbox"]').length,
    go: document.querySelectorAll('[data-go="inbox"]').length,
    importBtn: document.querySelectorAll("[data-iimport]").length,
    title: document.body.innerText.includes("Import as job") || document.body.innerText.includes("Import builder emails"),
  }));
  assert.equal(counts.view, 0, "no Inbox nav item");
  assert.equal(counts.go, 0, "no Inbox link");
  assert.equal(counts.importBtn, 0, "no Import as job");
  assert.equal(counts.title, false, "no import copy");
}

test("Inbox is gone for admin, supervisor and staff, and Job email stays", async () => {
  const server = await start();
  const { port } = server.address();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on("pageerror", err => errors.push(String(err)));
    await page.goto(`http://127.0.0.1:${port}/tests/phone-preview.html?role=admin&open=inbox`, { waitUntil: "domcontentloaded" });
    await page.locator(".sm-layout, .home").first().waitFor({ timeout: 15000 });
    await noInbox(page);
    assert.ok(await page.locator('[data-view="forward"]').count() >= 1, "admin still has Job email");
    await mkdir(OUT, { recursive: true }).catch(() => {});
    await page.screenshot({ path: join(OUT, "inbox-removed-admin.png"), fullPage: true }).catch(() => {});

    const staff = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await staff.goto(`http://127.0.0.1:${port}/tests/phone-preview.html?role=operator&open=inbox`, { waitUntil: "domcontentloaded" });
    await staff.locator(".mob").waitFor({ timeout: 15000 });
    await staff.locator('[data-tab="more"]').click();
    await staff.locator(".mob-menu").waitFor({ timeout: 8000 });
    await noInbox(staff);
    await staff.screenshot({ path: join(OUT, "inbox-removed-staff.png") }).catch(() => {});

    const sup = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await sup.goto(`http://127.0.0.1:${port}/tests/phone-preview.html?role=supervisor&open=inbox`, { waitUntil: "domcontentloaded" });
    await sup.locator(".mob").waitFor({ timeout: 15000 });
    await sup.locator('[data-tab="more"]').click();
    await sup.locator(".mob-menu").waitFor({ timeout: 8000 });
    await noInbox(sup);
    assert.ok(await sup.locator('[data-go="forward"]').count() >= 1, "supervisor still has Job email");
    await sup.screenshot({ path: join(OUT, "inbox-removed-supervisor.png"), fullPage: true }).catch(() => {});
    assert.equal(errors.length, 0, errors.join("\n"));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
