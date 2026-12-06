// Weekday 7:49am Australia/Brisbane push for Alex: the next working day's
// Heartwood jobs. On Friday that is Saturday when it has jobs, plus Monday.
// Address, a short description and the assigned crew only. No prices, and no
// supervisor name, phone or email.
import { onSchedule } from "firebase-functions/v2/scheduler";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { ALEX_UID, fcmMessage, jobCompany, logPushException, logPushSend, staleTargets } from "./chat-push.js";
import { brisbaneDate, jobOpenToday } from "./daily-jobs.js";

const REGION = "australia-southeast1";
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?:\+?\d[\d\s()-]{7,}\d)/g;
const MONEY_RE = /\$\s?\d[\d,]*(?:\.\d+)?/g;

export function addCalendarDays(iso, days) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function weekdayOf(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function shortDate(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "short", day: "numeric", month: "short", timeZone: "UTC",
  }).format(dt).replace(/,/g, "");
}

function scrub(value) {
  return String(value || "")
    .replace(MONEY_RE, "")
    .replace(EMAIL_RE, "")
    .replace(PHONE_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Assigned crew names. The builder's supervisor, and anything with an email or phone, is left out. */
export function crewNames(job) {
  const banned = new Set(
    [job && job.supervisorName, job && job.contactName]
      .map(name => scrub(name).toLowerCase())
      .filter(Boolean),
  );
  const raw = job && Array.isArray(job.assignedNames) ? job.assignedNames : [];
  const out = [];
  for (const name of raw) {
    const text = scrub(name);
    if (!text || text.length > 40) continue;
    if (banned.has(text.toLowerCase())) continue;
    if (EMAIL_RE.test(text) || PHONE_RE.test(text)) continue;
    EMAIL_RE.lastIndex = 0;
    PHONE_RE.lastIndex = 0;
    out.push(text);
  }
  return out;
}

export function jobLine(job) {
  const address = scrub(job && job.address).slice(0, 60) || "No address";
  const description = scrub((job && (job.description || job.type)) || "").slice(0, 40) || "Job";
  const crew = crewNames(job).slice(0, 4).join(", ") || "Unassigned";
  return `${address} · ${description} · ${crew}`;
}

function pack(lines, max = 150) {
  const bodies = [];
  let current = "";
  for (const line of lines) {
    const piece = line.length > max ? line.slice(0, max - 1).trimEnd() + "…" : line;
    if (!current) { current = piece; continue; }
    if ((current + "\n" + piece).length <= max) current += "\n" + piece;
    else { bodies.push(current); current = piece; }
  }
  if (current) bodies.push(current);
  return bodies;
}

export function heartwoodOpen(jobs, date) {
  return (jobs || []).filter(job => job && jobCompany(job) === "heartwood" && jobOpenToday(job, date));
}

/** Dates Alex should hear about on this Brisbane weekday. */
export function datesFor(today, jobs) {
  const day = weekdayOf(today);
  if (day >= 1 && day <= 4) return [addCalendarDays(today, 1)];
  if (day === 5) {
    const saturday = addCalendarDays(today, 1);
    const monday = addCalendarDays(today, 3);
    return heartwoodOpen(jobs, saturday).length ? [saturday, monday] : [monday];
  }
  return [];
}

export function planTomorrowJobs(today, jobs) {
  const dates = datesFor(today, jobs);
  const messages = [];
  for (const date of dates) {
    const rows = heartwoodOpen(jobs, date).slice().sort((a, b) => (
      String(a.time || "").localeCompare(String(b.time || "")) || String(a.address || "").localeCompare(String(b.address || ""))
    ));
    const title = `Jobs · ${shortDate(date)}`;
    const bodies = rows.length ? pack(rows.map(jobLine)) : ["No jobs"];
    bodies.forEach((body, index) => {
      messages.push({ date, title, body, tag: `tomorrow-${date}-${index}` });
    });
  }
  return { dates, messages };
}

export function tomorrowMessages(tokens, plan) {
  const out = [];
  for (const token of tokens || []) {
    if (!token || (token.uid && token.uid !== ALEX_UID)) continue;
    if (typeof token.token !== "string" || token.token.length < 20) continue;
    for (const copy of plan.messages || []) {
      const target = { uid: ALEX_UID, tokenId: String(token.id || ""), token: token.token };
      out.push({
        target,
        message: fcmMessage(target, {
          url: "https://jobs.heartwoodew.com/app/",
          data: {
            kind: "tomorrow-jobs",
            title: copy.title,
            body: copy.body,
            url: "https://jobs.heartwoodew.com/app/",
            companyId: "heartwood",
            date: copy.date,
            tag: copy.tag,
          },
        }),
      });
    }
  }
  return out;
}

async function loadHeartwoodDay(db, date) {
  const snap = await db.collection("jobs").where("companyId", "==", "heartwood").where("date", "==", date).get();
  const rows = snap.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() || {}) }));
  const seen = new Set(rows.map(job => job.id));
  // Jobs written before companyId existed still belong to Heartwood. Rows for
  // any other company are discarded and are not logged.
  const legacy = await db.collection("jobs").where("date", "==", date).get();
  legacy.forEach(docSnap => {
    if (seen.has(docSnap.id)) return;
    const data = docSnap.data() || {};
    if (data.companyId) return;
    if (data.tenantId && data.tenantId !== "heartwood") return;
    rows.push({ id: docSnap.id, ...data, companyId: "heartwood" });
  });
  return rows;
}

