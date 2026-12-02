import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildEmailEntry, emailActivityLine, emailIsMoney, emailSummaryHtml, emailsSectionHtml,
  jobIdsForQuote, visibleJobEmails,
} from "../app/features/job-emails.js";

const AT = "2026-12-02T05:20:00.000Z";
const photos = buildEmailEntry({
  to: [{ name: "Silkwood", email: "po@silkwood.example" }],
  subject: "[Job Photos] Job #4412 – 12 Cedar St",
  kind: "photos",
  sentBy: "alex",
  sentByName: "Alex",
  at: AT,
  status: "sent",
}).entry;
const quote = buildEmailEntry({
  to: ["buyer@silkwood.example"],
  subject: "Quote from Heartwood",
  kind: "quote",
  sentBy: "alex",
  sentByName: "Alex",
  at: "2026-12-02T04:00:00.000Z",
  status: "sent",
}).entry;
const opened = buildEmailEntry({
  to: ["office@heartwoodew.com"],
  subject: "[Job Photos] Job #9",
  kind: "photos",
  sentBy: "crew1",
  sentByName: "Sam",
  at: AT,
  status: "opened-in-mail-app",
}).entry;

test("a sent photo email reads as sent, and a mail-app open does not claim sent", () => {
  assert.equal(emailActivityLine(photos), "Email sent to Silkwood (po@silkwood.example) - Photos - 2 Dec 3:20pm by Alex");
  assert.equal(emailActivityLine(opened), "Opened email to office@heartwoodew.com - Photos - 2 Dec 3:20pm by Sam");
  const failed = { ...photos, status: "failed" };
  assert.match(emailActivityLine(failed), /^Email failed to Silkwood/);
  assert.equal(emailIsMoney(photos), false);
  assert.equal(emailIsMoney(quote), true);
  assert.equal(emailIsMoney({ kind: "job", subject: "PO exceeded - 12 Cedar St - PO TB100" }), true);
  assert.equal(emailIsMoney({ kind: "supervisor", subject: "12 Cedar St PO TB100" }), false);
});

test("crew see photo emails and never quote, PO or dollar subjects", () => {
  const job = { id: "j1", emailsSent: [photos, { ...quote, kind: "job", subject: "Invoice amount $640 ex GST" }] };
  const money = { emailsSent: [quote] };
  const crew = visibleJobEmails(job, money, { showMoney: false });
  assert.deepEqual(crew.map(row => row.kind), ["photos"]);
  const html = emailsSectionHtml(job, money, { showMoney: false });
  assert.match(html, /Emails/);
  assert.match(html, /Email sent to Silkwood \(po@silkwood\.example\) - Photos/);
  assert.doesNotMatch(html, /Quote|Invoice|\$640|buyer@silkwood/);
  const office = emailsSectionHtml(job, money, { showMoney: true });
  assert.match(office, /Quote/);
  assert.match(office, /buyer@silkwood\.example/);
  assert.doesNotMatch(office, /\$640|\$/);
  const sum = emailSummaryHtml(job, money, { showMoney: true });
  assert.match(sum, /class="jemail-sum"/);
  assert.match(sum, /Photos/);
  assert.equal(emailSummaryHtml({ emailsSent: [] }, null, { showMoney: false }), "");
});

test("quote sends attach to the job, the source job, and split jobs", () => {
  assert.deepEqual(jobIdsForQuote({ jobId: "a", sourceJobId: "b", jobIds: ["a", "c"] }), ["a", "b", "c"]);
  assert.deepEqual(jobIdsForQuote({ sourceJobId: "bad id" }), []);
  const bad = buildEmailEntry({ status: "posted", at: AT, kind: "job" });
  assert.equal(bad.ok, false);
});

test("the shell is callup-shell-v212-photo-restore-verify and the job screens show the email log", () => {
  const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  const ticket = readFileSync(new URL("../app/features/support-ticket.js", import.meta.url), "utf8");
  assert.match(sw, /const VERSION = "callup-shell-v212-photo-restore-verify"/);
  assert.match(sw, /features\/job-emails\.js/);
  assert.match(app, /let SHELL_VERSION = "callup-shell-v212-photo-restore-verify"/);
  assert.match(ticket, /export const SHELL_VERSION = "callup-shell-v212-photo-restore-verify"/);
  assert.match(app, /function emailSection/);
  assert.match(app, /recordOpenedEmail/);
  assert.match(app, /photosEmailedCount/);
  assert.match(app, /kind: "po"/);
  assert.match(app, /kind: "swms"/);
  assert.match(app, /kind: "supervisor"/);
});
