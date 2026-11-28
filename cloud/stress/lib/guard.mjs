// Safety guard for the stress and coverage harness. Imported first by run.mjs.
// 1. Refuses to run unless every Firebase service points at a local emulator and the project id is demo-*.
// 2. Blocks every outbound socket that is not loopback (net/tls/http/https/http2/fetch), so no code path can
//    reach Resend, Stripe, FCM, Google APIs, Vertex, Xero or production Firebase.
// 3. Serves canned replies for the externals the functions call (Resend, Stripe, FCM, OAuth) and records
//    every attempt, so the report can count "would have sent" mail and duplicate sends.
// Never logs request headers or bodies that could carry keys. The stub keys set below are fake strings.
import net from "node:net";
import tls from "node:tls";
import http from "node:http";
import https from "node:https";
import http2 from "node:http2";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

const LOOP = new Set(["127.0.0.1", "localhost", "::1", "0.0.0.0"]);
export const PROJECT = process.env.STRESS_PROJECT || "demo-callup";

export function assertLocalOnly() {
  if (!/^demo-/.test(PROJECT)) throw new Error("stress: project id must start with demo-");
  const need = { FIRESTORE_EMULATOR_HOST: true, FIREBASE_AUTH_EMULATOR_HOST: true, FIREBASE_STORAGE_EMULATOR_HOST: true };
  for (const k of Object.keys(need)) {
    const v = String(process.env[k] || "");
    const host = v.replace(/^https?:\/\//, "").split(":")[0];
    if (!v || !LOOP.has(host)) throw new Error(`stress: ${k} must point at a local emulator (got ${v ? "non-local" : "nothing"}). Run through npm run stress.`);
  }
  for (const k of ["GCLOUD_PROJECT", "GOOGLE_CLOUD_PROJECT", "FIREBASE_PROJECT"]) {
    if (process.env[k] && !/^demo-/.test(process.env[k])) throw new Error(`stress: ${k} is not a demo project`);
  }
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  process.env.GCLOUD_PROJECT = PROJECT;
  process.env.GOOGLE_CLOUD_PROJECT = PROJECT;
  process.env.STORAGE_EMULATOR_HOST = process.env.STORAGE_EMULATOR_HOST || "http://" + process.env.FIREBASE_STORAGE_EMULATOR_HOST.replace(/^https?:\/\//, "");
  process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: PROJECT, storageBucket: PROJECT + ".appspot.com" });
}

// Fake configuration for the functions. Mail is "on" but only to callup932+ and every send hits the stub below.
export function stubEnv() {
  Object.assign(process.env, {
    INVITE_EMAIL_ENABLED: "true",
    INVITE_EMAIL_ALLOW_TO: "callup932+",
    RESEND_API_KEY: "re_stub_not_a_real_key",
    RESEND_INBOUND_WEBHOOK_SECRET: "whsec_" + Buffer.from("stress-inbound-secret-0123456789").toString("base64"),
    STRIPE_MODE: "test",
    STRIPE_SECRET_KEY: "sk_test_stubnotarealkey000000000000",
    STRIPE_WEBHOOK_SECRET: "whsec_stress_stub",
    HELPER_ENABLED: "false",
    GMAIL_INTAKE_ENABLED: "false",
    PAUSE_DELETE_DRY_RUN: "true",
    RETENTION_SCHEDULING_APPROVED: "false",
    RETENTION_PURGE_ENABLED: "false",
    FUNCTIONS_EMULATOR: "true",
  });
  delete process.env.NODE_TEST_CONTEXT;
}

export const calls = { resend: [], stripe: [], fcm: [], blocked: [], oauth: 0 };
let resendSeq = 0;
const resendKeys = new Map();

function hostOf(h) { return String(h || "").replace(/^\[|\]$/g, "").toLowerCase(); }
function isLoop(h) { const x = hostOf(h); return !x || LOOP.has(x); }
function block(where, host) {
  calls.blocked.push({ where, host: hostOf(host), at: Date.now() });
  const e = new Error(`stress guard: blocked outbound ${where} to ${hostOf(host)}`);
  e.code = "ECONNREFUSED";
  return e;
}

