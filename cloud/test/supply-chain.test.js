// GitHub supply-chain files for Dependabot and CodeQL.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Dependabot covers npm package directories and GitHub Actions weekly", () => {
  const yml = readFileSync(new URL("../../.github/dependabot.yml", import.meta.url), "utf8");
  assert.match(yml, /package-ecosystem: npm/);
  assert.match(yml, /directory: "\/cloud\/functions"/);
  assert.match(yml, /directory: "\/"/);
  assert.match(yml, /package-ecosystem: github-actions/);
  assert.match(yml, /interval: weekly/);
});

test("CodeQL scans JavaScript on main and weekly with least privilege", () => {
  const yml = readFileSync(new URL("../../.github/workflows/codeql.yml", import.meta.url), "utf8");
  assert.match(yml, /javascript-typescript/);
  assert.match(yml, /branches: \[main\]/);
  assert.match(yml, /schedule:/);
  assert.match(yml, /contents: read/);
  assert.match(yml, /security-events: write/);
  assert.doesNotMatch(yml, /contents: write/);
});
