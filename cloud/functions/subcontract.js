// Send a job from one CallUp company to another.
//
// Links and offers live in one collection, companies/{companyId}/partners/{id},
// so the rules file gains a single match. Prices are a separate document in that
// same collection (kind "price"). The phone cannot write any of it: every
// cross-company change goes through a Cloud Function. Crew never receive a
// price, and the sender never receives the other company's crew names.
//
// A TEST or FRIEND company cannot link to a real company. A company that is
// not on CallUp gets the trial signup link. Mail uses the existing
// INVITE_EMAIL_ENABLED switch. In a test process, mail only goes to callup932+.

import { allowPrefixes } from "./shared/quote-public.js";

export const PARTNERS = "partners";
export const TRIAL_SIGNUP_URL = "https://app.callupapp.com.au/app/?signup=1";
export const INVITE_FROM = "CallUp <noreply@callupapp.com.au>";
export const CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const HEARTWOOD_ADMINS = Object.freeze([
  "1JKLsoxkQNfkphBBO0vDz2ziEyj2",
  "R7t41e54Ykcdk9WPdVZnDd697iI2",
  "38SU5waAy4f9UI9N6JTqDMaYpQg2",
]);

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const COMPANY_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
const PHOTO_RE = /^tenants\/([a-z0-9][a-z0-9-]{0,39})\/jobs\/([A-Za-z0-9_-]{1,80})\/photos\/([A-Za-z0-9_-]{1,80})$/;
const DOC_RE = /^tenants\/([a-z0-9][a-z0-9-]{0,39})\/jobs\/([A-Za-z0-9_-]{1,80})\/documents\/([A-Za-z0-9_-]{1,80})$/;

const FAILURE = {
  unauthenticated: "Sign in to do that.",
  "not-admin": "Only an admin can do that.",
  "not-found": "That could not be found.",
  "not-on-callup": "That company is not on CallUp yet.",
  "test-real": "A test or friend company cannot link to a real company.",
  "same-company": "Pick a different company.",
  expired: "That connect code has expired. Ask for a new one.",
  "already-open": "That job is already with this company.",
  "already-linked": "The companies are already linked.",
  "no-link": "Link the two companies before you send a job.",
  "not-pending": "That is no longer waiting for an answer.",
  "not-yours": "That belongs to the other company.",
  "bad-price": "Enter a price, or leave it to be quoted.",
  "bad-reason": "Add a short reason.",
  "copy-failed": "The files could not be copied. Nothing was sent.",
  "no-job": "That job could not be found.",
  "too-many-codes": "You already have a connect code. Share that one, or wait for it to expire.",
};

export function subcontractFailureText(reason) {
  return FAILURE[reason] || "That could not be done.";
}

function clip(value, max) {
  return String(value ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function hoursOf(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 999) return null;
  return Math.round(n * 100) / 100;
}

export function newToken(prefix, fill) {
  const bytes = new Uint8Array(12);
  if (typeof fill === "function") fill(bytes);
  else if (globalThis.crypto && globalThis.crypto.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  let out = prefix;
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

export function normaliseCode(value) {
  const code = String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return CODE_RE.test(code) ? code : "";
}

export function normaliseEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  return EMAIL_RE.test(email) && email.length <= 120 ? email : "";
}

export function companyKind(company) {
  if (!company) return "missing";
  if (company.isTest === true) return "test";
  if (company.plan === "friend") return "friend";
  return "real";
}

// TEST and FRIEND stay on their side of the line. Two test companies may link.
// A test or friend company may not link to a paying, trial, or Heartwood company.
export function linkClassesAllowed(a, b) {
  const ka = companyKind(a);
  const kb = companyKind(b);
  if (ka === "missing" || kb === "missing") return { ok: false, reason: "not-found" };
  const closed = kind => kind === "test" || kind === "friend";
  if (closed(ka) !== closed(kb)) return { ok: false, reason: "test-real" };
  return { ok: true };
}

export function normalisePrice(input) {
  if (input == null || input === "" || input.mode == null || input.mode === "quote" || input.mode === "to-be-quoted") {
    return { ok: true, mode: "quote", amount: null, label: "To be quoted" };
  }
  if (input.mode !== "agreed") return { ok: false, reason: "bad-price" };
  if (input.amount == null || input.amount === "") return { ok: true, mode: "quote", amount: null, label: "To be quoted" };
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount < 0 || amount > 10000000) return { ok: false, reason: "bad-price" };
  return { ok: true, mode: "agreed", amount, label: "Agreed" };
}

export function priceDoc(offerId, companyId, price, at) {
  return {
    kind: "price",
    offerId,
    companyId,
    mode: price.mode,
    amount: price.amount,
    label: price.label,
    updatedAt: at,
  };
}

function flag(include, key) {
  return !!(include && include[key] === true);
}

function idList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const id of value) {
    const clean = String(id || "").trim();
    if (!clean || clean.length > 80 || out.includes(clean)) continue;
    out.push(clean);
    if (out.length >= 40) break;
  }
  return out;
}