function stripeReply(method, path) {
  const id = n => `${n}_stress${Math.random().toString(36).slice(2, 10)}`;
  if (/\/v1\/checkout\/sessions/.test(path)) return { id: id("cs"), object: "checkout.session", url: "https://checkout.stripe.test/stub" };
  if (/\/v1\/billing_portal\/sessions/.test(path)) return { id: id("bps"), object: "billing_portal.session", url: "https://billing.stripe.test/stub" };
  if (/\/v1\/customers/.test(path)) return { id: id("cus"), object: "customer" };
  if (/\/v1\/coupons/.test(path)) return { id: "callup-referral", object: "coupon", percent_off: 100 };
  if (/\/v1\/subscriptions/.test(path)) return { id: id("sub"), object: "subscription", status: method === "DELETE" ? "canceled" : "active",
    items: { data: [{ id: id("si"), price: { id: "price_stub" }, quantity: 1 }] } };
  if (/\/v1\/subscription_items/.test(path)) return { id: id("si"), object: "subscription_item", quantity: 1 };
  return { id: id("obj"), object: "unknown" };
}

function fakeRequest(opts, cb, reply) {
  const req = new EventEmitter();
  const chunks = [];
  req.write = c => { if (c) chunks.push(Buffer.from(c)); return true; };
  req.setHeader = () => {}; req.getHeader = () => undefined; req.removeHeader = () => {};
  req.setTimeout = () => req; req.setNoDelay = () => {}; req.setSocketKeepAlive = () => {};
  req.destroy = () => {}; req.abort = () => {}; req.flushHeaders = () => {};
  req.end = c => {
    if (c) chunks.push(Buffer.from(c));
    setImmediate(() => {
      const { status, body } = reply(Buffer.concat(chunks).toString("utf8"));
      const res = new PassThrough();
      res.statusCode = status; res.headers = { "content-type": "application/json", "request-id": "req_stress" };
      res.setEncoding = PassThrough.prototype.setEncoding.bind(res);
      if (cb) cb(res);
      req.emit("response", res);
      res.end(JSON.stringify(body));
    });
    return req;
  };
  setImmediate(() => req.emit("socket", Object.assign(new EventEmitter(), { connecting: false, setTimeout() {}, setNoDelay() {}, setKeepAlive() {} })));
  return req;
}

function parseArgs(a, b, c) {
  let opts = {}, cb;
  if (typeof a === "string" || a instanceof URL) { const u = new URL(String(a)); opts = { hostname: u.hostname, path: u.pathname + u.search, method: "GET" }; if (typeof b === "function") cb = b; else { Object.assign(opts, b || {}); cb = c; } }
  else { opts = a || {}; cb = b; }
  return { opts, cb, host: hostOf(opts.hostname || opts.host), method: String(opts.method || "GET").toUpperCase(), path: String(opts.path || "/") };
}

