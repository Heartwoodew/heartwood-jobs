// Tells Alex when mail arrives at admin@callupapp.com.au.
//
// inboundEmailWebhook only accepts <company>-<token>@inbound.callupapp.com.au.
// It does not see admin@. This function reads that Gmail mailbox (readonly) and
// sends a CallUp push to Alex. It never replies, never sends mail, and never
// opens a link. Verification codes, passwords and sign-in links are left out
// of the notification.
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret, defineString } from "firebase-functions/params";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { ALEX_UID, fcmMessage, logPushException, logPushSend, staleTargets } from "./chat-push.js";

const GMAIL_CLIENT_SECRET = defineSecret("GMAIL_CLIENT_SECRET");
const GMAIL_REFRESH_TOKEN = defineSecret("GMAIL_REFRESH_TOKEN");
export const GMAIL_CLIENT_ID = defineString("GMAIL_CLIENT_ID", {
  default: "",
  description: "OAuth client id for the admin@callupapp.com.au Gmail watch. Not a secret.",
});

const REGION = "australia-southeast1";
const MAILBOX = "admin@callupapp.com.au";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const STATE_DOC = "meta/adminMailWatch";

const SENSITIVE = [
  /verif(?:y|ication)\s+(?:code|link)/i,
  /one[-\s]?time(?:\s+(?:code|password))?/i,
  /\botp\b/i,
  /passcode/i,
  /security code/i,
  /(?:sign[-\s]?in|log[-\s]?in|authentication)\s+code/i,
  /two[-\s]?factor|\b2fa\b/i,
  /password/i,
  /magic link/i,
  /accounts\.google\.com|login\.microsoftonline\.com|identity\.xero\.com/i,
  /[?&](?:token|code|otp)=/i,
];

export function mailboxOk(email) {
  return String(email || "").trim().toLowerCase() === MAILBOX;
}

function clip(text, max) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return flat.slice(0, max - 1).trimEnd() + "…";
}

function stripRiskyLinks(text) {
  return String(text || "").replace(/https?:\/\/\S+/gi, url => (
    /account|login|signin|sign-in|verify|password|token|otp|oauth/i.test(url) ? "[link removed]" : url
  )).replace(/\s+/g, " ").trim();
}

export function isSensitiveMail(subject, snippet) {
  const blob = `${subject || ""}\n${snippet || ""}`;
  if (SENSITIVE.some(re => re.test(blob))) return true;
  if (/^\s*\d{4,8}\s*$/.test(String(subject || ""))) return true;
  if (/(?<!cost\s)\b(?:code|pin)\b\s*[:=]?\s*\d{4,8}/i.test(blob)) return true;
  return false;
}

/** Sender, subject and a short gist. Codes and sign-in links never come through. */
export function redactAdminMail({ from, subject, snippet }) {
  const fromSafe = clip(String(from || "unknown sender").replace(/https?:\/\/\S+/g, ""), 80);
  if (isSensitiveMail(subject, snippet)) {
    return {
      redacted: true,
      from: fromSafe,
      subject: "Sign-in or verification email",
      snippet: "The code and any link were left out.",
    };
  }
  return {
    redacted: false,
    from: fromSafe,
    subject: clip(stripRiskyLinks(subject), 80) || "(no subject)",
    snippet: clip(stripRiskyLinks(snippet), 120),
  };
}

export function adminPushCopy(notice) {
  const title = clip(`Admin mail · ${notice.from}`, 100);
  const body = notice.redacted
    ? "Sign-in or verification email. The code and any link were left out."
    : clip(`${notice.subject} — ${notice.snippet}`, 160);
  return { title, body };
}

function decodeHeader(value) {
  return String(value || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;|&apos;/g, "'");
}

export function headerValue(headers, name) {
  const wanted = String(name || "").toLowerCase();
  for (const row of headers || []) {
    if (row && String(row.name || "").toLowerCase() === wanted) return decodeHeader(row.value);
  }
  return "";
}

