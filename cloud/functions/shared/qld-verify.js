// Pure QLD Globe verify plan. The trigger in qld-verify.js is the only writer.
// A confident match stores geo with source qld-globe. Anything else stores a
// status and no pin. The typed address is not changed.

import { QLD_SOURCE, normAddress, verifiedGeoPatch } from "./qld-globe.js";

export { normAddress };

export function companyIdOf(job) {
  if (!job) return "";
  const company = typeof job.companyId === "string" ? job.companyId.trim() : "";
  if (company) return company;
  const tenant = typeof job.tenantId === "string" ? job.tenantId.trim() : "";
  if (tenant) return tenant;
  return "heartwood";
}

export function pinMatches(job) {
  const geo = job && job.geo;
  if (!geo || typeof geo !== "object") return false;
  const lat = +geo.lat;
  const lng = +geo.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  const address = normAddress(job.address);
  const query = normAddress(geo.query || "");
  return !!address && query === address;
}

/** A manual pin or a QLD Globe pin that still belongs to this address. */
export function protectedPin(job) {
  if (!pinMatches(job)) return false;
  const source = String(job.geo.source || "");
  return source === "manual" || source === QLD_SOURCE;
}

/**
 * Run only when the address is new or changed and there is no still-valid pin
 * (no geo, or geo.query is a different address). A manual or qld-globe pin for
 * this address is never a reason to run.
 */
export function needsQldCheck(before, after) {
  if (!after) return false;
  const address = normAddress(after.address);
  if (!address) return false;
  const created = !before;
  const changed = created || normAddress(before.address) !== address;
  if (!changed) return false;
  if (protectedPin(after)) return false;
  if (pinMatches(after)) return false;
  return true;
}

/** Same skip as the other workers: a TEST company, or a demo job/company. */
export function tenantSkipped(company, job) {
  if (job && job.demo === true) return true;
  if (!company || typeof company !== "object") return false;
  if (company.isTest === true) return true;
  if (company.demo === true || company.demoData === true) return true;
  return false;
}

export function geoStatusFor(result) {
  if (!result || result.ok === false || result.status === "unavailable") return "";
  if (result.onlySuburb || result.status === "suburb-only") return "suburb-only";
  if (result.auto) return "verified";
  if ((result.matches || []).length > 0) return "several";
  if (result.status === "not-found" || result.status === "empty") return "not-found";
  return "";
}

export function buildVerifyPatch(address, result, now) {
  const status = geoStatusFor(result);
  if (!status) return null;
  const patch = {
    geoCheckedAt: now || new Date().toISOString(),
    geoStatus: status,
  };
  if (status !== "verified" || !result.auto) return patch;
  patch.geo = verifiedGeoPatch(address, { ...result.auto, source: QLD_SOURCE }).geo;
  patch.geo.at = patch.geoCheckedAt;
  return patch;
}

export async function applyQldVerify({ before, after, company, search, now }) {
  if (tenantSkipped(company, after)) return { action: "skip", reason: "test" };
  if (!needsQldCheck(before, after)) return { action: "skip", reason: "pinned" };
  const address = String(after.address || "").replace(/\s+/g, " ").trim();
  let result = null;
  try {
    result = await search(address);
  } catch {
    return { action: "skip", reason: "unavailable" };
  }
  let patch = null;
  try {
    patch = buildVerifyPatch(address, result, now);
  } catch {
    return { action: "skip", reason: "unavailable" };
  }
  if (!patch) return { action: "skip", reason: "unavailable" };
  return { action: "write", patch, status: patch.geoStatus };
}

export function jobNumber(job) {
  if (!job) return "";
  return String(job.sm8JobNo || job.jobNo || job.number || "").trim();
}

export function backfillSkip(job) {
  if (!job || !normAddress(job.address)) return "no-address";
  if (protectedPin(job)) return String(job.geo.source || "") === "manual" ? "manual" : "qld-globe";
  return "";
}
