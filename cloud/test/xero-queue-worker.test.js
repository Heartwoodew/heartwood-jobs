// Xero draft worker. Fake HTTP only. Nothing here calls Xero or Firestore.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NO_BUILDER_NOTE, OLIVER_FRANK_NAME, XERO_CONTACTS, XeroErr, addrKeys, checkContact, contactLookupName,
  redactLogText, workerLogFields,
  createXeroClient, draftInvoiceBody, handleXeroQueueItem, isHeartwoodJob, scoreJob,
} from "../functions/xero-queue-worker.js";

const ORBIT = XERO_CONTACTS["Orbit Homes (Qld) Pty Ltd"];
const SECRET = "super-secret-value";

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
}

function harness({ queue, job, fetchImpl }) {
  const store = { queue: queue ? { ...queue } : null, job: job ? { ...job } : null };
  const calls = [];
  const deps = {
    now: () => "2026-12-06T08:00:00+10:00",
    clock: () => new Date("2026-12-05T22:00:00Z"),
    secret: SECRET,
    loadJob: async () => store.job,
    claim: async () => {
      if (!store.queue || store.queue.status !== "queued") return null;
      const data = { ...store.queue };
      store.queue = { ...store.queue, status: "working" };
      return data;
    },
    xero: () => createXeroClient({
      clientId: "client-id",
      clientSecret: SECRET,
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), method: init.method, body: init.body || "" });
        return fetchImpl(String(url), init || {}, calls);
      },
      now: () => new Date("2026-12-05T22:00:00Z"),
    }),
    commit: async writes => {
      store.writes = writes;
      for (const write of writes) {
        if (write.path.startsWith("xeroQueue/")) store.queue = { ...store.queue, ...write.data };
        if (write.path.startsWith("jobMoney/")) store.money = write.data;
        if (write.path.startsWith("jobs/")) store.jobPatch = write.data;
      }
    },
  };
  return { store, calls, deps };
}

function methods(calls) {
  return calls.map(call => call.method + " " + call.url.split("?")[0]);
}

test("address keys match the box script examples", () => {
  assert.deepEqual(addrKeys("Lot 24 Frohloff Court, Glenvale"), ["24", null, "frohloff"]);
  assert.deepEqual(addrKeys("Lot # 5242 St # 14 Danica st"), ["5242", "14", "danica"]);
});