export function createGmailClient({ clientId, clientSecret, refreshToken, fetchImpl }) {
  if (!clientId || !clientSecret || !refreshToken) {
    const err = new Error("gmail-not-configured");
    err.code = "gmail-not-configured";
    throw err;
  }
  let accessToken = "";

  async function access() {
    if (accessToken) return accessToken;
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    });
    const res = await fetchImpl(TOKEN_URL, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error("gmail-token-" + res.status);
      err.status = res.status;
      throw err;
    }
    const json = JSON.parse(text);
    if (!json.access_token) throw new Error("gmail-token-missing");
    accessToken = json.access_token;
    return accessToken;
  }

  async function get(path) {
    const res = await fetchImpl(GMAIL + path, {
      method: "GET",
      redirect: "error",
      headers: { Authorization: "Bearer " + await access(), Accept: "application/json" },
    });
    const text = await res.text();
    if (res.status === 404) {
      const err = new Error("gmail-not-found");
      err.notFound = true;
      throw err;
    }
    if (!res.ok) throw new Error("gmail-http-" + res.status);
    return JSON.parse(text);
  }

  return {
    profile: () => get("/profile"),
    history: async (startHistoryId, pageToken) => {
      const params = new URLSearchParams({
        startHistoryId: String(startHistoryId),
        historyTypes: "messageAdded",
        maxResults: "100",
      });
      if (pageToken) params.set("pageToken", pageToken);
      try {
        return await get("/history?" + params.toString());
      } catch (err) {
        if (err && err.notFound) return { notFound: true, history: [], historyId: "" };
        throw err;
      }
    },
    message: id => get("/messages/" + encodeURIComponent(id) + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject"),
  };
}

function messageIdsOf(record) {
  const out = [];
  for (const row of record.messagesAdded || []) {
    const id = row && row.message && row.message.id;
    if (id) out.push(id);
  }
  return out;
}

/**
 * Read new inbox mail since the saved history id. The first run only stores
 * the current history id, so old mail is not pushed. Nothing is marked read.
 */
export async function collectAdminMail(state, gmail) {
  const seen = Array.isArray(state && state.seen) ? state.seen.map(String) : [];
  const profile = await gmail.profile();
  if (!mailboxOk(profile.emailAddress)) {
    return { action: "skipped", reason: "wrong-mailbox", notices: [], state: state || {} };
  }
  if (!state || !state.historyId) {
    return { action: "baseline", notices: [], state: { historyId: String(profile.historyId || ""), seen: [] } };
  }
  const records = [];
  let latest = String(state.historyId);
  let pageToken = "";
  let partial = false;
  for (let page = 0; page < 5; page += 1) {
    const res = await gmail.history(state.historyId, pageToken);
    if (res.notFound) {
      return { action: "reset", notices: [], state: { historyId: String(profile.historyId || ""), seen: seen.slice(-200) } };
    }
    latest = String(res.historyId || latest);
    records.push(...(res.history || []));
    if (!res.nextPageToken) break;
    pageToken = res.nextPageToken;
    if (page === 4) partial = true;
  }
  const notices = [];
  const nextSeen = seen.slice();
  let processedId = String(state.historyId);
  let count = 0;
  let capped = false;
  for (const record of records) {
    for (const messageId of messageIdsOf(record)) {
      if (nextSeen.includes(messageId)) continue;
      if (count >= 20) { capped = true; break; }
      count += 1;
      nextSeen.push(messageId);
      const msg = await gmail.message(messageId);
      const labels = msg.labelIds || [];
      const inbox = labels.includes("INBOX") && !labels.includes("SPAM") && !labels.includes("TRASH") && !labels.includes("DRAFT");
      if (inbox) {
        const notice = redactAdminMail({
          from: headerValue(msg.payload && msg.payload.headers, "From"),
          subject: headerValue(msg.payload && msg.payload.headers, "Subject"),
          snippet: decodeHeader(msg.snippet),
        });
        notices.push({ messageId, ...notice });
      }
    }
    if (capped) break;
    if (record.id) processedId = String(record.id);
  }
  return {
    action: "polled",
    notices,
    state: {
      historyId: capped || partial ? processedId : latest,
      seen: nextSeen.slice(-200),
    },
  };
}

