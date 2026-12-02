import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { completionNoteField, completionNoteText, jobCompleted, stripMoney } from "../app/features/completed-note.js";

const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
const SHELL = "callup-shell-v212-photo-restore-verify";

const chip = app.slice(app.indexOf("function dispatchChip"), app.indexOf("function inviteDisplayNow"));
const admin = app.slice(app.indexOf("function renderAdmin()"), app.indexOf("// A drop uses the same save"));

function doneJob(extra = {}) {
  return {
    id: "kwgf",
    status: "Done",
    address: "Lot 80 Fitzgerald Cct, Brisbane",
    client: "Orbit Homes",
    description: "Site clean",
    log: [
      { text: "On site, gate was open", byName: "Pat" },
      { text: "Swept the slab and took the extra load. Client happy.", byName: "Pat" },
    ],
    ...extra,
  };
}

test("a finished job uses the last diary line, which is what Complete job saves", () => {
  const job = doneJob();
  assert.equal(jobCompleted(job), true);
  assert.equal(completionNoteField(job), "log");
  assert.equal(completionNoteText(job, { showMoney: true }), "Swept the slab and took the extra load. Client happy.");
  assert.equal(completionNoteText({ status: "Done", sm8Status: "Completed", log: [{ t: "Legacy line" }] }), "Legacy line");
  assert.equal(completionNoteText({ status: "Scheduled", log: [{ text: "Not finished" }] }), "");
  assert.equal(completionNoteText({ status: "In progress", log: [{ text: "Still going" }] }), "");
  assert.equal(completionNoteText({ status: "Done", log: [] }), "");
  assert.equal(completionNoteText({ status: "Done", notes: "Office only. $900", log: [] }), "");
  assert.equal(completionNoteText({ status: "Cancelled", sm8Status: "Unsuccessful", log: [{ text: "No access" }] }), "");
});

test("a stored completion note field wins over the diary", () => {
  const job = doneJob({ completionNote: "Finished. Hose left with the supervisor." });
  assert.equal(completionNoteField(job), "completionNote");
  assert.equal(completionNoteText(job), "Finished. Hose left with the supervisor.");
  const named = doneJob({ finishNote: "All clean." });
  assert.equal(completionNoteField(named), "finishNote");
  assert.equal(completionNoteText(doneJob({ completionNotes: "Two loads." }), { showMoney: false }), "Two loads.");
  assert.equal(completionNoteField(doneJob({ completionSummary: "Done for the builder." })), "completionSummary");
  assert.equal(completionNoteField(doneJob({ completeNote: "Left site at 2." })), "completeNote");
});

test("crew text drops prices and the office text keeps them", () => {
  const job = doneJob({
    log: [{ text: "Extra load was $450 ex GST, plus AUD 20. Charged 120 ex GST. Gate code 2468." }],
    poAmount: 900,
    invoiceAmount: 1200,
    quoteAmount: 800,
  });
  const crew = completionNoteText(job, { showMoney: false });
  const office = completionNoteText(job, { showMoney: true });
  assert.match(office, /\$450/);
  assert.match(office, /120 ex GST/);
  assert.equal(crew.includes("$"), false);
  assert.doesNotMatch(crew, /450|120 ex GST|AUD/);
  assert.match(crew, /Gate code 2468/);
  assert.match(crew, /\[price removed\]/);
  assert.equal(stripMoney("$1,200.50 plus 80 dollars"), "[price removed] plus [price removed]");
  assert.equal(JSON.stringify(crew).includes("poAmount"), false);
});

test("the week board card shows a Completed badge, a muted card, and the note under the address", () => {
  assert.match(sw, new RegExp(`const VERSION = "${SHELL}"`));
  assert.match(sw, /features\/completed-note\.js/);
  assert.match(app, new RegExp(`let SHELL_VERSION = "${SHELL}"`));
  assert.match(chip, /completionNoteText\(j, \{ showMoney: canSeeMoney\(\) \}\)/);
  assert.match(chip, /class="bstat done qpill completed">✔ Completed/);
  assert.match(chip, /finished \? "completed"/);
  assert.match(chip, /class="dnote" title="\$\{esc\(note\)\}"/);
  assert.match(chip, /\$\{esc\(note\)\}<\/div>/);
  assert.match(chip, /\$\{note \? " · " \+ esc\(note\) : ""\}/);
  assert.doesNotMatch(chip, /poAmount|invoiceAmount|quoteAmount|\$\$\(/);
  assert.match(css, /\.dchip\.completed,\.dchip\.bcol\.completed,\.dchip\.q-comp\.completed\{background:#e4e9ee/);
  assert.match(css, /\.dchip \.qpill\.completed\{background:#5c6b7a/);
  assert.match(css, /\.dchip \.dnote\{[^}]*-webkit-line-clamp:2/);
  assert.match(css, /\.dchip \.dnote\{[^}]*line-clamp:2/);
  assert.match(css, /\.dchip \.dnote\{[^}]*max-height:2\.7em/);
});

test("dispatch stays admin-only", () => {
  assert.match(admin.slice(0, 500), /if \(!me \|\| me\.role !== "admin"\) return;/);
  assert.match(admin, /ui\.view === "dispatch" \? dispatchView\(all\)/);
});
