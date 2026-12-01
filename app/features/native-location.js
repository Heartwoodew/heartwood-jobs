// Background location for the CallUp phone app (Capacitor shell, package com.callupapp.app).
// One live document, the same shape the crew map already reads. No trail and no history.
// The service runs only while this person's timesheet shift is clocked on (open or on a break).
// Clock off, an admin clocking them off, clock off on another device, or the shift closing stops it.

import { SHARE_MIN_METRES, SHARE_MIN_MS, liveCollectionPath, liveLocationBody } from "./live-location.js";

export const PACKAGE_ID = "com.callupapp.app";
export const SERVER_URL = "https://app.callupapp.com.au/app/";
export const IOS_BUNDLE_ID = "com.callupapp.app";
export const NOTIFICATION_TEXT = "CallUp is sharing your location while you're clocked on";
export const NOTIFICATION_TITLE = "CallUp";
export const SHARE_TOGGLE_KEY = "callup-share-while-clocked-on";
export const EXPLAINED_KEY = "callup-background-location-explained";
export const PROJECT_ID = "heartwood-9f37f";
export const BACKGROUND_INTERVAL_MS = SHARE_MIN_MS;
export const BACKGROUND_MIN_METRES = SHARE_MIN_METRES;

export const FIRST_RUN_TITLE = "Share location while you're clocked on?";
export const FIRST_RUN_TEXT = "CallUp can keep sharing your location with your managers while you are clocked on, including when the phone is locked. A notification stays on the screen the whole time: CallUp is sharing your location while you're clocked on. Clocking off stops it, including when an admin or another device clocks you off, or the shift closes. CallUp does not keep a history of where you went. Only your latest position is kept.";

export const PLAY_PRIVACY_TEXT = "CallUp collects precise location only while a worker is clocked on to a shift, so their company's admins and supervisors can see the live crew map. A notification stays visible for the whole shift. Clocking off stops collection, including when an admin clocks them off, they clock off on another device, or the shift closes. CallUp does not keep a location history or a route. The latest position remains so managers can see where someone last was. Location is not sold, not used for advertising, and not shared outside that company's CallUp account.";

export const PLAY_BACKGROUND_DECLARATION = "Location is collected in the background only while the worker is clocked on. A foreground service shows a persistent notification. The service stops on clock-off. Workers who grant while-in-use only are shared while CallUp is open, and not after the phone locks.";

const GPS_KEYS = ["uid", "name", "companyId", "clockedOn", "sharing", "lat", "lng", "accuracy", "updatedAt", "weekStart", "entryId"];

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function nativePlugin(root) {
  const host = root || (typeof window !== "undefined" ? window : null);
  const cap = host && host.Capacitor;
  const plugins = cap && cap.Plugins;
  return plugins && plugins.BackgroundLocation ? plugins.BackgroundLocation : null;
}

export function isNativeShell(root) {
  return !!nativePlugin(root);
}

/** localStorage-shaped getItem. Missing storage reads as the default. */
export function readFlag(storage, key) {
  if (!storage || typeof storage.getItem !== "function") return "";
  try { return String(storage.getItem(key) || ""); } catch { return ""; }
}

export function writeFlag(storage, key, value) {
  if (!storage || typeof storage.setItem !== "function") return false;
  try { storage.setItem(key, String(value)); return true; } catch { return false; }
}

export function shareToggleOn(storage) {
  return readFlag(storage, SHARE_TOGGLE_KEY) !== "off";
}

export function backgroundExplained(storage) {
  return readFlag(storage, EXPLAINED_KEY) === "1";
}

/**
 * permission is "always", "while-in-use", "denied", or "unknown".
 * The browser has no background service: it shares only while the page is open.
 * The phone app asks first, then uses a foreground service only for "always".
 * While-in-use falls back to the open page. Denied or the toggle off shares nothing.
 */
export function shareDecision({ clockedOn, toggleOn = true, explained = true, permission = "while-in-use", native = false } = {}) {
  if (!clockedOn || toggleOn === false) return { track: false, background: false, mode: "off" };
  if (!native) return { track: true, background: false, mode: "foreground" };
  if (!explained) return { track: false, background: false, mode: "explain" };
  if (permission === "always") return { track: true, background: true, mode: "background" };
  if (permission === "while-in-use") return { track: true, background: false, mode: "foreground" };
  return { track: false, background: false, mode: "denied" };
}

/** The next permission screen. Explain, then while-in-use, then Allow all the time. */
export function permissionStep({ explained, fine, background, notifications } = {}) {
  if (!explained) return "explain";
  if (!fine) return "while-in-use";
  if (!notifications) return "notifications";
  if (!background) return "always";
  return "ready";
}

/** Open or on a break, and a clock punch. A closed shift, a manual row, or a missing entry is not tracked. */
export function shiftStillOpen(sheet, entryId) {
  if (!sheet || !entryId || !sheet.entries) return false;
  const entry = sheet.entries[entryId];
  if (!entry || entry.source !== "clock") return false;
  return entry.status === "open" || entry.status === "break";
}

