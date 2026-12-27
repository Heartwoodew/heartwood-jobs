import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  companyRegion, defaultMapCenter, displayDistance, displayMeter, einOk, einOkOrBlank, formatEin, formatIsoDate, formatPhone,
  qldMapsEnabled,
  guessSignupRegion, localizeCopy, normalizeRegion, postcodeOk, regionFromQuery,
  stateOk, taxPercentOf,
} from "../app/features/region.js";
import { validateCompanyInput, companyDetailPatch, companyFieldErrors, parseCompanyAddress } from "../app/features/company.js";
import { signupFieldErrors, signupFormHtml, companySettingsHtml, failureText } from "../app/features/company-ui.js";
import { matchHelp } from "../app/features/help.js";
import { exIncText, incFromEx } from "../app/features/gst-display.js";
import { gstFromEx } from "../app/features/packs/money.js";
import { publicQuoteHtml, quoteEmailText } from "../app/features/quote-public.js";
import { orgSettings, setActiveCompany } from "../app/org-settings.js";
import { fleetCardsHtml } from "../app/features/compliance.js";

test("missing region stays Australia and Heartwood defaults stay AU", () => {
  assert.equal(normalizeRegion(""), "AU");
  assert.equal(normalizeRegion(undefined), "AU");
  assert.equal(companyRegion({}), "AU");
  assert.equal(companyRegion({ region: "US" }), "US");
  setActiveCompany(null);
  assert.equal(orgSettings().region, "AU");
  assert.equal(orgSettings().abn, "31 667 738 098");
  assert.equal(localizeCopy("SWMS and GST", "AU"), "SWMS and GST");
});

test("US copy swaps safety, fleet, tax and spelling without using rego", () => {
  const us = localizeCopy("Sign the SWMS. White Card and WHS. Run sheet after Prestart. Registration, Ute, Subbie, Tradie. ABN and GST. Postcode. Colour cancelled tyre.", "US");
  assert.match(us, /JSA/);
  assert.match(us, /OSHA Card/);
  assert.match(us, /OSHA/);
  assert.match(us, /Daily schedule/);
  assert.match(us, /Daily inspection/);
  assert.match(us, /License plate/);
  assert.match(us, /Pickup/);
  assert.match(us, /Subcontractor/);
  assert.match(us, /Contractor/);
  assert.match(us, /EIN/);
  assert.match(us, /sales tax/);
  assert.match(us, /ZIP code/);
  assert.match(us, /Color/);
  assert.match(us, /canceled/);
  assert.match(us, /tire/);
  assert.doesNotMatch(us, /rego/i);
  assert.doesNotMatch(us, /\bGST\b/);
  assert.doesNotMatch(us, /\bSWMS\b/);
  assert.equal(localizeCopy("Best route", "US"), "Best route");
  assert.equal(localizeCopy("Yard ute", "US"), "Yard pickup");
});

test("signup query, country alias and US timezone preselect United States", () => {
  assert.equal(regionFromQuery("?region=US"), "US");
  assert.equal(regionFromQuery("?country=US"), "US");
  assert.equal(regionFromQuery("?region=AU"), "AU");
  assert.equal(guessSignupRegion({ search: "?region=US", timeZone: "Australia/Brisbane" }), "US");
  assert.equal(guessSignupRegion({ search: "", timeZone: "America/Chicago" }), "US");
  assert.equal(guessSignupRegion({ search: "", timeZone: "Australia/Brisbane" }), "AU");
  const html = signupFormHtml({ region: "US" });
  assert.match(html, /United States/);
  assert.match(html, /EIN \(optional\)/);
  assert.match(html, /placeholder="12-3456789"/);
  assert.match(html, /ZIP code/);
  assert.match(html, />City /);
  assert.match(html, /TX — Texas/);
  assert.match(html, /\(xxx\) xxx-xxxx/);
  assert.doesNotMatch(html, /needs an ABN/);
  assert.doesNotMatch(html, /needs an EIN/);
  assert.doesNotMatch(html, /name="abn" required/);
  const au = signupFormHtml({ region: "AU" });
  assert.match(au, /needs an ABN/);
  assert.match(au, /name="abn" required/);
  assert.match(au, /QLD — Queensland/);
  assert.match(au, /Postcode/);
});

