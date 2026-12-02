// Daily QA logs linked to a CallUp job. Field shapes come from the foreman guide logs.
import { LOGS, logById } from "./foreman/logs.js";
import { toCsv } from "./foreman/csv.js";

export { LOGS, logById };

function text(value, max) {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, max);
}

export function sanitizeQaRecord(raw) {
  const cfg = logById(raw && raw.logId);
  if (!cfg) return null;
  const fields = {};
  for (const field of cfg.fields) fields[field.key] = text(raw.fields && raw.fields[field.key], field.kind === "textarea" ? 2000 : 200);
  const ticks = {};
  for (const tick of cfg.ticks) ticks[tick.id] = !!(raw.ticks && raw.ticks[tick.id]);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? raw.date : "";
  if (!date) return null;
  return {
    kind: "qa",
    logId: cfg.id,
    companyId: text(raw.companyId, 40),
    jobId: text(raw.jobId, 80),
    date,
    notes: text(raw.notes, 2000),
    fields,
    ticks,
    uid: text(raw.uid, 128),
  };
}

export function qaSummary(record) {
  const cfg = logById(record && record.logId);
  if (!cfg || !record) return "";
  try { return cfg.summary(record); } catch { return cfg.title; }
}

export function qaCsv(logId, records) {
  const cfg = logById(logId);
  if (!cfg) return "";
  const headers = ["Date", "Job", "Notes", ...cfg.fields.map(field => field.label), ...cfg.ticks.map(tick => tick.text)];
  const rows = (records || []).filter(row => row && row.logId === logId).map(row => [
    row.date,
    row.jobId || "",
    row.notes || "",
    ...cfg.fields.map(field => (row.fields && row.fields[field.key]) || ""),
    ...cfg.ticks.map(tick => (row.ticks && row.ticks[tick.id] ? "yes" : "")),
  ]);
  return toCsv(headers, rows);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** Printable HTML. The browser prints it. No price fields are included. */
export function qaPrintHtml(logId, records, { jobLabel = "", company = "" } = {}) {
  const cfg = logById(logId);
  if (!cfg) return "";
  const body = (records || []).filter(row => row && row.logId === logId).map(row => {
    const fields = cfg.fields.map(field => `<tr><th>${esc(field.label)}</th><td>${esc((row.fields && row.fields[field.key]) || "")}</td></tr>`).join("");
    const ticks = cfg.ticks.map(tick => `<li>${row.ticks && row.ticks[tick.id] ? "☑" : "☐"} ${esc(tick.text)}</li>`).join("");
    return `<section><h2>${esc(row.date)} · ${esc(qaSummary(row))}</h2><table>${fields}</table>${ticks ? `<ul>${ticks}</ul>` : ""}${row.notes ? `<p>${esc(row.notes)}</p>` : ""}</section>`;
  }).join("");
  return `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><title>${esc(cfg.title)}</title>
    <style>body{font:14px sans-serif;color:#142033} table{border-collapse:collapse;width:100%} th,td{border:1px solid #ccc;padding:4px 6px;text-align:left} th{width:34%}</style>
    </head><body><h1>${esc(cfg.title)}</h1><p>${esc(company)} ${esc(jobLabel)}</p>${body || "<p>No rows.</p>"}</body></html>`;
}
