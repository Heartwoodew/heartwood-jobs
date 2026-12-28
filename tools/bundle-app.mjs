#!/usr/bin/env node
// Bundles the static startup graph of app/app.js into app/app.bundle.js.
// Source modules stay readable. Dynamic import() calls, including loadFeaturePack(),
// stay as separate files so screens still load on demand.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app");
const ENTRY = join(APP, "app.js");
const OUT = join(APP, "app.bundle.js");

function walkSources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "vendor" || name === "node_modules" || name === "app.bundle.js") continue;
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walkSources(path, out);
    else if (name.endsWith(".js")) out.push(path);
  }
  return out;
}

export function sourceHash() {
  const hash = createHash("sha256");
  for (const file of walkSources(APP).sort()) {
    hash.update(relative(APP, file));
    hash.update("\0");
    hash.update(readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

function keepRuntimeImports() {
  return {
    name: "keep-runtime-imports",
    setup(build) {
      build.onResolve({ filter: /.*/ }, args => {
        if (args.path.startsWith("https://") || args.path.startsWith("http://")) {
          return { path: args.path, external: true };
        }
        if (args.kind !== "dynamic-import" || !args.path.startsWith(".")) return;
        const abs = resolve(args.resolveDir, args.path);
        let rel = relative(APP, abs).replace(/\\/g, "/");
        if (!rel.startsWith(".")) rel = "./" + rel;
        return { path: rel, external: true };
      });
    },
  };
}

export async function bundleApp() {
  const hash = sourceHash();
  await esbuild.build({
    absWorkingDir: APP,
    entryPoints: [ENTRY],
    outfile: OUT,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: ["es2020"],
    minify: true,
    legalComments: "none",
    logLevel: "info",
    banner: { js: `/* callup-bundle ${hash} */` },
    plugins: [keepRuntimeImports()],
  });
  return { hash, outfile: OUT };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = await bundleApp();
  const bytes = statSync(result.outfile).size;
  console.log(`bundled ${relative(ROOT, result.outfile)} (${bytes} bytes, ${result.hash})`);
}
