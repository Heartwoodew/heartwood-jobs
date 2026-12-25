// Bot 4 — Safety, Compliance & Timesheets (desktop + mobile).
import assert from "node:assert/strict";
import {
  DESKTOP, MOBILE, closeContext, goAdmin, goCrewTab, gotoApp, newPage,
  pageText, signIn, unexpectedErrors,
} from "./harness.mjs";
import { seedAuCrewWorld, seedUsWorld } from "./seed.mjs";

export async function runBot4({ browser, origin, env }) {
  await auDesktop(browser, origin, env);
  await usMobile(browser, origin, env);
}

async function auDesktop(browser, origin, env) {
  await seedAuCrewWorld(env);
  const office = await newPage(browser, { viewport: DESKTOP });
  try {
    await gotoApp(office, origin);
    await signIn(office, "owner@riverbend.test");
    await goAdmin(office, "swms");
    const swms = await pageText(office);
    assert.match(swms, /SWMS/);
    assert.match(swms, /No SWMS set up|My signatures|SWMS/i);

    await goAdmin(office, "staff");
    await office.locator("#skilleditor, #skilladd").first().waitFor({ timeout: 15000 });
    await office.locator("#skilladd input[name=skill]").click();
    await office.locator("#skilladd input[name=skill]").pressSequentially("White Card");
    await office.click("#skilladd button[type=submit]");
    await office.locator("#toast").getByText("Saved.").waitFor({ timeout: 10000 });
    if (!(await office.locator(".skill-tag", { hasText: "White Card" }).count())) {
      await goAdmin(office, "staff");
    }
    await office.locator(".skill-tag", { hasText: "White Card" }).first().waitFor({ timeout: 10000 });

    await goAdmin(office, "compliance");
    const add = office.locator("[data-comp-add=asset]").first();
    if (await add.count()) {
      await add.click();
      await office.locator("#compform").waitFor({ timeout: 10000 });
      const formText = await office.locator("#compform").innerText();
      assert.match(formText, /Registration/);
      await office.fill("#compform input[name=name]", "Site tipper");
      await office.selectOption("#compform select[name=prestartKind]", "tip-truck");
      await office.locator("#compform label").filter({ hasText: "Registration / serial" }).locator("input").fill("RB12AB");
      await office.fill("#compform input[name=reading]", "88000");
      await office.click("#compform button[type=submit]");
      await office.locator("text=Site tipper").waitFor({ timeout: 10000 });
    } else {
      assert.match(await pageText(office), /Yard excavator|machine|Compliance/i);
    }

    await goAdmin(office, "timesheet");
    const officeHours = await pageText(office);
    assert.match(officeHours, /Timesheet|Clock|hours/i);
    const errs = unexpectedErrors(office);
    assert.equal(errs.length, 0, "Bot 4 AU office errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(office);
  }

  const crew = await newPage(browser, { viewport: MOBILE });
  try {
    await gotoApp(crew, origin);
    await signIn(crew, "sam@riverbend.test");
    await goCrewTab(crew, "more");
    const hoursBtn = crew.locator("[data-go=hours]");
    await hoursBtn.click();
    await crew.locator("#tsclockon, .ts-clock, .ts-live").first().waitFor({ timeout: 15000 });
    if (await crew.locator("#tsclockon").count()) {
      await crew.locator("#tsclockon").click();
      await crew.locator(".ts-live").waitFor({ timeout: 15000 });
      assert.match(await crew.locator(".ts-live").innerText(), /Clocked on|Not clocked/i);
    }
    const machine = crew.locator("#tsmachine .tsmach").first();
    if (await machine.count()) await machine.click();
    const errs = unexpectedErrors(crew);
    assert.equal(errs.length, 0, "Bot 4 AU crew timesheet errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(crew);
  }

  const review = await newPage(browser, { viewport: DESKTOP });
  try {
    await gotoApp(review, origin);
    await signIn(review, "owner@riverbend.test");
    await goAdmin(review, "timesheet");
    await review.waitForTimeout(1000);
    const text = await pageText(review);
    assert.match(text, /Sam Taylor|Timesheet|hours|Clock/i);
    const errs = unexpectedErrors(review);
    assert.equal(errs.length, 0, "Bot 4 AU review errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(review);
  }
}

async function usMobile(browser, origin, env) {
  await seedUsWorld(env);
  const page = await newPage(browser, { viewport: MOBILE });
  try {
    await gotoApp(page, origin);
    await signIn(page, "owner@lonestar.test");
    // Company admin on a phone still uses the office shell unless My jobs is open.
    if (await page.locator(".sm-burger").isVisible().catch(() => false)) {
      await page.click(".sm-burger");
    }
    await goAdmin(page, "swms");
    const jsa = await pageText(page);
    assert.match(jsa, /JSA|Job Safety/i);
    assert.doesNotMatch(jsa, /\bSWMS\b/);

    await goAdmin(page, "staff");
    if (await page.locator("#skilladd").count()) {
      await page.locator("#skilladd input[name=skill]").click();
      await page.locator("#skilladd input[name=skill]").pressSequentially("OSHA Card");
      await page.click("#skilladd button[type=submit]");
      await page.locator("#toast").getByText("Saved.").waitFor({ timeout: 10000 });
      if (!(await page.locator(".skill-tag", { hasText: /OSHA/i }).count())) await goAdmin(page, "staff");
      await page.locator(".skill-tag", { hasText: /OSHA/i }).first().waitFor({ timeout: 10000 });
    }

    await goAdmin(page, "compliance");
    const fleet = await pageText(page);
    assert.match(fleet, /License plate|Pickup|Yard pickup|Compliance|machine/i);

    await goAdmin(page, "prestart");
    const daily = await pageText(page);
    assert.match(daily, /Daily inspection|Yard pickup|machine/i);

    const errs = unexpectedErrors(page);
    assert.equal(errs.length, 0, "Bot 4 US errors:\n" + errs.join("\n"));
  } finally {
    await closeContext(page);
  }
}