export function ownedFilePath(companyId, jobId, path, kind) {
  const re = kind === "photo" ? PHOTO_RE : DOC_RE;
  const match = String(path || "").match(re);
  if (!match || match[1] !== companyId || match[2] !== jobId) return "";
  return String(path);
}

// The shared payload. Customer name and PO are included only when ticked.
// Internal notes, staff, the diary and every money field stay behind.
export function buildShare(job, include = {}, extras = {}) {
  const companyId = String((job && (job.companyId || job.tenantId)) || "");
  const jobId = String((job && job.id) || "");
  const share = {};
  if (flag(include, "address")) share.address = clip(job && job.address, 160);
  if (flag(include, "schedule")) {
    share.date = clip(job && job.date, 10);
    share.time = clip(job && job.time, 8);
    share.durationHrs = hoursOf(job && job.durationHrs);
    const window = clip((job && (job.timeWindow || job.window)) || "", 80);
    if (window) share.window = window;
  }
  if (flag(include, "scope")) share.scope = clip(job && job.description, 4000);
  const message = clip(include && include.message, 2000);
  if (message) share.message = message;
  if (flag(include, "siteContact")) {
    share.contactName = clip((job && (job.contactName || job.supervisorName)) || "", 80);
    share.contactPhone = clip((job && (job.contactPhone || job.supervisorPhone)) || "", 40);
    share.contactEmail = clip((job && (job.contactEmail || job.supervisorEmail)) || "", 120);
  }
  if (flag(include, "requirements")) {
    share.requirements = (extras.requirements || []).map((row, i) => ({
      text: clip(row && row.text, 400),
      sort: i,
    })).filter(row => row.text).slice(0, 40);
  }
  if (flag(include, "swms")) share.swmsRequired = true;
  if (flag(include, "induction")) share.inductionRequired = true;
  if (flag(include, "customer")) share.customerName = clip(job && job.client, 120);
  if (flag(include, "po")) share.po = clip(job && job.po, 40);

  const files = [];
  if (flag(include, "documents")) {
    const wanted = new Set(idList(include.documentIds));
    for (const doc of extras.documents || []) {
      if (!doc || !wanted.has(String(doc.id))) continue;
      const path = ownedFilePath(companyId, jobId, doc.storagePath || doc.path, "document");
      if (!path) continue;
      files.push({
        kind: "document",
        id: String(doc.id),
        name: clip(doc.name || "Document", 160),
        path,
        contentType: clip(doc.contentType, 80),
      });
    }
  }
  if (flag(include, "photos")) {
    const wanted = idList(include.photoIds);
    const photos = extras.photos || [];
    for (const photo of photos) {
      const id = String((photo && (photo.id || photo.name)) || "");
      if (wanted.length && !wanted.includes(id)) continue;
      const path = ownedFilePath(companyId, jobId, photo && (photo.path || photo.storagePath), "photo");
      if (!path) continue;
      files.push({ kind: "photo", id: id || path.split("/").pop(), name: clip((photo && photo.name) || id || "Photo", 160), path, contentType: clip(photo && photo.contentType, 80) || "image/jpeg" });
      if (files.length >= 80) break;
    }
  }
  return { share, files };
}

export function receiverJobBody({ offer, jobId, companyId, at }) {
  const share = (offer && offer.share) || {};
  const fromId = offer.fromCompanyId;
  const body = {
    companyId,
    tenantId: companyId,
    client: share.customerName || "Subcontract",
    address: share.address || "",
    date: share.date || "",
    time: share.time || "",
    durationHrs: share.durationHrs == null ? null : share.durationHrs,
    description: [share.scope, share.message].filter(Boolean).join("\n\n"),
    contactName: share.contactName || "",
    contactPhone: share.contactPhone || "",
    contactEmail: share.contactEmail || "",
    po: share.po || "",
    status: share.date ? "Booked" : "Unscheduled",
    source: "subcontract",
    notes: "",
    assigned: [],
    assignedNames: [],
    log: [],
    swmsRequired: share.swmsRequired === true,
    inductionRequired: share.inductionRequired === true,
    subcontract: {
      offerId: offer.offerId,
      role: "receiver",
      fromCompanyId: fromId,
      fromCompanyName: offer.fromCompanyName || "",
      senderJobId: offer.senderJobId,
      senderCompanyId: fromId,
    },
    createdAt: at,
    updatedAt: at,
  };
  if (share.window) body.timeWindow = share.window;
  return { id: jobId, ...body };
}

