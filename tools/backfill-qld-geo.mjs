#!/usr/bin/env node
// Backfill Queensland Globe pins onto jobs that are not already verified.
// Dry run is the default. It lists each unpinned job and writes nothing.
//
//   node tools/backfill-qld-geo.mjs
//   node tools/backfill-qld-geo.mjs --project heartwood-9f37f
//   node tools/backfill-qld-geo.mjs --apply --backup /path/qld-geo-backup.json
//
// --apply writes geo, geoCheckedAt and geoStatus only, after a JSON backup of
// the affected documents. A manual pin or a qld-globe pin for the same address
// is never changed. One QLD request every 300ms. This script does not deploy.
//
// Admin SDK, Application Default Credentials. Same project default as
// tools/seed-dump-sites.mjs.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { searchQld } from "../app/features/qld-globe.js";
import { backfillSkip, buildVerifyPatch, jobNumber } from "../cloud/functions/shared/qld-verify.js";

export const BACKFILL_GAP_MS = 300;

export function parseBackfillArgs(argv = []) {
  let project = "";
  let backup = "";
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i] || "");
    if (a === "--project" && argv[i + 1]) project = String(argv[++i]);
    else if (a.startsWith("--project=")) project = a.slice(10);
    else if (a === "--backup" && argv[i + 1]) backup = String(argv[++i]);
    else if (a.startsWith("--backup=")) backup = a.slice(9);
  }
  return {
    apply: argv.includes("--apply"),
    project: project || process.env.GCLOUD_PROJECT || "heartwood-9f37f",
    backup,
  };
}

/** Dry run lists unpinned jobs and writes nothing. --apply writes after a backup. */
export async function runBackfill(jobs, { search, apply = false, sleep = async () => {}, write = async () => {}, backup = async () => {}, now } = {}) {
  const rows = [];
  const targets = [];
  const stamp = now || new Date().toISOString();
  for (const job of jobs || []) {
    if (backfillSkip(job)) continue;
    const address = String(job.address || "").replace(/\s+/g, " ").trim();
    let result = null;
    try {
      result = await search(address);
    } catch {
      result = { ok: false, status: "unavailable" };
    }
    const patch = buildVerifyPatch(address, result, stamp);
    rows.push({
      id: job.id,
      number: jobNumber(job),
      address,
      status: patch ? patch.geoStatus : "unavailable",
      source: patch && patch.geo ? patch.geo.source : "",
      label: (patch && patch.geo && patch.geo.label) || "",
      lotPlan: (patch && patch.geo && patch.geo.lotPlan) || "",
    });
    if (patch) targets.push({ id: job.id, before: job, patch });
    await sleep(BACKFILL_GAP_MS);
  }
  if (!apply) return { applied: false, rows, wrote: 0 };
  await backup(targets.map(row => ({ id: row.id, data: row.before })));
  let wrote = 0;
  for (const row of targets) {
    await write(row.id, row.patch);
    wrote += 1;
  }
  return { applied: true, rows, wrote };
}

function printRows(rows) {
  for (const row of rows) {
    console.log([row.id, row.number, row.address, row.status, row.source || "-", row.label || "-"].join("\t"));
  }
}

async function main() {
  const args = parseBackfillArgs(process.argv.slice(2));
  const loaded = await import("firebase-admin");
  const admin = loaded.default || loaded;
  if (!admin.apps.length) admin.initializeApp({ projectId: args.project });
  const db = admin.firestore();
  const snap = await db.collection("jobs").get();
  const jobs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  const backupPath = args.backup || `qld-geo-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  const result = await runBackfill(jobs, {
    search: address => searchQld(address),
    apply: args.apply,
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    backup: async (docs) => {
      writeFileSync(backupPath, JSON.stringify(docs, null, 2), { mode: 0o600 });
      console.log(`backup ${docs.length} doc${docs.length === 1 ? "" : "s"} -> ${backupPath}`);
    },
    write: async (id, patch) => {
      await db.collection("jobs").doc(id).update(patch);
      console.log(`updated jobs/${id}`);
    },
  });
  printRows(result.rows);
  if (!args.apply) {
    console.log(`Dry run: ${result.rows.length} unpinned job${result.rows.length === 1 ? "" : "s"}. Nothing written. Pass --apply to save geo.`);
    return;
  }
  console.log(`Applied ${result.wrote} job${result.wrote === 1 ? "" : "s"}.`);
}

const invoked = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  main().catch(err => {
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  });
}