export function liveDocResource(projectId, companyId, uid) {
  const project = String(projectId || PROJECT_ID);
  const id = String(uid || "");
  const parts = liveCollectionPath(companyId || "");
  return `projects/${project}/databases/(default)/documents/${parts.join("/")}/${id}`;
}

/** The commit write the phone service sends. updatedAt is the server time, not a client stamp. No extra keys. */
export function gpsCommitWrite({ projectId, companyId, uid, name, weekStart, entryId, lat, lng, accuracy } = {}) {
  const body = liveLocationBody({
    uid, name, companyId, weekStart, entryId,
    fix: { fix: "gps", lat: +lat, lng: +lng, accuracy: Number.isFinite(+accuracy) ? +accuracy : 0 },
  });
  if (body.sharing !== "gps") return null;
  const fields = {
    uid: { stringValue: body.uid },
    name: { stringValue: body.name },
    companyId: { stringValue: body.companyId },
    clockedOn: { booleanValue: true },
    sharing: { stringValue: "gps" },
    lat: { doubleValue: body.lat },
    lng: { doubleValue: body.lng },
    accuracy: { doubleValue: body.accuracy },
    weekStart: { stringValue: body.weekStart },
    entryId: { stringValue: body.entryId },
  };
  const keys = Object.keys(fields).concat(["updatedAt"]).sort();
  if (keys.join(",") !== GPS_KEYS.slice().sort().join(",")) return null;
  return {
    update: { name: liveDocResource(projectId, companyId, uid), fields },
    updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
  };
}

/** Clock off changes only the flag and the time. The last lat/lng stay. */
export function clockOffCommitWrite({ projectId, companyId, uid } = {}) {
  return {
    update: {
      name: liveDocResource(projectId, companyId, uid),
      fields: { clockedOn: { booleanValue: false } },
    },
    updateMask: { fieldPaths: ["clockedOn", "clockedOffAt"] },
    updateTransforms: [{ fieldPath: "clockedOffAt", setToServerValue: "REQUEST_TIME" }],
  };
}

export function nativeSession({ uid, name, companyId, weekStart, entryId, idToken, refreshToken, apiKey, projectId } = {}) {
  const id = String(uid || "");
  const entry = String(entryId || "");
  const week = String(weekStart || "");
  const token = String(idToken || "");
  const company = String(companyId || "");
  if (!id || !company || !entry || !week || !token) return null;
  if (!/^[a-z0-9]{8,24}$/.test(entry)) return null;
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(week)) return null;
  return {
    uid: id,
    name: String(name || "Staff").trim().slice(0, 80) || "Staff",
    companyId: company,
    weekStart: week,
    entryId: entry,
    idToken: token,
    refreshToken: String(refreshToken || ""),
    apiKey: String(apiKey || ""),
    projectId: String(projectId || PROJECT_ID),
    intervalMs: BACKGROUND_INTERVAL_MS,
    minMetres: BACKGROUND_MIN_METRES,
    notificationText: NOTIFICATION_TEXT,
    notificationTitle: NOTIFICATION_TITLE,
  };
}

export function permissionFromPlugin(result) {
  if (!result || result.fine !== true) return "denied";
  return result.background === true ? "always" : "while-in-use";
}

/** Admins and supervisors already read these docs. This is the sharing list, with no positions history and no money. */
export function whoIsSharing(docs) {
  return (docs || []).filter(d => d && d.clockedOn === true && d.sharing === "gps").map(d => ({
    uid: String(d.uid || ""),
    name: String(d.name || "Staff").trim().slice(0, 80) || "Staff",
    sharing: "gps",
  }));
}

export function shareStatusCopy({ native = false, background = false } = {}) {
  if (background) return `${NOTIFICATION_TEXT}. Clocking off stops it.`;
  if (native) return "Location is shared only while CallUp is open. Allow all the time in Android settings to keep sharing when the phone is locked. Clocking off stops it.";
  return "It updates about once a minute while CallUp is open. Clocking off stops it. A browser stops sharing when the phone locks.";
}

export function nativeExplainHtml() {
  return `<div class="ts-consent loc-explain" role="dialog" aria-label="${esc(FIRST_RUN_TITLE)}"><p><b>${esc(FIRST_RUN_TITLE)}</b></p><p>${esc(FIRST_RUN_TEXT)}</p>
    <button type="button" class="ts-go on" data-loc-always>Share while I'm clocked on</button>
    <button type="button" class="sm-btn" data-loc-foreground>Only while CallUp is open</button>
    <button type="button" class="sm-btn" data-loc-never>Don't share my location</button></div>`;
}

export function shareToggleHtml({ on = true, native = false, background = false } = {}) {
  return `<label class="ck loc-toggle"><input type="checkbox" id="loctoggle"${on ? " checked" : ""}> Share my location while I'm clocked on</label>
    <p class="ts-privacy">${esc(shareStatusCopy({ native, background }))}</p>`;
}
