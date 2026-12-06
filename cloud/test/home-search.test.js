// Home search matches address, job number, PO, builder and Jobber number.
// Invoice labels stay on the admin gate. Crew results never include a price.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  HOME_SEARCH_LIMIT, homeInvoiceBucket, homeSearchActive, homeSearchBarHtml, homeSearchHay, homeSearchResultsHtml, homeSearchText, searchHomeJobs,
} from "../../app/features/home-search.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const app = readFileSync(join(root, "app/app.js"), "utf8");
const feature = readFileSync(join(root, "app/features/home-search.js"), "utf8");

const jobNo = j => j.sm8JobNo || ("HW-" + String(j.id || "").slice(-4).toUpperCase());
const opts = extra => ({ jobNo, ...extra });

const past = {
  id: "job_past_qj0k", client: "Coral Homes Qld Pty Ltd",
  address: "12 Wattle Street, Springfield QLD 4300", suburb: "Springfield",
  date: "2026-09-02", status: "Done", po: "PO-8841", invoiceNo: "5402",
  invoiceAmount: 8800, poAmount: 1200, quoteAmount: 9900,
  description: "Cash $8800 on site", jobber: { number: "909" },
};
const future = {
  id: "job_future_open", client: "Envision Homes",
  address: "8 Peony Lane", suburb: "Ripley", date: "2026-12-15", status: "Scheduled", po: "LKY211371",
};
const excluded = {
  id: "job_excluded_oak", client: "Silkwood Homes",
  address: "3 Oak Avenue, Bellbird Park QLD 4300", date: "2026-08-12", status: "Done",
  po: "EX-100", invoiceExcluded: true, doNotInvoice: false, invoiceAmount: 4400,
};
const ready = {
  id: "job_ready_maple", client: "OJ Pippin Homes",
  address: "19 Maple Street, Goodna QLD 4300", date: "2026-10-02", status: "Done", po: "NI-22",
};
const held = {
  id: "job_held", client: "Private", address: "1 Held Street, Ipswich QLD 4305",
  date: "2026-10-03", status: "Done", doNotInvoice: true,
};
const today = {
  id: "job_today", client: "Orbit Homes (Qld) Pty Ltd",
  address: "21 Lumen Street, Redbank Plains QLD 4301", date: "2026-11-06", status: "Scheduled",
  po: "110210/100/01",
};
const cancelled = {
  id: "job_cancel", client: "Coral Homes Qld Pty Ltd", address: "9 Cancel Street, Springfield QLD 4300",
  date: "2026-09-02", status: "Cancelled", po: "PO-8841",
};
const plain = {
  id: "plain", client: "Other Builder", address: "4 Other Road, Brisbane",
  date: "2026-11-01", status: "In progress", notes: "From Jobber #966",
};

const pool = [past, future, excluded, ready, held, today, cancelled, plain];

test("invoice bucket treats excluded and do-not-invoice as not 'not invoiced'", () => {
  assert.equal(homeInvoiceBucket(past), "invoiced");
  assert.equal(homeInvoiceBucket({ invoiceNo: " 12 ", invoiceExcluded: true }), "invoiced");
  assert.equal(homeInvoiceBucket(excluded), "excluded");
  assert.equal(homeInvoiceBucket(held), "excluded");
  assert.equal(homeInvoiceBucket(ready), "open");
  assert.equal(homeInvoiceBucket(future), "open");
  assert.equal(homeInvoiceBucket({ invoiceNo: "   " }), "open");
});

test("free text matches address, suburb, job number, PO, builder and Jobber number", () => {
  const ids = q => searchHomeJobs(pool, opts({ query: q })).jobs.map(j => j.id);
  assert.deepEqual(ids("springfield"), ["job_past_qj0k"]);
  assert.deepEqual(ids("wattle"), ["job_past_qj0k"]);
  assert.deepEqual(ids("HW-QJ0K"), ["job_past_qj0k"]);
  assert.deepEqual(ids("qj0k"), ["job_past_qj0k"]);
  assert.deepEqual(ids("PO-8841"), ["job_past_qj0k"]);
  assert.deepEqual(ids("coral homes"), ["job_past_qj0k"]);
  assert.deepEqual(ids("909"), ["job_past_qj0k"]);
  assert.deepEqual(ids("966"), ["plain"]);
  assert.deepEqual(ids("LKY211371"), ["job_future_open"]);
  assert.deepEqual(ids("ripley"), ["job_future_open"]);
  assert.deepEqual(ids("110210"), ["job_today"]);
  assert.deepEqual(ids("springfield envision"), []);
  assert.deepEqual(ids("8800"), []);
  assert.deepEqual(ids("cash"), []);
  assert.deepEqual(ids("5402"), []);
});

