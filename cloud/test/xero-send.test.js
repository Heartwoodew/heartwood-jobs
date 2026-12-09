// Send to Xero: a missing invoice price is shown from the PO and is not queued until confirmed.
// Crew never see these strings. Jobber imports still do not set a price or queue Xero.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assignBlock, assignGapMessage, invoiceClickOpensJob, invoicePriceDefault, moneyAmount, numbersFailedMessage, planXeroQueue,
  priceFromInvoiceRow, priceGapMessage, xeroDraftConfirm, xeroHoldMessage, xeroSendBlock,
} from "../../app/features/xero-send.js";

const ALEX = "1JKLsoxkQNfkphBBO0vDz2ziEyj2";
const office = { role: "admin", companyId: "heartwood", uid: ALEX, xeroUids: [ALEX], civil: false, testCompany: false, selected: 1 };

test("a missing invoice price defaults to the PO amount, ex GST, and a saved price wins", () => {
  assert.deepEqual(invoicePriceDefault({ poAmount: 484 }), { amount: 484, source: "po" });
  assert.deepEqual(invoicePriceDefault({ invoiceAmount: null, poAmount: "484" }), { amount: 484, source: "po" });
  assert.deepEqual(invoicePriceDefault({ invoiceAmount: "", poAmount: 484 }), { amount: 484, source: "po" });
  assert.deepEqual(invoicePriceDefault({ invoiceAmount: 500, poAmount: 484 }), { amount: 500, source: "invoice" });
  assert.deepEqual(invoicePriceDefault({ invoiceAmount: 0, poAmount: 484 }), { amount: 0, source: "invoice" });
  assert.deepEqual(invoicePriceDefault({}), { amount: null, source: "none" });
  assert.equal(moneyAmount("1,484.5"), 1484.5);
});

test("the amount box is what gets sent; an emptied box does not silently reuse the PO", () => {
  assert.deepEqual(priceFromInvoiceRow({ poAmount: 484 }, "484"), { amount: 484, source: "po", fromPo: true });
  assert.deepEqual(priceFromInvoiceRow({ poAmount: 484 }, ""), { amount: null, source: "none", fromPo: false });
  assert.deepEqual(priceFromInvoiceRow({ poAmount: 484 }, "490"), { amount: 490, source: "typed", fromPo: false });
  assert.deepEqual(priceFromInvoiceRow({ invoiceAmount: 500, poAmount: 484 }, "500"), { amount: 500, source: "invoice", fromPo: false });
  assert.equal(priceFromInvoiceRow({ poAmount: 484 }).amount, null);
});

test("every early stop has a visible reason", () => {
  const cases = [
    [{ ...office, role: "operator" }, "not-admin", /admin only/],
    [{ ...office, companyId: "bravo" }, "wrong-company", /only for Heartwood/],
    [{ ...office, uid: "someone" }, "not-xero", /cannot send to Xero/],
    [{ ...office, civil: true }, "civil", /Civil Foreman/],
    [{ ...office, testCompany: true }, "test", /test company/],
    [{ ...office, selected: 0 }, "none", /Tick a job first/],
  ];
  for (const [ctx, code, pattern] of cases) {
    const stopped = xeroSendBlock(ctx);
    assert.equal(stopped.code, code);
    assert.match(stopped.button, pattern);
    assert.match(stopped.message, pattern);
    assert.match(stopped.message, /Nothing was sent|not sent|not queued/);
  }
  assert.equal(xeroSendBlock(office), null);
  const csv = assignBlock({ role: "admin", civil: false, selected: 1, xero: false });
  assert.equal(csv, null);
});

test("a PO price is not queued until it has been confirmed, and a confirmed price is", () => {
  const columbia = { id: "j_jobber_948_columbia", address: "34 Columbia Dr", invoiceNo: "5487", poAmount: 484 };
  const guessed = planXeroQueue([columbia], { skipConfirm: true });
  assert.equal(guessed.ready.length, 0);
  assert.match(priceGapMessage(guessed.needPrice), /\$484\.00 ex GST/);
  assert.match(priceGapMessage(guessed.needPrice), /Nothing was sent/);
  const confirmed = planXeroQueue([{ ...columbia, invoiceAmount: 484, priceConfirmed: true, invoiceAmountFromPo: true }], { skipConfirm: true });
  assert.equal(confirmed.ready.length, 1);
  assert.equal(confirmed.ready[0].amount, 484);
  const text = xeroDraftConfirm([{ label: "34 Columbia Dr", amount: 484, fromPo: true }], { assigning: true });
  assert.match(text, /\$484\.00 ex GST/);
  assert.match(text, /PO price/);
  assert.match(text, /DRAFT/);
  assert.match(text, /not approved or emailed/);
  assert.match(text, /exclusive of GST/i);
});

test("already sent, still queued, and a failed numbering each say what happened", () => {
  const now = Date.parse("2026-12-09T00:00:00Z");
  const base = { address: "34 Columbia Dr", invoiceNo: "5487", invoiceAmount: 484, priceConfirmed: true };
  const sent = planXeroQueue([{ ...base, xeroStatus: "draft" }], { now });
  assert.match(xeroHoldMessage(sent), /Already sent to Xero/);
  assert.equal(sent.ready.length, 0);
  const waiting = planXeroQueue([{ ...base, xeroStatus: "queued", xeroQueuedAt: "2026-12-09T00:00:00Z" }], { now });
  assert.match(xeroHoldMessage(waiting), /Still queued for Xero/);
  const stalled = planXeroQueue([{ ...base, xeroStatus: "queued", xeroQueuedAt: "2026-12-08T00:00:00Z" }], { now });
  assert.match(xeroHoldMessage(stalled), /Still waiting to go to Xero/);
  assert.match(xeroHoldMessage(planXeroQueue([{ address: "2 Creek Rd" }], { now })), /invoice number/);
  assert.match(assignGapMessage([{ label: "2 Creek Rd", amount: null, po: null, date: "2026-12-01", contact: "Silkwood" }]), /Set a price/);
  assert.match(numbersFailedMessage("already numbered: 5486"), /already numbered: 5486/);
  assert.match(numbersFailedMessage("failed-precondition"), /Nothing was sent to Xero/);
});

