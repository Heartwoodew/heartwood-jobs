import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planJobPhotoMirrors, resolveMembership, canReadObject, listedJobPhoto, JOB_PHOTO_MIMES, storageErrorCode, summarizePhotoListing } from "../../app/features/cloud-storage.js";
import { SCHEDULING_APPROVED, operationalExpiresAfter } from "../../app/features/cloud-retention.js";
import { buildOperationalExport } from "../../app/features/cloud-retention.js";
import { buildJobGallery, stampExpiresAfter, galleryExportPhotos, photoSlotHtml, galleryHtml, cloudEmptyCopy, lightboxHtml, photoGridHtml, photoBytesVerdict, sniffPhotoBytes, photoErrorCode, photoFailureText, unreadablePhotosNote } from "../../app/features/photo-gallery.js";

const staff = resolveMembership({ uid: "op1", profile: { role: "operator", name: "Sam" } });
const stranger = resolveMembership({ uid: "idle", profile: { role: "operator", name: "Idle" } });
const admin = resolveMembership({ uid: "1JKLsoxkQNfkphBBO0vDz2ziEyj2", profile: null });
const jpeg = { photoId: "pphoto001", name: "site.jpg", type: "image/jpeg", size: 1200 };

function photo(path, extra = {}) {
  return {
    path,
    contentType: "image/jpeg",
    size: 1200,
    timeCreated: "2026-08-06T01:00:00.000Z",
    customMetadata: { purpose: "job-photo", tenantId: "heartwood", jobId: "job1", uploaderUid: "op1", expiresAfter: "2099-01-01", batchCount: "1" },
    ...extra,
  };
}

test("viewing uses the job anchor and does not move expiresAfter", () => {
  assert.equal(SCHEDULING_APPROVED, false);
  const completed = {
    id: "job1", status: "Done", completedAt: "2026-08-06T00:00:00+10:00",
    client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"], updatedAt: "2030-01-01T00:00:00.000Z",
  };
  const frozen = structuredClone(completed);
  const early = buildJobGallery({
    membership: staff, job: completed, now: new Date("2026-08-07T02:00:00.000Z"),
    listing: [photo("tenants/heartwood/jobs/job1/photos/psite")],
  });
  const later = buildJobGallery({
    membership: staff, job: completed, now: new Date("2026-12-01T02:00:00.000Z"),
    listing: [photo("tenants/heartwood/jobs/job1/photos/psite", { timeCreated: "2026-12-01T02:00:00.000Z" })],
  });
  assert.equal(early.expiresAfter, "2026-11-06");
  assert.equal(later.expiresAfter, "2026-11-06");
  assert.equal(later.schedulingApproved, false);
  assert.equal(later.deletionPerformed, false);
  assert.equal(later.photos.length, 1);
  assert.doesNotMatch(later.retentionText, /2099-01-01/);
  assert.match(later.retentionText, /2026-11-06/);
  assert.match(later.retentionText, /Deletion is not scheduled/);
  assert.match(later.retentionText, /Xero/);
  assert.deepEqual(completed, frozen);

  const open = {
    id: "job1", status: "Scheduled", date: "2026-01-02", photosEmailedAt: "2026-02-01T00:00:00.000Z",
    client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"], updatedAt: "2026-11-06T00:00:00.000Z",
  };
  const viewed = operationalExpiresAfter(open, new Date("2026-11-06T02:00:00.000Z"));
  assert.equal(viewed.expiresAfter, "2026-05-01");
  assert.notEqual(viewed.expiresAfter, "2027-02-06");
  assert.equal(open.photosEmailedAt, "2026-02-01T00:00:00.000Z");
  const pinged = operationalExpiresAfter({ ...open, cloudPhotosAt: "2026-11-06T02:00:00.000Z" }, new Date("2026-11-06T02:00:00.000Z"));
  assert.equal(pinged.expiresAfter, "2026-05-01");
  const completedPing = operationalExpiresAfter({
    ...completed,
    cloudPhotosAt: "2026-12-01T00:00:00.000Z",
    photosEmailedAt: "2026-12-01T00:00:00.000Z",
  }, new Date("2026-12-01T02:00:00.000Z"));
  assert.equal(completedPing.expiresAfter, "2026-11-06");
  assert.equal(completedPing.anchorKind, "completion");
  assert.equal(completedPing.schedulingApproved, false);
  assert.equal(completedPing.deletionPerformed, false);
});

