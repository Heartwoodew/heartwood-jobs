// Builder colours: one stable colour per builder, per company. Crew see the colour and not a price.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CARD_SUB, INK, PALETTE, PAST, builderKey, builderNameOf, colourFold, colourFor, colourStyle,
  contrast, legendForJobs, legendHtml, normBuilderName, readableEdge, tintFor,
} from "../../app/features/builder-colours.js";

const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../../app/styles.css", import.meta.url), "utf8");
const rules = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
const src = readFileSync(new URL("../../app/features/builder-colours.js", import.meta.url), "utf8");

const HEARTWOOD = [
  "Torsion Built Pty Ltd",
  "Dixon Homes",
  "Oliver Frank",
  "Orbit Homes (Qld) Pty Ltd",
  "Silkwood Homes",
  "Coral Homes",
  "hipages",
  "Private",
];

test("the same builder keeps one colour, and legal suffixes do not split it", () => {
  const a = colourFor("Torsion Built Pty Ltd", { companyId: "heartwood" });
  const b = colourFor("Torsion Built", { companyId: "heartwood" });
  assert.equal(a.edge, b.edge);
  assert.equal(a.tint, b.tint);
  assert.equal(a.source, "auto");
  assert.equal(colourFor("Orbit Homes (Qld) Pty Ltd", { companyId: "heartwood" }).edge, colourFor("Orbit", { companyId: "heartwood" }).edge);
  assert.equal(colourFor("hipages", { companyId: "heartwood" }).edge, colourFor("Hipages", { companyId: "heartwood" }).edge);
  assert.equal(colourFold("Coral Homes"), colourFold("Coral Homes Qld Pty Ltd"));
  assert.equal(colourFor("Coral Homes", { companyId: "heartwood" }).edge, colourFor("Coral Homes Qld Pty Ltd", { companyId: "heartwood" }).edge);
  assert.notEqual(normBuilderName("Coral Homes"), normBuilderName("Coral Homes Qld Pty Ltd"));
  assert.deepEqual(colourFor("Dixon Homes", { companyId: "heartwood" }), colourFor("Dixon Homes", { companyId: "heartwood" }));
});

test("Heartwood's builders do not share a colour, and another company does not share the automatic key", () => {
  const edges = HEARTWOOD.map(name => colourFor(name, { companyId: "heartwood" }).edge);
  assert.equal(new Set(edges).size, HEARTWOOD.length);
  assert.notEqual(builderKey("Orbit Homes", "heartwood"), builderKey("Orbit Homes", "bravo"));
  assert.notEqual(colourFor("Torsion Built", { companyId: "heartwood" }).edge, colourFor("Torsion Built", { companyId: "bravo" }).edge);
  const blank = colourFor("", { companyId: "heartwood" });
  assert.equal(blank.source, "none");
  assert.equal(blank.label, "No client");
  assert.equal(builderNameOf({ client: "", builder: "Silkwood Homes" }), "Silkwood Homes");
  assert.equal(builderNameOf({ client: "Orbit", builder: "Silkwood Homes" }), "Orbit");
});

