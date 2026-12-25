// Bot 5 — Price isolation, security and edge cases.
import assert from "node:assert/strict";
import {
  DESKTOP, MOBILE, closeContext, goAdmin, goCrewTab, gotoApp, moneyLeak,
  newPage, openJobByClient, openSignup, pageText, signIn, unexpectedErrors, waitForLogin,
} from "./harness.mjs";
import { seedAuCrewWorld } from "./seed.mjs";

export async function runBot5({ browser, origin, env }) {
  await seedAuCrewWorld(env);
  await crewNeverSeesPrices(browser, origin);
  await officeSeesMoney(browser, origin);
  await edgeCases(browser, origin);
}

async function crewNeverSeesPrices(browser, origin) {
  const page = await newPage(browser, { viewport: MOBILE });
  try {
    await gotoApp(page, origin);
    await signIn(page, "sam@riverbend.test");
    const routes = ["today", "week", "photos", "more"];
    for (const tab of routes) {
      await goCrewTab(page, tab);
      await page.waitForTimeout(300);
      const text = await pageText(page);
      const html = await page.content();
      const leaks = moneyLeak(text);
      assert.equal(leaks.length, 0, `crew ${tab} showed prices: ${leaks.join(", ")}\n${text.slice(0, 400)}`);
      assert.doesNotMatch(html, /jobMoney/);
      assert.doesNotMatch(text, /1450|1,450/);
    }
    await goCrewTab(page, "today");
    await page.locator(".next-stop .ns-title").click();
    await page.locator(".det-body, .job-actions").first().waitFor({ timeout: 15000 });
    const job = await pageText(page);
    assert.equal(moneyLeak(job).length, 0, "crew job detail leaked a price:\n" + job.slice(0, 500));
    assert.doesNotMatch(job, /1450|1,450|PO value|Quote this job/i);
    assert.match(job, /Gate code on the board|Site clean/i);
    const notes = await page.locator(".det-body, .diary, .mcard").allInnerTexts();
    assert.doesNotMatch(notes.join("\n"), /\$\s?\d|1450/);
    const quotes = page.locator("[data-go=quotes]");
    if (await quotes.count()) {
      throw new Error("crew More menu offered Quotes");
    }
    const errs = unexpectedErrors(page);
    assert.equal(errs.length, 0, "Bot 5 crew errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(page);
  }
}

async function officeSeesMoney(browser, origin) {
  const page = await newPage(browser, { viewport: DESKTOP });
  try {
    await gotoApp(page, origin);
    await signIn(page, "owner@riverbend.test");
    await goAdmin(page, "jobs");
    await openJobByClient(page, "Sample Homes");
    const card = await page.locator("#jf").innerText();
    assert.match(card, /PO value|1450|1,450|GST/);
    await page.locator("#jf button[value=cancel]").first().click();
    const errs = unexpectedErrors(page);
    assert.equal(errs.length, 0, "Bot 5 office money errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(page);
  }
}

async function edgeCases(browser, origin) {
  const page = await newPage(browser, { viewport: DESKTOP });
  try {
    await gotoApp(page, origin);
    await waitForLogin(page);
    await page.click("#login button.primary");
    const stillLogin = await page.locator("#login").count();
    assert.equal(stillLogin, 1);
    const valid = await page.locator("#login").evaluate(form => form.checkValidity());
    assert.equal(valid, false);

    await openSignup(page, origin);
    await page.click("#signup button[type=submit]");
    const signupErr = await page.locator("#signuperr").innerText();
    assert.match(signupErr, /Check the|Enter|Choose|ABN|password/i);

    await page.click("#signupback");
    await signIn(page, "owner@riverbend.test");

    const views = ["home", "jobs", "dispatch", "quotes", "invoices", "timesheet", "swms", "compliance", "staff", "settings"];
    for (let i = 0; i < 3; i++) {
      for (const view of views) {
        await goAdmin(page, view);
        await page.waitForTimeout(80);
      }
    }
    await goAdmin(page, "jobs");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#logout").waitFor({ timeout: 20000 });
    assert.match(await pageText(page), /Riverbend Civil|Jobs|Home|Sample Homes/);

    await goAdmin(page, "jobs");
    const jobs = await pageText(page);
    if (!/Sample Homes/.test(jobs)) {
      assert.match(jobs, /No jobs|Jobs/);
    }

    const errs = unexpectedErrors(page);
    assert.equal(errs.length, 0, "Bot 5 edge-case errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(page);
  }
}
