import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  dumpedHeadline, dumpedWeightChipHtml, dumpedWeightDetailHtml, isSiteCleanJob, receiptShowsWeight, receiptWeightUnread,
} from "../app/features/dump-weight.js";

const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");

test("a site clean job shows the dumped total and each receipt weight, with no money", () => {
  const job = {
    type: "clean",
    dumpedWeight: {
      tonnes: 4.5,
      receiptCount: 2,
      unreadCount: 1,
      lines: [
        { supplier: "Veolia Wattle Glen", weightTonnes: 3, unread: false },
        { supplier: "Remondis", weightTonnes: 1.5, unread: false },
        { supplier: "Zilch", weightTonnes: null, unread: true },
      ],
    },
  };
  assert.equal(isSiteCleanJob(job), true);
  assert.equal(dumpedHeadline(job.dumpedWeight), "Dumped: 4.50 t from 2 receipts · 1 not read");
  const html = dumpedWeightDetailHtml(job, value => String(value));
  assert.match(html, /Dumped: 4\.50 t from 2 receipts/);
  assert.match(html, /Veolia Wattle Glen — 3\.00 t/);
  assert.match(html, /weight not read/);
  assert.doesNotMatch(html, /\$|amountInc|price|gst/i);
  const chip = dumpedWeightChipHtml(job, value => String(value));
  assert.match(chip, />4\.50 t</);
  assert.equal(dumpedWeightDetailHtml({ type: "spoil", dumpedWeight: job.dumpedWeight }), "");
  assert.equal(receiptShowsWeight({ supplier: "BMI" }), true);
  assert.equal(receiptShowsWeight({ supplier: "Bunnings", amountInc: 12 }), false);
  assert.equal(receiptWeightUnread({ supplier: "Flowrite", weightTonnes: null, confidence: 0 }), true);
  assert.equal(receiptWeightUnread({ supplier: "Flowrite", tonnes: 2 }), false);
});

test("the job card and the service worker include the dumped weight", () => {
  assert.match(sw, /const VERSION = "callup-shell-v212-photo-restore-verify"/);
  assert.match(sw, /features\/dump-weight\.js/);
  assert.match(app, /dumpedWeightChipHtml\(j, esc\)/);
  assert.match(app, /dumpedWeightDetailHtml/);
  assert.match(app, /Save weight/);
});
