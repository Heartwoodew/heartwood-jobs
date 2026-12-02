import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveMembership, planJobPhotoMirrors } from "../../app/features/cloud-storage.js";
import { stampExpiresAfter } from "../../app/features/photo-gallery.js";
import { createHash } from "node:crypto";
import {
  canRestorePhotos, planPhotoRestore, restoreExpiresAfter, restoreImageKind, restoreLogText, freshPhotoId,
  prepareRestoredFile, restoreObjectId, restoreOutcomeToast, RESTORE_MIN_BYTES,
} from "../../app/features/photo-restore.js";

const adminMembership = resolveMembership({
  uid: "ada",
  profile: { role: "admin", name: "Ada", tenantId: "heartwood" },
});
const crewMembership = resolveMembership({
  uid: "op1",
  profile: { role: "operator", name: "Sam", tenantId: "heartwood" },
});
const adminActor = { uid: "ada", name: "Ada", role: "admin", staffRole: "admin", cloudProfile: { role: "admin" } };
const crewActor = { uid: "op1", name: "Sam", role: "operator", staffRole: "operator", cloudProfile: { role: "operator" } };

const completed = {
  id: "job1", status: "Done", completedAt: "2026-08-06T00:00:00+10:00",
  photosEmailedAt: "2026-12-01T00:00:00.000Z", photosEmailedCount: 4,
  client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"],
};
const open = {
  id: "job1", status: "Scheduled", date: "2026-01-02", photosEmailedAt: "2026-02-01T00:00:00.000Z",
  client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"],
};
const later = new Date("2026-12-01T02:00:00.000Z");
const jpeg = (photoId, extra = {}) => ({ name: "site.jpg", type: "image/jpeg", size: 1200, photoId, ...extra });

test("only a company admin or owner can restore, never crew", () => {
  assert.equal(canRestorePhotos(adminActor, { companyId: "heartwood" }), true);
  assert.equal(canRestorePhotos({ uid: "1JKLsoxkQNfkphBBO0vDz2ziEyj2", role: "admin" }, null), true);
  assert.equal(canRestorePhotos({ uid: "R7t41e54Ykcdk9WPdVZnDd697iI2", role: "operator", staffRole: "operator", cloudProfile: { role: "operator" } }, { companyId: "heartwood" }), true);
  assert.equal(canRestorePhotos(
    { uid: "own1", role: "operator", staffRole: "operator", cloudProfile: { role: "operator" } },
    { companyId: "acme", ownerUid: "own1" },
  ), true);
  assert.equal(canRestorePhotos(crewActor, { companyId: "heartwood", ownerUid: "ada" }), false);
  assert.equal(canRestorePhotos({ uid: "lab1", role: "labourer", staffRole: "labourer" }, { companyId: "acme", ownerUid: "own1" }), false);
  assert.equal(canRestorePhotos({ uid: "sup1", role: "supervisor", staffRole: "supervisor" }, { companyId: "acme" }), false);
  assert.equal(canRestorePhotos({ uid: "mgr1", role: "manager", staffRole: "manager" }, { companyId: "acme" }), false);
  assert.equal(canRestorePhotos({ uid: "ada", role: "admin", staffRole: "operator", cloudProfile: { role: "operator" } }, { companyId: "acme" }), false);
  assert.equal(canRestorePhotos({ uid: "crew", role: "operator" }, { companyId: "heartwood", ownerUid: "crew" }), false);
  assert.equal(canRestorePhotos(null, { companyId: "acme", ownerUid: "own1" }), false);
  assert.equal(canRestorePhotos({ uid: "", role: "admin" }, null), false);
});

