// In-app gallery for job photos already stored under the job photo prefix.
// Listing and viewing read Storage. They do not write the job, do not stamp
// photosEmailedAt, and do not move operationalExpiresAfter.
// Receipt objects are left out. Image bytes are not written to Firestore.
// The 3-month operational date is guidance. SCHEDULING_APPROVED stays false.

import { jobPhotoPrefix, jobTenantOf, listedJobPhoto, storageErrorCode } from "./cloud-storage.js";
import { operationalExpiresAfter, retentionAdminText, retentionCrewText, SCHEDULING_APPROVED } from "./cloud-retention.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function buildJobGallery({ membership, job, listing, now } = {}) {
  const prefix = jobPhotoPrefix(membership, job);
  if (!prefix.ok) return prefix;
  const photos = [];
  const hidden = [];
  for (const item of listing || []) {
    const path = item && (item.path || item.fullPath) || "";
    if (item && item.error) return { ok: false, reason: storageErrorCode(item.error) };
    const row = listedJobPhoto({
      membership,
      job,
      path,
      contentType: item && item.contentType,
      customMetadata: item && item.customMetadata,
      size: item && item.size,
      readable: item && item.readable,
      error: item && item.error,
    });
    if (!row.ok && String(row.reason || "").startsWith("storage/")) return { ok: false, reason: row.reason };
    if (!row.ok) hidden.push({ path, reason: row.reason });
    else photos.push({ ...row, timeCreated: item && typeof item.timeCreated === "string" ? item.timeCreated : null });
  }
  photos.sort((a, b) => String(b.timeCreated || "").localeCompare(String(a.timeCreated || "")) || a.name.localeCompare(b.name));
  const expiry = operationalExpiresAfter(job, now || new Date());
  const unreadableHidden = hidden.filter(h => h && h.reason === "empty-file").length;
  const isAdmin = !!(membership && (membership.rulesAdmin || membership.role === "admin"));
  return {
    ok: true,
    prefix: prefix.prefix,
    photos,
    hidden,
    unreadableHidden,
    unreadableNote: isAdmin ? unreadablePhotosNote(unreadableHidden) : "",
    expiresAfter: expiry.expiresAfter,
    anchorKind: expiry.anchorKind,
    schedulingApproved: SCHEDULING_APPROVED === true,
    deletionPerformed: false,
    retentionText: (membership && membership.tenantId && membership.tenantId !== "heartwood" ? retentionCrewText : retentionAdminText)({
      expiresOn: expiry.expiresAfter,
      state: expiry.state,
      warning: expiry.warning,
      due: expiry.due,
      reason: expiry.expiresAfter ? null : (expiry.reason || "missing-anchor"),
      anchorKind: expiry.anchorKind,
    }),
  };
}

/**
 * Upload stamp only. Completed jobs keep their completion anchor.
 * An open job uses this upload's email time, which the existing email flow
 * already writes. Callers must not use this while merely opening the gallery.
 * The job argument is not mutated.
 */
export function stampExpiresAfter(plan, job, now) {
  if (!plan?.uploads?.length || !job) return plan;
  const clock = now instanceof Date ? now : new Date(now || Date.now());
  if (Number.isNaN(clock.getTime())) return plan;
  const completed = job.status === "Done" || job.sm8Status === "Completed";
  const anchored = completed ? job : { ...job, photosEmailedAt: clock.toISOString() };
  const expiresAfter = operationalExpiresAfter(anchored, clock).expiresAfter;
  if (!expiresAfter) return plan;
  return {
    ...plan,
    uploads: plan.uploads.map(u => ({ ...u, metadata: { ...(u.metadata || {}), expiresAfter } })),
  };
}

/** Bytes for the operational zip. Receipt rows are never included. */
export function galleryExportPhotos(gallery, blobs, job) {
  if (!gallery?.ok || !job?.id) return [];
  const tenantId = jobTenantOf(job);
  const out = [];
  for (const photo of gallery.photos) {
    const bytes = blobs && blobs[photo.path];
    if (!(bytes instanceof Uint8Array)) continue;
    out.push({ path: photo.path, jobId: job.id, tenantId, bytes });
  }
  return out;
}

