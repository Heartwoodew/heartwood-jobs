import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function read(name) {
  return readFileSync(new URL(name, import.meta.url), "utf8");
}

test("every live match path is in the production rules", () => {
  const snap = read("../production/live-snapshot-20261108.rules");
  const rules = read("../firestore.production.rules");
  const paths = [...snap.matchAll(/^\s*match\s+(\S+)\s*\{/gm)].map(m => m[1]);
  assert.ok(paths.includes("/jobs/{jobId}"));
  assert.ok(paths.includes("/clients/{cid}"));
  assert.ok(paths.includes("/ownerSettings/{id}"));
  assert.ok(paths.includes("/poLookups/{docId}"));
  assert.ok(paths.includes("/reimbursements/{id}"));
  assert.ok(paths.includes("/swmsChunks/{cid}"));
  assert.ok(paths.includes("/meta/profitHistory"));
  assert.ok(paths.includes("/{document=**}"));
  const missing = paths.filter(path => !rules.includes(`match ${path}`));
  assert.deepEqual(missing, []);
  assert.match(rules, /A missing companyId means heartwood/);
  assert.match(rules, /live ruleset f6f1fb5c/);
});

test("the sync user shares the owner's Heartwood timesheet write and cannot delete", () => {
  const rules = read("../firestore.production.rules");
  assert.match(rules, /function isSync\(\) \{ return request\.auth != null && request\.auth\.uid == "38SU5waAy4f9UI9N6JTqDMaYpQg2"; \}/);
  const xero = rules.slice(rules.indexOf("match /xeroQueue/{docId} {"), rules.indexOf("match /poLookups/{docId} {"));
  assert.match(xero, /allow update, delete: if isSync\(\);/);
  const block = rules.slice(rules.indexOf("match /timesheets/{tid} {"), rules.indexOf("match /incidentCounter/{id} {"));
  assert.match(block, /allow create, update: if \(isOwner\(\) \|\| isSync\(\)\) && docCompany\(docData\(\)\) == "heartwood" && \(resource == null \|\| docCompany\(prevData\(\)\) == "heartwood"\);/);
  assert.match(block, /allow delete: if isOwner\(\);/);
  assert.doesNotMatch(block, /allow delete: if isOwner\(\) \|\| isSync\(\)/);
  assert.doesNotMatch(block, /jobMoney|poAmount|invoiceAmount|quoteAmount/);
});