test("restore keeps the job expiry and does not use today's date", () => {
  const frozen = structuredClone(completed);
  assert.equal(restoreExpiresAfter(completed, later), "2026-11-06");
  const planned = planPhotoRestore({
    membership: adminMembership, job: completed, now: later, actor: adminActor,
    files: [jpeg("prestore01"), jpeg("prestore02", { name: "two.jpg" })],
  });
  assert.equal(planned.ok, true);
  assert.equal(planned.email, false);
  assert.equal(planned.expiresAfter, "2026-11-06");
  assert.deepEqual(planned.uploads.map(u => u.metadata.expiresAfter), ["2026-11-06", "2026-11-06"]);
  assert.deepEqual(planned.uploads.map(u => u.metadata.batchCount), ["1", "1"]);
  assert.deepEqual(planned.uploads.map(u => u.path), [
    "tenants/heartwood/jobs/job1/photos/prestore01",
    "tenants/heartwood/jobs/job1/photos/prestore02",
  ]);
  for (const upload of planned.uploads) {
    assert.equal(upload.contentType, "image/jpeg");
    assert.equal(upload.metadata.purpose, "job-photo");
    assert.equal(upload.metadata.tenantId, "heartwood");
    assert.equal(upload.metadata.jobId, "job1");
    assert.equal(upload.metadata.uploaderUid, "ada");
  }
  assert.deepEqual(completed, frozen);

  const openFrozen = structuredClone(open);
  const restored = planPhotoRestore({
    membership: adminMembership, job: open, now: later, actor: adminActor, files: [jpeg("prestore03")],
  });
  const stamped = stampExpiresAfter(
    planJobPhotoMirrors({ membership: adminMembership, job: open, files: [jpeg("prestore03")] }),
    open,
    later,
  );
  assert.equal(restored.expiresAfter, "2026-05-01");
  assert.notEqual(restored.expiresAfter, stamped.uploads[0].metadata.expiresAfter);
  assert.deepEqual(open, openFrozen);
});