export function installNetworkGuard() {
  const realHttps = https.request, realHttp = http.request;
  const wrap = (real, scheme) => function (a, b, c) {
    const { opts, cb, host, method, path } = parseArgs(a, b, c);
    if (isLoop(host)) return real.call(this, a, b, c);
    if (host === "api.stripe.com") {
      calls.stripe.push({ method, path: path.split("?")[0], at: Date.now() });
      return fakeRequest(opts, cb, () => ({ status: 200, body: stripeReply(method, path) }));
    }
    if (host === "oauth2.googleapis.com" || host === "metadata.google.internal" || host === "169.254.169.254") {
      calls.oauth++;
      return fakeRequest(opts, cb, () => ({ status: 200, body: { access_token: "stub-access", expires_in: 3600, token_type: "Bearer" } }));
    }
    const e = block(scheme, host);
    const req = new EventEmitter();
    Object.assign(req, { write() {}, end() { setImmediate(() => req.emit("error", e)); return req; }, setTimeout() { return req; }, destroy() {}, abort() {}, setHeader() {}, on: req.on.bind(req) });
    return req;
  };
  https.request = wrap(realHttps, "https");
  https.get = (a, b, c) => { const r = https.request(a, b, c); r.end(); return r; };
  http.request = wrap(realHttp, "http");
  http.get = (a, b, c) => { const r = http.request(a, b, c); r.end(); return r; };

  const realH2 = http2.connect;
  http2.connect = function (authority, ...rest) {
    const u = new URL(String(authority).includes("://") ? String(authority) : "https://" + authority);
    if (isLoop(u.hostname)) return realH2.call(this, authority, ...rest);
    throw block("http2", u.hostname);
  };
  const realNet = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const o = typeof args[0] === "object" && args[0] !== null ? args[0] : { port: args[0], host: typeof args[1] === "string" ? args[1] : "localhost" };
    if (o.path || isLoop(o.host || "localhost")) return realNet.apply(this, args);
    const e = block("net", o.host);
    setImmediate(() => this.destroy(e));
    return this;
  };
  const realTls = tls.connect;
  tls.connect = function (...args) {
    const o = typeof args[0] === "object" ? args[0] : { host: args[1] };
    if (isLoop(o.host || o.servername || "localhost")) return realTls.apply(this, args);
    throw block("tls", o.host || o.servername);
  };

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
    if (isLoop(url.hostname)) return realFetch(input, init);
    if (url.hostname === "api.resend.com") {
      const h = init.headers || {};
      const key = h["Idempotency-Key"] || h["idempotency-key"] || "";
      let body = {};
      try { body = JSON.parse(String(init.body || "{}")); } catch { /* ignore */ }
      const to = Array.isArray(body.to) ? body.to : [body.to];
      // Resend semantics: the same Idempotency-Key within 24h returns the first message and does not send again.
      const dupOfKey = key && resendKeys.has(key);
      const id = dupOfKey ? resendKeys.get(key) : `stress_msg_${++resendSeq}`;
      if (key && !dupOfKey) resendKeys.set(key, id);
      calls.resend.push({ key, to, subject: String(body.subject || "").slice(0, 120), at: Date.now(), replayedByKey: !!dupOfKey,
        attachments: Array.isArray(body.attachments) ? body.attachments.length : 0 });
      // Failure injection: every Nth first-time send returns a 500 (deterministic, so every run exercises the retry path).
      const every = Number(process.env.STRESS_RESEND_FAIL_EVERY || 0);
      if (every > 0 && !dupOfKey && resendSeq % every === 0) {
        if (key) resendKeys.delete(key);
        calls.resend[calls.resend.length - 1].failed = true;
        return new Response(JSON.stringify({ message: "stub 500" }), { status: 500, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ id }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.hostname === "fcm.googleapis.com") {
      calls.fcm.push({ path: url.pathname, at: Date.now() });
      return new Response(JSON.stringify({ name: "projects/stub/messages/1" }), { status: 200 });
    }
    throw block("fetch", url.hostname);
  };
}

// Push: firebase-admin messaging talks HTTP/2 to FCM. Replace the Messaging methods with recorders.
export function stubMessaging(messagingInstance) {
  const proto = Object.getPrototypeOf(messagingInstance);
  const rec = (kind, n) => { for (let i = 0; i < n; i++) calls.fcm.push({ kind, at: Date.now() }); };
  proto.send = async () => { rec("send", 1); return "projects/stub/messages/1"; };
  proto.sendEach = async msgs => { rec("sendEach", msgs.length); return { successCount: msgs.length, failureCount: 0, responses: msgs.map(() => ({ success: true, messageId: "stub" })) }; };
  proto.sendEachForMulticast = async m => { const n = (m.tokens || []).length; rec("multicast", n); return { successCount: n, failureCount: 0, responses: (m.tokens || []).map(() => ({ success: true, messageId: "stub" })) }; };
  proto.sendMulticast = proto.sendEachForMulticast;
  proto.sendAll = proto.sendEach;
}