test("search covers past and future jobs, not only one day", () => {
  const found = searchHomeJobs(pool, opts({ query: "" }));
  const ids = found.jobs.map(j => j.id);
  assert.ok(ids.includes("job_past_qj0k"));
  assert.ok(ids.includes("job_future_open"));
  assert.ok(ids.includes("job_today"));
  assert.equal(ids.includes("job_cancel"), false);
  assert.ok(ids.indexOf("job_future_open") < ids.indexOf("job_past_qj0k"));
});

test("status and invoiced filters combine, and excluded jobs are not 'not invoiced'", () => {
  const ids = (status, invoiced) => searchHomeJobs(pool, opts({ query: "", status, invoiced, showInvoice: true })).jobs.map(j => j.id);
  assert.deepEqual(ids("completed", "all"), ["job_held", "job_ready_maple", "job_past_qj0k", "job_excluded_oak"]);
  assert.equal(ids("open", "all").includes("job_past_qj0k"), false);
  assert.ok(ids("open", "all").includes("job_future_open"));
  assert.ok(ids("open", "all").includes("job_today"));
  assert.deepEqual(ids("all", "invoiced"), ["job_past_qj0k"]);
  const notInv = ids("all", "not");
  assert.equal(notInv.includes("job_past_qj0k"), false);
  assert.equal(notInv.includes("job_excluded_oak"), false);
  assert.equal(notInv.includes("job_held"), false);
  assert.ok(notInv.includes("job_ready_maple"));
  assert.ok(notInv.includes("job_future_open"));
  assert.deepEqual(ids("completed", "not"), ["job_ready_maple"]);
  assert.deepEqual(searchHomeJobs(pool, opts({ query: "", status: "completed", invoiced: "not", showInvoice: false })).jobs.map(j => j.id).includes("job_past_qj0k"), true);
});

test("a wide desktop home hides the second search box and keeps the filters", () => {
  const wide = homeSearchBarHtml({ query: "springfield", status: "open", showInvoice: true, invoiced: "not", hideQuery: true });
  assert.equal(wide.includes('id="hsq"'), false);
  assert.match(wide, /id="hsstatus"/);
  assert.match(wide, /id="hsinv"/);
  assert.match(wide, /Not invoiced/);
  const phone = homeSearchBarHtml({ query: "springfield", hideQuery: false });
  assert.match(phone, /id="hsq"/);
  const app = readFileSync(join(root, "app/app.js"), "utf8");
  assert.match(app, /hideQuery: !!\(opts\.wideAdmin && !PHONE\.matches\)/);
  assert.match(app, /homeFindBar\(\{ wideAdmin: !!admin \}\)/);
  assert.match(app, /homeSearchHay\(j, jobNo\)/);
  assert.match(homeSearchHay(past, jobNo), /coral homes/);
  assert.match(homeSearchHay(past, jobNo), /909/);
});