test("the invoices screen shows the PO price, a disabled reason, and does not put money on the crew card", () => {
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const bind = app.slice(app.indexOf("function bindInvoices"), app.indexOf("async function assignNumbers"));
  assert.ok(bind.indexOf("const bindSup") >= 0 && bind.indexOf("const bindSup") < bind.indexOf("bindExIncPair("), "over-PO note must not call bindSup before it exists");
  const inv = app.slice(app.indexOf("function invoicesView"), app.indexOf("function invFloor"));
  const send = app.slice(app.indexOf("async function sendToXero"), app.indexOf("function xeroCsv"));
  const num = app.slice(app.indexOf("async function assignNumbers"), app.indexOf("async function markInvoiced"));
  assert.match(inv, /po-price/);
  assert.match(inv, /id="xero-why"/);
  assert.match(inv, /id="xero-msg"/);
  assert.match(inv, /canSeeMoney\(\)/);
  assert.match(send, /amountEx: row\.amount/);
  assert.match(send, /showInvNotice/);
  assert.match(send, /Creating \$\{ok\.length === 1 \? "draft" : ok\.length \+ " drafts"\} in Xero…/);
  assert.doesNotMatch(send, /amountEx:.*poAmount/);
  assert.doesNotMatch(send, /if \(!canXero\(\)\) return;/);
  assert.doesNotMatch(send, /if \(!invoiceAutomationAllowed\(civilOn\(\)\)\) return;/);
  assert.match(num, /priceConfirmed: true/);
  assert.match(num, /numbersFailedMessage/);
  assert.match(num, /tx\.set\(doc\(db, JOB_MONEY_COLLECTION, j\.id\), jobMoneyDoc/);
  const outside = app.slice(0, app.indexOf("function invoicesView")) + app.slice(app.indexOf("async function markInvoiced"));
  assert.doesNotMatch(outside, /po-price/);
  const jobber = readFileSync(new URL("../../app/features/jobber-complete.js", import.meta.url), "utf8");
  assert.doesNotMatch(jobber, /xeroQueue/);
  assert.match(jobber, /invoiceAmount/);
  assert.match(jobber, /never|stay where they are/);
});

function chain(tag, cls, parent) {
  return { nodeType: 1, tagName: tag, className: cls || "", parentElement: parent || null };
}

test("tapping the job on an invoice row opens it, and the price and tick do not", () => {
  const row = chain("tr", "jr");
  const name = chain("b", "", chain("td", "iopen", row));
  const address = chain("div", "sub", chain("td", "iopen", row));
  assert.equal(invoiceClickOpensJob(name), true);
  assert.equal(invoiceClickOpensJob(address), true);
  assert.equal(invoiceClickOpensJob(row), true);
  assert.equal(invoiceClickOpensJob({ nodeType: 3, parentElement: name }), true);
  assert.equal(invoiceClickOpensJob(chain("input", "isel", chain("td", "", row))), false);
  assert.equal(invoiceClickOpensJob(chain("input", "iamt", chain("td", "", row))), false);
  assert.equal(invoiceClickOpensJob(chain("input", "iamt-inc", chain("td", "", row))), false);
  assert.equal(invoiceClickOpensJob(chain("input", "idesc", chain("td", "", row))), false);
  assert.equal(invoiceClickOpensJob(chain("button", "sm-btn iremove", chain("td", "", row))), false);
  assert.equal(invoiceClickOpensJob(chain("button", "sm-btn irestore", chain("td", "", row))), false);
  assert.equal(invoiceClickOpensJob(chain("button", "sm-btn emailsup", chain("td", "", row))), false);
  assert.equal(invoiceClickOpensJob(chain("a", "", row)), false);
  assert.equal(invoiceClickOpensJob(chain("td", "iopen")), false);
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const render = app.slice(app.indexOf("function renderAdmin"), app.indexOf("function jobFormFor"));
  assert.ok(render.indexOf("bindInvoiceRowOpen(A)") >= 0 && render.indexOf("bindInvoiceRowOpen(A)") < render.indexOf("bindInvoices(A)"));
  assert.match(render, /if \(el\.closest\("table\.jt\.inv"\)\) return;/);
  const open = app.slice(app.indexOf("function bindInvoiceRowOpen"), app.indexOf("function bindInvoices"));
  assert.match(open, /invoiceClickOpensJob\(ev\.target\)/);
  assert.match(open, /\(ui\.done \|\| \[\]\)\.find/);
  assert.match(open, /el\.draggable = false/);
  const css = readFileSync(new URL("../../app/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.jt\.inv tr\.jr td:first-child\{[^}]*grid-row:1!important;align-self:start/);
  assert.doesNotMatch(css, /\.jt\.inv tr\.jr td:first-child\{[^}]*grid-row:1 \/ 9/);
  assert.match(css, /\.jt\.inv tr\.jr td\.iopen\{min-height:44px\}/);
});