export function senderPointer(offer, status) {
  return {
    offerId: offer.offerId,
    role: "sender",
    toCompanyId: offer.toCompanyId,
    toCompanyName: offer.toCompanyName || "",
    status,
    receiverJobId: offer.receiverJobId || "",
  };
}

const MIRROR_KEYS = ["status", "date", "time", "durationHrs"];

// Status, dates and completion photos only. Crew names never cross back.
export function mirrorPlan(before, after, knownSources = []) {
  if (!after || !after.subcontract || after.subcontract.role !== "receiver") return null;
  const prev = before || {};
  const patch = {};
  for (const key of MIRROR_KEYS) {
    if (after[key] !== prev[key]) patch[key] = after[key] == null ? null : after[key];
  }
  const known = new Set(knownSources);
  const photos = [];
  const list = Array.isArray(after.subcontractPhotos) ? after.subcontractPhotos : [];
  for (const photo of list) {
    const path = String((photo && photo.path) || "");
    if (!path || known.has(path)) continue;
    const owned = ownedFilePath(after.companyId || after.tenantId, after.id, path, "photo");
    if (!owned) continue;
    photos.push({ path: owned, id: owned.split("/").pop() });
  }
  if (!Object.keys(patch).length && !photos.length) return { action: "none", patch: {}, photos: [] };
  return {
    action: "mirror",
    senderCompanyId: after.subcontract.senderCompanyId || after.subcontract.fromCompanyId,
    senderJobId: after.subcontract.senderJobId,
    offerId: after.subcontract.offerId,
    patch,
    photos,
  };
}

export function applyMirror(senderJob, plan, copied) {
  const sub = { ...(senderJob && senderJob.subcontract || {}), role: "sender" };
  if (plan.patch.status != null) sub.receiverStatus = plan.patch.status;
  if (plan.patch.date != null) sub.receiverDate = plan.patch.date;
  if (plan.patch.time != null) sub.receiverTime = plan.patch.time;
  if (Object.prototype.hasOwnProperty.call(plan.patch, "durationHrs")) sub.receiverDurationHrs = plan.patch.durationHrs;
  const prevPhotos = Array.isArray(senderJob && senderJob.subcontractPhotos) ? senderJob.subcontractPhotos : [];
  const photos = prevPhotos.slice();
  for (const photo of copied || []) {
    photos.push({ path: photo.dest, source: photo.source, at: photo.at });
  }
  sub.receiverPhotos = photos.map(photo => photo.path);
  const next = { subcontract: sub, subcontractPhotos: photos, updatedAt: plan.at };
  if (plan.patch.status != null) next.status = plan.patch.status;
  if (plan.patch.date != null) next.date = plan.patch.date;
  if (plan.patch.time != null) next.time = plan.patch.time;
  if (Object.prototype.hasOwnProperty.call(plan.patch, "durationHrs")) next.durationHrs = plan.patch.durationHrs;
  return next;
}

export function inviteMailPlan({ to, fromName, env = {}, allowLiveMail = false, senderIsTest = false }) {
  const url = TRIAL_SIGNUP_URL;
  const subject = "A company on CallUp wants to send you a job";
  const who = clip(fromName, 80) || "A company";
  const text = [
    `${who} uses CallUp and wants to send you a job.`,
    "",
    "CallUp is not on your account yet. Start a 14-day trial:",
    url,
    "",
    "You can ignore this if you were not expecting it.",
  ].join("\n");
  const invite = { url, subject, text, emailed: false, emailReason: "email-disabled" };
  if (senderIsTest) return { ...invite, emailReason: "test-company" };
  const addr = normaliseEmail(to);
  if (!addr) return { ...invite, emailReason: "email" };
  if (env.NODE_TEST_CONTEXT && !addr.startsWith("callup932+")) return { ...invite, emailReason: "test-recipient" };
  const enabled = env.INVITE_EMAIL_ENABLED === "true" && allowLiveMail === true;
  if (!enabled) return { ...invite, emailReason: "email-disabled" };
  const allow = allowPrefixes(env);
  if (allow.length && !allow.some(prefix => addr.startsWith(prefix))) return { ...invite, emailReason: "allow-list" };
  return {
    ...invite,
    emailReason: "send",
    to: addr,
    payload: { from: INVITE_FROM, to: [addr], subject, text },
  };
}

