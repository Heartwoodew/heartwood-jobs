// Bot 6 — New-user signup, onboarding and first job (desktop + mobile).
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import {
  DESKTOP, MOBILE, PASSWORD, ROOT, TODAY, closeContext, createAuthUser, createJob,
  cspViolations, fillSignup, goAdmin, goCrewTab, gotoApp, moneyLeak, newPage,
  openSignup, pageText, signIn, signOut, submitSignup, unexpectedErrors,
} from "./harness.mjs";

async function firestoreApi() {
  return import(pathToFileURL(join(ROOT, "cloud/node_modules/firebase/firestore/dist/esm/index.esm.js")).href);
}

async function assertCleanPage(page, label) {
  const errs = unexpectedErrors(page);
  const csp = await cspViolations(page);
  assert.equal(csp.length, 0, `${label} CSP violations:\n` + csp.join("\n"));
  assert.equal(errs.length, 0, `${label} page errors:\n` + errs.join("\n"));
}

async function findCompany(env, name) {
  let found = null;
  await env.withSecurityRulesDisabled(async ctx => {
    const { collection, getDocs } = await firestoreApi();
    const snap = await getDocs(collection(ctx.firestore(), "companies"));
    const row = snap.docs.find(d => (d.data() || {}).name === name);
    found = row ? { id: row.id, ...row.data() } : null;
  });
  return found;
}

async function companyJobs(env, companyId) {
  const rows = [];
  await env.withSecurityRulesDisabled(async ctx => {
    const { collection, getDocs } = await firestoreApi();
    const snap = await getDocs(collection(ctx.firestore(), "jobs"));
    for (const doc of snap.docs) {
      const data = doc.data() || {};
      if ((data.companyId || data.tenantId) === companyId) rows.push({ id: doc.id, ...data });
    }
  });
  return rows;
}

async function addClient(page, client) {
  await goAdmin(page, "clients");
  await page.locator("[data-cnew]").click();
  await page.locator("#clientnew").waitFor({ timeout: 10000 });
  await page.fill("#clientnew input[name=name]", client.name);
  if (client.contactName) await page.fill("#clientnew input[name=contactName]", client.contactName);
  if (client.phone) await page.fill("#clientnew input[name=phone]", client.phone);
  if (client.address) await page.fill("#clientnew input[name=address]", client.address);
  await page.click("#clientnew button[value=ok]");
  await page.locator("#clientnew").waitFor({ state: "hidden", timeout: 15000 }).catch(async () => {
    const err = await page.locator("#clienterr").innerText().catch(() => "");
    throw new Error("Client form did not close" + (err ? ": " + err : ""));
  });
  await page.locator("text=" + client.name).first().waitFor({ timeout: 15000 });
}

async function keepSettingsEdit(page, phone) {
  await goAdmin(page, "settings");
  await page.locator("#orgform").waitFor({ timeout: 15000 });
  await page.fill("#orgform input[name=phone]", phone);
  await page.waitForTimeout(1200);
  assert.equal(await page.inputValue("#orgform input[name=phone]"), phone, "typed company phone stayed on the form");
  await page.click("#orgform button[type=submit]");
  await page.locator("#toast").getByText("Company details saved").waitFor({ timeout: 10000 });
}

export async function runBot6({ browser, origin, env }) {
  await auNewUser(browser, origin, env, DESKTOP);
  await auNewUser(browser, origin, env, MOBILE);
  await usNewUser(browser, origin, env, DESKTOP);
  await usNewUser(browser, origin, env, MOBILE);
  await tenantIsolation(browser, origin, env);
}

