// Admin mailbox push. Fake Gmail only. No mail is sent and no link is fetched.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALEX_UID } from "../functions/chat-push.js";
import { INBOUND_DOMAIN, recipientLocalParts } from "../functions/shared/inbound-forward.js";
import {
  adminMessages, collectAdminMail, createGmailClient, isSensitiveMail, redactAdminMail, runAdminMailAlert,
} from "../functions/admin-mail-alert.js";

const TOKEN = "fcm-token-alex-000000000001";
const CODE = "482913";
const RESET = "https://accounts.google.com/signin/oauth/v2/auth?token=abc";

function message(id, { from, subject, snippet, labels = ["INBOX", "UNREAD"] }) {
  return {
    id,
    labelIds: labels,
    snippet,
    payload: { headers: [{ name: "From", value: from }, { name: "Subject", value: subject }] },
  };
}

test("admin@ is not an inbound webhook address", () => {
  assert.equal(INBOUND_DOMAIN, "inbound.callupapp.com.au");
  assert.deepEqual(recipientLocalParts(["Admin <admin@callupapp.com.au>", "heartwood-abcd2345@inbound.callupapp.com.au"]), ["heartwood-abcd2345"]);
});

test("verification codes, passwords and sign-in links are left out; a cost code is not", () => {
  assert.equal(isSensitiveMail("Cost code 6350015", "Site clean at 14 Danica St"), false);
  const normal = redactAdminMail({ from: "Orbit <orders@orbit.test>", subject: "Cost code 6350015", snippet: "Site clean at 14 Danica St" });
  assert.equal(normal.redacted, false);
  assert.match(normal.subject, /6350015/);
  assert.match(normal.snippet, /14 Danica/);

  const secret = redactAdminMail({
    from: "Google <accounts-noreply@google.com>",
    subject: `Your verification code is ${CODE}`,
    snippet: `Password hunter2. Open ${RESET}`,
  });
  assert.equal(secret.redacted, true);
  const packed = JSON.stringify(secret);
  assert.equal(packed.includes(CODE), false);
  assert.equal(packed.includes("hunter2"), false);
  assert.equal(packed.includes("accounts.google.com"), false);
  assert.match(secret.snippet, /left out/);
});

test("the first poll only marks the mailbox, then a later inbox message is pushed to Alex", async () => {
  const gmail = {
    profile: async () => ({ emailAddress: "admin@callupapp.com.au", historyId: "10" }),
    history: async () => { throw new Error("history should not run on the first poll"); },
    message: async () => { throw new Error("message should not run on the first poll"); },
  };
  const first = await collectAdminMail({}, gmail);
  assert.equal(first.action, "baseline");
  assert.deepEqual(first.notices, []);
  assert.equal(first.state.historyId, "10");

  const second = await collectAdminMail(first.state, {
    profile: async () => ({ emailAddress: "Admin@callupapp.com.au", historyId: "12" }),
    history: async () => ({
      historyId: "12",
      history: [{ id: "12", messagesAdded: [{ message: { id: "m1" } }, { message: { id: "m2" } }] }],
    }),
    message: async id => id === "m1"
      ? message("m1", { from: "Sam <sam@builder.test>", subject: "Call up", snippet: "Lot 3 tomorrow" })
      : message("m2", { from: "Google <a@google.com>", subject: `code ${CODE}`, snippet: RESET, labels: ["INBOX"] }),
  });
  assert.equal(second.notices.length, 2);
  const pushes = adminMessages([{ id: "tok", uid: ALEX_UID, token: TOKEN }, { id: "other", uid: "someone-else", token: TOKEN }], second.notices);
  assert.equal(pushes.length, 2);
  assert.equal(pushes.every(row => row.target.uid === ALEX_UID), true);
  const blob = JSON.stringify(pushes);
  assert.match(blob, /sam@builder\.test/);
  assert.match(blob, /Call up/);
  assert.match(blob, /Lot 3 tomorrow/);
  assert.equal(blob.includes(CODE), false);
  assert.equal(blob.includes("accounts.google.com"), false);
  assert.equal(blob.includes(RESET), false);
});

test("a different mailbox is ignored, and the client only reads metadata", async () => {
  const calls = [];
  const wrong = await collectAdminMail({ historyId: "1", seen: [] }, {
    profile: async () => ({ emailAddress: "alex@heartwoodew.com", historyId: "9" }),
    history: async () => { calls.push("history"); return { history: [] }; },
    message: async () => { calls.push("message"); return {}; },
  });
  assert.equal(wrong.action, "skipped");
  assert.equal(calls.length, 0);

  const seen = [];
  const client = createGmailClient({
    clientId: "client",
    clientSecret: "secret",
    refreshToken: "refresh-token-test",
    fetchImpl: async (url, init) => {
      seen.push({ url: String(url), method: init.method });
      if (String(url).includes("oauth2.googleapis.com")) {
        assert.equal(init.method, "POST");
        assert.match(String(init.body), /grant_type=refresh_token/);
        return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: "access" }) };
      }
      assert.equal(init.method, "GET");
      if (String(url).endsWith("/profile")) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ emailAddress: "admin@callupapp.com.au", historyId: "3" }) };
      }
      if (String(url).includes("/history")) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ historyId: "4", history: [{ id: "4", messagesAdded: [{ message: { id: "abc" } }] }] }) };
      }
      assert.match(String(url), /format=metadata/);
      assert.equal(String(url).includes("format=full"), false);
      return {
        ok: true, status: 200, text: async () => JSON.stringify(message("abc", { from: "A <a@b.c>", subject: "Hello", snippet: "There" })),
      };
    },
  });
  const polled = await collectAdminMail({ historyId: "3", seen: [] }, client);
  assert.equal(polled.notices[0].subject, "Hello");
  assert.equal(seen.every(call => call.method === "GET" || call.url.includes("oauth2.googleapis.com")), true);
  assert.equal(seen.some(call => /gmail\.googleapis\.com\/.*\/send/.test(call.url)), false);

  const skipped = await runAdminMailAlert({ gmail: () => { const err = new Error("gmail-not-configured"); err.code = "gmail-not-configured"; throw err; } });
  assert.equal(skipped.reason, "not-configured");
});

test("the schedule is declared with the Gmail secrets and does not send mail", () => {
  const src = readFileSync(new URL("../functions/admin-mail-alert.js", import.meta.url), "utf8");
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  assert.match(src, /schedule: "\*\/5 \* \* \* \*"/);
  assert.match(src, /defineSecret\("GMAIL_REFRESH_TOKEN"\)/);
  assert.match(src, /defineSecret\("GMAIL_CLIENT_SECRET"\)/);
  assert.match(src, /admin@callupapp\.com\.au/);
  assert.match(index, /ADMIN_MAIL_ALERT === "true"/);
  assert.match(index, /await import\("\.\/admin-mail-alert\.js"\)/);
  assert.doesNotMatch(index, /export \{ adminMailAlert \} from "\.\/admin-mail-alert\.js"/);
  assert.doesNotMatch(src, /sendViaResend|messages\/send|nodemailer/);
});
