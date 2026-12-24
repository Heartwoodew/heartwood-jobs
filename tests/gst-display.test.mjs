import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exFromInc, exIncText, incFromEx, incText, toCents } from "../app/features/gst-display.js";

const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
const xero = readFileSync(new URL("../cloud/functions/xero-queue-worker.js", import.meta.url), "utf8");

test("inclusive GST is ex × 1.1 rounded to cents", () => {
  assert.equal(exIncText(1450), "$1,450.00 ex GST / $1,595.00 inc GST");
  assert.equal(incText(1450), "$1,595.00 inc GST");
  assert.equal(incFromEx(1450), 1595);
  assert.equal(incFromEx(10.35), 11.39);
  assert.equal(incFromEx(10.33), 11.36);
  assert.equal(incFromEx(10.05), 11.06);
  assert.equal(incFromEx(0), 0);
  assert.equal(exIncText(""), "");
  assert.equal(exIncText(null), "");
  assert.equal(exIncText("nope"), "");
  assert.equal(toCents("  "), null);
});

test("an inclusive figure converts back to the ex-GST amount that is stored", () => {
  assert.equal(exFromInc(1595), 1450);
  assert.equal(exFromInc(11.39), 10.35);
  assert.equal(exFromInc(""), null);
  assert.equal(incFromEx(exFromInc(100)), 100);
  assert.equal(incFromEx(exFromInc(1595.5)), 1595.5);
});

test("admin screens show both figures and crew keep a hidden ex field with no GST text", () => {
  const form = app.slice(app.indexOf('canSeeMoney() ? `<div class="row gst-pair">'), app.indexOf("n || !canFindPo()"));
  assert.match(form, /PO value \$ \(ex GST\)/);
  assert.match(form, /data-gst-inc/);
  assert.match(form, /data-gst-live/);
  assert.match(form, /or type inc GST/);
  const hiddenAt = form.indexOf('` : `<input type="hidden" name="poAmount"');
  assert.ok(hiddenAt > 0);
  const hidden = form.slice(hiddenAt);
  assert.match(hidden, /type="hidden" name="poAmount"/);
  assert.doesNotMatch(hidden, /inc GST|data-gst|exIncText/);
  assert.match(app, /canSeeMoney\(\) && c\.amount != null \? ` · \$\{esc\(exIncText\(c\.amount\)\)\}`/);
  assert.match(app, /class="iamt-inc"/);
  assert.match(app, /bindExIncPair\(f\.poAmount/);
  assert.match(app, /class="dp-amt">\$\{canSeeMoney\(\) && amt\(j\) != null \? esc\(exIncText\(amt\(j\)\)\) : ""\}/);
});

test("stored money, the over-PO check and the Xero draft stay ex GST", () => {
  assert.match(app, /poAmount: f\.poAmount\.value === "" \? null : Math\.round\(\+f\.poAmount\.value \* 100\) \/ 100/);
  assert.match(app, /const overBy = \(j, amt = j\.invoiceAmount\) => \(amt == null \|\| amt === "" \|\| j\.poAmount == null \|\| !\(\+amt > \+j\.poAmount \+ 0\.005\)\) \? 0 : Math\.round\(\(\+amt - \+j\.poAmount\) \* 100\) \/ 100/);
  assert.match(app, /amountEx: \+j\.invoiceAmount/);
  assert.match(app, /save\(el, "invoiceAmount", v => v === "" \? null : Math\.round\(\+v \* 100\) \/ 100\)/);
  assert.match(app, /tx\.set\(doc\(db, JOB_MONEY_COLLECTION, j\.id\), jobMoneyDoc\(j\.id, myCompanyId\(\), \{ invoiceAmount: j\.invoiceAmount \}/);
  assert.match(xero, /LineAmountTypes: "Exclusive"/);
  assert.match(xero, /UnitAmount: round2\(q\.amountEx\)/);
  assert.doesNotMatch(readFileSync(new URL("../app/features/performance.js", import.meta.url), "utf8"), /exIncText|gst-display/);
});