test("US company validation accepts EIN, state and ZIP and rejects an ABN-only record", () => {
  const us = validateCompanyInput({
    region: "US", taxRate: "8.25",
    name: "Lone Star Civil", legalName: "Lone Star Civil LLC", abn: "12-3456789",
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
    phone: "5125550100", email: "office@lonestar.test", accountsEmail: "accounts@lonestar.test",
    hubdocAddress: "", logoUrl: "", signoff: "Lone Star Civil",
  });
  assert.equal(us.ok, true);
  assert.equal(us.value.region, "US");
  assert.equal(us.value.abn, "12-3456789");
  assert.equal(us.value.taxRate, 8.25);
  assert.equal(us.value.address, "100 Main St, Austin TX 78701");
  assert.equal(validateCompanyInput({
    region: "US", name: "Lone Star Civil", legalName: "Lone Star Civil LLC", abn: "51 824 753 556",
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
    email: "office@lonestar.test", accountsEmail: "accounts@lonestar.test",
  }).reason, "abn");
  assert.equal(stateOk("TX", "US"), true);
  assert.equal(stateOk("QLD", "US"), false);
  assert.equal(postcodeOk("78701", "US"), true);
  assert.equal(postcodeOk("4306", "US"), false);
  assert.deepEqual(parseCompanyAddress("100 Main St, Austin TX 78701", "US"), {
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
  });
  const errors = signupFieldErrors({
    ownerName: "Ada", ownerEmail: "ada@example.com", password: "long-enough", trades: ["earthworks"],
    region: "US", name: "Lone Star Civil", legalName: "Lone Star Civil LLC", abn: "123",
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
    email: "office@lonestar.test",
  });
  assert.ok(errors.some(row => row.field === "abn" && /EIN/.test(row.message)));
  assert.match(failureText("abn", "US"), /EIN/);
  assert.match(failureText("postcode", "US"), /ZIP/);
});