export function adminMessages(tokens, notices) {
  const out = [];
  for (const token of tokens || []) {
    if (!token || token.uid && token.uid !== ALEX_UID) continue;
    if (typeof token.token !== "string" || token.token.length < 20 || token.token.length > 4096) continue;
    for (const notice of notices || []) {
      const copy = adminPushCopy(notice);
      const target = { uid: ALEX_UID, tokenId: String(token.id || ""), token: token.token };
      out.push({
        target,
        message: fcmMessage(target, {
          data: {
            kind: "admin-mail",
            title: copy.title,
            body: copy.body,
            companyId: "heartwood",
            tag: ("admin-mail-" + String(notice.messageId || "")).slice(0, 80),
          },
        }),
      });
    }
  }
  return out;
}

export async function deliverAdminNotices(notices, deps) {
  const pushes = adminMessages(deps.tokens || [], notices);
  if (!pushes.length || typeof deps.sendEach !== "function") return { sent: 0, dropped: 0 };
  const targets = pushes.map(row => row.target);
  try {
    const result = await deps.sendEach(pushes.map(row => row.message));
    const responses = (result && result.responses) || [];
    logPushSend("admin mail", responses, targets, [String(notices.length)]);
    const drop = staleTargets(responses, targets);
    if (typeof deps.deleteToken === "function") {
      for (const target of drop) {
        try { await deps.deleteToken(target); } catch { /* next poll tries again */ }
      }
    }
    const failed = responses.filter(row => row && row.success === false).length;
    return { sent: Math.max(0, pushes.length - failed), dropped: drop.length };
  } catch (err) {
    logPushException("admin mail", err);
    return { sent: 0, dropped: 0, error: true };
  }
}

function ensureAdmin() {
  if (!getApps().some(app => app.name === "[DEFAULT]")) initializeApp();
}

export async function runAdminMailAlert(deps) {
  let gmail;
  try {
    gmail = deps.gmail();
  } catch (err) {
    if (err && err.code === "gmail-not-configured") return { action: "skipped", reason: "not-configured" };
    throw err;
  }
  const state = await deps.loadState();
  const result = await collectAdminMail(state, gmail);
  if (result.action !== "skipped" && result.state && result.state.historyId) await deps.saveState(result.state);
  if (!result.notices.length) return { action: result.action, sent: 0 };
  const sent = await deliverAdminNotices(result.notices, deps);
  return { action: result.action, sent: sent.sent, notices: result.notices.length };
}

export function adminMailLiveDeps(db, over = {}) {
  return {
    loadState: async () => {
      const snap = await db.doc(STATE_DOC).get();
      return snap.exists ? (snap.data() || {}) : {};
    },
    saveState: state => db.doc(STATE_DOC).set({
      historyId: String(state.historyId || ""),
      seen: Array.isArray(state.seen) ? state.seen.slice(-200) : [],
      updatedAt: FieldValue.serverTimestamp(),
    }),
    gmail: () => createGmailClient({
      clientId: GMAIL_CLIENT_ID.value(),
      clientSecret: GMAIL_CLIENT_SECRET.value(),
      refreshToken: GMAIL_REFRESH_TOKEN.value(),
      fetchImpl: globalThis.fetch,
    }),
    tokens: async () => {
      const snap = await db.collection("users").doc(ALEX_UID).collection("fcmTokens").get();
      return snap.docs.map(docSnap => ({ id: docSnap.id, uid: ALEX_UID, ...(docSnap.data() || {}) }));
    },
    sendEach: messages => getMessaging().sendEach(messages),
    deleteToken: target => db.collection("users").doc(ALEX_UID).collection("fcmTokens").doc(target.tokenId).delete(),
    ...over,
  };
}

export const adminMailAlert = onSchedule(
  {
    schedule: "*/5 * * * *",
    timeZone: "Australia/Brisbane",
    region: REGION,
    secrets: [GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN],
    timeoutSeconds: 120,
    memory: "256MiB",
  },
  async () => {
    if (process.env.NODE_TEST_CONTEXT) return;
    ensureAdmin();
    const db = getFirestore();
    const deps = adminMailLiveDeps(db);
    const tokens = await deps.tokens();
    const result = await runAdminMailAlert({ ...deps, tokens });
    console.log("adminMailAlert", result.action, "sent", result.sent || 0);
  },
);