test("gallery lists persisted job photos and hides receipts", () => {
  const job = {
    id: "job1", status: "Scheduled", date: "2026-11-06",
    client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"],
  };
  const listing = [
    photo("tenants/heartwood/jobs/job1/photos/pnew", { timeCreated: "2026-11-06T02:00:00.000Z", customMetadata: { purpose: "job-photo" } }),
    photo("tenants/heartwood/jobs/job1/photos/pold", { timeCreated: "2026-11-06T01:00:00.000Z", customMetadata: {} }),
    photo("tenants/heartwood/jobs/job1/photos/rsecret", { customMetadata: { purpose: "receipt", receiptId: "r1" } }),
    { path: "tenants/heartwood/receipts/r1/original", contentType: "image/jpeg", size: 80, customMetadata: { purpose: "receipt", receiptId: "r1" } },
    photo("tenants/heartwood/jobs/job1/photos/note.txt", { contentType: "text/plain" }),
    { path: "tenants/heartwood/jobs/job1/photos/punreadable", readable: false, contentType: "image/jpeg", size: 10 },
  ];
  const gallery = buildJobGallery({ membership: staff, job, listing, now: new Date("2026-11-06T12:00:00+10:00") });
  assert.equal(gallery.ok, true);
  assert.deepEqual(gallery.photos.map(p => p.name), ["pnew", "pold"]);
  assert.equal(gallery.expiresAfter, "2027-02-06");
  assert.ok(gallery.hidden.some(h => h.reason === "receipt-hidden"));
  assert.equal(buildJobGallery({ membership: stranger, job, listing }).reason, "not-allowed");
  const bytes = { [gallery.photos[0].path]: new Uint8Array([1, 2, 3]) };
  const packed = galleryExportPhotos(gallery, bytes, job);
  assert.equal(packed.length, 1);
  assert.equal(packed[0].path.includes("/receipts/"), false);
  const zip = buildOperationalExport({
    membership: admin, scope: "job", jobId: job.id, jobs: [job], photos: packed, now: new Date("2026-11-06T12:00:00+10:00"),
  });
  assert.equal(zip.ok, true);
  assert.equal(zip.manifest.xero, false);
  assert.equal(zip.manifest.schedulingApproved, false);
  assert.equal(zip.manifest.deletionPerformed, false);
  assert.equal(zip.manifest.retentionMonths, 3);
  assert.ok(zip.manifest.included.some(row => row.kind === "photo"));
  assert.ok(zip.manifest.excluded.some(row => row.kind === "xeroQueue"));
  assert.equal(canReadObject({
    membership: staff,
    path: "tenants/heartwood/receipts/r1/original",
    receipt: { id: "r1", uid: "op1" },
  }).reason, "receipt-hidden");
});

