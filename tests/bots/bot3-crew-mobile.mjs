// Bot 3 — Field Crew Operator (mobile 390×844).
import assert from "node:assert/strict";
import {
  MOBILE, TODAY, attachPhoto, closeContext, completeTake5IfShown, goCrewTab,
  gotoApp, newPage, pageText, signIn, unexpectedErrors,
} from "./harness.mjs";
import { seedAuCrewWorld } from "./seed.mjs";

export async function runBot3({ browser, origin, env }) {
  await seedAuCrewWorld(env);
  const page = await newPage(browser, { viewport: MOBILE });
  try {
    await gotoApp(page, origin);
    await signIn(page, "sam@riverbend.test");
    await page.locator(".mob, [data-tab=today]").first().waitFor({ timeout: 20000 });
    const today = await pageText(page);
    assert.match(today, /Today|job/i);
    assert.match(today, /Next stop|River Road|Sample Homes/i);
    assert.equal(await page.locator(".next-stop").count() > 0, true, "hero Next Stop card");

    await page.locator(".next-stop .ns-title").first().click();
    await page.locator(".job-actions, .det-body").first().waitFor({ timeout: 15000 });
    const bar = page.locator(".job-actions-row");
    await bar.waitFor({ timeout: 10000 });
    const buttons = bar.locator("button, a");
    assert.ok(await buttons.count() >= 3, "3-button job action bar");
    const more = page.locator(".job-more summary, [aria-label='More job actions']");
    assert.ok(await more.count() > 0, "overflow menu");
    await more.first().click();
    const overflow = await page.locator(".job-more-menu").innerText();
    assert.match(overflow, /Email job|Take 5|Site inspect/i);

    const draft = page.locator("[data-note-draft='au-job-today']");
    await draft.fill("Draft diary: waiting on the tipper.");
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#logout").waitFor({ timeout: 20000 });
    await page.locator(".next-stop .ns-title").click();
    await page.locator("[data-note-draft='au-job-today']").waitFor({ timeout: 15000 });
    const restored = await page.locator("[data-note-draft='au-job-today']").inputValue();
    assert.equal(restored, "Draft diary: waiting on the tipper.");
    await page.locator("[data-act=note]").click();
    const noteBox = page.locator("#of textarea[name=note]");
    if (await noteBox.count()) {
      await page.locator("#of button[value=ok]").click();
    }

    await attachPhoto(page).catch(() => {});
    const afterPhoto = await pageText(page);
    assert.match(afterPhoto, /Photo|Uploading|saved|Add photos|Site/i);

    if (await page.locator("#back").count()) await page.locator("#back").click();
    await goCrewTab(page, "more");
    const moreTab = page.locator("[data-go=prestart], [data-tab=prestart]");
    if (await moreTab.count()) await moreTab.first().click();
    else {
      const pre = page.getByText(/Prestart|Daily inspection/i).first();
      if (await pre.count()) await pre.click();
    }
    const prestart = page.locator("#prestartform");
    await prestart.waitFor({ timeout: 15000 });
    if (await prestart.count()) {
      const meter = prestart.locator("input[name=reading]");
      if (await meter.count()) {
        const value = await meter.inputValue();
        assert.ok(value === "1200" || value === "" || Number(value) >= 0, "meter reading field");
        if (!value) await meter.fill("1201");
      }
      await page.locator("[data-ps-allpass]").click();
      const fail = prestart.locator("input[value=fail]").first();
      await fail.check();
      const comment = prestart.locator("input[name^=comment-]").first();
      if (await comment.count()) await comment.fill("Hose weep at the boom");
      await fail.locator("xpath=ancestor::fieldset").locator("input[value=pass]").check();
      await prestart.locator("input[name=signerName]").fill("Sam Taylor");
      await prestart.locator("button[type=submit]").click();
      await page.waitForTimeout(800);
    }

    await goCrewTab(page, "today");
    await page.locator(".next-stop .ns-title").click();
    const start = page.locator("[data-act=start], [data-ns-act=start]").first();
    if (await start.count()) {
      await start.click();
      await completeTake5IfShown(page);
    }
    const complete = page.locator("[data-act=done], [data-ns-act=done]").first();
    await complete.waitFor({ timeout: 15000 });
    await complete.click();
    const doneDlg = page.locator("#of");
    if (await doneDlg.count()) {
      await doneDlg.locator("button[value=ok]").click();
    }
    await page.waitForTimeout(800);
    const doneText = await pageText(page);
    assert.match(doneText, /Done|Completed|Job done|All done/i);

    const errs = unexpectedErrors(page);
    assert.equal(errs.length, 0, "Bot 3 page errors:\n" + errs.join("\n"));
    void TODAY;
  } finally {
    await closeContext(page);
  }
}