function companyName(company, id) {
  return clip((company && company.name) || id, 80);
}

function adminHome(user, uid) {
  const profile = user && user.profile;
  if (profile && typeof profile === "object") {
    const companyId = clip(profile.companyId || profile.tenantId, 40);
    const admin = profile.role === "admin" || (companyId === "heartwood" && HEARTWOOD_ADMINS.includes(uid));
    if (companyId && admin && COMPANY_RE.test(companyId)) return { companyId, profile };
  }
  if (HEARTWOOD_ADMINS.includes(uid)) return { companyId: "heartwood", profile: profile || { role: "admin", companyId: "heartwood" } };
  return null;
}

async function loadCaller(deps, uid) {
  if (!uid) return { ok: false, reason: "unauthenticated" };
  const user = await deps.getUser(uid);
  const home = adminHome(user, uid);
  if (!home) return { ok: false, reason: "not-admin" };
  const company = await deps.getCompany(home.companyId);
  if (!company) return { ok: false, reason: "not-found" };
  return { ok: true, uid, companyId: home.companyId, company, profile: home.profile };
}

function linkPair(linkId, from, to, via, at, directionForFrom) {
  const base = {
    kind: "link",
    linkId,
    status: "pending",
    via,
    createdAt: at,
    updatedAt: at,
  };
  return [
    {
      companyId: from.id,
      docId: "link_" + linkId,
      data: {
        ...base,
        companyId: from.id,
        otherCompanyId: to.id,
        otherCompanyName: to.name,
        direction: directionForFrom,
      },
    },
    {
      companyId: to.id,
      docId: "link_" + linkId,
      data: {
        ...base,
        companyId: to.id,
        otherCompanyId: from.id,
        otherCompanyName: from.name,
        direction: directionForFrom === "in" ? "out" : "in",
      },
    },
  ];
}

async function activeLink(deps, companyId, otherId) {
  const rows = await deps.listPartners(companyId);
  return rows.find(row => row.kind === "link" && row.status === "active" && row.otherCompanyId === otherId) || null;
}

export async function handleCreateConnectCode(deps, { uid }) {
  const caller = await loadCaller(deps, uid);
  if (!caller.ok) return caller;
  const rows = await deps.listPartners(caller.companyId);
  const open = rows.filter(row => row.kind === "code" && row.status === "open" && Date.parse(row.expiresAt) > deps.now().getTime());
  if (open.length >= 3) return { ok: false, reason: "too-many-codes" };
  let code = "";
  for (let i = 0; i < 5; i++) {
    const next = newToken("", deps.fill).slice(0, 6);
    const taken = await deps.findCode(next);
    if (!taken) { code = next; break; }
  }
  if (!normaliseCode(code)) return { ok: false, reason: "not-found" };
  const at = deps.now().toISOString();
  const doc = {
    kind: "code",
    code,
    companyId: caller.companyId,
    companyName: companyName(caller.company, caller.companyId),
    status: "open",
    createdBy: uid,
    createdAt: at,
    expiresAt: new Date(deps.now().getTime() + CODE_TTL_MS).toISOString(),
  };
  await deps.setPartner(caller.companyId, "code_" + code, doc);
  return { ok: true, code, expiresAt: doc.expiresAt };
}

