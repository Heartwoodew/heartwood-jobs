// Bot 7 — truck profile, hazard pins and alternative route switching.
// Routing, Overpass and elevation calls are mocked. No live routers.
import assert from "node:assert/strict";
import {
  TODAY, goAdmin, newPage, signIn, unexpectedErrors,
} from "./harness.mjs";
import { seedCompany } from "./seed.mjs";

const COMPANY = "haul-civil";
const OWNER = "owner@haul.test";

function geo(lat, lng, address) {
  return { lat, lng, query: address, source: "geocode" };
}

async function mockRouters(page) {
  await page.route("**/router.project-osrm.org/**", async route => {
    const url = route.request().url();
    const coords = decodeURIComponent(url.split("/driving/")[1] || "").split("?")[0];
    const points = coords.split(";").map(pair => {
      const [lng, lat] = pair.split(",").map(Number);
      return [lng, lat];
    }).filter(pair => pair.every(Number.isFinite));
    const start = points[0] || [153.02, -27.47];
    const end = points[points.length - 1] || [153.04, -27.49];
    const mid = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        code: "Ok",
        routes: [
          {
            distance: 5400,
            duration: 620,
            geometry: { type: "LineString", coordinates: [start, [mid[0] + 0.004, mid[1] - 0.003], end] },
          },
          {
            distance: 8100,
            duration: 780,
            geometry: { type: "LineString", coordinates: [start, [mid[0] - 0.001, mid[1] + 0.001], end] },
          },
        ],
      }),
    });
  });
  await page.route("**/overpass-api.de/**", async route => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        elements: [
          { type: "way", id: 101, lat: -27.478, lon: 153.028, tags: { maxheight: "3.8", name: "Creek overpass", highway: "residential", surface: "gravel" } },
          { type: "way", id: 102, lat: -27.472, lon: 153.022, tags: { highway: "primary", surface: "asphalt" } },
        ],
      }),
    });
  });
  await page.route("**/overpass.kumi.systems/**", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ elements: [] }),
  }));
  await page.route("**/api.open-meteo.com/v1/elevation**", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ elevation: [18, 19, 21, 20, 18] }),
  }));
  await page.route("**/nominatim.openstreetmap.org/**", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify([{ lat: "-27.4700", lon: "153.0200", display_name: "12 Yard Street, Brisbane" }]),
  }));
  await page.route("**/spatial-gis.information.qld.gov.au/**", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ features: [], candidates: [] }),
  }));
  await page.route("**/router.hereapi.com/**", route => route.abort());
}

export async function runBot7({ browser, origin, env }) {
  await seedCompany(env, {
    companyId: COMPANY,
    region: "AU",
    name: "Haul Civil",
    legalName: "Haul Civil Pty Ltd",
    abn: "51 824 753 556",
    address: "12 Yard Street, Brisbane QLD 4000",
    addressParts: { street: "12 Yard Street", suburb: "Brisbane", state: "QLD", postcode: "4000" },
    phone: "07 3000 2000",
    email: "office@haul.test",
    ownerUid: "haul-owner",
    ownerName: "Alex Owner",
    ownerEmail: OWNER,
    jobs: [
      {
        id: "haul-job-1",
        client: "North Yard",
        address: "18 River Road, Brisbane QLD 4000",
        description: "Plant float",
        date: TODAY,
        assigned: ["haul-owner"],
        assignedNames: ["Alex Owner"],
        geo: geo(-27.468, 153.018, "18 River Road, Brisbane QLD 4000"),
        money: { invoiceAmount: 2200, poAmount: 2200 },
      },
      {
        id: "haul-job-2",
        client: "South Cut",
        address: "40 Quarry Road, Brisbane QLD 4000",
        description: "Spoil cart",
        date: TODAY,
        assigned: ["haul-owner"],
        assignedNames: ["Alex Owner"],
        geo: geo(-27.492, 153.041, "40 Quarry Road, Brisbane QLD 4000"),
        money: { invoiceAmount: 1800, poAmount: 1800 },
      },
    ],
  });

  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  try {
    await mockRouters(page);
    await page.goto(origin + "/app/index.html", { waitUntil: "domcontentloaded" });
    await signIn(page, OWNER);
    await goAdmin(page, "dispatch");
    const routeBtn = page.locator(`[data-best-day="${TODAY}"]`);
    await routeBtn.waitFor({ timeout: 20000 });
    await routeBtn.click();
    await page.locator("#bestov").waitFor({ timeout: 20000 });
    await page.locator("#bestvehpreset").waitFor({ timeout: 20000 });
    await page.selectOption("#bestvehpreset", "rigid-tag");
    await page.locator("#bestvehsummary").filter({ hasText: "4.1 m" }).waitFor({ timeout: 15000 });
    await page.locator(".hazard-card").first().waitFor({ timeout: 30000 });
    const sheet = await page.locator("#bestov").innerText();
    assert.match(sheet, /Truck & trailer|Rigid \+ Tag Trailer/);
    assert.match(sheet, /Easiest path|Fastest|Alternative/);
    assert.match(sheet, /\/100/);
    assert.match(sheet, /Easiest for rig/);
    assert.match(sheet, /Fastest clear/);
    assert.match(sheet, /posted signs/);
    assert.match(sheet, /Low bridge|3\.8 m|Clearance/);
    assert.doesNotMatch(sheet, /\$|invoiceAmount|jobMoney|2200|1800/);
    const cards = page.locator(".hazard-card");
    assert.ok(await cards.count() >= 1);
    if (await cards.count() > 1) {
      await cards.nth(1).click();
      await page.locator(".hazard-card.on").waitFor({ timeout: 10000 });
    }
    await page.locator("[data-route-pref=fastest]").click();
    await page.locator("[data-route-pref=fastest].on").waitFor({ timeout: 10000 });
    const pins = page.locator(".hazard-pin");
    if (await pins.count()) {
      await pins.first().click({ force: true });
      const popup = await page.locator(".leaflet-popup").innerText().catch(() => "");
      if (popup) assert.match(popup, /bridge|Clearance|vehicle|3\.8|4\.1|Hazard|grade|turn|Unsealed|surface/i);
    }
    const errors = unexpectedErrors(page).filter(text => !/overpass|osrm|open-meteo|hereapi|leaflet|tile\.openstreetmap/i.test(text));
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
}