test("an admin override wins for that company's client, and a bad value stays on the automatic colour", () => {
  const clients = [{ id: "orbit", name: "Orbit Homes (Qld) Pty Ltd", color: "#9d174d", companyId: "bravo" }];
  const saved = colourFor("Orbit", { companyId: "bravo", clients });
  assert.equal(saved.source, "saved");
  assert.equal(saved.edge, "#9d174d");
  assert.equal(saved.label, "Orbit Homes (Qld) Pty Ltd");
  const ignored = colourFor("Orbit", { companyId: "bravo", clients: [{ name: "Orbit Homes", color: "red" }] });
  assert.equal(ignored.source, "auto");
  const injected = colourFor("Orbit", { companyId: "bravo", clients: [{ name: "Orbit", color: "#ffffff;background:url(https://evil)" }] });
  assert.equal(injected.source, "auto");
  assert.equal(colourStyle(injected).includes("url("), false);
  assert.match(colourStyle(saved), /^--bcol:#[0-9a-f]{6};--btint:#[0-9a-f]{6};--bink:#[0-9a-f]{6}$/);
  const yellow = readableEdge("#ffff00");
  assert.match(yellow, /^#[0-9a-f]{6}$/);
  assert.ok(contrast(yellow, "#ffffff") >= 3);
  assert.equal(readableEdge("red"), "");
});

test("card text, the late-job warning and the stripe stay readable", () => {
  for (const edge of PALETTE) {
    const tint = tintFor(edge);
    assert.ok(contrast(edge, "#ffffff") >= 3, edge);
    assert.ok(contrast(INK, tint) >= 4.5, edge + " ink");
    assert.ok(contrast(CARD_SUB, tint) >= 4.5, edge + " sub");
    assert.ok(contrast(PAST, tint) >= 4.5, edge + " late");
  }
  const saved = colourFor("Anyone", { companyId: "heartwood", clients: [{ name: "Anyone", color: "#ffff00" }] });
  assert.ok(contrast(INK, saved.tint) >= 4.5);
  assert.ok(contrast(CARD_SUB, saved.tint) >= 4.5);
  assert.ok(contrast(PAST, saved.tint) >= 4.5);
  assert.ok(contrast(saved.edge, "#ffffff") >= 3);
});

test("the legend names builders and does not carry a price", () => {
  const jobs = [
    { client: "Torsion Built Pty Ltd", poAmount: 450, invoiceAmount: 900 },
    { client: "Dixon Homes", poAmount: 10 },
    { client: "Orbit <script>", invoiceAmount: 1 },
    { client: "Torsion Built" },
  ];
  const html = legendForJobs(jobs, { companyId: "heartwood" });
  assert.match(html, /aria-label="Builder colours"/);
  assert.match(html, /Torsion Built Pty Ltd/);
  assert.match(html, /Dixon Homes/);
  assert.match(html, /Orbit &lt;script&gt;/);
  assert.equal((html.match(/bleg-i/g) || []).length, 3);
  assert.doesNotMatch(html, /450|900|poAmount|invoiceAmount|\$/);
  assert.equal(legendHtml([], { companyId: "heartwood" }), "");
  assert.doesNotMatch(src, /poAmount|invoiceAmount|quoteAmount/);
});

test("the board, the job list, my jobs and the crew map use the colour, and status marks stay", () => {
  assert.match(sw, /callup-shell-v226-truck-hazard-routing/);
  assert.match(sw, /features\/builder-colours\.js/);
  assert.match(app, /callup-shell-v226-truck-hazard-routing/);
  const chip = app.slice(app.indexOf("function dispatchChip"), app.indexOf("function inviteDisplayNow"));
  assert.match(chip, /builderTone\(builderNameOf\(j\)\)/);
  assert.match(chip, /past-finish/);
  assert.match(chip, /Runs past finish time/);
  assert.match(chip, /bstat done/);
  assert.doesNotMatch(chip, /poAmount|invoiceAmount/);
  const board = app.slice(app.indexOf("function dispatchView"), app.indexOf("function doneToday"));
  assert.match(board, /builderLegend\(visible\)/);
  const jobs = app.slice(app.indexOf("function jobsView"), app.indexOf("function unscheduledView"));
  assert.match(jobs, /builderLegend\(list\)/);
  const mine = app.slice(app.indexOf("function opCard"), app.indexOf("function bindOp"));
  assert.match(mine, /builderTone\(builderNameOf\(j\)\)/);
  assert.match(mine, /bstat done/);
  assert.doesNotMatch(mine, /poAmount|invoiceAmount|\$\$\(/);
  const today = app.slice(app.indexOf('if (ui.opTab === "today")'), app.indexOf("const groups = ui.opTab"));
  assert.match(today, /builderLegend\(todayJobs\)/);
  assert.match(app, /crewJobIcon\(L, pin\.edge\)/);
  assert.doesNotMatch(app, /crewIcon\(L, "#b45309"\)/);
  assert.match(css, /\.dchip\.bcol\.q-comp/);
  assert.match(css, /\.dchip\.past-finish,\.mdc\.past-finish\{box-shadow:inset 0 0 0 2px #8a4b08\}/);
  assert.match(css, /body\.operator \.mrow\.opj\.bcol/);
});

test("only an admin can set a builder colour, and crew still cannot read prices from it", () => {
  const view = app.slice(app.indexOf("function clientColourControl"), app.indexOf("function clientsView"));
  assert.match(view, /if \(!isAdm\(\)\) return swatch/);
  assert.match(view, /type="color"/);
  assert.match(view, /data-cclear/);
  assert.doesNotMatch(view, /poAmount|invoiceAmount|\$\$\(/);
  const save = app.slice(app.indexOf("function bindClients"), app.indexOf("function clientNamesNow"));
  assert.match(save, /if \(!c \|\| !edge \|\| !isAdm\(\)\) return/);
  assert.match(save, /color: deleteField\(\)/);
  const block = rules.slice(rules.indexOf("match /clients/{cid}"), rules.indexOf("// BEGIN INBOX IMPORT RULES"));
  assert.match(block, /function clientColourOk\(\)/);
  assert.match(block, /docData\(\)\.color\.matches\("\^#\[0-9A-Fa-f\]\{6\}\$"\)/);
  assert.match(block, /allow list: if companyStaff\(\) && prevData\(\)\.companyId == callerCompany\(\)/);
  assert.match(block, /allow create: if isAdmin\(\) && clientColourOk\(\) && docCompany\(docData\(\)\) == "heartwood"/);
  assert.match(block, /Heartwood supervisors/);
  assert.match(rules, /function jobMoneyKeys\(\) \{ return \["poAmount"/);
});