test("magic bytes accept jpeg png and webp, and an existing name is not reused", () => {
  assert.equal(restoreImageKind(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 1])), "image/jpeg");
  assert.equal(restoreImageKind(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(restoreImageKind(Uint8Array.from(Buffer.from("RIFF\u0000\u0000\u0000\u0000WEBP"))), "image/webp");
  assert.equal(restoreImageKind(Uint8Array.from(Buffer.from("GIF89a"))), "");
  assert.equal(restoreImageKind(Uint8Array.from(Buffer.from("<!doctype html>"))), "");
  assert.equal(restoreImageKind(Uint8Array.from(Buffer.from("\u0000\u0000\u0000\u0018ftypheic"))), "");
  assert.equal(restoreImageKind(new Uint8Array(0)), "");
  assert.equal(freshPhotoId("abcd1234", new Set()), "pabcd1234");
  assert.equal(freshPhotoId("abcd1234", new Set(["pabcd1234"])), "");
  assert.equal(freshPhotoId("short", new Set()), "");

  const plan = planPhotoRestore({
    membership: adminMembership, job: completed, now: later, actor: adminActor,
    reservedNames: new Set(["prestore01"]),
    files: [
      jpeg("prestore01"),
      { name: "anim.gif", type: "image/gif", size: 40, photoId: "pgif0001" },
      { name: "note.html", type: "text/html", size: 40, photoId: "phtml001" },
      jpeg("prestore04", { type: "image/png", name: "site.png" }),
      jpeg("prestore05", { type: "image/webp", name: "site.webp" }),
    ],
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.uploads.map(u => u.path.split("/").pop()), ["prestore04", "prestore05"]);
  assert.deepEqual(plan.uploads.map(u => u.contentType), ["image/png", "image/webp"]);
  assert.deepEqual(plan.skipped.map(s => s.reason), ["exists", "mime-not-allowed", "mime-not-allowed"]);
  assert.equal(plan.uploads.some(u => u.path.endsWith("/prestore01")), false);
});

test("assigned crew cannot plan a restore", () => {
  const crewPlan = planJobPhotoMirrors({ membership: crewMembership, job: completed, files: [jpeg("pcrew0001")] });
  assert.equal(crewPlan.ok, true);
  const restored = planPhotoRestore({
    membership: crewMembership, job: completed, now: later, actor: crewActor, files: [jpeg("pcrew0001")],
  });
  assert.equal(restored.ok, false);
  assert.equal(restored.reason, "not-admin");
  assert.equal(restored.uploads.length, 0);
  assert.equal(restored.email, false);
  const missing = planPhotoRestore({
    membership: adminMembership,
    job: { id: "job1", status: "Scheduled", client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"] },
    now: later, actor: adminActor, files: [jpeg("prestore09")],
  });
  assert.equal(missing.reason, "missing-anchor");
  assert.equal(missing.uploads.length, 0);
});

test("the diary line names the admin and the count", () => {
  assert.equal(restoreLogText(3, "Ada"), "Photos restored (3) by Ada");
  assert.equal(restoreLogText(1, "  Alex  "), "Photos restored (1) by Alex");
  assert.equal(restoreLogText(0, ""), "Photos restored (0) by admin");
});

test("the Photos tab shows restore only for an admin, and a size mismatch is overwritten", () => {
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const at = app.indexOf('id="emailph"');
  const photos = app.slice(at, app.indexOf("data-photoslot", at));
  assert.match(photos, /Restore photos \(no stamp\)/);
  assert.match(photos, /canRestorePhotos\(me, ui\.companyRecord\) && !ui\.myJobs/);
  const upload = app.slice(app.indexOf("async function uploadRestoredPhotos"), app.indexOf("function restorePhotos"));
  const picker = app.slice(app.indexOf("function restorePhotos"), app.indexOf("function recordPhotosCaptured"));
  const uploadFn = app.slice(app.indexOf("function uploadJobPhoto"), app.indexOf("function photoFailReason"));
  assert.ok(picker.indexOf("prepareRestoredFile(file)") < picker.indexOf("inp.remove()"));
  assert.match(picker, /uploadRestoredPhotos\(j, accepted, rejected\)/);
  assert.doesNotMatch(picker, /toast\(/);
  assert.match(upload, /uploadJobPhoto\(target, file\)/);
  assert.ok(upload.indexOf("getMetadata") < upload.indexOf("uploadJobPhoto"));
  assert.ok(upload.lastIndexOf("getMetadata") > upload.indexOf("uploadJobPhoto"));
  assert.match(upload, /Number\(meta\.size\) === file\.size/);
  assert.match(upload, /Number\(saved\.size\) !== file\.size/);
  assert.match(upload, /existing\.delete\(id\)/);
  assert.match(upload, /storage\/object-not-found/);
  assert.match(upload, /restoreLogText\(uploaded\.length, me && me\.name\)/);
  assert.match(upload, /reservedNames: existing/);
  assert.match(upload, /const outcome = restoreOutcomeToast\(/);
  assert.match(upload, /toast\(`Photos restored, but the diary was not updated: \$\{e\.code \|\| e\.message\}\. \$\{outcome\}`\)/);
  assert.ok(upload.lastIndexOf("toast(outcome)") > upload.lastIndexOf("uploadJobPhoto"));
  assert.match(uploadFn, /!\(file instanceof Blob\)/);
  assert.match(uploadFn, /file\.size >= 64/);
  assert.doesNotMatch(upload + picker, /stampPhoto|createImageBitmap|toBlob|compressImageBlob|emailDialog|decidePhotoEmail|enqueueUpload|photosEmailed|updateMetadata|deleteObject/);
  assert.match(sw, /callup-shell-v212-photo-restore-verify/);
  assert.match(sw, /features\/photo-restore\.js/);
  const prod = readFileSync(new URL("../production/storage.rules", import.meta.url));
  const emu = readFileSync(new URL("../emulator/storage.rules", import.meta.url));
  assert.equal(prod.equals(emu), true);
  const rules = prod.toString("utf8");
  const fileFn = rules.slice(rules.indexOf("function jobPhotoFile"), rules.indexOf("match /tenants/{tenantId}/jobs/{jobId}/photos {"));
  assert.match(fileFn, /image\/\(jpeg\|png\|webp\|gif\)/);
  assert.match(fileFn, /purpose == "job-photo"/);
  assert.match(fileFn, /uploaderUid == request\.auth\.uid/);
  assert.match(fileFn, /batchCount/);
  assert.doesNotMatch(fileFn, /hasOnly/);
  assert.match(rules, /allow create, update: if canSeeJob\(tenantId, jobId\) && jobPhotoFile\(tenantId, jobId\)/);
  const see = rules.slice(rules.indexOf("function accountCanSee"), rules.indexOf("function canSeeJob"));
  assert.match(see, /role == "admin"/);
});

function jpegBytes(n = 80) {
  const bytes = new Uint8Array(n);
  bytes[0] = 0xff; bytes[1] = 0xd8; bytes[2] = 0xff; bytes[3] = 0xe0;
  bytes[n - 1] = 0xd9;
  return bytes;
}

test("a missing upload part is the 9-byte word undefined, and restore will not upload it", async () => {
  assert.equal(RESTORE_MIN_BYTES, 64);
  const missing = new Blob([undefined]);
  assert.equal(missing.size, 9);
  assert.equal(await missing.text(), "undefined");
  const bogus = new File([undefined], "site.jpg", { type: "image/jpeg" });
  assert.equal(bogus.size, 9);
  assert.equal(bogus.type, "image/jpeg");
  assert.equal(await prepareRestoredFile(bogus), null);
  assert.equal(await prepareRestoredFile(undefined), null);
  assert.equal(await prepareRestoredFile({ name: "site.jpg", size: 9, type: "image/jpeg" }), null);
  const revoked = {
    name: "site.jpg", size: 80, type: "image/jpeg",
    arrayBuffer() { return Promise.reject(new Error("NotReadableError")); },
  };
  assert.equal(await prepareRestoredFile(revoked), null);
  const shortRead = {
    name: "site.jpg", size: 80, type: "image/jpeg",
    arrayBuffer() { return Promise.resolve(jpegBytes(9).buffer); },
  };
  assert.equal(await prepareRestoredFile(shortRead), null);
  const heic = new Uint8Array(80);
  heic.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
  assert.equal(await prepareRestoredFile(new File([heic], "phone.heic", { type: "image/heic" })), null);
});

test("the restore object name is p plus the first 16 hex of SHA-256, and the bytes are copied", async () => {
  const bytes = jpegBytes(90);
  const file = new File([bytes], "Yard.jpg", { type: "image/jpeg" });
  const prepared = await prepareRestoredFile(file);
  const again = await prepareRestoredFile(file);
  const hex = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  assert.equal(prepared.photoId, "p" + hex);
  assert.equal(again.photoId, prepared.photoId);
  assert.equal(prepared.kind, "image/jpeg");
  assert.equal(prepared.name, "Yard.jpg");
  assert.equal(prepared.file instanceof Blob, true);
  assert.equal(prepared.file.size, 90);
  assert.equal(prepared.file.type, "image/jpeg");
  assert.deepEqual(new Uint8Array(await prepared.file.arrayBuffer()), bytes);
  assert.equal(await restoreObjectId(bytes), prepared.photoId);
  const plan = planPhotoRestore({
    membership: adminMembership, job: completed, now: later, actor: adminActor,
    files: [{ name: prepared.name, type: prepared.kind, size: prepared.file.size, photoId: prepared.photoId }],
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.uploads[0].path, `tenants/heartwood/jobs/job1/photos/${prepared.photoId}`);
  const repeat = planPhotoRestore({
    membership: adminMembership, job: completed, now: later, actor: adminActor,
    reservedNames: new Set([prepared.photoId]),
    files: [{ name: prepared.name, type: prepared.kind, size: prepared.file.size, photoId: prepared.photoId }],
  });
  assert.equal(repeat.uploads.length, 0);
  assert.equal(repeat.skipped[0].reason, "exists");
});

test("the restore toast names failed files and is not replaced by a success line", () => {
  assert.equal(
    restoreOutcomeToast({ uploaded: 2, failed: [{ name: "site.jpg", detail: "saved 9 bytes" }], skipped: 1 }),
    "Restored 2. Could not restore site.jpg (saved 9 bytes).",
  );
  assert.equal(
    restoreOutcomeToast({ uploaded: 0, failed: [{ name: "a.jpg" }, { name: "b.png", detail: "file could not be read as a JPEG, PNG or WebP" }] }),
    "Couldn't restore a.jpg, b.png (file could not be read as a JPEG, PNG or WebP). Existing photos were left as they are.",
  );
  assert.equal(restoreOutcomeToast({ uploaded: 0, failed: [], skipped: 3 }), "Those photos are already on the job. Existing photos were left as they are.");
  assert.equal(restoreOutcomeToast({ uploaded: 1, failed: [] }), "Restored 1 photo.");
  assert.equal(restoreOutcomeToast({ uploaded: 4, failed: [] }), "Restored 4 photos.");
});