export async function handleRequestLink(deps, { uid, code, email }) {
  const caller = await loadCaller(deps, uid);
  if (!caller.ok) return caller;
  const at = deps.now().toISOString();
  let other = null;
  let via = "";
  let codeRow = null;
  const cleanCode = normaliseCode(code);
  const cleanEmail = normaliseEmail(email);
  if (cleanCode) {
    via = "code";
    codeRow = await deps.findCode(cleanCode);
    if (!codeRow || codeRow.kind !== "code" || codeRow.status !== "open") return { ok: false, reason: "not-found" };
    if (Date.parse(codeRow.expiresAt) <= deps.now().getTime()) return { ok: false, reason: "expired" };
    if (codeRow.companyId === caller.companyId) return { ok: false, reason: "same-company" };
    const company = await deps.getCompany(codeRow.companyId);
    if (!company) return { ok: false, reason: "not-found" };
    other = { id: codeRow.companyId, company, name: companyName(company, codeRow.companyId) };
  } else if (cleanEmail) {
    via = "email";
    const found = await deps.findAdminByEmail(cleanEmail);
    if (!found) {
      const plan = inviteMailPlan({
        to: cleanEmail,
        fromName: companyName(caller.company, caller.companyId),
        env: deps.env || {},
        allowLiveMail: deps.allowLiveMail === true,
        senderIsTest: companyKind(caller.company) !== "real",
      });
      let emailed = false;
      let emailReason = plan.emailReason;
      if (plan.payload && typeof deps.sendMail === "function") {
        const sent = await deps.sendMail(plan.payload);
        emailed = !!(sent && sent.ok);
        if (!emailed) emailReason = (sent && sent.reason) || "not-sent";
      }
      return {
        ok: false,
        reason: "not-on-callup",
        invite: { url: plan.url, subject: plan.subject, text: plan.text, emailed, emailReason },
      };
    }
    if (found.companyId === caller.companyId) return { ok: false, reason: "same-company" };
    other = { id: found.companyId, company: found.company, name: companyName(found.company, found.companyId) };
  } else return { ok: false, reason: "not-found" };

  const allowed = linkClassesAllowed(caller.company, other.company);
  if (!allowed.ok) return allowed;
  const existing = (await deps.listPartners(caller.companyId))
    .find(row => row.kind === "link" && row.otherCompanyId === other.id && (row.status === "active" || row.status === "pending"));
  if (existing && existing.status === "active") return { ok: true, status: "active", linkId: existing.linkId };
  if (existing && existing.status === "pending") return { ok: true, status: "pending", linkId: existing.linkId };

  const linkId = newToken("ln", deps.fill).slice(0, 14);
  const from = { id: caller.companyId, name: companyName(caller.company, caller.companyId) };
  // The company that did not start the request is the one that accepts.
  // A code is accepted by the company that issued it. An email is accepted by the company that was named.
  const starterDirection = via === "code" ? "out" : "out";
  const pairs = linkPair(linkId, from, other, via, at, starterDirection);
  if (via === "email") {
    // starter is "out" (waiting). The named company is "in" (must accept). linkPair already flips the second copy.
  }
  if (via === "code") {
    // The issuer must accept, so the issuer's copy is "in". Flip the directions.
    pairs[0].data.direction = "out";
    pairs[1].data.direction = "in";
  }
  for (const row of pairs) await deps.setPartner(row.companyId, row.docId, row.data);
  if (codeRow) {
    const stored = { ...codeRow, status: "used", usedAt: at, usedByCompanyId: caller.companyId };
    delete stored.id;
    await deps.setPartner(codeRow.companyId, codeRow.id || ("code_" + cleanCode), stored);
  }
  return { ok: true, status: "pending", linkId };
}

export async function handleRespondLink(deps, { uid, linkId, accept, reason }) {
  const caller = await loadCaller(deps, uid);
  if (!caller.ok) return caller;
  const id = String(linkId || "");
  if (!/^ln[A-Z0-9]{6,16}$/.test(id)) return { ok: false, reason: "not-found" };
  const mine = await deps.getPartner(caller.companyId, "link_" + id);
  if (!mine || mine.kind !== "link") return { ok: false, reason: "not-found" };
  if (mine.status !== "pending") return { ok: false, reason: "not-pending" };
  if (mine.direction !== "in") return { ok: false, reason: "not-yours" };
  const other = await deps.getPartner(mine.otherCompanyId, "link_" + id);
  if (!other) return { ok: false, reason: "not-found" };
  const at = deps.now().toISOString();
  if (accept === true) {
    const next = { status: "active", acceptedAt: at, updatedAt: at };
    await deps.setPartner(caller.companyId, "link_" + id, { ...mine, ...next });
    await deps.setPartner(mine.otherCompanyId, "link_" + id, { ...other, ...next });
    return { ok: true, status: "active", linkId: id };
  }
  const why = clip(reason, 500);
  if (!why) return { ok: false, reason: "bad-reason" };
  const next = { status: "declined", declineReason: why, declinedAt: at, updatedAt: at };
  await deps.setPartner(caller.companyId, "link_" + id, { ...mine, ...next });
  await deps.setPartner(mine.otherCompanyId, "link_" + id, { ...other, ...next });
  return { ok: true, status: "declined", linkId: id };
}

function offerShell({ offerId, at, from, to, senderJobId, share, files }) {
  return {
    kind: "offer",
    offerId,
    status: "pending",
    fromCompanyId: from.id,
    fromCompanyName: from.name,
    toCompanyId: to.id,
    toCompanyName: to.name,
    senderJobId,
    receiverJobId: "",
    share,
    files,
    declineReason: "",
    createdAt: at,
    updatedAt: at,
    receiverStatus: "",
    receiverDate: "",
    receiverTime: "",
    receiverDurationHrs: null,
    receiverPhotos: [],
  };
}