async function auNewUser(browser, origin, env, viewport) {
  const stamp = viewport.width < 500 ? "m" : "d";
  const companyName = `Harbour Civil ${stamp.toUpperCase()}`;
  const ownerEmail = `owner.au.${stamp}@harbour.test`;
  const page = await newPage(browser, { viewport });
  try {
    await openSignup(page, origin);
    const signup = await page.locator("#signup").innerText();
    assert.match(signup, /ABN/);
    assert.match(signup, /Suburb/);
    assert.match(signup, /Postcode/);
    assert.match(signup, /needs an ABN|trial company still needs an ABN/);
    assert.doesNotMatch(signup, /EIN \(optional\)/);

    await fillSignup(page, {
      region: "AU",
      ownerName: "Alex Owner",
      ownerEmail,
      name: companyName,
      legalName: `${companyName} Pty Ltd`,
      abn: "",
      street: "12 Yard Street",
      suburb: "Brisbane",
      state: "QLD",
      postcode: "4000",
      phone: "0730001000",
      email: `office.au.${stamp}@harbour.test`,
    });
    await page.click("#signup button[type=submit]");
    const abnErr = await page.locator("#signuperr").innerText();
    assert.match(abnErr, /ABN|Check the/i);
    assert.equal(await page.locator("#signup").isVisible(), true);
    assert.equal(await page.locator("#logout").isVisible(), false);

    await page.fill("#signup input[name=abn]", "51 824 753 556");
    await submitSignup(page);
    await page.locator(".sm-layout").waitFor({ timeout: 20000 });
    await page.getByText(/days left in your free trial|No jobs yet/i).first().waitFor({ timeout: 20000 });
    const home = await pageText(page);
    assert.match(home, new RegExp(companyName));
    assert.match(home, /trial|No jobs|Jobs|Home/i);

    await goAdmin(page, "jobs");
    const emptyJobs = await pageText(page);
    assert.match(emptyJobs, /No jobs|Jobs|\+ New Job/);

    await addClient(page, {
      name: `Sample Homes ${stamp.toUpperCase()}`,
      contactName: "Pat Builder",
      phone: "0730002000",
      address: "18 River Road, Brisbane QLD 4000",
    });

    await createJob(page, {
      client: `Sample Homes ${stamp.toUpperCase()}`,
      address: "18 River Road, Brisbane QLD 4000",
      description: "Site clean and trim",
      type: "other",
      date: TODAY,
      time: "07:00",
      durationHrs: 4,
      po: "PO100",
      poAmount: 1450,
    });
    await page.locator(`text=Sample Homes ${stamp.toUpperCase()}`).first().waitFor({ timeout: 15000 });

    await keepSettingsEdit(page, "0730001999");
    const settings = await pageText(page);
    assert.match(settings, /ABN/);
    assert.match(settings, /GST|Australia/);

    const company = await findCompany(env, companyName);
    assert.ok(company && company.id, "AU company id");
    assert.equal(company.region || "AU", "AU");
    assert.match(String(company.abn || ""), /51/);
    const jobs = await companyJobs(env, company.id);
    assert.ok(jobs.some(job => job.client === `Sample Homes ${stamp.toUpperCase()}`), "AU first job saved");
    assert.ok(jobs.every(job => (job.companyId || job.tenantId) === company.id), "AU jobs stay on the new company");

    if (viewport.width >= 500) {
      await inviteAndCheckCrew(browser, origin, env, page, company, stamp);
    }

    await assertCleanPage(page, `AU new user ${viewport.width}`);
  } finally {
    await closeContext(page);
  }
}

