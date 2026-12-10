// Oliver Frank contact names, and the worker log line. No Xero and no Firestore.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OLIVER_FRANK_NAME, contactLookupName, redactLogText, workerLogFields,
} from "../xero-queue-worker.js";

test("a name containing Oliver Frank maps to Oliver Frank, and the builder mappings stay", () => {
  assert.equal(contactLookupName("Oliver Frank (Dixon Homes)"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("oliver frank (dixon homes)"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("OLIVER FRANK"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Oliver Frank"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Coral Homes Qld Pty Ltd"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("coral homes"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Dixon Homes"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Joyful Drops Pty Ltd"), OLIVER_FRANK_NAME);
  assert.equal(contactLookupName("Orbit Homes (Qld) Pty Ltd"), "Orbit Homes (Qld) Pty Ltd");
  assert.equal(contactLookupName("Silkwood Homes"), "Silkwood Homes");
  assert.equal(contactLookupName("Torsion Built Pty Ltd"), "Torsion Built Pty Ltd");
});

test("a failed queue item logs its error, and a token or secret is not logged", () => {
  const src = readFileSync(new URL("../xero-queue-worker.js", import.meta.url), "utf8");
  assert.match(src, /console\.log\("xeroQueueWorker", event\.params\.id, \.\.\.workerLogFields\(result\)\)/);
  assert.deepEqual(
    workerLogFields({ action: "error", error: "Xero contact 'Oliver Frank (Dixon Homes)': 0 matches (need exactly 1)" }),
    ["error", "Xero contact 'Oliver Frank (Dixon Homes)': 0 matches (need exactly 1)"],
  );
  assert.deepEqual(workerLogFields({ action: "draft", invoiceNo: "5489" }), ["draft", "5489"]);
  const leaked = "token HTTP 401: access_token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.aaa.bbb client_secret=super-secret-value Bearer eyJhbGciOiJIUzI1NiJ9.ccc.ddd";
  const hidden = redactLogText(leaked);
  assert.equal(hidden.includes("eyJ"), false);
  assert.equal(hidden.includes("super-secret-value"), false);
  assert.match(hidden, /access_token=\[secret\]/);
  assert.match(hidden, /client_secret=\[secret\]/);
  assert.match(hidden, /Bearer \[token\]/);
});
