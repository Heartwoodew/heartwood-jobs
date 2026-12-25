import { ORS_BASE } from "./route-proxy.js";

const ALLOWED = new Set([
  ORS_BASE,
  "https://api.heigit.org/openrouteservice/",
]);

export function allowedOrsBase(raw) {
  const text = String(raw || ORS_BASE).trim().replace(/\/$/, "");
  if (text === ORS_BASE) return ORS_BASE;
  if (ALLOWED.has(text) || ALLOWED.has(text + "/")) return ORS_BASE;
  return ORS_BASE;
}
