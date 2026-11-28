// CallUp stress + functional coverage harness. Emulators only. Run from cloud/: npm run stress (STRESS_TIER=smoke|medium|heavy).
import { assertLocalOnly, stubEnv, installNetworkGuard, stubMessaging, calls, PROJECT } from "./lib/guard.mjs";
assertLocalOnly();
stubEnv();
installNetworkGuard();

const { mkdirSync, writeFileSync } = await import("node:fs");
const { init, cleanup, db, adminMessaging, rulesEnv } = await import("./lib/env.mjs");
const { Metrics } = await import("./lib/metrics.mjs");
const { tier } = await import("./lib/tiers.mjs");
const { seed } = await import("./lib/seed.mjs");
const flows = await import("./scenarios/flows.mjs");
const sec = await import("./scenarios/security.mjs");
const { hoursExports } = await import("./scenarios/hours.mjs");
const { features } = await import("./scenarios/features.mjs");
const { functionsCoverage } = await import("./scenarios/functions-coverage.mjs");
const { independence } = await import("./scenarios/independence.mjs");

const t = tier(process.env.STRESS_TIER || "smoke");
const only = (process.env.STRESS_ONLY || "").split(",").filter(Boolean);
const outDir = process.env.STRESS_OUT || new URL("./results/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

await init();
stubMessaging(adminMessaging.getMessaging());
// Functions are imported after the env is set (INVITE_MAIL_ON and secrets are read at import time).
const fns = await import("../functions/index.js");
const { setLogLevel } = await import("firebase/firestore");
const { readStalls } = await import("./lib/fs.mjs");
const { storageQueue } = await import("./lib/storage.mjs");
setLogLevel(process.env.STRESS_VERBOSE === "1" ? "warn" : "silent");

const m = new Metrics();
const started = Date.now();
await rulesEnv().clearFirestore();
await rulesEnv().clearStorage().catch(() => {});
console.log(`stress: tier ${t.name} on ${PROJECT} (emulators only) ${JSON.stringify(t)}`);
const S = await seed(t);
await sec.seedHeartwood();
console.log(`stress: seeded ${S.docs} docs in ${S.seedMs} ms`);
m.note(`seed: ${S.docs} documents (${t.companies} companies, ${t.staff} staff each, ${t.jobs} jobs each, ${t.bigListJobs} in the big company, ${t.weeks} weeks of timesheets) in ${S.seedMs} ms.`);

const scenarios = [
  ["timesheets", () => flows.timesheets(S, t, m)],
  ["jobsDispatch", () => flows.jobsDispatch(S, t, m, fns)],
  ["leave", () => flows.leave(S, t, m)],
  ["quotes", () => flows.quotes(S, t, m)],
  ["storage", () => flows.storageFlows(S, t, m)],
  ["hoursExports", () => hoursExports(S, t, m, fns)],
  ["features", () => features(S, t, m)],
  ["isolation", () => sec.isolation(S, t, m)],
  ["hotDocument", () => flows.hotDocument(S, t, m)],
  ["largeLists", () => flows.largeLists(S, t, m)],
  ["authChurn", () => sec.authChurn(S, t, m)],
];
const timings = {};
for (const [name, fn] of scenarios) {
  if (only.length && !only.includes(name)) continue;
  const t0 = Date.now();
  console.log(`stress: ${name} ...`);
  try { await fn(); } catch (e) { m.check(`scenario ${name} completed`, false, String(e && e.stack || e).slice(0, 400)); }
  timings[name] = Date.now() - t0;
  console.log(`stress: ${name} ${timings[name]} ms`);
}
let coverage = [];
if (!only.length || only.includes("functions")) {
  const t0 = Date.now();
  try { coverage = await functionsCoverage(S, t, m, fns); } catch (e) { m.check("functions coverage completed", false, String(e && e.stack || e).slice(0, 400)); }
  timings.functions = Date.now() - t0;
}
let indep = null;
if (!only.length || only.includes("independence")) {
  const t0 = Date.now();
  console.log("stress: independence ...");
  try { indep = await independence(S, t, m, fns, coverage); } catch (e) { m.check("independence check completed", false, String(e && e.stack || e).slice(0, 400)); }
  timings.independence = Date.now() - t0;
}

const ops = m.summary();
const totals = { timeouts: 0, ops: 0, unexpectedDenials: 0, unexpectedAllows: 0, errors: 0, aborted: 0, expectedDenials: 0 };
for (const o of Object.values(ops)) {
  totals.ops += o.n;
  totals.unexpectedDenials += o.outcomes["denied-unexpected"] || 0;
  totals.unexpectedAllows += o.outcomes["allowed-unexpected"] || 0;
  totals.errors += o.outcomes.error || 0;
  totals.aborted += o.outcomes.aborted || 0;
  totals.timeouts += o.outcomes.timeout || 0;
  totals.expectedDenials += o.outcomes["denied-expected"] || 0;
}
// Verdict: integrity violations, failed coverage rows and misbehaving ops fail the run unless listed in known-findings.json.
const { readFileSync } = await import("node:fs");
const known = JSON.parse(readFileSync(new URL("./known-findings.json", import.meta.url), "utf8"));
const failures = [], knownHits = [];
for (const c of m.integrity) if (!c.pass) failures.push({ type: "integrity", name: c.name, detail: c.detail });
for (const r of coverage) if (r.status === "fail") (known.coverage[r.name] ? knownHits : failures).push({ type: "coverage", name: r.name, detail: r.detail, known: known.coverage[r.name] });
for (const [name, o] of Object.entries(ops)) {
  const bad = ["denied-unexpected", "allowed-unexpected", "denied-exprcap", "error", "timeout"].filter(k => o.outcomes[k]).map(k => `${k}=${o.outcomes[k]}`);
  if (!bad.length || name.startsWith("coverage.")) continue;
  (known.ops[name] ? knownHits : failures).push({ type: "op", name, detail: bad.join(" ") + " " + JSON.stringify(o.errors).slice(0, 300), known: known.ops[name] });
}
const result = {
  tier: t, project: PROJECT, startedAt: new Date(started).toISOString(), wallMs: Date.now() - started, timings, totals,
  duplicateSends: m.duplicateSends ?? null, quoteDoubleSend: m.quoteDoubleSend ?? null, certDoubleSend: m.certDoubleSend ?? null,
  externals: { resendCalls: calls.resend.length, resendNonCallup: calls.resend.filter(c => c.to.some(x => !String(x).startsWith("callup932+"))).length,
    stripeCalls: calls.stripe.length, fcm: calls.fcm.length, blocked: calls.blocked.length, blockedHosts: [...new Set(calls.blocked.map(b => b.host))] },
  verdict: failures.length ? "fail" : "pass", failures, knownFindings: knownHits,
  emulatorReadStalls: { ...readStalls }, storageQueue: { ...storageQueue, waitedMs: Math.round(storageQueue.waitedMs) }, independence: indep,
  integrity: m.integrity, notes: m.notes, coverage, ops,
};
const file = `${outDir}/results-${t.name}.json`;
writeFileSync(file, JSON.stringify(result, null, 2));
console.log(`stress: wrote ${file}`);
console.log(`stress: ${totals.ops} ops, unexpected denials ${totals.unexpectedDenials}, unexpected allows ${totals.unexpectedAllows}, errors ${totals.errors}, aborted ${totals.aborted}`);
console.log(`stress: integrity ${m.integrity.filter(c => c.pass).length}/${m.integrity.length} pass; coverage ${coverage.filter(r => r.status === "pass").length}/${coverage.length} pass`);
for (const c of m.integrity.filter(c => !c.pass)) console.log("  FAIL", c.name, c.detail);
for (const r of coverage.filter(r => r.status !== "pass")) console.log("  COVERAGE", r.status, r.name, r.detail, JSON.stringify(r.logs || []));
for (const f of failures) console.log("  NEW FAILURE", f.type, f.name, f.detail.slice(0, 200));
console.log(`stress: verdict ${result.verdict} (${failures.length} new failures, ${knownHits.length} known findings)`);
await cleanup();
process.exit(failures.length && process.env.STRESS_STRICT !== "0" ? 1 : 0);
