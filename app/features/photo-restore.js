// Admin restore of job photos. The bytes are stored as picked: no stamp, no resize, no EXIF rewrite.
// expiresAfter is the job's existing operational date (completion plus 3 months when the job is
// completed). It is not today's date. This does not email, and it does not change the emailed count.
// The object name is p plus the first 16 hex characters of the file's SHA-256. The same file
// restores to the same object. A stored object of a different size is replaced.

import { ALEX_UID, PATRICK_UID, planJobPhotoBatch } from "./cloud-storage.js";
import { operationalExpiresAfter } from "./cloud-retention.js";
import { sniffFileKind } from "./photo-capture.js";

const REFUSED_ROLES = new Set(["operator", "labourer", "supervisor", "manager"]);
const RESTORE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function profileRoleOf(person) {
  if (!person) return "";
  const profile = person.cloudProfile;
  if (profile && typeof profile.role === "string" && profile.role) return profile.role;
  if (typeof person.staffRole === "string" && person.staffRole) return person.staffRole;
  return "";
}

function companyIdOf(company) {
  return company && typeof company.companyId === "string" ? company.companyId : "";
}

/** Company admins and the company owner. Crew, supervisors and managers are refused. */
export function canRestorePhotos(person, company) {
  if (!person || typeof person.uid !== "string" || !person.uid) return false;
  if (person.uid === ALEX_UID || person.uid === PATRICK_UID) return true;
  const companyId = companyIdOf(company);
  if (companyId && companyId !== "heartwood" && typeof company.ownerUid === "string" && company.ownerUid && company.ownerUid === person.uid) {
    return true;
  }
  const profileRole = profileRoleOf(person);
  if (REFUSED_ROLES.has(profileRole)) return false;
  return person.role === "admin" || profileRole === "admin";
}

/** Magic bytes only. GIF, HEIC, HTML and anything else are refused. */
export function restoreImageKind(bytes) {
  const kind = sniffFileKind(bytes);
  return RESTORE_TYPES.has(kind) ? kind : "";
}

/**
 * The job's current operational expiry. `now` does not become the anchor.
 * A completed job stays on its completion date plus 3 months.
 */
export function restoreExpiresAfter(job, now) {
  if (!job) return "";
  const clock = now instanceof Date ? now : new Date(now || Date.now());
  if (Number.isNaN(clock.getTime())) return "";
  const expiry = operationalExpiresAfter(job, clock).expiresAfter;
  return typeof expiry === "string" ? expiry : "";
}

/** Diary line. One line for the whole restore, not one line per file. */
export function restoreLogText(count, name) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const who = String(name || "").replace(/\s+/g, " ").trim().slice(0, 80) || "admin";
  return `Photos restored (${n}) by ${who}`;
}

/** Smaller than any JPEG, PNG or WebP. A 9-byte image/jpeg is the text "undefined". */
export const RESTORE_MIN_BYTES = 64;

function ownedBytes(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || new ArrayBuffer(0));
  if (view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) return view;
  return view.slice();
}

/**
 * `p` plus the first 16 hex characters of SHA-256. The same bytes always
 * produce the same object name, so a second restore finds the first one.
 */
export async function restoreObjectId(bytes) {
  const view = ownedBytes(bytes);
  if (!view.byteLength || typeof crypto === "undefined" || !crypto.subtle || typeof crypto.subtle.digest !== "function") return "";
  let digest;
  try { digest = await crypto.subtle.digest("SHA-256", view); }
  catch { return ""; }
  let hex = "";
  for (const n of new Uint8Array(digest)) hex += n.toString(16).padStart(2, "0");
  const id = "p" + hex.slice(0, 16);
  return /^p[a-f0-9]{16}$/.test(id) ? id : "";
}

/**
 * Copy the file into a same-realm File before the picker input is removed.
 * uploadBytesResumable (Firebase JS 10.14.1) stores the 9-byte text "undefined"
 * when the value is not a Blob, Uint8Array or ArrayBuffer: the multipart body
 * does `new Blob([header, missingPart, footer])`, and Blob stringifies a missing
 * part with String(undefined). A File from an input that has already been
 * removed can be that missing part. This does not stamp, resize or convert HEIC.
 */