function safeStorageCode(raw) {
  const value = raw && typeof raw === "object" && "code" in raw ? raw.code : raw;
  const m = /^storage\/[a-z0-9-]{1,40}$/.exec(String(value || "").trim());
  return m ? m[0] : "";
}
function photoErrorText(error) {
  const code = safeStorageCode(error);
  return code ? `Couldn't load photos (${code}).` : "Couldn't load photos.";
}
// A photo whose bytes arrive but can't be shown. Codes are fixed words, never server text.
const PHOTO_CODE = /^photo-[a-z]{2,20}$/;
const PHOTO_REASON = {
  "photo-empty": "the file is empty",
  "photo-heic": "HEIC isn't supported",
  "photo-notimage": "the file isn't a photo",
  "photo-corrupt": "the file is damaged",
};
export function photoErrorCode(error) {
  const raw = error && typeof error === "object" && "code" in error ? error.code : error;
  const value = String(raw || "").trim();
  return PHOTO_CODE.test(value) ? value : storageErrorCode(error);
}
export function photoFailureText(error) {
  const code = photoErrorCode(error);
  if (PHOTO_CODE.test(code)) return `Couldn't show this photo${PHOTO_REASON[code] ? ` (${PHOTO_REASON[code]})` : ""}.`;
  return photoErrorText(code);
}

/**
 * What the first bytes of a downloaded object really are. The listing trusts the stored
 * content type; this does not. A 200 that carries an HTML or JSON body, an empty body,
 * or a HEIC file renders as a broken-image tile, so name it instead.
 */
export function sniffPhotoBytes(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  if (!b.length) return { kind: "empty", type: "" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: "image", type: "image/jpeg" };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { kind: "image", type: "image/png" };
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return { kind: "image", type: "image/gif" };
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { kind: "image", type: "image/webp" };
  if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8], b[9], b[10], b[11]).toLowerCase();
    if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand)) return { kind: "heic", type: "image/heic" };
  }
  const head = String.fromCharCode(...b.slice(0, 16)).trimStart().toLowerCase();
  if (head.startsWith("<") ) return { kind: "markup", type: "" };
  if (head.startsWith("{") || head.startsWith("[")) return { kind: "json", type: "" };
  if (head.startsWith("%pdf")) return { kind: "pdf", type: "application/pdf" };
  return { kind: "unknown", type: "" };
}

/** ok:true carries the real image type. Otherwise a photo-* code for photoFailureText. */
export function photoBytesVerdict(input) {
  const seen = sniffPhotoBytes(input);
  if (seen.kind === "image") return { ok: true, type: seen.type, kind: seen.kind };
  if (seen.kind === "empty") return { ok: false, code: "photo-empty", kind: seen.kind };
  if (seen.kind === "heic") return { ok: false, code: "photo-heic", kind: seen.kind };
  return { ok: false, code: "photo-notimage", kind: seen.kind };
}

/** Admin gallery line. Crew do not see it. Empty when nothing was hidden. */
export function unreadablePhotosNote(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!n) return "";
  return n === 1 ? "1 unreadable photo hidden" : `${n} unreadable photos hidden`;
}

/** Empty cloud list. The emailed count is history, not a promise of thumbnails. */
export function cloudEmptyCopy(emailedCount) {
  const n = Number(emailedCount) || 0;
  if (n > 0) return `No cloud copies on this job yet. The ${n} emailed photos are separate from this gallery.`;
  return "No cloud copies on this job yet. Emailed photos are separate from this gallery.";
}

/** Inline thumbnails. src is a same-page blob URL after a private getBlob, never a download URL. */
export function photoGridHtml({ photos, retentionText } = {}) {
  const list = Array.isArray(photos) ? photos : [];
  if (!list.length) return "";
  const note = retentionText
    ? `<p class="pgal-ret">${esc(String(retentionText))} Opening these photos does not change that date.</p>`
    : "";
  const cells = list.map(p => {
    const path = esc(p && p.path || "");
    if (p && p.failed) return `<div class="pth perr" data-photo-path="${path}">${esc(photoFailureText(p.error || ""))}</div>`;
    const src = p && (p.thumb || p.src) || "";
    const status = p && p.status ? String(p.status) : "Saved";
    return `<button type="button" class="pth" data-photo-path="${path}" aria-label="View photo"><img alt="" data-photo-path="${path}" loading="lazy" decoding="async"${src ? ` src="${esc(src)}"` : " hidden"}><span class="ph-badge ph-${esc(status.toLowerCase().replace(/\s+/g, "-"))}">${esc(status)}</span></button>`;
  }).join("");
  return `${note}<div class="pgrid" data-photo-grid="1">${cells}</div>`;
}

