#!/usr/bin/env node
// Builds REPORT.md from one or more results JSON files: node stress/report.mjs results-smoke.json [results-medium.json ...] REPORT.md
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const args = process.argv.slice(2);
const outFile = args.pop();
const runs = args.filter(f => existsSync(f)).map(f => JSON.parse(readFileSync(f, "utf8")));
if (!runs.length) { console.error("report: no results files found"); process.exit(1); }
const L = [];
const esc = s => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
L.push("# CallUp stress and functional coverage report", "");
L.push("Emulators only (Auth, Firestore, Storage) with `cloud/firestore.production.rules` and `cloud/production/storage.rules`. Resend, Stripe and FCM are stubbed in-process; every other outbound connection is blocked.", "");
const ind = (runs.find(r => r.independence) || {}).independence;
if (ind) {
  const icon = { independent: "Independent", degraded: "Degraded (shows 'needs doing by hand' or is honestly manual)", "grok-dependent": "**Still needs a bot/box worker**", untested: "Not run in this selection" };
  L.push("## Runs without Grok? (independence check)", "",
    "Every automatic flow below was run with no bot, no box cron and no box script (no tools/*.py, hubdoc_filer, hours_export_mailer, xero queue, hipages/builder-inbox sync or PO lookup). Only the app's client writes and the Cloud Functions that fire by themselves in production ran.", "");
  const n = k => ind.rows.filter(r => r.status === k).length;
  L.push(`**${n("independent")} independent, ${n("degraded")} degraded, ${n("grok-dependent")} still bot/box-dependent.**`, "", "| Flow | Result | Evidence from this run | Fix needed |", "|---|---|---|---|");
  for (const r of ind.rows) L.push(`| ${esc(r.flow)} | ${icon[r.status] || r.status} | ${esc(r.evidence)} | ${esc(r.fix)} |`);
  L.push("", "Queue collections and their Cloud Function consumers (static scan of cloud/functions):", "", "| Collection | Consumers |", "|---|---|");
  for (const q of ind.queueTable) L.push(`| ${esc(q.collection)} | ${esc(q.consumers.join("; ") || "**none**")} |`);
  L.push("", `Hosts referenced by app/ and cloud/functions: ${esc(ind.hosts.hosts.join(", "))}. Not on the allowlist: ${esc(ind.hosts.unknown.join("; ") || "none")}. Bot or tunnel hosts: ${esc(ind.hosts.botish.join(", ") || "none")}.`, "");
}
L.push("| Tier | Verdict | Ops | Unexpected denials | Rules-cap denials | Unexpected allows | Errors | Timeouts | Aborted tx | Duplicate hours emails | Integrity | Coverage | Wall |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of runs) {
  const capd = Object.values(r.ops).reduce((a, o) => a + (o.outcomes["denied-exprcap"] || 0), 0);
  L.push(`| ${r.tier.name} | **${r.verdict}** | ${r.totals.ops} | ${r.totals.unexpectedDenials} | ${capd} | ${r.totals.unexpectedAllows} | ${r.totals.errors} | ${r.totals.timeouts ?? 0} | ${r.totals.aborted} | ${r.duplicateSends ?? "n/a"} | ${r.integrity.filter(c => c.pass).length}/${r.integrity.length} | ${r.coverage.filter(c => c.status === "pass").length}/${r.coverage.length} | ${Math.round(r.wallMs / 1000)} s |`);
}
L.push("");
for (const r of runs) {
  L.push(`## Tier ${r.tier.name}`, "", "Scale: `" + JSON.stringify(r.tier) + "`", "");
  if (r.failures.length) { L.push("### New failures", ""); for (const f of r.failures) L.push(`- **${esc(f.type)} ${esc(f.name)}**: ${esc(f.detail)}`); L.push(""); }
  if (r.knownFindings.length) { L.push("### Known findings (listed in stress/known-findings.json)", ""); for (const f of r.knownFindings) L.push(`- ${esc(f.name)} (${esc(f.known)}): ${esc(f.detail).slice(0, 200)}`); L.push(""); }
  L.push("### Integrity checks", "", "| Check | Result | Detail |", "|---|---|---|");
  for (const c of r.integrity) L.push(`| ${esc(c.name)} | ${c.pass ? "pass" : "**FAIL**"} | ${esc(c.detail)} |`);
  L.push("", "### Notes", "");
  if (r.emulatorReadStalls) L.push(`- Emulator read stalls retried: ${r.emulatorReadStalls.count} (recovered ${r.emulatorReadStalls.recovered}). Client reads go to the server only and retry a stalled stream up to twice; rule denials are never retried.`);
  if (r.storageQueue) L.push(`- Storage emulator cap: ${r.storageQueue.calls} client Storage calls, at most ${r.storageQueue.cap} in flight (the emulator wedges at ~50 concurrent); longest queue ${r.storageQueue.maxQueue}, total queue wait ${r.storageQueue.waitedMs} ms (included in Storage op latencies).`);
  for (const n of r.notes) L.push("- " + esc(n));
  L.push("", "### Latency per operation (ms)", "", "| Operation | n | p50 | p95 | p99 | max | outcomes |", "|---|---|---|---|---|---|---|");
  for (const [k, o] of Object.entries(r.ops).filter(([k]) => !k.startsWith("coverage.")).sort()) L.push(`| ${esc(k)} | ${o.n} | ${o.p50} | ${o.p95} | ${o.p99} | ${o.max} | ${esc(Object.entries(o.outcomes).map(([a, b]) => `${a} ${b}`).join(", "))} |`);
  L.push("", `Externals: ${esc(JSON.stringify(r.externals))}`, "");
}
const cov = runs[0].coverage;
if (cov.length) {
  L.push("## Cloud Functions coverage", "", "| Function | Kind | Result | ms | Detail |", "|---|---|---|---|---|");
  for (const c of cov) L.push(`| ${esc(c.name)} | ${esc(c.kind)} | ${c.status === "pass" ? "pass" : "**" + c.status + "**"} | ${c.ms ?? ""} | ${esc(c.detail)}${c.logs ? " (logged: " + esc(c.logs.join("; ")).slice(0, 200) + ")" : ""} |`);
  L.push("");
}
writeFileSync(outFile, L.join("\n") + "\n");
console.log("report: wrote " + outFile);
