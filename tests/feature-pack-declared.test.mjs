// v186 assigned owedReceiptRows and jobReceiptsSectionHtml inside loadFeaturePack()
// without top-level declarations. app.js is a module, so that threw ReferenceError
// and the feature pack never finished loading.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(new URL("../cloud/package.json", import.meta.url));
const acorn = require("acorn");

const src = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");

function walk(node, visit) {
  if (!node || typeof node.type !== "string") return;
  visit(node);
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "range" || key === "start" || key === "end") continue;
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) if (item && typeof item.type === "string") walk(item, visit);
    } else if (child && typeof child.type === "string") walk(child, visit);
  }
}

function bindingNames(pattern, out) {
  if (!pattern) return;
  if (pattern.type === "Identifier") {
    out.push(pattern.name);
    return;
  }
  if (pattern.type === "AssignmentPattern" || pattern.type === "RestElement") {
    bindingNames(pattern.type === "RestElement" ? pattern.argument : pattern.left, out);
    return;
  }
  if (pattern.type === "ObjectPattern") {
    for (const prop of pattern.properties) {
      if (prop.type === "RestElement") bindingNames(prop.argument, out);
      else if (prop.type === "Property") bindingNames(prop.value, out);
      else throw new Error("unexpected object pattern " + prop.type);
    }
    return;
  }
  if (pattern.type === "ArrayPattern") {
    for (const el of pattern.elements) bindingNames(el, out);
    return;
  }
  throw new Error("unexpected binding " + pattern.type);
}

function collectDeclared(node, declared) {
  if (!node) return;
  if ((node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") && node.id) {
    declared.add(node.id.name);
    return;
  }
  if (node.type === "VariableDeclaration") {
    for (const decl of node.declarations) {
      const names = [];
      bindingNames(decl.id, names);
      for (const name of names) declared.add(name);
    }
    return;
  }
  if ((node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") && node.declaration) {
    collectDeclared(node.declaration, declared);
  }
}

// Names loadFeaturePack assigns from the dynamically imported feature modules
// that have no top-level let/const/var/function declaration.
export function undeclaredFeaturePackAssignments(source) {
  const ast = acorn.parse(source, { ecmaVersion: "latest", sourceType: "module" });
  const fn = ast.body.find(node => node.type === "FunctionDeclaration" && node.id && node.id.name === "loadFeaturePack");
  if (!fn) throw new Error("loadFeaturePack not found");

  const modules = new Set();
  walk(fn, node => {
    if (node.type !== "VariableDeclarator" || !node.id || node.id.type !== "ArrayPattern" || !node.init) return;
    let call = node.init;
    if (call.type === "AwaitExpression") call = call.argument;
    if (!call || call.type !== "CallExpression" || !call.callee || call.callee.type !== "MemberExpression" || call.callee.computed) return;
    if (!call.callee.property || call.callee.property.type !== "Identifier" || call.callee.property.name !== "all") return;
    const arg = call.arguments && call.arguments[0];
    if (!arg || arg.type !== "ArrayExpression") return;
    if (!arg.elements.length || arg.elements.some(el => !el || el.type !== "ImportExpression")) return;
    for (const el of node.id.elements) {
      if (!el || el.type !== "Identifier") throw new Error("feature pack binding is not a plain name");
      modules.add(el.name);
    }
  });
  if (modules.size === 0) throw new Error("no feature-pack imports found in loadFeaturePack");

  const assigned = [];
  walk(fn, node => {
    if (node.type !== "AssignmentExpression" || node.operator !== "=") return;
    if (!node.left || node.left.type !== "ObjectPattern") return;
    if (!node.right || node.right.type !== "Identifier" || !modules.has(node.right.name)) return;
    bindingNames(node.left, assigned);
  });

  const declared = new Set();
  for (const node of ast.body) collectDeclared(node, declared);
  return [...new Set(assigned)].filter(name => !declared.has(name)).sort();
}

test("every feature-pack helper loadFeaturePack assigns is declared at the top level", () => {
  const missing = undeclaredFeaturePackAssignments(src);
  assert.deepEqual(missing, [], "undeclared feature-pack assignments: " + missing.join(", "));
});