export async function handleSendJob(deps, { uid, jobId, toCompanyId, include }) {
  const caller = await loadCaller(deps, uid);
  if (!caller.ok) return caller;
  const destId = clip(toCompanyId, 40);
  if (!COMPANY_RE.test(destId) || destId === caller.companyId) return { ok: false, reason: "same-company" };
  const job = await deps.getJob(jobId);
  if (!job) return { ok: false, reason: "no-job" };
  const owner = job.companyId || job.tenantId || "heartwood";
  if (owner !== caller.companyId) return { ok: false, reason: "not-yours" };
  const link = await activeLink(deps, caller.companyId, destId);
  if (!link) return { ok: false, reason: "no-link" };
  const dest = await deps.getCompany(destId);
  if (!dest) return { ok: false, reason: "not-found" };
  const allowed = linkClassesAllowed(caller.company, dest);
  if (!allowed.ok) return allowed;
  const price = normalisePrice(include && include.price);
  if (!price.ok) return price;
  const rows = await deps.listPartners(caller.companyId);
  const open = rows.find(row => row.kind === "offer" && row.senderJobId === job.id && row.toCompanyId === destId && (row.status === "pending" || row.status === "accepted"));
  if (open) return { ok: false, reason: "already-open" };
  const requirements = flag(include, "requirements") ? await deps.listRequirements(job.id) : [];
  const documents = flag(include, "documents") ? await deps.listDocuments(job.id) : [];
  const photos = flag(include, "photos") ? await deps.listPhotos(caller.companyId, job.id) : [];
  const built = buildShare({ ...job, id: job.id, companyId: caller.companyId }, include || {}, { requirements, documents, photos });
  const offerId = newToken("of", deps.fill).slice(0, 14);
  const at = deps.now().toISOString();
  const from = { id: caller.companyId, name: companyName(caller.company, caller.companyId) };
  const to = { id: destId, name: companyName(dest, destId) };
  const shell = offerShell({ offerId, at, from, to, senderJobId: job.id, share: built.share, files: built.files });
  await deps.setPartner(caller.companyId, "offer_" + offerId, { ...shell, companyId: caller.companyId, role: "sender" });
  await deps.setPartner(destId, "offer_" + offerId, { ...shell, companyId: destId, role: "receiver" });
  const money = priceDoc(offerId, caller.companyId, price, at);
  await deps.setPartner(caller.companyId, "price_" + offerId, { ...money, companyId: caller.companyId });
  await deps.setPartner(destId, "price_" + offerId, { ...money, companyId: destId });
  await deps.updateJob(job.id, {
    subcontract: senderPointer({ ...shell, receiverJobId: "" }, "pending"),
    updatedAt: at,
  });
  return { ok: true, offerId, status: "pending", price: { mode: price.mode, label: price.label } };
}

function destFor(file, companyId, jobId) {
  const name = String(file.path || "").split("/").pop();
  const folder = file.kind === "photo" ? "photos" : "documents";
  return `tenants/${companyId}/jobs/${jobId}/${folder}/${name}`;
}