test("upload stamp follows completion or the email activity, not a later view", () => {
  const completed = {
    id: "job1", status: "Done", completedAt: "2026-08-06T00:00:00+10:00",
    client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"],
  };
  const plan = planJobPhotoMirrors({ membership: staff, job: completed, files: [jpeg] });
  const frozen = structuredClone(completed);
  const stamped = stampExpiresAfter(plan, completed, new Date("2026-12-01T00:00:00.000Z"));
  assert.equal(stamped.uploads[0].metadata.expiresAfter, "2026-11-06");
  assert.equal(stamped.uploads[0].metadata.purpose, "job-photo");
  assert.equal(stamped.uploads[0].metadata.receiptId, undefined);
  assert.deepEqual(completed, frozen);

  const open = { id: "job1", status: "Scheduled", date: "2026-01-02", client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"] };
  const openPlan = planJobPhotoMirrors({ membership: staff, job: open, files: [jpeg] });
  const openStamp = stampExpiresAfter(openPlan, open, new Date("2026-02-01T00:00:00.000Z"));
  assert.equal(openStamp.uploads[0].metadata.expiresAfter, "2026-05-01");
  assert.equal(open.photosEmailedAt, undefined);
});

test("gallery requires an explicit accepted image type", () => {
  const job = {
    id: "job1", status: "Scheduled", date: "2026-11-06",
    client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"],
  };
  const path = name => `tenants/heartwood/jobs/job1/photos/${name}`;
  const item = (name, contentType, customMetadata = { purpose: "job-photo" }) => ({
    path: path(name), contentType, size: 100, customMetadata, timeCreated: "2026-08-06T01:00:00.000Z",
  });
  for (const type of JOB_PHOTO_MIMES) {
    const one = listedJobPhoto({ membership: staff, job, ...item("pok", type) });
    assert.equal(one.ok, true, type);
    assert.equal(one.contentType, type);
  }
  const older = listedJobPhoto({ membership: staff, job, ...item("pold", "image/jpeg", {}) });
  assert.equal(older.ok, true);
  assert.equal(older.contentType, "image/jpeg");
  const absent = [undefined, null, "", "   ", "application/octet-stream", "image/bmp", "image/*"];
  for (const contentType of absent) {
    const denied = listedJobPhoto({ membership: staff, job, ...item("pno", contentType) });
    assert.equal(denied.ok, false, String(contentType));
    assert.equal(denied.reason, "mime-not-allowed");
  }
  const gallery = buildJobGallery({
    membership: staff, job, now: new Date("2026-08-07T02:00:00.000Z"),
    listing: [
      item("pjpeg", "image/jpeg"),
      item("ppng", "Image/PNG"),
      item("pold", "image/jpeg", {}),
      item("pempty", ""),
      item("pmissing", undefined),
      item("punknown", "application/octet-stream"),
    ],
  });
  assert.deepEqual(gallery.photos.map(p => p.name).sort(), ["pjpeg", "pold", "ppng"]);
  assert.deepEqual(
    gallery.hidden.filter(h => h.reason === "mime-not-allowed").map(h => h.path.split("/").pop()).sort(),
    ["pempty", "pmissing", "punknown"],
  );
});

test("job 674 email history is not a cloud gallery until private objects exist", () => {
  const id = "sm8_01a0e504-b690-794e-a99e-374ec5ab19ab_202611060900";
  const job = {
    id, status: "Done", sm8JobNo: "674", po: "110565/900/01",
    client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"],
    photosEmailedCount: 4, photosEmailedAt: "2026-11-05T02:47:00.000Z",
  };
  const none = buildJobGallery({ membership: staff, job, listing: [], now: new Date("2026-11-06T12:00:00+10:00") });
  assert.equal(none.photos.length, 0);
  assert.equal(cloudEmptyCopy(4), "No cloud copies on this job yet. The 4 emailed photos are separate from this gallery.");
  const slot = photoSlotHtml({ jobId: id, status: "ready", count: 0, role: "cloud", variant: "sm", emailedCount: 4 });
  assert.doesNotMatch(slot, /data-viewphotos/);
  assert.match(slot, /The 4 emailed photos are separate from this gallery/);
  assert.equal((slot.match(/<img/g) || []).length, 0);
  const four = [1, 2, 3, 4].map(i => photo(`tenants/heartwood/jobs/${id}/photos/p${i}`, { timeCreated: `2026-11-06T0${i}:00:00.000Z` }));
  const hiddenReceipt = photo(`tenants/heartwood/receipts/r674/original`, { customMetadata: { purpose: "receipt", receiptId: "r674" } });
  const listed = buildJobGallery({ membership: staff, job, listing: [...four, hiddenReceipt], now: new Date("2026-11-06T12:00:00+10:00") });
  assert.equal(listed.photos.length, 4);
  assert.ok(listed.hidden.some(h => h.reason === "receipt-hidden"));
  const html = galleryHtml({ status: "ready", photos: listed.photos.map(p => ({ path: p.path, src: "blob:private" })), emailedCount: 4 });
  assert.equal((html.match(/<img/g) || []).length, 4);
  assert.doesNotMatch(html, /firebasestorage\.googleapis|getDownloadURL|alt="".*http/);
});

test("the photos action is absent until a cloud photo exists", () => {
  assert.equal(photoSlotHtml({ jobId: "j2", status: "ready", count: 0, role: "action" }), "");
  const cloudZero = photoSlotHtml({ jobId: "j4", status: "ready", count: 0, role: "cloud", variant: "sm", emailedCount: 4 });
  assert.doesNotMatch(cloudZero, /data-viewphotos/);
  assert.match(cloudZero, /No cloud copies on this job yet\. The 4 emailed photos are separate from this gallery\./);
  assert.doesNotMatch(cloudZero, /src=/);
  assert.equal(cloudEmptyCopy(0), "No cloud copies on this job yet. Emailed photos are separate from this gallery.");
  assert.equal(cloudEmptyCopy(4), "No cloud copies on this job yet. The 4 emailed photos are separate from this gallery.");
  const cloudErr = photoSlotHtml({ jobId: "j4", status: "error", role: "cloud", error: "storage/unauthorized" });
  assert.doesNotMatch(cloudErr, /data-viewphotos/);
  assert.match(cloudErr, /data-photoretry="j4"/);
  assert.match(cloudErr, /storage\/unauthorized/);
  assert.match(photoSlotHtml({ jobId: "j2", status: "ready", count: 2, role: "action" }), /Photos \(2\)/);
  assert.match(photoSlotHtml({ jobId: "j2", status: "loading", role: "status" }), /Checking photos/);
  assert.match(photoSlotHtml({ jobId: "j2", status: "error", role: "status", error: "storage/unauthorized" }), /storage\/unauthorized/);
  assert.doesNotMatch(photoSlotHtml({ jobId: "j2", status: "error", role: "status", error: "tenants/secret alex@heartwoodew.com" }), /secret|alex@/);
  const html = galleryHtml({
    status: "ready", title: "Photos", retentionText: "Operational cloud copy expires 2027-02-06. Deletion is not scheduled.",
    photos: [{ path: "tenants/heartwood/jobs/j2/photos/psite", src: "blob:photo" }], canDownload: false,
  });
  assert.match(html, /data-photo-path="tenants\/heartwood\/jobs\/j2\/photos\/psite"/);
  assert.match(html, /does not change that date/);
  assert.doesNotMatch(html, /data-cloudexport/);
  assert.match(galleryHtml({ status: "ready", photos: [], emailedCount: 4, retentionText: "Operational cloud copy expires 2027-02-06." }), /The 4 emailed photos are separate from this gallery/);
  assert.equal((galleryHtml({ status: "ready", photos: [], emailedCount: 4 }).match(/<img/g) || []).length, 0);
  assert.match(galleryHtml({ status: "error", error: "Couldn't load photos.", jobId: "j2" }), /data-photoretry="j2"/);
});

test("a metadata failure surfaces the storage code instead of an empty gallery", () => {
  const job = {
    id: "job1", status: "Scheduled", date: "2026-11-06",
    client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"],
  };
  assert.equal(storageErrorCode({ code: "storage/unauthorized" }), "storage/unauthorized");
  assert.equal(storageErrorCode({ code: "permission denied alex@heartwoodew.com" }), "storage/unknown");
  assert.equal(storageErrorCode("storage/unauthorized"), "storage/unauthorized");
  const failed = summarizePhotoListing([
    { path: "tenants/heartwood/jobs/job1/photos/mig-1.jpg", error: { code: "storage/unauthorized" } },
    photo("tenants/heartwood/jobs/job1/photos/pnew"),
  ]);
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, "storage/unauthorized");
  const gallery = buildJobGallery({
    membership: staff, job, now: new Date("2026-11-06T12:00:00+10:00"),
    listing: [{ path: "tenants/heartwood/jobs/job1/photos/mig-1.jpg", error: "storage/unauthorized", readable: false, contentType: "image/jpeg", size: 10 }],
  });
  assert.equal(gallery.ok, false);
  assert.equal(gallery.reason, "storage/unauthorized");
  const hidden = listedJobPhoto({
    membership: staff, job, path: "tenants/heartwood/jobs/job1/photos/punreadable",
    contentType: "image/jpeg", size: 10, readable: false,
  });
  assert.equal(hidden.reason, "not-allowed");
  const grid = photoGridHtml({
    photos: [
      { path: "tenants/heartwood/jobs/job1/photos/p1" },
      { path: "tenants/heartwood/jobs/job1/photos/p2", thumb: "blob:thumb" },
    ],
    retentionText: "Operational cloud copy expires 2027-02-06. Deletion is not scheduled.",
  });
  assert.match(grid, /loading="lazy"/);
  assert.match(grid, /data-photo-grid="1"/);
  assert.match(grid, /blob:thumb/);
  assert.match(grid, /does not change that date/);
  assert.doesNotMatch(grid, /getDownloadURL|firebasestorage\.googleapis|data-viewphotos/);
  const box = lightboxHtml({ src: "blob:full", caption: "6 Nov 2026", index: 1, count: 9 });
  assert.match(box, /aria-label="Close photo"/);
  assert.match(box, /aria-label="Previous photo"/);
  assert.match(box, /aria-label="Next photo"/);
  assert.match(box, /blob:full/);
  assert.match(box, /2 of 9/);
  assert.doesNotMatch(box, /getDownloadURL|firebasestorage\.googleapis/);
  const slot = photoSlotHtml({
    jobId: "job1", status: "ready", count: 2, role: "cloud", retentionText: "Operational cloud copy expires 2027-02-06.",
    photos: [{ path: "tenants/heartwood/jobs/job1/photos/p1", thumb: "blob:thumb" }],
  });
  assert.match(slot, /data-photo-grid="1"/);
  assert.doesNotMatch(slot, /data-viewphotos/);
});

