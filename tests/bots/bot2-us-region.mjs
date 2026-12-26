// Bot 2 — US Owner & Region Mode (desktop + mobile).
import assert from "node:assert/strict";
import {
  DESKTOP, MOBILE, closeContext, fillSignup, goAdmin, gotoApp, newPage,
  openSignup, pageText, signIn, submitSignup, unexpectedErrors,
} from "./harness.mjs";
import { seedLegacyAuWorld, seedUsWorld } from "./seed.mjs";

async function typeField(page, selector, value) {
  await page.locator(selector).evaluate((el, next) => {
    el.focus();
    el.value = next;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, String(value));
}

export async function runBot2({ browser, origin, env }) {
  await signupUs(browser, origin, DESKTOP);
  await signupUs(browser, origin, MOBILE);
  await switchRegions(browser, origin, env);
  await legacyDefaultsToAu(browser, origin, env);
}

async function signupUs(browser, origin, viewport) {
  const page = await newPage(browser, { viewport });
  try {
    await openSignup(page, origin, "?region=US");
    const html = await page.locator("#signup").innerText();
    assert.match(html, /United States/);
    assert.match(html, /EIN \(optional\)/);
    assert.match(html, /City/);
    assert.match(html, /ZIP code/);
    assert.match(html, /\(xxx\) xxx-xxxx|\+1/);
    assert.doesNotMatch(html, /needs an ABN/);
    const stamp = viewport.width < 500 ? "m" : "d";
    await fillSignup(page, {
      region: "US",
      ownerName: "Jordan Owner",
      ownerEmail: `owner.us.${stamp}@lonestar.test`,
      name: `Lone Star Civil ${stamp.toUpperCase()}`,
      legalName: "Lone Star Civil LLC",
      abn: "12-3456789",
      taxRate: "8.25",
      street: "100 Main St",
      suburb: "Austin",
      state: "TX",
      postcode: "78701",
      phone: "5125550100",
      email: `office.us.${stamp}@lonestar.test`,
    });
    await submitSignup(page);
    await goAdmin(page, "settings");
    await page.locator("#orgform").waitFor({ timeout: 15000 });
    const settings = await pageText(page);
    assert.match(settings, /EIN \(optional\)/);
    assert.match(settings, /Sales tax rate/);
    assert.match(settings, /ZIP code/);
    assert.match(settings, /City/);
    assert.doesNotMatch(settings, /\+ GST/);
    assert.match(settings, /8\.25|Sales tax/);

    await goAdmin(page, "jobs");
    await page.locator("#new").click();
    await page.locator("#jf").waitFor({ timeout: 10000 });
    const job = await page.locator("#jf").innerText();
    assert.doesNotMatch(job, /\+ GST/);
    assert.match(job, /sales tax|PO value/i);
    await page.locator("#jf button[value=cancel]").first().click();

    await goAdmin(page, "compliance");
    const fleet = await pageText(page);
    assert.match(fleet, /License plate|Pickup|Compliance|machine/i);
    assert.doesNotMatch(fleet, /\bGST\b/);

    await goAdmin(page, "swms");
    const safety = await pageText(page);
    assert.match(safety, /JSA|Job Safety/i);
    assert.doesNotMatch(safety, /\bSWMS\b/);

    await goAdmin(page, "prestart");
    const inspect = await pageText(page);
    assert.match(inspect, /Daily inspection|machine/i);

    const errs = unexpectedErrors(page);
    assert.equal(errs.length, 0, `Bot 2 US signup ${viewport.width} errors:\n` + errs.join("\n"));
  } finally {
    await closeContext(page);
  }
}

async function switchRegions(browser, origin, env) {
  await seedUsWorld(env);
  const page = await newPage(browser, { viewport: DESKTOP });
  try {
    await gotoApp(page, origin);
    await signIn(page, "owner@lonestar.test");
    await goAdmin(page, "settings");
    await page.locator("#orgform").waitFor({ timeout: 15000 });
    await page.locator('#orgform input[name=region][value="AU"]').check();
    await page.locator('#orgform').getByText("Postcode").waitFor({ timeout: 10000 });
    await typeField(page, '#orgform input[name=abn]', "51 824 753 556");
    await typeField(page, '#orgform input[name=street]', "12 Yard Street");
    await typeField(page, '#orgform input[name=suburb]', "Brisbane");
    await page.selectOption('#orgform select[name=state]', "QLD");
    await typeField(page, '#orgform input[name=postcode]', "4000");
    await page.click('#orgform button[type=submit]');
    try {
      await page.locator("#toast").getByText("Company details saved").waitFor({ timeout: 10000 });
    } catch (err) {
      const toast = await page.locator("#toast").innerText().catch(() => "");
      const fields = {
        region: await page.locator('#orgform input[name=region]:checked').inputValue().catch(() => ""),
        abn: await page.inputValue('#orgform input[name=abn]').catch(() => ""),
        state: await page.inputValue('#orgform select[name=state]').catch(() => ""),
        postcode: await page.inputValue('#orgform input[name=postcode]').catch(() => ""),
      };
      throw new Error("AU save failed: " + toast + " " + JSON.stringify(fields));
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#logout").waitFor({ timeout: 20000 });
    await goAdmin(page, "settings");
    const au = await pageText(page);
    assert.match(au, /ABN/);
    assert.match(au, /Postcode/);

    await page.locator('#orgform input[name=region][value="US"]').check();
    await page.locator('#orgform').getByText("ZIP code").waitFor({ timeout: 10000 });
    await typeField(page, '#orgform input[name=abn]', "12-3456789");
    await typeField(page, '#orgform input[name=street]', "100 Main St");
    await typeField(page, '#orgform input[name=suburb]', "Austin");
    await page.selectOption('#orgform select[name=state]', "TX");
    await typeField(page, '#orgform input[name=postcode]', "78701");
    if (await page.locator('#orgform input[name=taxRate]').count()) {
      await typeField(page, '#orgform input[name=taxRate]', "8.25");
    }
    await page.click('#orgform button[type=submit]');
    try {
      await page.locator("#toast").getByText("Company details saved").waitFor({ timeout: 10000 });
    } catch (err) {
      const toast = await page.locator("#toast").innerText().catch(() => "");
      const fields = {
        region: await page.locator('#orgform input[name=region]:checked').inputValue().catch(() => ""),
        abn: await page.inputValue('#orgform input[name=abn]').catch(() => ""),
        state: await page.inputValue('#orgform select[name=state]').catch(() => ""),
        postcode: await page.inputValue('#orgform input[name=postcode]').catch(() => ""),
      };
      throw new Error("US save failed: " + toast + " " + JSON.stringify(fields));
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#logout").waitFor({ timeout: 20000 });
    await goAdmin(page, "settings");
    const us = await pageText(page);
    assert.match(us, /EIN \(optional\)/);
    assert.match(us, /ZIP code/);
    const errs = unexpectedErrors(page);
    assert.equal(errs.length, 0, "Bot 2 region switch errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(page);
  }
}

async function legacyDefaultsToAu(browser, origin, env) {
  await seedLegacyAuWorld(env);
  const page = await newPage(browser, { viewport: DESKTOP });
  try {
    await gotoApp(page, origin);
    await signIn(page, "owner@legacy.test");
    await goAdmin(page, "settings");
    await page.locator("#orgform").waitFor({ timeout: 15000 });
    const text = await pageText(page);
    assert.match(text, /Australia/);
    assert.match(text, /ABN/);
    assert.match(text, /Postcode/);
    assert.doesNotMatch(text, /EIN \(optional\)/);
    const auRadio = page.locator('#orgform input[name=region][value="AU"]');
    assert.equal(await auRadio.isChecked(), true);
    const errs = unexpectedErrors(page);
    assert.equal(errs.length, 0, "Bot 2 legacy AU errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(page);
  }
}