export async function runTomorrowJobs(deps) {
  const today = deps.today();
  const day = weekdayOf(today);
  if (day === 0 || day === 6) return { action: "skipped", reason: "weekend" };
  const dates = day === 5
    ? [addCalendarDays(today, 1), addCalendarDays(today, 3)]
    : [addCalendarDays(today, 1)];
  const jobs = [];
  for (const date of dates) jobs.push(...await deps.loadJobs(date));
  const plan = planTomorrowJobs(today, jobs);
  if (!plan.messages.length) return { action: "skipped", reason: "no-dates" };
  const claimed = await deps.claim(today, { dates: plan.dates, lines: plan.messages.length });
  if (!claimed) return { action: "skipped", reason: "already-sent" };
  const pushes = tomorrowMessages(await deps.tokens(), plan);
  if (!pushes.length) return { action: "sent", sent: 0, reason: "no-token", dates: plan.dates };
  const targets = pushes.map(row => row.target);
  try {
    const result = await deps.sendEach(pushes.map(row => row.message));
    const responses = (result && result.responses) || [];
    logPushSend("tomorrow jobs", responses, targets, [today]);
    const drop = staleTargets(responses, targets);
    if (typeof deps.deleteToken === "function") {
      for (const target of drop) {
        try { await deps.deleteToken(target); } catch { /* the next morning tries again */ }
      }
    }
    const failed = responses.filter(row => row && row.success === false).length;
    return { action: "sent", sent: Math.max(0, pushes.length - failed), dates: plan.dates };
  } catch (err) {
    logPushException("tomorrow jobs", err);
    return { action: "error", sent: 0, dates: plan.dates };
  }
}

function ensureAdmin() {
  if (!getApps().some(app => app.name === "[DEFAULT]")) initializeApp();
}

export const tomorrowJobsPush = onSchedule(
  {
    schedule: "49 7 * * 1-5",
    timeZone: "Australia/Brisbane",
    region: REGION,
    timeoutSeconds: 120,
    memory: "256MiB",
  },
  async () => {
    if (process.env.NODE_TEST_CONTEXT) return;
    ensureAdmin();
    const db = getFirestore();
    const result = await runTomorrowJobs({
      today: () => brisbaneDate(new Date()),
      loadJobs: date => loadHeartwoodDay(db, date),
      tokens: async () => {
        const snap = await db.collection("users").doc(ALEX_UID).collection("fcmTokens").get();
        return snap.docs.map(docSnap => ({ id: docSnap.id, uid: ALEX_UID, ...(docSnap.data() || {}) }));
      },
      claim: async (today, info) => {
        try {
          await db.collection("tomorrowJobDigest").doc(today).create({
            companyId: "heartwood",
            uid: ALEX_UID,
            dates: info.dates,
            lines: info.lines,
            sentAt: FieldValue.serverTimestamp(),
          });
          return true;
        } catch (err) {
          const code = err && (err.code || err.message);
          if (code === 6 || code === "already-exists" || code === "ALREADY_EXISTS") return false;
          throw err;
        }
      },
      sendEach: messages => getMessaging().sendEach(messages),
      deleteToken: target => db.collection("users").doc(ALEX_UID).collection("fcmTokens").doc(target.tokenId).delete(),
    });
    console.log("tomorrowJobsPush", result.action, (result.dates || []).join(","), "sent", result.sent || 0);
  },
);