test("gallery code does not schedule deletion or rewrite retention anchors", () => {
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const gallery = readFileSync(new URL("../../app/features/photo-gallery.js", import.meta.url), "utf8");
  const rules = readFileSync(new URL("../emulator/storage.rules", import.meta.url), "utf8");
  const prod = readFileSync(new URL("../production/storage.rules", import.meta.url));
  const emu = readFileSync(new URL("../emulator/storage.rules", import.meta.url));
  const life = readFileSync(new URL("../emulator/PROPOSED_storage_lifecycle.json", import.meta.url), "utf8");
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  const prodJson = JSON.parse(readFileSync(new URL("../production/firebase.json", import.meta.url), "utf8"));
  assert.equal(prod.equals(emu), true);
  assert.match(rules, /match \/tenants\/\{tenantId\}\/jobs\/\{jobId\}\/photos \{/);
  assert.match(rules, /allow list: if canListJobPhotos\(tenantId, jobId\);/);
  assert.match(rules, /allow read: if signedIn\(\) && tenantId == "heartwood" && \(isAlex\(\) \|\| isPatrick\(\)\)/);
  assert.match(rules, /allow read: if signedIn\(\) && !\(tenantId == "heartwood" && \(isAlex\(\) \|\| isPatrick\(\)\)\) && jobPhotoReader\(tenantId, jobId\)/);
  assert.match(rules, /allow create, update: if canSeeJob\(tenantId, jobId\) && jobPhotoFile/);
  const readerFn = rules.slice(rules.indexOf("function jobPhotoReader"), rules.indexOf("function jobPhotoFile"));
  assert.equal(readerFn.split("firestore.get(").length - 1, 2);
  assert.match(readerFn, /firestore\.get\(jobPath\(jobId\)\)/);
  assert.match(readerFn, /firestore\.get\(userPath\(\)\)/);
  assert.doesNotMatch(readerFn, /firestore\.exists|canSeeJob|hasProfile|profile\(\)/);
  assert.match(readerFn, /request\.auth\.uid in job\.assigned/);
  assert.match(readerFn, /user\.role in \["supervisor", "manager", "admin"\]/);
  assert.match(readerFn, /jobCompany == tenantId && userCompany == tenantId/);
  assert.match(readerFn, /customerIds/);
  const createFn = rules.slice(rules.indexOf("function docCompanyOfficeCreate"), rules.indexOf("function docCrewAssigned"));
  assert.equal(createFn.split("firestore.get(").length - 1, 2);
  assert.match(createFn, /job\.companyId/);
  assert.match(createFn, /jobCompany == tenantId/);
  assert.match(rules, /allow read: if canReadReceipt\(tenantId, receiptId\);/);
  const legacy = rules.slice(rules.indexOf("function jobPath"), rules.indexOf("function jobCompanyOf"));
  assert.equal(legacy.includes("firestore.exists"), false);
  assert.match(legacy, /firestore\.get\(jobPath\(jobId\)\)/);
  assert.match(legacy, /firestore\.get\(userPath\(\)\)/);
  assert.match(rules, /allow delete: if false/);
  assert.doesNotMatch(rules, /match \/tenants\/\{tenantId\}\/receipts\/\{receiptId\} \{\s*allow list/);
  assert.match(life, /PROPOSED ONLY/);
  assert.match(life, /_expired\//);
  assert.doesNotMatch(index, /onSchedule/);
  assert.equal(prodJson.firestore, undefined);
  const withoutDocs = app
    .replace("deleteObject, ", "")
    .replace(/function wireJobDocuments[\s\S]*?\nfunction editJob/, "function editJob");
  assert.doesNotMatch(withoutDocs, /updateMetadata|deleteObject/);
  assert.equal(app.split("photosEmailedAt:").length - 1, 1);
  const listing = app.slice(app.indexOf("async function loadJobPhotoListing"), app.indexOf("function ensurePhotoList"));
  assert.match(listing, /summarizePhotoListing/);
  assert.match(listing, /getMetadata/);
  assert.doesNotMatch(listing, /readable:\s*false/);
  const openFn = app.slice(app.indexOf("async function openPhotoLightbox"), app.indexOf("function wireLightbox"));
  assert.doesNotMatch(openFn, /updateDoc|cloudPhotosAt|photosEmailedAt|getDownloadURL/);
  const leaveDownload = app.slice(app.indexOf("async function downloadLeaveCert"), app.indexOf("function bindLeave"));
  assert.match(leaveDownload, /getBlob/);
  assert.match(leaveDownload, /getDownloadURL/);
  assert.doesNotMatch(app.slice(0, app.indexOf("async function downloadLeaveCert")), /getDownloadURL/);

  assert.match(readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8"), /callup-shell-v212-photo-restore-verify/);  const mirror = app.slice(app.indexOf("async function mirrorJobPhotos"), app.indexOf("function galleryNow"));
  assert.match(mirror, /cloudPhotosAt/);
  assert.match(app, /stampExpiresAfter\(/);
  assert.match(app, /buildJobGallery\(/);
  assert.doesNotMatch(gallery, /updateDoc|setDoc|uploadBytes|deleteObject|SCHEDULING_APPROVED = true/);
  assert.match(readFileSync(new URL("../../app/features/cloud-retention.js", import.meta.url), "utf8"), /export const SCHEDULING_APPROVED = false/);
});

const bytes = (...n) => Uint8Array.from(n);
const ascii = t => Uint8Array.from(Buffer.from(t));

test("downloaded bytes are checked, so a non-image body names itself instead of a broken tile", () => {
  assert.deepEqual(photoBytesVerdict(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 16)), { ok: true, type: "image/jpeg", kind: "image" });
  assert.equal(photoBytesVerdict(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)).type, "image/png");
  assert.equal(photoBytesVerdict(ascii("RIFF\u0001\u0002\u0003\u0004WEBPVP8 ")).type, "image/webp");
  assert.equal(photoBytesVerdict(ascii("GIF89a\u0001\u0000")).type, "image/gif");
  assert.deepEqual(photoBytesVerdict(new Uint8Array(0)), { ok: false, code: "photo-empty", kind: "empty" });
  assert.equal(photoBytesVerdict(ascii("<!doctype html><html>")).code, "photo-notimage");
  assert.equal(sniffPhotoBytes(ascii("<!doctype html><html>")).kind, "markup");
  assert.equal(sniffPhotoBytes(ascii('{"error":{"code":403}}')).kind, "json");
  assert.equal(photoBytesVerdict(ascii("\u0000\u0000\u0000\u0018ftypheic\u0000\u0000")).code, "photo-heic");
  assert.equal(photoBytesVerdict(ascii("%PDF-1.7 stuff here")).code, "photo-notimage");
  assert.equal(photoBytesVerdict(undefined).code, "photo-empty");
});

test("photo failure text keeps fixed words and still handles storage codes", () => {
  assert.equal(photoErrorCode({ code: "photo-notimage" }), "photo-notimage");
  assert.equal(photoErrorCode({ code: "storage/unauthorized" }), "storage/unauthorized");
  assert.equal(photoErrorCode({ code: "<img onerror=x>" }), "storage/unknown");
  assert.equal(photoFailureText("photo-heic"), "Couldn't show this photo (HEIC isn't supported).");
  assert.equal(photoFailureText({ code: "photo-notimage" }), "Couldn't show this photo (the file isn't a photo).");
  assert.equal(photoFailureText("photo-corrupt"), "Couldn't show this photo (the file is damaged).");
  assert.equal(photoFailureText("photo-zzz"), "Couldn't show this photo.");
  assert.equal(photoFailureText("storage/unauthorized"), "Couldn't load photos (storage/unauthorized).");
  assert.equal(photoFailureText("raw server text with <b>"), "Couldn't load photos (storage/unknown).");
  const html = photoGridHtml({ photos: [{ path: "tenants/heartwood/jobs/j/photos/pa", failed: true, error: "photo-notimage" }] });
  assert.match(html, /perr/);
  assert.match(html, /the file isn&#39;t a photo/);
  assert.doesNotMatch(html, /<img/);
  const css = readFileSync(new URL("../../app/styles.css", import.meta.url), "utf8");
  assert.match(css, /\[data-photo-grid\] \.pth\.perr\{[^}]*background:#f6dcdc/);
  assert.match(css, /\.pgal \.pth\.perr\{[^}]*background:#f6dcdc/);
});

test("app wires the byte check before a blob URL and keeps one bad photo out of the export", () => {
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const blobFn = app.slice(app.indexOf("async function blobForPhoto"), app.indexOf("async function thumbUrlFor"));
  assert.match(blobFn, /photoBytesVerdict\(head\)/);
  assert.ok(blobFn.indexOf("photoBytesVerdict") < blobFn.indexOf("URL.createObjectURL"));
  const thumb = app.slice(app.indexOf("async function thumbUrlFor"), app.indexOf("function loadThumb"));
  assert.match(thumb, /urlDecodes\(ui\.photoUrls\[path\]\)/);
  assert.ok(thumb.indexOf("urlDecodes") < thumb.indexOf("ui.photoThumbs[path] = ui.photoUrls[path]"));
  assert.match(app, /const code = photoErrorCode\(e\);/);
  const dl = app.slice(app.indexOf("async function downloadGalleryCopy"), app.indexOf("function mirrorReceipt"));
  assert.match(dl, /catch \{ skipped \+= 1; \}/);
});

test("a photo smaller than 64 bytes is hidden, and only an admin is told how many", () => {
  const job = {
    id: "job1", status: "Done", completedAt: "2026-08-06T00:00:00+10:00",
    client: "Orbit Homes (Qld) Pty Ltd", assigned: ["op1"],
  };
  const path = name => `tenants/heartwood/jobs/job1/photos/${name}`;
  assert.equal(listedJobPhoto({ membership: staff, job, path: path("p9"), contentType: "image/jpeg", size: 9, customMetadata: { purpose: "job-photo" } }).reason, "empty-file");
  assert.equal(listedJobPhoto({ membership: staff, job, path: path("p63"), contentType: "image/jpeg", size: 63, customMetadata: { purpose: "job-photo" } }).reason, "empty-file");
  assert.equal(listedJobPhoto({ membership: staff, job, path: path("p0"), contentType: "image/jpeg", size: 0, customMetadata: { purpose: "job-photo" } }).reason, "empty-file");
  assert.equal(listedJobPhoto({ membership: staff, job, path: path("pok"), contentType: "image/jpeg", size: 64, customMetadata: { purpose: "job-photo" } }).ok, true);
  assert.equal(unreadablePhotosNote(0), "");
  assert.equal(unreadablePhotosNote(1), "1 unreadable photo hidden");
  assert.equal(unreadablePhotosNote(10), "10 unreadable photos hidden");
  const listing = [
    photo(path("pgood")),
    photo(path("pbad1"), { size: 9 }),
    photo(path("pbad2"), { size: 9, timeCreated: "2026-08-06T02:00:00.000Z" }),
    photo(path("pshort"), { size: 40 }),
  ];
  const crew = buildJobGallery({ membership: staff, job, listing, now: new Date("2026-11-06T12:00:00+10:00") });
  assert.deepEqual(crew.photos.map(p => p.name), ["pgood"]);
  assert.equal(crew.unreadableHidden, 3);
  assert.equal(crew.unreadableNote, "");
  const office = buildJobGallery({ membership: admin, job, listing, now: new Date("2026-11-06T12:00:00+10:00") });
  assert.equal(office.unreadableNote, "3 unreadable photos hidden");
  const html = photoSlotHtml({
    jobId: job.id, status: "ready", count: office.photos.length, role: "cloud",
    photos: office.photos.map(p => ({ path: p.path, thumb: "blob:ok" })),
    unreadableNote: office.unreadableNote,
  });
  assert.match(html, /data-unreadable-hidden="1"/);
  assert.match(html, /3 unreadable photos hidden/);
  assert.match(html, /blob:ok/);
  const crewHtml = photoSlotHtml({
    jobId: job.id, status: "ready", count: 0, role: "cloud", emailedCount: 6, unreadableNote: "",
  });
  assert.doesNotMatch(crewHtml, /unreadable photo/);
  const onlyHidden = photoSlotHtml({
    jobId: job.id, status: "ready", count: 0, role: "cloud", emailedCount: 0,
    unreadableNote: "10 unreadable photos hidden",
  });
  assert.match(onlyHidden, /10 unreadable photos hidden/);
  assert.match(onlyHidden, /No cloud copies on this job yet/);
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(app, /unreadableNote: row\?\.gallery\?\.unreadableNote \|\| ""/);
});