async function usNewUser(browser, origin, env, viewport) {
  const stamp = viewport.width < 500 ? "m" : "d";
  const companyName = `Lone Star Civil ${stamp.toUpperCase()}`;
  const ownerEmail = `owner.us.new.${stamp}@lonestar.test`;
  const page = await newPage(browser, { viewport });
  try {
    await openSignup(page, origin, "?region=US");
    const html = await page.locator("#signup").innerText();
    assert.match(html, /United States/);
    assert.match(html, /EIN \(optional\)/);
    assert.match(html, /City/);
    assert.match(html, /ZIP code/);
    assert.doesNotMatch(html, /needs an ABN/);

    await fillSignup(page, {
      region: "US",
      ownerName: "Jordan Owner",
      ownerEmail,
      name: companyName,
      legalName: "Lone Star Civil LLC",
      abn: "12-345",
      taxRate: "8.25",
      street: "100 Main St",
      suburb: "Austin",
      state: "TX",
      postcode: "78701",
      phone: "5125550100",
      email: `office.us.new.${stamp}@lonestar.test`,
    });
    await page.click("#signup button[type=submit]");
    const einErr = await page.locator("#signuperr").innerText();
    assert.match(einErr, /EIN|Check the/i);
    assert.equal(await page.locator("#signup").isVisible(), true);
    assert.equal(await page.locator("#logout").isVisible(), false);

    await page.fill("#signup input[name=abn]", "");
    await submitSignup(page);
    await page.locator(".sm-layout").waitFor({ timeout: 20000 });
    await page.getByText(/days left in your free trial|No jobs yet/i).first().waitFor({ timeout: 20000 });
    assert.match(await pageText(page), new RegExp(companyName));

    await goAdmin(page, "settings");
    const settings = await pageText(page);
    assert.match(settings, /EIN \(optional\)/);
    assert.match(settings, /Sales tax rate/);
    assert.match(settings, /ZIP code/);
    assert.match(settings, /City/);
    assert.doesNotMatch(settings, /\+ GST/);
    assert.equal(await page.inputValue("#orgform input[name=abn]"), "");

    await goAdmin(page, "jobs");
    await page.locator("#new").click();
    await page.locator("#jf").waitFor({ timeout: 10000 });
    const jobForm = await page.locator("#jf").innerText();
    assert.doesNotMatch(jobForm, /\+ GST/);
    assert.match(jobForm, /sales tax|PO value/i);
    await page.locator("#jf button[value=cancel]").first().click();

    await addClient(page, {
      name: `Hill Country Homes ${stamp.toUpperCase()}`,
      contactName: "Riley Builder",
      phone: "5125550199",
      address: "200 Oak Ave, Austin TX 78701",
    });
    await createJob(page, {
      client: `Hill Country Homes ${stamp.toUpperCase()}`,
      address: "200 Oak Ave, Austin TX 78701",
      description: "Site clean",
      type: "other",
      date: TODAY,
      time: "07:00",
      durationHrs: 4,
      po: "PO200",
      poAmount: 1800,
    });
    await page.locator(`text=Hill Country Homes ${stamp.toUpperCase()}`).first().waitFor({ timeout: 15000 });
    await openJobMoney(page, `Hill Country Homes ${stamp.toUpperCase()}`);

    await keepSettingsEdit(page, "5125550111");

    const company = await findCompany(env, companyName);
    assert.ok(company && company.id, "US company id");
    assert.equal(company.region, "US");
    assert.equal(String(company.abn || ""), "");
    const jobs = await companyJobs(env, company.id);
    assert.ok(jobs.some(job => job.client === `Hill Country Homes ${stamp.toUpperCase()}`), "US first job saved");
    assert.ok(jobs.every(job => (job.companyId || job.tenantId) === company.id), "US jobs stay on the new company");

    await assertCleanPage(page, `US new user ${viewport.width}`);
  } finally {
    await closeContext(page);
  }
}

async function openJobMoney(page, client) {
  const row = page.locator("tr.jr, [data-id]").filter({ hasText: client }).first();
  await row.waitFor({ timeout: 15000 });
  await row.click();
  await page.locator("#jf").waitFor({ timeout: 10000 });
  const card = await page.locator("#jf").innerText();
  assert.match(card, /PO value|1800|1,800|sales tax/i);
  assert.doesNotMatch(card, /\+ GST/);
  await page.locator("#jf button[value=cancel]").first().click();
}