export function photoSlotHtml({ jobId, status, count, role = "both", variant, iconHtml, error, emailedCount, photos, retentionText, unreadableNote } = {}) {
  const id = esc(jobId || "");
  const n = Number(count) || 0;
  const cloud = role === "cloud";
  const hiddenNote = cloud && unreadableNote
    ? `<p class="muted sub" data-unreadable-hidden="1">${esc(unreadableNote)}</p>`
    : "";
  const grid = cloud ? photoGridHtml({ photos, retentionText }) : "";
  const button = !cloud && status === "ready" && n > 0
    ? `<button type="button" class="${variant === "sm" ? "sm-btn viewphotos" : "viewphotos"}" data-viewphotos="${id}" aria-label="View cloud photos">${iconHtml || ""}<span>Photos (${n})</span></button>`
    : "";
  if (role === "action") return button;
  let statusHtml = "";
  if (status === "error") {
    statusHtml = `<p class="err" data-photos-state="error">${esc(photoErrorText(error))} <button type="button" class="sm-btn" data-photoretry="${id}">Try again</button></p>`;
  } else if (!cloud && (status === "loading" || !status)) {
    statusHtml = `<p class="muted sub" data-photos-state="loading">Checking photos…</p>`;
  } else if (cloud && (status === "loading" || !status)) {
    statusHtml = `<p class="muted sub" data-photos-state="loading">Checking cloud photos…</p>`;
  } else if (cloud && n === 0) {
    statusHtml = `<p class="muted sub cloud-empty" data-photos-state="empty">${esc(cloudEmptyCopy(emailedCount))}</p>`;
  } else {
    statusHtml = `<span data-photos-state="${n > 0 ? "ready" : "empty"}" hidden></span>`;
  }
  if (role === "status") return statusHtml;
  if (role === "cloud") return hiddenNote + grid + statusHtml;
  return statusHtml + button;
}

export function galleryHtml({ title, subtitle, status, error, retentionText, canDownload, photos, closeHtml, jobId, emailedCount } = {}) {
  const head = `<div class="pgal-bar"><button type="button" class="pgal-x" aria-label="Close photos">${closeHtml || "Back"}</button><div><div class="mob-title">${esc(title || "Photos")}</div><div class="mob-sub">${esc(subtitle || "")}</div></div></div>`;
  const note = `${esc(retentionText || "")} Opening these photos does not change that date.`.trim();
  const dl = canDownload ? `<button type="button" class="sm-btn" data-cloudexport="1">Download cloud copy</button>` : "";
  let body;
  if (status === "loading") body = `<p class="muted pad" data-photos-state="loading">Loading photos…</p>`;
  else if (status === "error") body = `<p class="err pad" data-photos-state="error">${esc(photoErrorText(error))} <button type="button" class="sm-btn" data-photoretry="${esc(jobId || "")}">Try again</button></p>`;
  else if (!photos?.length) body = `<p class="muted pad" data-photos-state="empty">${esc(cloudEmptyCopy(emailedCount))}</p>`;
  else {
    body = `<div class="pgrid">${photos.map(p => p.failed
      ? `<div class="pth perr" data-photo-path="${esc(p.path)}">${esc(photoFailureText(p.error || ""))}</div>`
      : `<button type="button" class="pth" data-photo-path="${esc(p.path)}" aria-label="View photo"><img alt="" loading="lazy" decoding="async"${p.src ? ` src="${esc(p.src)}"` : ""}></button>`).join("")}</div>`;
  }
  return `${head}<div class="pgal-body"><p class="pgal-ret">${note}</p>${dl}${body}</div>`;
}

export function lightboxHtml({ src, caption, closeHtml, index, count } = {}) {
  const n = Number(count) || 0;
  const i = Number(index) || 0;
  const nav = n > 1
    ? `<button type="button" class="pnav pp" aria-label="Previous photo">‹</button><button type="button" class="pnav pn" aria-label="Next photo">›</button>`
    : "";
  const img = src ? `<img alt="" src="${esc(src)}">` : "";
  const place = n > 1 ? ` · ${i + 1} of ${n}` : "";
  return `<div class="pview" role="dialog" aria-modal="true" aria-label="Photo" data-lightbox="1" tabindex="-1"><button type="button" class="px" aria-label="Close photo">${closeHtml || "×"}</button>${nav}${img}<div class="pcap">${esc(caption || "Job photo")}${esc(place)}</div></div>`;
}