test("crew bar and results hide invoice info and prices", () => {
  const bar = homeSearchBarHtml({ query: "springfield", status: "all", showInvoice: false });
  assert.match(bar, /id="hsq"/);
  assert.match(bar, /id="hsstatus"/);
  assert.doesNotMatch(bar, /invoice/i);
  assert.equal(bar.includes("hsinv"), false);
  const found = searchHomeJobs([past, excluded, ready], opts({ query: "qld" }));
  const html = homeSearchResultsHtml(found, opts({ showInvoice: false, showMoney: false, query: "qld" }));
  assert.match(html, /data-id="job_past_qj0k"/);
  assert.match(html, /Springfield/);
  assert.match(html, /#HW-QJ0K/);
  assert.match(html, /PO-8841/);
  assert.match(html, /Jobber #909/);
  assert.equal(html.includes("hs-inv"), false);
  assert.doesNotMatch(html, />Invoiced|>Excluded<|\$|8800|1200|9900|4400/);
  const priced = homeSearchResultsHtml(
    searchHomeJobs([{ ...past, address: "12 Wattle Street, $4,500 ex GST" }], opts({ query: "wattle" })),
    opts({ showInvoice: false, showMoney: false, query: "wattle" }),
  );
  assert.equal(homeSearchText("Slab $450 ex GST", false).includes("$"), false);
  assert.doesNotMatch(priced, /\$|450|4,500/);
});

test("admin results show invoiced and excluded, still with no prices", () => {
  const bar = homeSearchBarHtml({ showInvoice: true, invoiced: "not", status: "completed" });
  assert.match(bar, /id="hsinv"/);
  assert.match(bar, /Not invoiced/);
  assert.match(bar, /value="not" selected/);
  const found = searchHomeJobs([past, excluded, ready], opts({ query: "", showInvoice: true }));
  const html = homeSearchResultsHtml(found, opts({ showInvoice: true, showMoney: true }));
  assert.match(html, /Invoiced 5402/);
  assert.match(html, /Excluded/);
  assert.doesNotMatch(html, /\$|8800|1200|9900|4400/);
});

test("an exact job number ranks ahead of a later dated partial match", () => {
  const other = { id: "laterjob1", client: "Later", address: "Somewhere", date: "2026-12-20", status: "Scheduled", po: "HW-QJ0K-EXTRA" };
  const found = searchHomeJobs([other, past], opts({ query: "HW-QJ0K" }));
  assert.equal(found.jobs[0].id, "job_past_qj0k");
});

test("results are capped", () => {
  const many = Array.from({ length: 3 }, (_, i) => ({ id: "n" + i, client: "Same", address: "Same Street", date: "2026-11-0" + (i + 1), status: "Scheduled" }));
  const found = searchHomeJobs(many, opts({ query: "same", limit: 2 }));
  assert.equal(found.total, 3);
  assert.equal(found.truncated, true);
  assert.equal(found.jobs.length, 2);
  assert.equal(HOME_SEARCH_LIMIT, 40);
});

test("the search is active for text or a status filter, and the invoice filter only counts for admin", () => {
  assert.equal(homeSearchActive({}), false);
  assert.equal(homeSearchActive({ query: "  " }), false);
  assert.equal(homeSearchActive({ query: "rip" }), true);
  assert.equal(homeSearchActive({ status: "completed" }), true);
  assert.equal(homeSearchActive({ status: "open" }), true);
  assert.equal(homeSearchActive({ invoiced: "not", showInvoice: false }), false);
  assert.equal(homeSearchActive({ invoiced: "invoiced", showInvoice: true }), true);
});

test("home search is on the admin home and the crew today screen, and does not read money", () => {
  assert.doesNotMatch(feature, /invoiceAmount|poAmount|quoteAmount|xeroCheck|\$\$\(/);
  const home = app.slice(app.indexOf("function homeBody"), app.indexOf("function homeView"));
  assert.match(home, /homeFindBar\(/);
  assert.match(home, /officeSearchPool\(\)/);
  assert.match(home, /loadOlder: !!admin/);
  assert.doesNotMatch(home, /\$\$\(|invoiceAmount|poAmount/);
  const today = app.slice(app.indexOf('if (ui.opTab === "today")'), app.indexOf("const groups = ui.opTab"));
  assert.match(today, /homeFindBar\(\)/);
  assert.match(today, /homeFindResults\(mine\)/);
  assert.doesNotMatch(today, /\$\$\(|invoiceAmount|poAmount|officeSearchPool/);
  const gate = app.slice(app.indexOf("function homeSearchOffice"), app.indexOf("function homeSearchState"));
  assert.match(gate, /me\.role === "admin"/);
  assert.match(gate, /showReadyToInvoice\(civilOn\(\)\)/);
  assert.match(app, /ui\.officeOpen/);
  assert.match(app, /mergeById\(jobs, ui\.undated, ui\.done, ui\.officeOpen\)/);
});