async function inviteAndCheckCrew(browser, origin, env, office, company, stamp) {
  await goAdmin(office, "staff");
  await office.locator("#invitef").waitFor({ timeout: 15000 });
  await office.fill("#invitef input[name=name]", "Sam Taylor");
  await office.fill("#invitef input[name=email]", `crew.au.${stamp}@harbour.test`);
  if (await office.locator("#invitef select[name=jobTitle]").count()) {
    const operator = office.locator("#invitef select[name=jobTitle] option", { hasText: "Operator · Operator" });
    if (await operator.count()) await office.selectOption("#invitef select[name=jobTitle]", await operator.first().getAttribute("value"));
  }
  await office.click("#invitef button[type=submit]");
  try {
    await office.locator(".inviterow", { hasText: "Sam Taylor" }).waitFor({ timeout: 15000 });
  } catch (err) {
    const inviteErr = await office.locator("#inviteerr").innerText().catch(() => "");
    const toast = await office.locator("#toast").innerText().catch(() => "");
    throw new Error("Invite did not appear: " + inviteErr + " " + toast);
  }

  const crewUid = `harbour-crew-${stamp}`;
  const crewEmail = `crew.au.${stamp}@harbour.test`;
  await createAuthUser({ uid: crewUid, email: crewEmail, password: PASSWORD });
  await env.withSecurityRulesDisabled(async ctx => {
    const { doc, setDoc } = await firestoreApi();
    const db = ctx.firestore();
    await setDoc(doc(db, "users", crewUid), {
      name: "Sam Taylor", email: crewEmail, role: "operator",
      companyId: company.id, tenantId: company.id, jobTitle: "Operator", jobTitleId: "earthworks:operator",
    });
    const { collection, getDocs } = await firestoreApi();
    const snap = await getDocs(collection(db, "jobs"));
    const job = snap.docs.map(row => ({ id: row.id, ...row.data() })).find(row => (row.companyId || row.tenantId) === company.id && /Sample Homes/.test(row.client || ""));
    if (job) {
      await setDoc(doc(db, "jobs", job.id), { assigned: [crewUid], assignedNames: ["Sam Taylor"] }, { merge: true });
      await setDoc(doc(db, "jobMoney", job.id), {
        jobId: job.id, companyId: company.id, tenantId: company.id, poAmount: 1450, poAmountBasis: "ex GST", invoiceAmount: 1450,
      });
    }
  });

  const crew = await newPage(browser, { viewport: MOBILE });
  try {
    await gotoApp(crew, origin);
    await signIn(crew, crewEmail);
    await crew.locator(".mob, [data-tab=today]").first().waitFor({ timeout: 20000 });
    for (const tab of ["today", "week", "photos", "more"]) {
      await goCrewTab(crew, tab);
      await crew.waitForTimeout(250);
      const text = await pageText(crew);
      const html = await crew.content();
      assert.equal(moneyLeak(text).length, 0, `new-user crew ${tab} showed prices:\n${text.slice(0, 400)}`);
      assert.doesNotMatch(html, /jobMoney/);
      assert.doesNotMatch(text, /1450|1,450/);
    }
    const today = await pageText(crew);
    if (/Sample Homes|River Road|Next stop/i.test(today)) {
      const title = crew.locator(".next-stop .ns-title");
      if (await title.count()) {
        await title.first().click();
        await crew.locator(".det-body, .job-actions").first().waitFor({ timeout: 15000 });
        const job = await pageText(crew);
        assert.equal(moneyLeak(job).length, 0, "new-user crew job detail leaked a price:\n" + job.slice(0, 500));
        assert.doesNotMatch(job, /1450|1,450|PO value/i);
      }
    }
    await assertCleanPage(crew, "AU new-user crew");
  } finally {
    await closeContext(crew);
  }

  await office.reload({ waitUntil: "domcontentloaded" });
  await office.locator("#logout").waitFor({ timeout: 20000 });
}

async function tenantIsolation(browser, origin, env) {
  const page = await newPage(browser, { viewport: DESKTOP });
  try {
    await gotoApp(page, origin);
    await signIn(page, "owner.au.d@harbour.test");
    await goAdmin(page, "jobs");
    const auJobs = await pageText(page);
    assert.match(auJobs, /Sample Homes D/);
    assert.doesNotMatch(auJobs, /Hill Country Homes|Lone Star Civil/);

    await signOut(page);
    await signIn(page, "owner.us.new.d@lonestar.test");
    await goAdmin(page, "jobs");
    const usJobs = await pageText(page);
    assert.match(usJobs, /Hill Country Homes D/);
    assert.doesNotMatch(usJobs, /Sample Homes D|Harbour Civil/);

    const au = await findCompany(env, "Harbour Civil D");
    const us = await findCompany(env, "Lone Star Civil D");
    assert.ok(au && us && au.id !== us.id, "AU and US companies are separate tenants");
    const auRows = await companyJobs(env, au.id);
    const usRows = await companyJobs(env, us.id);
    assert.ok(auRows.every(job => (job.companyId || job.tenantId) === au.id));
    assert.ok(usRows.every(job => (job.companyId || job.tenantId) === us.id));
    assert.equal(auRows.some(job => /Hill Country/.test(job.client || "")), false);
    assert.equal(usRows.some(job => /Sample Homes/.test(job.client || "")), false);

    await assertCleanPage(page, "tenant isolation");
  } finally {
    await closeContext(page);
  }
}
