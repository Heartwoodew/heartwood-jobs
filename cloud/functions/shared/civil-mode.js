// Civil Foreman mode. A company setting, off unless an admin turns it on.
// Hidden screens stay in the app. This file only decides what a foreman company sees.
// Job invoicing, quotes, inbox, job email, clients, leave, capacity and team chat
// are off in this mode. CallUp's own subscription controls are not job invoicing.

export const HIDDEN_IN_FOREMAN = Object.freeze([
  "invoices",
  "inbox",
  "forward",
  "clients",
  "leave",
  "capacity",
  "quotes",
  "chat",
  "claims",
  "reimb",
  "cleanup",
  "eye",
  "subcontract",
  "reports",
]);

export const FOREMAN_ONLY_NAV = Object.freeze(["guide", "calcs", "qa", "quiz"]);

/** What the pull request lists as hidden. The code for each one stays. */
export const HIDDEN_FEATURE_LIST = Object.freeze([
  { id: "invoices", label: "Invoicing", detail: "Invoice lists, create and send, Xero draft and check queues, quotes-to-invoice, invoiced status prompts, and ready-to-invoice reminders." },
  { id: "inbox", label: "Inbox", detail: "Builder inbox, unread badges, and email-to-job intake." },
  { id: "forward", label: "Job email", detail: "Job email addresses, forwarding, threads on jobs, and the Job email nav entry." },
  { id: "clients", label: "Clients", detail: "Clients nav and pages, client pickers, and client colour badges. Address and builder name stay plain fields. Client is optional on a job." },
  { id: "leave", label: "Leave", detail: "Leave requests, calendar, approvals, balances, nav, badges and notifications." },
  { id: "capacity", label: "Capacity", detail: "Capacity planner, home or dispatch capacity widgets, nav, badges and notifications." },
  { id: "quotes", label: "Quotes", detail: "Quote create and send, quote lists, quote status prompts, and quote-to-job. Jobs are created directly." },
  { id: "chat", label: "Team chat", detail: "Chat screens, chat nav, unread badges, and chat push." },
  { id: "claims", label: "Reimbursements", detail: "Staff claims and the receipt ledger. Not used for Civcorp field costs." },
  { id: "cleanup", label: "Clean up old jobs", detail: "Office cleanup of old jobs." },
  { id: "eye", label: "God's eye", detail: "Office overview map. The crew map stays on its own screen, not on Home." },
  { id: "subcontract", label: "Send to a company", detail: "The partner subcontract send flow. The Subcontractors directory is the Staff screen, renamed." },
  { id: "reports", label: "Reports", detail: "Owner reports." },
  { id: "home-map", label: "Home map", detail: "The Home crew map is hidden. Dispatch, best route and job maps stay. Home shows the five-day forecast and rain radar." },
]);

export const CIVIL_NAV_TOP = Object.freeze(["home", "guide", "calcs", "qa", "quiz", "staff", "master"]);

export const CIVIL_NAV_GROUPS = Object.freeze([
  ["jobs", "☰", "Jobs", ["dispatch", "jobs", "unscheduled", "completed", "myjobs", "crew"]],
  ["hours", "⏱", "Hours", ["timesheet"]],
  ["safety", "⚠", "Safety", ["safety", "swms", "prestart", "take5", "compliance"]],
]);

const BLOCKED_NOTIFICATIONS = new Set([
  "invoice",
  "xero",
  "stripe-invoice",
  "billing-reminder",
  "quote",
  "inbox",
  "job-email",
  "leave",
  "capacity",
  "chat",
]);

export function isCivilForeman(flag) {
  return flag === true;
}

export function civilNavHidden(key, on) {
  return isCivilForeman(on) && HIDDEN_IN_FOREMAN.includes(key);
}

export function civilOnlyHidden(key, on) {
  return !isCivilForeman(on) && FOREMAN_ONLY_NAV.includes(key);
}

export function civilNavLabel(key, fallback, on) {
  if (isCivilForeman(on) && key === "staff") return "Subcontractors";
  return fallback;
}

export function civilViewAllowed(view, on) {
  if (!isCivilForeman(on)) return true;
  return !HIDDEN_IN_FOREMAN.includes(view);
}

export function showHomeCrewMap(on) {
  return !isCivilForeman(on);
}

export function showReadyToInvoice(on) {
  return !isCivilForeman(on);
}

export function clientRequired(on) {
  return !isCivilForeman(on);
}

export function showClientPicker(on) {
  return !isCivilForeman(on);
}

export function showClientBadges(on) {
  return !isCivilForeman(on);
}

export function notificationAllowed(kind, on) {
  if (!isCivilForeman(on)) return true;
  return !BLOCKED_NOTIFICATIONS.has(String(kind || ""));
}

export function invoiceAutomationAllowed(on) {
  return notificationAllowed("invoice", on) && notificationAllowed("xero", on);
}

export function chatPushAllowed(on) {
  return notificationAllowed("chat", on);
}

export function navTopFor(on, normal) {
  return isCivilForeman(on) ? CIVIL_NAV_TOP : normal;
}

export function navGroupsFor(on, normal) {
  return isCivilForeman(on) ? CIVIL_NAV_GROUPS : normal;
}

/** A saved false means the person opened that group. Missing or true stays collapsed. The current page's group is always open. */
export function navGroupOpen(saved, groupId, keys, view) {
  if (Array.isArray(keys) && keys.includes(view)) return true;
  return !!(saved && saved[groupId] === false);
}

/** Click a collapsed group to open it (false). Click an open group to collapse it (true). */
export function navGroupNextFlag(saved, groupId) {
  return saved && saved[groupId] === false ? true : false;
}

export function readCivilEnabled(data) {
  return !!(data && data.enabled === true && data.kind === "settings");
}
