#!/usr/bin/env node
// One-command runner: npm run stress -- --tier smoke [--only timesheets,functions] [--out dir] [--project demo-callup]
// Starts the Auth, Firestore and Storage emulators with the PRODUCTION rules for a demo-* project (no Firebase
// login, no credentials, no network calls to Google services), runs stress/run.mjs inside them, then writes
// REPORT.md next to the results JSON. Exit code 1 on functional failures or integrity violations.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const cloud = path.resolve(here, "..");
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.findIndex(a => a === `--${name}` || a.startsWith(`--${name}=`)); if (i < 0) return def; return args[i].includes("=") ? args[i].split("=").slice(1).join("=") : args[i + 1]; };
if (args.includes("--help") || args.includes("-h")) {
  console.log("npm run stress -- --tier smoke|medium|heavy [--only a,b] [--out dir] [--project demo-callup] [--no-strict]");
  process.exit(0);
}
const tier = opt("tier", process.env.STRESS_TIER || "smoke");
const project = opt("project", process.env.STRESS_PROJECT || "demo-callup");
const out = path.resolve(opt("out", process.env.STRESS_OUT || path.join(here, "results")));
if (!/^demo-[a-z0-9-]+$/.test(project)) { console.error("Refusing: --project must be a demo-* id so nothing can reach a real Firebase project."); process.exit(2); }
for (const need of [path.join(cloud, "node_modules", "firebase-tools"), path.join(cloud, "functions", "node_modules", "firebase-admin")]) {
  if (!existsSync(need)) { console.error(`Missing ${path.relative(cloud, need)}. Run: (cd cloud && npm ci && cd functions && npm ci)`); process.exit(2); }
}
const java = spawnSync("java", ["-version"], { encoding: "utf8" });
if (java.status !== 0) { console.error("The Firestore emulator needs Java 11+ on PATH (e.g. Temurin 21)."); process.exit(2); }

const env = { ...process.env, STRESS_TIER: tier, STRESS_PROJECT: project, STRESS_OUT: out, STRESS_ONLY: opt("only", process.env.STRESS_ONLY || ""),
  ...(args.includes("--no-strict") ? { STRESS_STRICT: "0" } : {}) };
// Never let a stray credential or real project id leak into the run.
for (const k of ["GOOGLE_APPLICATION_CREDENTIALS", "FIREBASE_TOKEN", "GCLOUD_PROJECT", "GOOGLE_CLOUD_PROJECT", "FIREBASE_CONFIG", "RESEND_API_KEY", "STRIPE_SECRET_KEY"]) delete env[k];
const firebase = path.join(cloud, "node_modules", ".bin", process.platform === "win32" ? "firebase.cmd" : "firebase");
const run = spawnSync(firebase, ["emulators:exec", "--config", "firebase.stress.json", "--only", "auth,firestore,storage", "--project", project, "node stress/run.mjs"],
  { cwd: cloud, env, stdio: "inherit" });
const rep = spawnSync(process.execPath, [path.join(here, "report.mjs"), path.join(out, `results-${tier}.json`), path.join(out, "REPORT.md")], { stdio: "inherit" });
process.exit(run.status === 0 && rep.status === 0 ? 0 : (run.status || rep.status || 1));