test("Coral, Dixon and Joyful Drops resolve to Oliver Frank; the three builders keep their ids", () => {
  assert.equal(contactLookupName("Coral Homes Qld Pty Ltd"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Dixon Homes"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Joyful Drops Pty Ltd"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Oliver Frank"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("oliver frank"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("OLIVER FRANK"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Oliver Frank (Dixon Homes)"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("  oliver frank (dixon homes) "), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Orbit Homes (Qld) Pty Ltd"), "Orbit Homes (Qld) Pty Ltd");
  assert.equal(checkContact("Orbit Homes (Qld) Pty Ltd").id, ORBIT);
  assert.equal(checkContact("Coral Homes").name, OLIVER_FRANK_NAME);
  assert.equal(checkContact("Envision Homes").kind, "none");
  assert.equal(isHeartwoodJob({ companyId: "heartwood" }), true);
  assert.equal(isHeartwoodJob({ tenantId: "acme" }), false);
  assert.equal(isHeartwoodJob({}), true);
});

test("a queued Orbit invoice is created as one DRAFT and written back without a price on the job", async () => {
  const h = harness({
    queue: {
      status: "queued", jobId: "j1", invoiceNo: "5442", contact: "Orbit Homes (Qld) Pty Ltd",
      reference: "PO-4412", description: "Site clean - 14 Danica St", amountEx: 100.126,
      date: "2026-12-06", accountCode: "200", taxType: "OUTPUT",
    },
    job: { companyId: "heartwood", client: "Orbit Homes (Qld) Pty Ltd" },
    fetchImpl: (url, init) => {
      if (url.includes("identity.xero.com")) return jsonResponse({ access_token: "tok" });
      if (init.method === "GET" && url.includes("InvoiceNumbers=")) return jsonResponse({ Invoices: [] });
      if (init.method === "PUT") return jsonResponse({ Invoices: [{ InvoiceID: "inv-1", InvoiceNumber: "5442", Status: "DRAFT" }] });
      return jsonResponse({ Invoices: [] });
    },
  });
  const result = await handleXeroQueueItem("q1", h.deps);
  assert.equal(result.action, "draft");
  const put = h.calls.find(call => call.method === "PUT");
  const body = JSON.parse(put.body);
  assert.equal(put.url, "https://api.xero.com/api.xro/2.0/Invoices?summarizeErrors=true");
  assert.equal(body.Invoices.length, 1);
  assert.equal(body.Invoices[0].Status, "DRAFT");
  assert.equal(body.Invoices[0].LineAmountTypes, "Exclusive");
  assert.equal(body.Invoices[0].Type, "ACCREC");
  assert.equal(body.Invoices[0].Contact.ContactID, ORBIT);
  assert.equal(body.Invoices[0].LineItems[0].UnitAmount, 100.13);
  assert.equal(body.Invoices[0].LineItems[0].AccountCode, "200");
  assert.equal(body.Invoices[0].LineItems[0].TaxType, "OUTPUT");
  assert.equal(body.Invoices[0].DueDate, "2026-12-13");
  assert.equal(body.Invoices[0].InvoiceID, undefined);
  assert.equal(h.calls.some(call => call.url.includes("/Contacts")), false);
  assert.equal(h.store.queue.status, "draft");
  assert.equal(h.store.queue.xeroInvoiceId, "inv-1");
  assert.equal(h.store.jobPatch.xeroStatus, "draft");
  assert.equal(h.store.jobPatch.invoiced, true);
  assert.equal(h.store.jobPatch.invoicedBy, "xero-queue");
  assert.equal(h.store.jobPatch.invoiceAmount, undefined);
  assert.equal(h.store.jobPatch.amountEx, undefined);
  assert.equal(JSON.stringify(h.store.jobPatch).includes("100.13"), false);
  const again = await handleXeroQueueItem("q1", h.deps);
  assert.equal(again.action, "skipped");
  assert.equal(h.calls.filter(call => call.method === "PUT").length, 1);
});

test("Coral Homes is looked up as Oliver Frank, and an existing invoice number is not sent", async () => {
  const coral = harness({
    queue: {
      status: "queued", jobId: "j2", invoiceNo: "5500", contact: "Coral Homes Qld Pty Ltd",
      reference: "", description: "Spoil", amountEx: 80, date: "2026-12-01",
    },
    job: { companyId: "heartwood", client: "Coral Homes Qld Pty Ltd" },
    fetchImpl: (url, init) => {
      if (url.includes("identity.xero.com")) return jsonResponse({ access_token: "tok" });
      if (url.includes("/Contacts")) {
        assert.match(url, /Oliver(\+|%20)Frank/);
        return jsonResponse({ Contacts: [{ ContactID: "oliver-1", Name: "Oliver Frank" }] });
      }
      if (init.method === "GET") return jsonResponse({ Invoices: [] });
      return jsonResponse({ Invoices: [{ InvoiceID: "inv-2", InvoiceNumber: "5500", Status: "DRAFT" }] });
    },
  });
  const created = await handleXeroQueueItem("q2", coral.deps);
  assert.equal(created.action, "draft");
  assert.equal(JSON.parse(coral.calls.find(call => call.method === "PUT").body).Invoices[0].Contact.ContactID, "oliver-1");

  const exists = harness({
    queue: {
      status: "queued", jobId: "j2", invoiceNo: "5500", contact: "Dixon Homes",
      description: "Spoil", amountEx: 80, date: "2026-12-01",
    },
    job: { companyId: "heartwood" },
    fetchImpl: (url, init) => {
      if (url.includes("identity.xero.com")) return jsonResponse({ access_token: "tok" });
      if (url.includes("/Contacts")) return jsonResponse({ Contacts: [{ ContactID: "oliver-1" }] });
      if (init.method === "PUT") return jsonResponse({ Invoices: [{ Status: "DRAFT", InvoiceID: "nope" }] });
      return jsonResponse({ Invoices: [{ InvoiceNumber: "5500", Status: "DRAFT" }] });
    },
  });
  const blocked = await handleXeroQueueItem("q3", exists.deps);
  assert.equal(blocked.action, "error");
  assert.match(blocked.error, /already exists/);
  assert.equal(exists.calls.some(call => call.method === "PUT"), false);
  assert.equal(exists.store.jobPatch.xeroStatus, "error");
  assert.equal(exists.store.queue.status, "error");
});

test("anything not queued is skipped, and another company never reaches Xero", async () => {
  const skipped = harness({
    queue: { status: "draft", jobId: "j1" },
    job: { companyId: "heartwood" },
    fetchImpl: () => { throw new Error("network"); },
  });
  assert.equal((await handleXeroQueueItem("q", skipped.deps)).action, "skipped");
  assert.equal(skipped.calls.length, 0);

  const other = harness({
    queue: { status: "queued", type: "check", jobId: "other", contact: "Orbit Homes (Qld) Pty Ltd" },
    job: { companyId: "acme", client: "Orbit Homes (Qld) Pty Ltd" },
    fetchImpl: () => { throw new Error("network"); },
  });
  const result = await handleXeroQueueItem("q", other.deps);
  assert.equal(result.action, "error");
  assert.match(result.error, /Heartwood/);
  assert.equal(other.calls.length, 0);
  assert.equal(other.store.jobPatch, undefined);
  assert.equal(other.store.money, undefined);
});

test("Check Xero is GET only and the match is stored on jobMoney, not the job", async () => {
  const h = harness({
    queue: { status: "queued", type: "check", jobId: "j9" },
    job: {
      companyId: "heartwood",
      client: "Orbit Homes (Qld) Pty Ltd",
      address: "Lot 24 Frohloff Court, Glenvale",
      po: "PO-998877",
      invoiceNo: "5442",
      type: "clean",
      xeroCheck: { totalEx: 1 },
    },
    fetchImpl: url => {
      if (url.includes("identity.xero.com")) return jsonResponse({ access_token: "tok" });
      assert.match(url, new RegExp(ORBIT));
      assert.match(url, /ACCREC/);
      assert.equal(url.includes("/Contacts"), false);
      return jsonResponse({
        Invoices: [{
          InvoiceNumber: "INV-5442", Status: "AUTHORISED", SubTotal: 220, AmountDue: 20,
          Reference: "PO-998877", Date: "/Date(1733356800000+0000)/",
          LineItems: [{ Description: "Site clean Lot 24 Frohloff Court" }],
        }],
      });
    },
  });
  const result = await handleXeroQueueItem("chk", h.deps);
  assert.equal(result.action, "checked");
  assert.equal(result.status, "invoiced");
  assert.equal(h.calls.some(call => call.method === "PUT"), false);
  assert.equal(h.calls.some(call => call.method === "POST" && call.url.includes("api.xero.com")), false);
  assert.equal(h.store.money.xeroCheck.status, "invoiced");
  assert.equal(h.store.money.xeroCheck.matches[0].invoiceNumber, "INV-5442");
  assert.equal(h.store.money.companyId, "heartwood");
  assert.equal(h.store.jobPatch.xeroCheckPending, false);
  assert.equal(h.store.jobPatch.xeroCheck.matches, undefined);
  assert.equal(JSON.stringify(h.store.jobPatch).includes("220"), false);
  assert.equal(h.store.queue.status, "done");
});

test("a builder without a mapped contact is not searched, and a non-DRAFT body is refused before any send", async () => {
  const h = harness({
    queue: { status: "queued", type: "check", jobId: "j4" },
    job: { companyId: "heartwood", client: "Envision Homes", invoiceNo: "1" },
    fetchImpl: () => { throw new Error("network"); },
  });
  const result = await handleXeroQueueItem("chk2", h.deps);
  assert.equal(result.status, "not found");
  assert.equal(h.store.money.xeroCheck.note, NO_BUILDER_NOTE);
  assert.equal(h.calls.length, 0);

  const calls = [];
  const client = createXeroClient({
    clientId: "id",
    clientSecret: SECRET,
    fetchImpl: () => { calls.push("fetch"); return jsonResponse({}); },
  });
  await assert.rejects(() => client.createDraft({ Invoices: [{ Status: "AUTHORISED", InvoiceNumber: "1" }] }), XeroErr);
  assert.equal(calls.length, 0);
  const body = draftInvoiceBody({ invoiceNo: "9", description: "Clean", amountEx: 10, date: "2026-12-01" }, ORBIT, "2026-12-06");
  assert.equal(body.Invoices[0].Status, "DRAFT");
});

test("the same lot with spoil and backslab is narrowed by the task", () => {
  const invoices = [
    { InvoiceNumber: "1", Status: "DRAFT", SubTotal: 10, AmountDue: 10, Reference: "Lot 24 Frohloff", DateString: "2026-12-01", LineItems: [{ Description: "Spoil removal lot 24 Frohloff" }] },
    { InvoiceNumber: "2", Status: "DRAFT", SubTotal: 20, AmountDue: 20, Reference: "Lot 24 Frohloff", DateString: "2026-12-01", LineItems: [{ Description: "Backslab lot 24 Frohloff" }] },
  ];
  const spoil = scoreJob({ address: "Lot 24 Frohloff Court", type: "spoil" }, invoices);
  assert.equal(spoil.status, "draft");
  assert.equal(spoil.matches.length, 1);
  assert.equal(spoil.matches[0].invoiceNumber, "1");
  assert.equal(spoil.matches[0].matchedOn.includes("task"), true);
});

test("a token error does not keep the secret, and builder invoices are paged with GET", async () => {
  const h = harness({
    queue: { status: "queued", jobId: "j1", invoiceNo: "1", contact: "Silkwood Homes", description: "Clean", amountEx: 1, date: "2026-12-01" },
    job: { companyId: "heartwood" },
    fetchImpl: () => jsonResponse({ error: SECRET }, 401),
  });
  const result = await handleXeroQueueItem("q", h.deps);
  assert.equal(result.action, "error");
  assert.equal(result.error.includes(SECRET), false);
  assert.equal(h.store.queue.error.includes(SECRET), false);

  const pages = [];
  const client = createXeroClient({
    clientId: "id",
    clientSecret: SECRET,
    now: () => new Date("2026-12-06T00:00:00Z"),
    fetchImpl: url => {
      pages.push(String(url));
      if (String(url).includes("identity.xero.com")) return jsonResponse({ access_token: "tok" });
      const page = pages.filter(item => item.includes("page=")).length;
      const invoices = Array.from({ length: page === 1 ? 100 : 3 }, (_, i) => ({ InvoiceID: page + "-" + i, Status: "DRAFT" }));
      return jsonResponse({ Invoices: invoices });
    },
  });
  const rows = await client.builderInvoices(ORBIT);
  assert.equal(rows.length, 103);
  assert.equal(pages.filter(url => url.includes("page=")).length, 2);
  assert.equal(pages.some(url => url.includes("PUT") || url.includes("/Email")), false);
});

test("the trigger is the live worker, and Jobber imports do not queue Xero", () => {
  const src = readFileSync(new URL("../functions/xero-queue-worker.js", import.meta.url), "utf8");
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  const stub = readFileSync(new URL("../functions/pro/xero-queue.js", import.meta.url), "utf8");
  const jobber = readFileSync(new URL("../functions/shared/jobber-complete.js", import.meta.url), "utf8");
  const appJobber = readFileSync(new URL("../../app/features/jobber-complete.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(src, /document: "xeroQueue\/\{id\}"/);
  assert.match(src, /\.\.\.workerLogFields\(result\)/);
  const failed = workerLogFields({ action: "error", error: "Xero contact 'Oliver Frank (Dixon Homes)': 0 matches (need exactly 1)" });
  assert.deepEqual(failed, ["error", "Xero contact 'Oliver Frank (Dixon Homes)': 0 matches (need exactly 1)"]);
  const leaked = "token HTTP 401: access_token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.aaa.bbb client_secret=super-secret-value Bearer eyJhbGciOiJIUzI1NiJ9.ccc.ddd";
  const hidden = redactLogText(leaked);
  assert.equal(hidden.includes("eyJ"), false);
  assert.equal(hidden.includes("super-secret-value"), false);
  assert.match(hidden, /access_token=\[secret\]/);
  assert.match(hidden, /Bearer \[token\]/);
  assert.deepEqual(workerLogFields({ action: "draft", invoiceNo: "5489" }), ["draft", "5489"]);
  assert.match(src, /concurrency: 1/);
  assert.match(src, /defineSecret\("XERO_CLIENT_SECRET"\)/);
  assert.match(src, /730DD6D7B19C40AE8705B816885A1671/);
  assert.match(src, /Status: "DRAFT"/);
  assert.doesNotMatch(src, /Status: "AUTHORISED"|Status: "SUBMITTED"/);
  assert.match(index, /export \{ xeroQueueWorker \} from "\.\/xero-queue-worker\.js"/);
  assert.doesNotMatch(index, /from "\.\/pro\/xero-queue\.js"/);
  assert.match(stub, /not-a-product-feature/);
  assert.doesNotMatch(jobber, /xeroQueue/);
  assert.doesNotMatch(appJobber, /xeroQueue/);
  assert.match(app, /Creating \$\{ok\.length === 1 \? "draft" : ok\.length \+ " drafts"\} in Xero…/);
});
