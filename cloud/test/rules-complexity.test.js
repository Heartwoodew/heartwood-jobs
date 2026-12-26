// Measures cloud/firestore.production.rules. Does not call the production Rules API.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Measured on main before the scope-tree shrink, with cloud/scripts/rules-complexity.py.
// matches is the current ruleset (inbound forward added config, mail, drafts, routes, seen).
// rootFunctions: helpers on the database match, inherited by every collection.
// scopeWeight: sum over matches of functions visible there (the compiler's scope tree).
// maxCallDepth: longest helper call chain.
const BEFORE = {
  bytes: 163877,
  functions: 306,
  rootFunctions: 303,
  matches: 81,
  maxMatchNesting: 2,
  maxCallDepth: 8,
  scopeWeight: 22879,
  maxFunctionsVisible: 303,
};

function measure() {
  const script = fileURLToPath(new URL("../scripts/rules-complexity.py", import.meta.url));
  const rules = fileURLToPath(new URL("../firestore.production.rules", import.meta.url));
  const run = spawnSync("python3", [script, rules], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  return JSON.parse(run.stdout);
}

test("production rules are a smaller scope tree than the file that 503s", () => {
  const after = measure();
  const lines = [
    "metric                before     after",
    `bytes                 ${BEFORE.bytes}    ${after.bytes}`,
    `functions             ${BEFORE.functions}       ${after.functions}`,
    `database-scope fns    ${BEFORE.rootFunctions}       ${after.rootFunctions}`,
    `matches               ${BEFORE.matches}        ${after.matches}`,
    `max match nesting     ${BEFORE.maxMatchNesting}         ${after.maxMatchNesting}`,
    `max call depth        ${BEFORE.maxCallDepth}         ${after.maxCallDepth}`,
    `scope weight          ${BEFORE.scopeWeight}     ${after.scopeWeight}`,
    `widest scope          ${BEFORE.maxFunctionsVisible}       ${after.maxFunctionsVisible}`,
  ];
  console.log(lines.join("\n"));

  assert.deepEqual(after.dead, []);
  // locationNotices is the GPS reminder the person reads. supportTickets is the raise-ticket collection.
  // Requirement templates, items and meta are three matches. clientErrors is the phone error log.
  // partners is the one subcontract collection (links, offers and prices).
  // clockOnReminders has no client match. Firestore denies it, and a deny match would widen the scope tree.
  // Job cleanup adds cleanupExports, jobCleanupLog and jobCleanupArchive.
  // dumpSites is the company tip-site list for best route.
  // routing/profile is the company truck and trailer default. It stores no HERE key and no price.
  // siteChecks is the pre-quote site inspect record.
  // The receipt weight correction is a second receipts match so the read path stays under the expression limit.
  // foreman is one more match. Roster people and diary days are nested under it,
  // so they add no root functions. 8200 is still under a third of the 22879 ruleset that 503s.
  // Launch promo adds a public remaining-spots read on promos. Claim records stay on the catch-all deny.
  assert.equal(after.matches, BEFORE.matches + 18);
  assert.equal(after.maxMatchNesting, BEFORE.maxMatchNesting);
  // Shared helpers live on the database match so each copy is compiled once.
  // Identical live-location, servicing and cleanup helpers were hoisted so the
  // compiled ruleset fits under 256000 bytes. 100 is still far under the 303
  // functions that 503 the compiler.
  assert.ok(after.rootFunctions < 100, `database scope still has ${after.rootFunctions} functions`);
  // Requirements and clientErrors each see the shared helpers.
  // Job cleanup adds three matches (download, log, archive). siteChecks adds one.
  // Receipt weight correction is a second receipts match, which adds one copy of the shared helpers.
  // Foreman records add one match. Roster people and diary days are two nested matches. 8200 is still under a third of the 22879 ruleset that 503s.
  // 9600 / 120 stay well under the 22879 / 303 ruleset that 503s the compiler.
  // The launch promo remaining-spots read adds one public match.
  assert.ok(after.scopeWeight < 9600, `scope weight ${after.scopeWeight}`);
  assert.ok(after.maxFunctionsVisible < 120, `widest scope sees ${after.maxFunctionsVisible}`);
  assert.ok(after.maxCallDepth < BEFORE.maxCallDepth);
  assert.ok(after.bytes < 245000, "rules source must stay under ~245000 bytes");
  assert.ok(after.bytes < 256 * 1024, "rules must stay under the 256KB ruleset limit");
});

test("money and crew privacy text is unchanged", () => {
  const rules = readFileSync(new URL("../firestore.production.rules", import.meta.url), "utf8");
  assert.match(rules, /function jobMoneyKeys\(\) \{ return \["poAmount", "poAmountBasis", "poAmountSource", "quoteAmount", "poLookupCandidates", "invoiceAmount", "xeroCheck"\]; \}/);
  assert.match(rules, /function syncDeniedJobKeys\(\) \{ return \["invoiceAmount", "xeroCheck"\]; \}/);
  assert.match(rules, /!veoliaPaidPersonally\(docData\(\)\)/);
  assert.match(rules, /Crew \(operators, staff\) never read it/);
  assert.match(rules, /\["status", "log", "loads", "startedAt", "completedAt", "completedBy", "completedByName",\s*"photos", "photosEmailedAt", "photosEmailedCount", "emailsSent", "updatedAt", "updatedBy", "jobberComplete"\]/);
  assert.match(rules, /function companyOpen\(companyId\)/);
  assert.match(rules, /return companyId == "heartwood" \|\| companyNotPaused\(companyId\)/);
});