test("US signup and settings succeed with a blank EIN and still check a filled EIN", () => {
  const blank = validateCompanyInput({
    region: "US", taxRate: "0",
    name: "Solo Civil", legalName: "Solo Civil LLC", abn: "",
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
    phone: "", email: "office@solo.test", accountsEmail: "accounts@solo.test",
    hubdocAddress: "", logoUrl: "", signoff: "Solo Civil",
  });
  assert.equal(blank.ok, true);
  assert.equal(blank.value.abn, "");
  assert.equal(blank.value.region, "US");
  const blankSignup = signupFieldErrors({
    ownerName: "Ada", ownerEmail: "ada@example.com", password: "long-enough", trades: ["earthworks"],
    region: "US", name: "Solo Civil", legalName: "Solo Civil LLC", abn: "  ",
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
    email: "office@solo.test",
  });
  assert.deepEqual(blankSignup, []);
  assert.equal(companyFieldErrors({
    region: "US", name: "Solo Civil", legalName: "Solo Civil LLC", abn: "",
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
    email: "office@solo.test", accountsEmail: "accounts@solo.test",
  }).includes("abn"), false);
  assert.equal(validateCompanyInput({
    region: "US", name: "Solo Civil", legalName: "Solo Civil LLC", abn: "123456789",
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
    email: "office@solo.test", accountsEmail: "accounts@solo.test",
  }).value.abn, "12-3456789");
  assert.equal(validateCompanyInput({
    region: "US", name: "Solo Civil", legalName: "Solo Civil LLC", abn: "12-3456789",
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
    email: "office@solo.test", accountsEmail: "accounts@solo.test",
  }).ok, true);
  assert.equal(validateCompanyInput({
    region: "US", name: "Solo Civil", legalName: "Solo Civil LLC", abn: "12-345",
    street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701",
    email: "office@solo.test", accountsEmail: "accounts@solo.test",
  }).reason, "abn");
  assert.equal(einOk("12-3456789"), true);
  assert.equal(einOk("123456789"), true);
  assert.equal(einOk("12-345"), false);
  assert.equal(einOkOrBlank(""), true);
  assert.equal(einOkOrBlank("12-345"), false);
  const settings = companySettingsHtml({
    companyId: "solo", name: "Solo Civil", legalName: "Solo Civil LLC",
    abn: "", region: "US", taxRate: 0, signoff: "Solo Civil",
    address: "100 Main St, Austin TX 78701", phone: "", email: "office@solo.test",
    accountsEmail: "accounts@solo.test",
  }, { canEdit: true });
  assert.match(settings, /EIN \(optional\)/);
  assert.doesNotMatch(settings, /name="abn" required/);
  const cleared = companyDetailPatch(
    { name: "Solo Civil", legalName: "Solo Civil LLC", abn: "12-3456789", region: "US", taxRate: 0, address: "100 Main St, Austin TX 78701", email: "office@solo.test", accountsEmail: "accounts@solo.test", signoff: "Solo Civil", phone: "", hubdocAddress: "", logoUrl: "" },
    { abn: "", street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701" },
  );
  assert.equal(cleared.ok, true);
  assert.equal(cleared.patch.abn, "");
  const quote = publicQuoteHtml({
    company: { name: "Solo Civil", legalName: "Solo Civil LLC", abn: "", region: "US", taxRate: 0 },
    quote: { client: "City", address: "1 Main", lines: [{ name: "Cut", amount: 100 }], totalEx: 100, gst: 0, totalInc: 100, gstRate: 0 },
    token: "a".repeat(32),
  });
  assert.doesNotMatch(quote, /EIN /);
  assert.match(quote, /Solo Civil LLC/);
  const usHelp = matchHelp("How do I create a company?", { role: "admin", canSeeMoney: true, region: "US" });
  assert.match(usHelp.text, /EIN is optional/);
  assert.doesNotMatch(usHelp.text, /required even on a trial/);
  const auHelp = matchHelp("How do I create a company?", { role: "admin", canSeeMoney: true, region: "AU" });
  assert.match(auHelp.text, /The ABN is required even on a trial/);
  const rules = readFileSync(new URL("../cloud/firestore.production.rules", import.meta.url), "utf8");
  assert.match(rules, /data\.abn\.size\(\) >= 1 \|\| data\.get\("region", "AU"\) == "US"/);
});

test("AU validation and settings stay on ABN, GST wording and 4-digit postcodes", () => {
  const au = validateCompanyInput({
    name: "Acme Civil", legalName: "Acme Civil Pty Ltd", abn: "51 824 753 556",
    street: "1 Yard St", suburb: "Brisbane", state: "QLD", postcode: "4000",
    phone: "0400 000 001", email: "office@acme.test", accountsEmail: "accounts@acme.test",
    hubdocAddress: "", logoUrl: "", signoff: "Acme Civil",
  });
  assert.equal(au.ok, true);
  assert.equal(au.value.region, "AU");
  assert.equal(au.value.taxRate, undefined);
  assert.equal(validateCompanyInput({
    name: "Acme Civil", legalName: "Acme Civil Pty Ltd", abn: "",
    street: "1 Yard St", suburb: "Brisbane", state: "QLD", postcode: "4000",
    email: "office@acme.test", accountsEmail: "accounts@acme.test",
  }).reason, "abn");
  const settings = companySettingsHtml({
    companyId: "heartwood", name: "Heartwood Earthworx", legalName: "Heartwood Earthworx Pty Ltd",
    abn: "31 667 738 098", signoff: "Heartwood Earthworx", address: "208-220 Holdsworth Rd, Chuwar QLD 4306",
    phone: "", email: "alex@heartwoodew.com", accountsEmail: "accounts@heartwoodew.com",
  }, { canEdit: true });
  assert.match(settings, />ABN</);
  assert.match(settings, /Australia/);
  assert.match(settings, /Postcode/);
  assert.match(settings, /name="abn" required/);
  assert.doesNotMatch(settings, /EIN \(optional\)/);
  const switched = companySettingsHtml({
    companyId: "lonestar", name: "Lone Star Civil", legalName: "Lone Star Civil LLC",
    abn: "12-3456789", region: "US", taxRate: 8.25, signoff: "Lone Star",
    address: "100 Main St, Austin TX 78701", phone: "", email: "office@lonestar.test",
    accountsEmail: "accounts@lonestar.test",
  }, { canEdit: true });
  assert.match(switched, /EIN \(optional\)/);
  assert.doesNotMatch(switched, /name="abn" required/);
  assert.match(switched, /Sales tax rate/);
  assert.match(switched, /ZIP code/);
  const patch = companyDetailPatch(
    { name: "Acme", legalName: "Acme Pty Ltd", abn: "51 824 753 556", address: "1 Yard St", email: "office@acme.test", accountsEmail: "accounts@acme.test", signoff: "Acme", phone: "", hubdocAddress: "", logoUrl: "" },
    { region: "US", abn: "12-3456789", street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701", taxRate: 0 },
  );
  assert.equal(patch.ok, true);
  assert.equal(patch.patch.region, "US");
});

test("US tax, dates, phones, units and public quotes drop hardcoded GST", () => {
  assert.equal(exIncText(1450, "AU", 0.1), "$1,450.00 ex GST / $1,595.00 inc GST");
  assert.equal(incFromEx(1450, 0.1), 1595);
  assert.equal(gstFromEx(10.35, 0.1).gst, 1.04);
  assert.equal(exIncText(1450, "US", 0), "$1,450.00");
  assert.doesNotMatch(exIncText(1450, "US", 0), /GST/);
  assert.equal(gstFromEx(1450, 0).gst, 0);
  assert.equal(gstFromEx(100, 0.0825).gst, 8.25);
  assert.match(exIncText(100, "US", 0.0825), /sales tax/);
  assert.doesNotMatch(exIncText(100, "US", 0.0825), /GST/);
  assert.equal(formatIsoDate("2026-12-25", "AU"), "25/12/2026");
  assert.equal(formatIsoDate("2026-12-25", "US"), "12/25/2026");
  assert.equal(formatPhone("0412345678", "AU"), "0412 345 678");
  assert.equal(formatPhone("5125550100", "US"), "(512) 555-0100");
  assert.equal(displayDistance(10, "AU"), "10 km");
  assert.match(displayDistance(10, "US"), /mi/);
  assert.deepEqual(defaultMapCenter("AU"), { lat: -27.47, lng: 153.03 });
  assert.ok(defaultMapCenter("US").lat > 24 && defaultMapCenter("US").lng < -66);
  assert.equal(qldMapsEnabled("AU"), true);
  assert.equal(qldMapsEnabled("US"), false);
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  assert.match(app, /function confirmUsJobPin/);
  assert.match(app, /if \(qldMapsEnabled\(\)\) confirmQldJob\(savedId, data\.address\)/);
  assert.match(app, /else confirmUsJobPin\(savedId, data\.address\)/);
  assert.match(displayMeter(10000, "km", "US"), /mi/);
  assert.equal(formatEin("123456789"), "12-3456789");
  assert.equal(taxPercentOf({}, "US"), 0);
  assert.equal(taxPercentOf({}, "AU"), 10);
  const usHtml = publicQuoteHtml({
    company: { name: "Lone Star Civil", legalName: "Lone Star Civil LLC", abn: "12-3456789", region: "US", taxRate: 0 },
    quote: { client: "City", address: "1 Main", lines: [{ name: "Cut", amount: 100 }], totalEx: 100, gst: 0, totalInc: 100, gstRate: 0 },
    token: "a".repeat(32),
  });
  assert.match(usHtml, /EIN 12-3456789/);
  assert.match(usHtml, /lang="en-US"/);
  assert.doesNotMatch(usHtml, /GST/);
  const mail = quoteEmailText({
    company: { name: "Lone Star Civil", region: "US", taxRate: 0 },
    quote: { totalEx: 100, gst: 0, totalInc: 100, gstRate: 0, lines: [{ name: "Cut", amount: 100 }] },
    link: "https://example.test/q/x",
  });
  assert.doesNotMatch(mail, /GST/);
  const cards = fleetCardsHtml([{ id: "a1", type: "vehicle", name: "Tipper", rego: "PRE001", regoExpiry: "2027-06-01", coiRequired: false }], "2026-11-06");
  assert.match(cards, /Registration/);
  assert.doesNotMatch(cards, /rego/i);
  setActiveCompany(null);
});

test("the shell caches the region module and the rules accept AU or US", () => {
  const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v230-us-pin-leaflet/);
  assert.match(sw, /features\/region\.js/);
  const rules = readFileSync(new URL("../cloud/firestore.production.rules", import.meta.url), "utf8");
  assert.match(rules, /data.region == "AU" \|\| data.region == "US"/);
  assert.match(rules, /"region", "taxRate"/);
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  assert.match(app, /guessSignupRegion/);
  assert.match(app, /localizeDom/);
});
