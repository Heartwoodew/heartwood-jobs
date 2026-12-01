#!/usr/bin/env node
// Import a JSON list of dump sites into companies/{companyId}/dumpSites.
// Heartwood's regular sites are not in this repo. Pass the file when you have it.
//
// Dry run (prints the documents, writes nothing):
//   node tools/seed-dump-sites.mjs --company heartwood --file sites.json
//
// Write, on a machine that already has Application Default Credentials
// for heartwood-9f37f. The Admin SDK bypasses the security rules.
// This script does not deploy anything.
//   node tools/seed-dump-sites.mjs --company heartwood --file sites.json --write
//
// Each row needs name, address, lat and lng. Optional: id, source
// ("qld-globe" or "geocode"), accepts (spoil, clean-fill, green, concrete, mixed)
// and hours (a time range, not a price).

import { readFileSync } from "node:fs";
import { importDumpSites } from "../app/features/dump-sites.js";

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || "" : "";
}

const companyId = String(arg("--company") || "").trim();
const file = arg("--file");
const write = process.argv.includes("--write");

if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(companyId) || !file) {
  console.error("Usage: node tools/seed-dump-sites.mjs --company <id> --file <sites.json> [--write]");
  process.exit(1);
}

let parsed;
try {
  parsed = JSON.parse(readFileSync(file, "utf8"));
} catch (error) {
  console.error("Could not read that JSON file.", error && error.message ? error.message : "");
  process.exit(1);
}

const built = importDumpSites(parsed, companyId);
for (const row of built.skipped) console.error(`skip ${row.name || "(no name)"}: ${row.reason}`);
if (!built.sites.length) {
  console.error(built.reason || "No sites to write.");
  process.exit(1);
}

if (!write) {
  console.log(JSON.stringify(built.sites, null, 2));
  console.log(`Dry run: ${built.sites.length} site${built.sites.length === 1 ? "" : "s"}. Pass --write to save them.`);
  process.exit(0);
}

const loaded = await import("firebase-admin");
const admin = loaded.default || loaded;
if (!admin.apps.length) admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT || "heartwood-9f37f" });
const db = admin.firestore();
for (const site of built.sites) {
  const id = site.id;
  const data = { ...site, companyId };
  delete data.id;
  await db.doc(`companies/${companyId}/dumpSites/${id}`).set({
    ...data,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedBy: "seed-dump-sites",
  }, { merge: true });
  console.log(`saved companies/${companyId}/dumpSites/${id} ${site.name}`);
}