export async function prepareRestoredFile(file) {
  if (!file || typeof file.arrayBuffer !== "function" || typeof file.size !== "number") return null;
  if (!Number.isFinite(file.size) || file.size < RESTORE_MIN_BYTES) return null;
  let raw;
  try { raw = new Uint8Array(await file.arrayBuffer()); }
  catch { return null; }
  if (raw.byteLength !== file.size || raw.byteLength < RESTORE_MIN_BYTES) return null;
  const kind = restoreImageKind(raw);
  if (!kind) return null;
  const bytes = ownedBytes(raw);
  let photoId = "";
  try { photoId = await restoreObjectId(bytes); }
  catch { photoId = ""; }
  if (!photoId) return null;
  const name = String(file.name || "photo").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120) || "photo";
  let body;
  try {
    body = new File([bytes], name, { type: kind, lastModified: Number(file.lastModified) || Date.now() });
  } catch { return null; }
  if (!(body instanceof Blob) || body.size !== bytes.byteLength) return null;
  return { file: body, name, kind, photoId };
}

export function restoreFailLabel(row) {
  const name = String(row && row.name || "photo").replace(/\s+/g, " ").trim().slice(0, 80) || "photo";
  const detail = String(row && row.detail || "").replace(/\s+/g, " ").trim().slice(0, 80);
  return detail ? `${name} (${detail})` : name;
}

/** The toast that stays on screen. It names every file that failed. */
export function restoreOutcomeToast({ uploaded = 0, failed = [], skipped = 0 } = {}) {
  const n = Math.max(0, Math.floor(Number(uploaded) || 0));
  const labels = (Array.isArray(failed) ? failed : []).map(restoreFailLabel).filter(Boolean);
  const named = labels.join(", ");
  if (!n && named) return `Couldn't restore ${named}. Existing photos were left as they are.`;
  if (!n) {
    return skipped
      ? "Those photos are already on the job. Existing photos were left as they are."
      : "Couldn't restore those photos. Existing photos were left as they are.";
  }
  if (named) return `Restored ${n}. Could not restore ${named}.`;
  return `Restored ${n} photo${n === 1 ? "" : "s"}.`;
}

/** A new object name. Empty when the id is malformed or already on the job. */
export function freshPhotoId(entropy, taken) {
  const body = String(entropy || "").replace(/[^A-Za-z0-9]/g, "");
  if (body.length < 8) return "";
  const id = ("p" + body).slice(0, 41);
  if (!/^p[A-Za-z0-9_-]{1,40}$/.test(id)) return "";
  const names = taken instanceof Set ? taken : new Set(taken || []);
  if (names.has(id)) return "";
  return id;
}

function deny(reason) {
  return { ok: false, reason, uploads: [], skipped: [], expiresAfter: "", email: false };
}

/**
 * One new object per accepted file, same path and metadata as a normal job-photo upload.
 * batchCount is "1" because each file is its own upload. expiresAfter is added from the job.
 * Names already on the job are skipped. Nothing here writes Storage or Firestore.
 */
export function planPhotoRestore({ membership, job, files, now, reservedNames, actor, company } = {}) {
  if (actor) {
    if (!canRestorePhotos(actor, company)) return deny("not-admin");
  } else if (!(membership && (membership.rulesAdmin || membership.role === "admin"))) {
    return deny("not-admin");
  }
  if (!membership?.ok) return deny(membership?.reason || "no-membership");
  if (!job?.id) return deny("no-job");
  const expiresAfter = restoreExpiresAfter(job, now);
  if (!expiresAfter) return deny("missing-anchor");
  const reserved = reservedNames instanceof Set ? reservedNames : new Set(reservedNames || []);
  const uploads = [];
  const skipped = [];
  (Array.isArray(files) ? files : []).forEach((file, sourceIndex) => {
    const type = String(file && file.type || "").toLowerCase();
    if (!RESTORE_TYPES.has(type)) {
      skipped.push({ sourceIndex, name: file && file.name, reason: "mime-not-allowed" });
      return;
    }
    const photoId = String(file && file.photoId || "");
    if (reserved.has(photoId)) {
      skipped.push({ sourceIndex, name: file && file.name, reason: "exists" });
      return;
    }
    const one = planJobPhotoBatch({
      membership,
      job,
      files: [{ name: file.name, type, size: file.size, photoId }],
    });
    if (!one.ok) {
      skipped.push({ sourceIndex, name: file && file.name, reason: one.reason });
      return;
    }
    const upload = one.uploads[0];
    uploads.push({
      ...upload,
      sourceIndex,
      metadata: { ...(upload.metadata || {}), expiresAfter },
    });
  });
  if (!uploads.length) return { ok: false, reason: (skipped[0] && skipped[0].reason) || "none", uploads, skipped, expiresAfter, email: false };
  return { ok: true, uploads, skipped, expiresAfter, email: false };
}
