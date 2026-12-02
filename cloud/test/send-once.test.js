// F1 (stress test 28 Nov 2026): two quick taps on Send emailed the customer twice. Quotes and certificates now claim
// a send-once key first and pass a Resend Idempotency-Key. No network: sends are recorded in memory.
import test from "node:test";
import assert from "node:assert/strict";
import { decideClaim, memorySendOnce, sendOnceKey, SEND_ONCE_WINDOW_MS, SEND_ONCE_LEASE_MS, stableJson } from "../functions/shared/send-once.js";
import { sendCustomerQuoteWork, quoteContent } from "../functions/quote-public.js";
import { sendCertificateWork } from "../functions/certificate-email.js";

test("decideClaim: new, in flight, just sent, stale lease, resend after the window, after a failure", () => {
  const now = 1_000_000_000;
  assert.equal(decideClaim(null, now).action, "send");
  assert.deepEqual(decideClaim({ state: "sending", nonce: "n1", atMs: now - 5000 }, now), { action: "duplicate", reason: "in-flight" });
  assert.deepEqual(decideClaim({ state: "sent", nonce: "n1", atMs: now - 5000 }, now), { action: "duplicate", reason: "just-sent" });
  const stale = decideClaim({ state: "sending", nonce: "n1", atMs: now - SEND_ONCE_LEASE_MS - 1 }, now);
  assert.equal(stale.action, "send"); assert.equal(stale.nonce, "n1", "a crashed send is retried with the same Idempotency-Key");
  const resend = decideClaim({ state: "sent", nonce: "n1", atMs: now - SEND_ONCE_WINDOW_MS - 1 }, now);
  assert.equal(resend.action, "send"); assert.equal(resend.nonce, undefined, "a deliberate resend gets a new key");
});

