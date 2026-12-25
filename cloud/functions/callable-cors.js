// Browser origins that may call CallUp HTTPS functions. cors: true reflects any
// Origin, so a third-party page could invoke signed-in callables.
export const CALLABLE_CORS = Object.freeze([
  "https://app.callupapp.com.au",
  "https://callupapp.web.app",
  "https://jobs.heartwoodew.com",
  "https://heartwood-9f37f.web.app",
  "https://heartwood-9f37f.firebaseapp.com",
  "http://localhost:5000",
  "http://localhost:5173",
  "http://localhost:8080",
  "http://127.0.0.1:5000",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:8080",
]);

const hits = new Map();

export function clientIp(request) {
  const raw = request && request.rawRequest;
  const forwarded = raw && raw.headers && (raw.headers["x-forwarded-for"] || raw.headers["X-Forwarded-For"]);
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim().slice(0, 80);
  return String((raw && (raw.ip || raw.socket && raw.socket.remoteAddress)) || "unknown").slice(0, 80);
}

// Best-effort per-instance limit. Cloud Functions can scale out, so this is
// abuse friction, not a global quota.
export function allowRate(key, { limit = 20, windowMs = 10 * 60 * 1000, now = Date.now() } = {}) {
  const id = String(key || "unknown");
  const row = hits.get(id);
  if (!row || now - row.start >= windowMs) {
    hits.set(id, { start: now, n: 1 });
    return true;
  }
  if (row.n >= limit) return false;
  row.n += 1;
  return true;
}

export function resetRateLimitForTests() {
  hits.clear();
}