export async function handleRespondOffer(deps, { uid, offerId, accept, reason }) {
  const caller = await loadCaller(deps, uid);
  if (!caller.ok) return caller;
  const id = String(offerId || "");
  if (!/^of[A-Z0-9]{6,16}$/.test(id)) return { ok: false, reason: "not-found" };
  const mine = await deps.getPartner(caller.companyId, "offer_" + id);
  if (!mine || mine.kind !== "offer") return { ok: false, reason: "not-found" };
  if (mine.role !== "receiver") return { ok: false, reason: "not-yours" };
  if (mine.status !== "pending") return { ok: false, reason: "not-pending" };
  const senderCopy = await deps.getPartner(mine.fromCompanyId, "offer_" + id);
  if (!senderCopy) return { ok: false, reason: "not-found" };
  const at = deps.now().toISOString();
  if (accept !== true) {
    const why = clip(reason, 500);
    if (!why) return { ok: false, reason: "bad-reason" };
    const next = { status: "declined", declineReason: why, declinedAt: at, updatedAt: at };
    await deps.setPartner(caller.companyId, "offer_" + id, { ...mine, ...next });
    await deps.setPartner(mine.fromCompanyId, "offer_" + id, { ...senderCopy, ...next });
    await deps.updateJob(mine.senderJobId, { subcontract: senderPointer({ ...senderCopy, ...next }, "declined"), updatedAt: at });
    return { ok: true, status: "declined", offerId: id };
  }
  const jobId = newToken("j", deps.fill).slice(0, 16).toLowerCase();
  const copied = [];
  try {
    for (const file of mine.files || []) {
      const dest = destFor(file, caller.companyId, jobId);
      await deps.copyFile(file.path, dest);
      copied.push({ ...file, path: dest, source: file.path });
    }
  } catch {
    return { ok: false, reason: "copy-failed" };
  }
  const job = receiverJobBody({ offer: mine, jobId, companyId: caller.companyId, at });
  const seededPhotos = copied.filter(file => file.kind === "photo").map(file => file.path);
  await deps.setJob(jobId, { ...job, seededPhotos, subcontractPhotos: [] });
  let sort = 0;
  for (const item of (mine.share && mine.share.requirements) || []) {
    const itemId = "r" + String(sort);
    await deps.setRequirement(jobId, itemId, {
      companyId: caller.companyId,
      section: "job",
      text: item.text,
      source: "custom",
      sort,
      done: false,
      doneBy: "",
      doneAt: null,
    });
    sort += 1;
  }
  for (const file of copied.filter(row => row.kind === "document")) {
    await deps.setDocument(jobId, file.id, {
      companyId: caller.companyId,
      tenantId: caller.companyId,
      jobId,
      name: file.name,
      fileName: file.name,
      contentType: file.contentType || "application/octet-stream",
      storagePath: file.path,
      visibility: "crew",
      uploaderUid: "subcontract",
      uploaderName: mine.fromCompanyName || "Subcontract",
    });
  }
  const next = { status: "accepted", receiverJobId: jobId, acceptedAt: at, updatedAt: at };
  await deps.setPartner(caller.companyId, "offer_" + id, { ...mine, ...next });
  await deps.setPartner(mine.fromCompanyId, "offer_" + id, { ...senderCopy, ...next });
  await deps.updateJob(mine.senderJobId, {
    subcontract: senderPointer({ ...senderCopy, ...next, toCompanyId: mine.toCompanyId, toCompanyName: mine.toCompanyName }, "accepted"),
    updatedAt: at,
  });
  return { ok: true, status: "accepted", offerId: id, receiverJobId: jobId };
}

export async function handleJobSync(deps, { jobId, before, after }) {
  const afterJob = after ? { ...after, id: after.id || jobId } : null;
  const beforeJob = before ? { ...before, id: before.id || jobId } : null;
  if (!afterJob || !afterJob.subcontract || afterJob.subcontract.role !== "receiver") return { ok: true, action: "none" };
  const sender = afterJob.subcontract.senderJobId ? await deps.getJob(afterJob.subcontract.senderJobId) : null;
  const seeded = new Set((afterJob.seededPhotos || []).map(path => String(path)));
  const known = new Set((sender && Array.isArray(sender.subcontractPhotos) ? sender.subcontractPhotos : []).map(photo => photo.source).filter(Boolean));
  const listed = typeof deps.listPhotos === "function"
    ? await deps.listPhotos(afterJob.companyId || afterJob.tenantId, afterJob.id)
    : [];
  const fresh = [];
  for (const photo of listed || []) {
    const path = String((photo && photo.path) || photo || "");
    if (!path || seeded.has(path) || known.has(path)) continue;
    fresh.push({ path, id: path.split("/").pop() });
  }
  const plan = mirrorPlan(beforeJob, { ...afterJob, subcontractPhotos: fresh }, []);
  if (!plan || plan.action === "none") return { ok: true, action: "none" };
  if (!plan.senderJobId || !plan.senderCompanyId) return { ok: true, action: "none" };
  const at = deps.now().toISOString();
  const copied = [];
  for (const photo of plan.photos) {
    const dest = `tenants/${plan.senderCompanyId}/jobs/${plan.senderJobId}/photos/${photo.id}`;
    await deps.copyFile(photo.path, dest);
    copied.push({ source: photo.path, dest, at });
  }
  const current = sender || await deps.getJob(plan.senderJobId);
  if (!current) return { ok: false, reason: "no-job" };
  const patch = applyMirror(current, { ...plan, at }, copied);
  await deps.updateJob(plan.senderJobId, patch);
  const offer = await deps.getPartner(plan.senderCompanyId, "offer_" + plan.offerId);
  if (offer) {
    await deps.setPartner(plan.senderCompanyId, "offer_" + plan.offerId, {
      ...offer,
      receiverStatus: patch.subcontract.receiverStatus || offer.receiverStatus || "",
      receiverDate: patch.subcontract.receiverDate || offer.receiverDate || "",
      receiverTime: patch.subcontract.receiverTime || offer.receiverTime || "",
      receiverDurationHrs: Object.prototype.hasOwnProperty.call(patch.subcontract, "receiverDurationHrs") ? patch.subcontract.receiverDurationHrs : offer.receiverDurationHrs,
      receiverPhotos: patch.subcontract.receiverPhotos || [],
      updatedAt: at,
    });
  }
  return { ok: true, action: "mirror", fields: Object.keys(plan.patch), photos: copied.length };
}