test("sendOnceKey is stable across key order and differs by recipient", () => {
  assert.equal(stableJson({ b: 1, a: [2, { d: 1, c: 2 }] }), stableJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
  assert.equal(sendOnceKey("quote", ["q1", "a@x.com", { x: 1 }]), sendOnceKey("quote", ["q1", "a@x.com", { x: 1 }]));
  assert.notEqual(sendOnceKey("quote", ["q1", "a@x.com", {}]), sendOnceKey("quote", ["q1", "b@x.com", {}]));
  assert.match(sendOnceKey("quote", ["q1"]), /^quote-[0-9a-f]{40}$/);
});

test("quoteContent ignores the link token and timestamps the send itself changes", () => {
  const q = { client: "C", lines: [{ rate: 1 }], totalInc: 10 };
  assert.deepEqual(quoteContent({ ...q, publicToken: "t".repeat(40), updatedAt: 5, customerAccepted: { name: "x" } }), quoteContent(q));
  assert.notDeepEqual(quoteContent({ ...q, totalInc: 11 }), quoteContent(q));
});

function quoteDeps(sent, { fail = false, once, store } = {}) {
  const quotes = store || new Map([["q1", { id: "q1", companyId: "bravo", tenantId: "bravo", client: "Casey", lines: [{ item: "Bobcat", hours: 4, rate: 120 }], totalInc: 528 }]]);
  return {
    env: { INVITE_EMAIL_ENABLED: "true" }, allowLiveMail: true,
    loadQuote: async id => quotes.get(id) ? { ...quotes.get(id) } : null,
    loadProfile: async () => ({ role: "admin", companyId: "bravo", tenantId: "bravo" }),
    loadCompany: async () => ({ name: "Bravo Earthworks", email: "office@bravo.test" }),
    saveToken: async (id, token) => { await new Promise(r => setTimeout(r, 5)); quotes.set(id, { ...quotes.get(id), publicToken: token }); },
    send: async (payload, key) => { await new Promise(r => setTimeout(r, 10)); sent.push({ to: payload.to, key }); return fail ? { ok: false } : { ok: true, id: "em_" + sent.length }; },
    sendOnce: once,
  };
}

test("quote: two quick taps send one email with an Idempotency-Key, and mint one link", async () => {
  const sent = [], once = memorySendOnce(), store = new Map([["q1", { id: "q1", companyId: "bravo", tenantId: "bravo", client: "Casey", lines: [], totalInc: 528 }]]);
  const args = { uid: "adm", quoteId: "q1", to: "Casey@Example.com", origin: "https://callupapp.com.au" };
  const [a, b] = await Promise.all([sendCustomerQuoteWork(args, quoteDeps(sent, { once, store })), sendCustomerQuoteWork(args, quoteDeps(sent, { once, store }))]);
  assert.equal(a.ok, true); assert.equal(b.ok, true);
  assert.equal(sent.length, 1, "one customer email");
  assert.equal([a, b].filter(r => r.duplicate).length, 1);
  assert.match(sent[0].key, /^quote-[0-9a-f]{40}:[0-9a-f]{18}$/);
  // A third tap a moment later is still the same send.
  const c = await sendCustomerQuoteWork(args, quoteDeps(sent, { once, store }));
  assert.equal(c.duplicate, true); assert.equal(sent.length, 1);
  assert.ok(store.get("q1").publicToken, "the link token was saved once");
});

test("quote: a failed send releases the claim so the next tap sends", async () => {
  const sent = [], once = memorySendOnce();
  const args = { uid: "adm", quoteId: "q1", to: "casey@example.com" };
  const bad = await sendCustomerQuoteWork(args, quoteDeps(sent, { once, fail: true }));
  assert.equal(bad.ok, false);
  const good = await sendCustomerQuoteWork(args, quoteDeps(sent, { once }));
  assert.equal(good.ok, true); assert.notEqual(good.duplicate, true);
  assert.equal(sent.length, 2);
});

test("quote: a deliberate resend after the window, or to another address, goes out", async () => {
  let now = 1_000_000;
  const sent = [], once = memorySendOnce(() => now);
  await sendCustomerQuoteWork({ uid: "adm", quoteId: "q1", to: "casey@example.com" }, quoteDeps(sent, { once }));
  await sendCustomerQuoteWork({ uid: "adm", quoteId: "q1", to: "other@example.com" }, quoteDeps(sent, { once }));
  assert.equal(sent.length, 2);
  now += SEND_ONCE_WINDOW_MS + 1;
  await sendCustomerQuoteWork({ uid: "adm", quoteId: "q1", to: "casey@example.com" }, quoteDeps(sent, { once }));
  assert.equal(sent.length, 3);
  assert.notEqual(sent[0].key, sent[2].key, "a resend uses a new Idempotency-Key");
});

test("quote: crew still cannot send, and nothing is claimed for them", async () => {
  const sent = [], once = memorySendOnce();
  const deps = { ...quoteDeps(sent, { once }), loadProfile: async () => ({ role: "operator", companyId: "bravo" }) };
  const r = await sendCustomerQuoteWork({ uid: "op", quoteId: "q1", to: "casey@example.com" }, deps);
  assert.equal(r.ok, false); assert.equal(r.code, "permission-denied");
  assert.equal(once.store.size, 0); assert.equal(sent.length, 0);
});

function certDeps(sent, once, { fail = false } = {}) {
  return {
    env: { INVITE_EMAIL_ENABLED: "true" }, allowLiveMail: true, job: { client: "Pest Client", address: "1 Example Rd" }, jobId: "j1",
    loadProfile: async () => ({ role: "admin", companyId: "bright", tenantId: "bright" }),
    loadCompany: async () => ({ name: "Bright Pest", trades: ["pest-control"], email: "office@bright.test" }),
    loadTrades: async () => ({ trades: ["pest-control"] }),
    send: async (payload, key) => { await new Promise(r => setTimeout(r, 10)); sent.push({ to: payload.to, key }); return fail ? { ok: false } : { ok: true, id: "em" }; },
    sendOnce: once,
  };
}

test("certificate: two quick taps send one email; a different PDF is a new email", async () => {
  const sent = [], once = memorySendOnce();
  const pdf = Buffer.from("%PDF-1.4 one").toString("base64");
  const args = { uid: "adm", to: "customer@example.com", fileName: "Certificate.pdf", pdfBase64: pdf, companyId: "bright" };
  const [a, b] = await Promise.all([sendCertificateWork(args, certDeps(sent, once)), sendCertificateWork(args, certDeps(sent, once))]);
  assert.equal(a.ok && b.ok, true);
  assert.equal(sent.length, 1);
  assert.match(sent[0].key, /^cert-[0-9a-f]{40}:/);
  await sendCertificateWork({ ...args, pdfBase64: Buffer.from("%PDF-1.4 two").toString("base64") }, certDeps(sent, once));
  assert.equal(sent.length, 2);
});

test("quote and certificate sends are logged on the job, money quotes stay off the crew log", async () => {
  const quoteLog = [];
  const once = memorySendOnce();
  const store = new Map([["q1", {
    id: "q1", companyId: "bravo", tenantId: "bravo", client: "Casey", sourceJobId: "jobQuote1",
    lines: [{ item: "Bobcat", hours: 4, rate: 120 }], totalInc: 528,
  }]]);
  const deps = quoteDeps([], { once, store });
  deps.loadProfile = async () => ({ role: "admin", companyId: "bravo", tenantId: "bravo", name: "Bea" });
  deps.recordJobEmail = async row => { quoteLog.push(row); };
  const sent = await sendCustomerQuoteWork({ uid: "adm", quoteId: "q1", to: "casey@example.com", origin: "https://callupapp.com.au" }, deps);
  assert.equal(sent.ok, true);
  assert.equal(quoteLog.length, 1);
  assert.equal(quoteLog[0].jobId, "jobQuote1");
  assert.equal(quoteLog[0].money, true);
  assert.equal(quoteLog[0].entry.kind, "quote");
  assert.equal(quoteLog[0].entry.status, "sent");
  assert.equal(quoteLog[0].entry.sentByName, "Bea");
  assert.doesNotMatch(quoteLog[0].entry.subject, /\$/);

  const held = [];
  const heldDeps = quoteDeps([], { once: memorySendOnce(), store });
  heldDeps.env = {};
  heldDeps.allowLiveMail = false;
  heldDeps.recordJobEmail = async row => { held.push(row); };
  const quiet = await sendCustomerQuoteWork({ uid: "adm", quoteId: "q1", to: "casey@example.com" }, heldDeps);
  assert.equal(quiet.held, true);
  assert.equal(held.length, 0);

  const certLog = [];
  const cert = certDeps([], memorySendOnce());
  cert.loadProfile = async () => ({ role: "admin", companyId: "bright", tenantId: "bright", name: "Pat" });
  cert.recordJobEmail = async row => { certLog.push(row); };
  const pdf = Buffer.from("%PDF-1.4 cert").toString("base64");
  const ok = await sendCertificateWork({ uid: "adm", to: "customer@example.com", fileName: "Certificate.pdf", pdfBase64: pdf, companyId: "bright" }, cert);
  assert.equal(ok.ok, true);
  assert.equal(certLog.length, 1);
  assert.equal(certLog[0].money, false);
  assert.equal(certLog[0].entry.kind, "certificate");
  assert.equal(certLog[0].entry.status, "sent");
  assert.equal(certLog[0].jobId, "j1");
  assert.equal(certLog[0].entry.sentByName, "Pat");
});

test("certificate: a failed send can be retried at once", async () => {
  const sent = [], once = memorySendOnce();
  const args = { uid: "adm", to: "customer@example.com", fileName: "Certificate.pdf", pdfBase64: "JVBERi0=", companyId: "bright" };
  assert.equal((await sendCertificateWork(args, certDeps(sent, once, { fail: true }))).ok, false);
  assert.equal((await sendCertificateWork(args, certDeps(sent, once))).ok, true);
  assert.equal(sent.length, 2);
});
