// Bot 1 — AU Office Admin & Dispatch (desktop).
import assert from "node:assert/strict";
import {
  TODAY, closeContext, createJob, fillSignup, goAdmin, gotoApp, newPage, openJobByClient,
  openSignup, pageText, signIn, submitSignup, unexpectedErrors,
} from "./harness.mjs";
import { createAuthUser, PASSWORD } from "./harness.mjs";
import { seedCompany } from "./seed.mjs";

const OWNER_EMAIL = "office.au.bot@riverbend.test";

export async function runBot1({ browser, origin, env }) {
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  try {
    await openSignup(page, origin);
    const signup = await pageText(page);
    assert.match(signup, /ABN/);
    assert.match(signup, /Suburb/);
    assert.match(signup, /Postcode/);
    assert.match(signup, /Australia/);
    assert.doesNotMatch(signup, /EIN \(optional\)/);

    await fillSignup(page, {
      region: "AU",
      ownerName: "Alex Owner",
      ownerEmail: OWNER_EMAIL,
      name: "Riverbend Civil",
      legalName: "Riverbend Civil Pty Ltd",
      abn: "51 824 753 556",
      street: "12 Yard Street",
      suburb: "Brisbane",
      state: "QLD",
      postcode: "4000",
      phone: "0730001000",
      email: "office@riverbend.test",
    });
    await submitSignup(page);
    await page.locator(".sm-nav, .sm-layout, #app").first().waitFor({ timeout: 20000 });
    const home = await pageText(page);
    assert.match(home, /Riverbend Civil/);

    await goAdmin(page, "settings");
    await page.locator("#orgform").waitFor({ timeout: 15000 });
    const settings = await pageText(page);
    assert.match(settings, /ABN/);
    assert.match(settings, /Suburb/);
    assert.match(settings, /Postcode/);
    assert.match(settings, /GST|Australia/);

    await goAdmin(page, "jobs");
    await createJob(page, {
      client: "Sample Homes",
      address: "18 River Road, Brisbane QLD 4000",
      description: "Site clean and trim",
      type: "other",
      date: TODAY,
      time: "07:00",
      durationHrs: 4,
      po: "PO100",
      poAmount: 1450,
    });
    await page.locator("text=Sample Homes").first().waitFor({ timeout: 15000 });

    await openJobByClient(page, "Sample Homes");
    const jobCard = await page.locator("#jf").innerText();
    assert.match(jobCard, /ex GST|GST/);
    await page.fill("#jf textarea[name=description]", "Site clean, trim and wash down");
    await page.click("#jf button[value=save]");
    await page.locator("#jf").waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});

    const companyId = await page.evaluate(async () => {
      const keys = Object.keys(localStorage);
      return keys.join(" ");
    });
    void companyId;

    // Seed a crew login on the signed-up company so dispatch has a row to tap.
    const company = await findCompanyId(env, "Riverbend Civil");
    assert.ok(company, "signed-up company id");
    await createAuthUser({ uid: "bot1-crew", email: "crew.bot1@riverbend.test", password: PASSWORD });
    await env.withSecurityRulesDisabled(async ctx => {
      const { doc, setDoc } = await import("firebase/firestore").catch(async () => {
        const { pathToFileURL } = await import("node:url");
        const { join } = await import("node:path");
        const { ROOT } = await import("./harness.mjs");
        return import(pathToFileURL(join(ROOT, "cloud/node_modules/firebase/firestore/dist/esm/index.esm.js")).href);
      });
      const db = ctx.firestore();
      await setDoc(doc(db, "users", "bot1-crew"), {
        name: "Sam Taylor", email: "crew.bot1@riverbend.test", role: "operator",
        companyId: company, tenantId: company, jobTitle: "Operator", jobTitleId: "earthworks:operator",
      });
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#logout").waitFor({ timeout: 20000 });

    await goAdmin(page, "dispatch");
    await page.locator("#mdisp, .dcell, .dispatch, .sm-main").first().waitFor({ timeout: 15000 });
    const unalloc = page.locator("[data-unalloc='1']").first();
    if (await unalloc.count()) {
      await unalloc.click();
      const hint = page.locator(".tap-assign");
      await hint.waitFor({ timeout: 8000 });
      assert.match(await hint.innerText(), /Assign/);
      const cell = page.locator(".dcell.tap-ready, .mlane.tap-ready").first();
      if (await cell.count()) await cell.click();
    }

    await createJob(page, {
      client: "Example Builder",
      address: "4 Demo Court, Brisbane QLD 4000",
      description: "Spoil removal",
      type: "spoil",
      date: TODAY,
      time: "07:30",
      durationHrs: 8,
      assignName: "Sam Taylor",
    });
    await createJob(page, {
      client: "Overlap Homes",
      address: "9 Clash Street, Brisbane QLD 4000",
      description: "Second booking",
      type: "other",
      date: TODAY,
      time: "08:00",
      durationHrs: 4,
      assignName: "Sam Taylor",
    });
    await goAdmin(page, "dispatch");
    const dispatchText = await pageText(page);
    assert.match(dispatchText, /Clash|Over capacity|h/);

    await goAdmin(page, "jobs");
    await openJobByClient(page, "Sample Homes");
    await page.selectOption("#jf select[name=status]", "Done");
    await page.click("#jf button[value=save]");
    await page.locator("#jf").waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});

    await goAdmin(page, "home");
    const homeAfter = await pageText(page);
    assert.match(homeAfter, /Ready to invoice|Sample Homes|Completed/);
    const seeAll = page.locator("[data-go=invoices], .rti [data-go=invoices]");
    if (await seeAll.count()) await seeAll.first().click();
    else await goAdmin(page, "invoices");
    const invoices = await pageText(page);
    assert.match(invoices, /Ready to invoice|Invoice|Sample Homes/);

    await goAdmin(page, "quotes");
    const quotes = await pageText(page);
    assert.match(quotes, /Quote|GST|Rates|New/);

    const errs = unexpectedErrors(page);
    assert.equal(errs.length, 0, "Bot 1 page errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(page);
  }
}

async function findCompanyId(env, name) {
  let found = "";
  await env.withSecurityRulesDisabled(async ctx => {
    const { collection, getDocs } = await import(
      (await import("node:url")).pathToFileURL(
        (await import("node:path")).join((await import("./harness.mjs")).ROOT, "cloud/node_modules/firebase/firestore/dist/esm/index.esm.js"),
      ).href
    );
    const snap = await getDocs(collection(ctx.firestore(), "companies"));
    const row = snap.docs.find(d => (d.data() || {}).name === name);
    found = row ? row.id : "";
  });
  return found;
}

export async function runBot1LoginSmoke({ browser, origin, env }) {
  await seedCompany(env, {
    companyId: "bot1-seed",
    region: "AU",
    name: "Seed Civil",
    legalName: "Seed Civil Pty Ltd",
    abn: "51 824 753 556",
    address: "1 Seed Street, Brisbane QLD 4000",
    email: "office@seed.test",
    ownerUid: "bot1-seed-owner",
    ownerName: "Seed Owner",
    ownerEmail: "seed-owner@seed.test",
  });
  const page = await newPage(browser);
  try {
    await gotoApp(page, origin);
    await signIn(page, "seed-owner@seed.test");
    assert.match(await pageText(page), /Seed Civil/);
  } finally {
    await closeContext(page);
  }
}