export function depsFromFirestore(db, extras = {}) {
  const partners = companyId => db.collection("companies").doc(companyId).collection(PARTNERS);
  return {
    now: extras.now || (() => new Date()),
    env: extras.env || {},
    allowLiveMail: extras.allowLiveMail === true,
    fill: extras.fill,
    sendMail: extras.sendMail || (async () => ({ ok: false, reason: "no-mail" })),
    copyFile: extras.copyFile || (async () => { throw new Error("copy-failed"); }),
    async getUser(uid) {
      const snap = await db.collection("users").doc(String(uid)).get();
      return { uid, profile: snap.exists ? (snap.data() || null) : null };
    },
    async getCompany(id) {
      const snap = await db.collection("companies").doc(String(id)).get();
      return snap.exists ? { id: snap.id, ...(snap.data() || {}) } : null;
    },
    async findAdminByEmail(email) {
      const addr = normaliseEmail(email);
      if (!addr) return null;
      const users = await db.collection("users").where("email", "==", addr).limit(5).get();
      for (const docSnap of users.docs) {
        const profile = docSnap.data() || {};
        const companyId = profile.companyId || profile.tenantId;
        if (profile.role !== "admin" || !companyId) continue;
        const companySnap = await db.collection("companies").doc(companyId).get();
        if (!companySnap.exists) continue;
        return { uid: docSnap.id, profile, companyId, company: { id: companyId, ...(companySnap.data() || {}) } };
      }
      const companies = await db.collection("companies").where("email", "==", addr).limit(5).get();
      for (const docSnap of companies.docs) {
        const company = { id: docSnap.id, ...(docSnap.data() || {}) };
        const owner = company.ownerUid;
        if (docSnap.id === "heartwood") return { uid: owner || HEARTWOOD_ADMINS[0], profile: { role: "admin", companyId: "heartwood", email: addr }, companyId: "heartwood", company };
        if (!owner) continue;
        const profileSnap = await db.collection("users").doc(owner).get();
        const profile = profileSnap.exists ? (profileSnap.data() || {}) : {};
        if (profile.role !== "admin") continue;
        return { uid: owner, profile, companyId: docSnap.id, company };
      }
      return null;
    },
    async findCode(code) {
      const snap = await db.collectionGroup(PARTNERS).where("kind", "==", "code").where("code", "==", code).limit(1).get();
      if (snap.empty) return null;
      const docSnap = snap.docs[0];
      return { id: docSnap.id, ...(docSnap.data() || {}) };
    },
    async getPartner(companyId, docId) {
      const snap = await partners(companyId).doc(docId).get();
      return snap.exists ? { id: snap.id, ...(snap.data() || {}) } : null;
    },
    async setPartner(companyId, docId, data) {
      const next = { ...data };
      delete next.id;
      await partners(companyId).doc(docId).set(next);
    },
    async listPartners(companyId) {
      const snap = await partners(companyId).get();
      return snap.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() || {}) }));
    },
    async getJob(id) {
      const snap = await db.collection("jobs").doc(String(id)).get();
      return snap.exists ? { id: snap.id, ...(snap.data() || {}) } : null;
    },
    async setJob(id, data) {
      const next = { ...data };
      delete next.id;
      await db.collection("jobs").doc(String(id)).set(next);
    },
    async updateJob(id, patch) {
      await db.collection("jobs").doc(String(id)).set(patch, { merge: true });
    },
    async listRequirements(jobId) {
      const snap = await db.collection("jobs").doc(String(jobId)).collection("requirementItems").get();
      return snap.docs.map(docSnap => docSnap.data() || {});
    },
    async listDocuments(jobId) {
      const snap = await db.collection("jobs").doc(String(jobId)).collection("documents").get();
      return snap.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() || {}) }));
    },
    async listPhotos(companyId, jobId) {
      if (typeof extras.listPhotos === "function") return extras.listPhotos(companyId, jobId);
      return [];
    },
    async setRequirement(jobId, itemId, data) {
      await db.collection("jobs").doc(String(jobId)).collection("requirementItems").doc(itemId).set(data);
    },
    async setDocument(jobId, docId, data) {
      await db.collection("jobs").doc(String(jobId)).collection("documents").doc(docId).set(data);
    },
  };
}
