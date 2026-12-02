// Helper job-status writes the Jobber tick. No prices. Does not call Jobber.
import test from "node:test";
import assert from "node:assert/strict";

function fakeDb(job) {
  const updates = [];
  const db = {
    updates,
    collection(name) {
      return {
        doc(id) {
          return {
            id,
            path: name + "/" + id,
            async get() {
              if (!job || job.id !== id) return { exists: false, data: () => null };
              return { exists: true, data: () => ({ ...job }) };
            },
            async update(patch) { updates.push({ id, patch }); },
          };
        },
      };
    },
  };
  return db;
}

test("helper job-status queues a Jobber tick and cancels it on reopen, without prices", async () => {
  const { firestoreHelperStore } = await import("../functions/helper/apply.js");
  const job = {
    id: "j_jobber_909_royal",
    status: "Scheduled",
    notes: "From Jobber #909",
    description: "Site Clean 1 - PO LKY211371-144SIT-O04 Assessment",
    poAmount: 900,
    invoiceAmount: 1200,
    xeroCheck: { totalEx: 50 },
  };
  const db = fakeDb(job);
  await firestoreHelperStore(db).apply({
    type: "job-status", jobId: job.id, from: "Scheduled", status: "Done", updatedBy: "crew1", updatedByName: "Sam",
  });
  const done = db.updates[0].patch;
  assert.equal(done.status, "Done");
  assert.equal(done.completedBy, "crew1");
  assert.equal(done.jobberComplete.state, "pending");
  assert.equal(done.jobberComplete.requestedBy, "crew1");
  assert.equal(done.jobberComplete.requestedByName, "Sam");
  assert.equal(done.poAmount, undefined);
  assert.equal(done.invoiceAmount, undefined);
  assert.equal(done.xeroCheck, undefined);
  assert.equal(Object.hasOwn(done, "jobber"), false);

  job.status = "Done";
  job.jobberComplete = done.jobberComplete;
  await firestoreHelperStore(db).apply({
    type: "job-status", jobId: job.id, from: "Done", status: "Scheduled", updatedBy: "alex", updatedByName: "Alex",
  });
  const opened = db.updates[1].patch;
  assert.equal(opened.status, "Scheduled");
  assert.equal(opened.jobberComplete.state, "cancelled");
  assert.equal(opened.jobberComplete.requestedBy, "crew1");
  assert.equal(opened.poAmount, undefined);

  const plain = fakeDb({ id: "plain", status: "Scheduled", notes: "Not from anywhere", poAmount: 10 });
  await firestoreHelperStore(plain).apply({
    type: "job-status", jobId: "plain", from: "Scheduled", status: "Done", updatedBy: "crew1", updatedByName: "Sam",
  });
  assert.equal(plain.updates[0].patch.status, "Done");
  assert.equal(Object.hasOwn(plain.updates[0].patch, "jobberComplete"), false);
  assert.equal(plain.updates[0].patch.poAmount, undefined);
});
