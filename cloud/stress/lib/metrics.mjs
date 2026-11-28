// Latency and outcome recorder. Outcomes:
//   ok                 the call did what the scenario expected
//   denied-expected    a probe the rules should refuse was refused
//   denied-unexpected  a legitimate app write/read was refused (bug or harness shape drift)
//   allowed-unexpected an attack probe succeeded (security finding)
//   aborted            a transaction gave up after contention (ABORTED / failed-precondition / too much contention)
//   error              anything else (timeouts, emulator errors)
export class Metrics {
  constructor() { this.ops = new Map(); this.notes = []; this.integrity = []; this.samples = new Map(); }
  op(name) {
    if (!this.ops.has(name)) this.ops.set(name, { n: 0, lat: [], outcomes: {}, errors: {} });
    return this.ops.get(name);
  }
  add(name, ms, outcome, err) {
    const o = this.op(name);
    o.n++; o.lat.push(ms); o.outcomes[outcome] = (o.outcomes[outcome] || 0) + 1;
    if (err && outcome !== "denied-expected") {
      const key = String(err.code || "") + " " + String(err.message || err).replace(/\s+/g, " ").slice(0, 160);
      o.errors[key] = (o.errors[key] || 0) + 1;
      const s = this.samples.get(name) || [];
      if (s.length < 3) s.push(key); this.samples.set(name, s);
    }
  }
  // Time one call. expect: "ok" (should succeed) or "deny" (should be refused).
  async time(name, fn, expect = "ok") {
    const t0 = performance.now();
    const limit = Number(process.env.STRESS_OP_TIMEOUT_MS || 30000);
    let timer;
    try {
      const v = await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error(`timed out after ${limit} ms`), { code: "stress-timeout" })), limit); })]);
      clearTimeout(timer);
      this.add(name, performance.now() - t0, expect === "ok" ? "ok" : "allowed-unexpected");
      return { ok: true, v };
    } catch (e) {
      clearTimeout(timer);
      const ms = performance.now() - t0;
      const msg = String(e && e.message || e);
      const denied = e && (e.code === "permission-denied" || e.code === "storage/unauthorized" || /PERMISSION_DENIED|permission-denied|does not have permission|storage\/unauthorized/i.test(msg));
      const aborted = e && (e.code === "aborted" || /ABORTED|contention|too much contention|failed-precondition.*transaction/i.test(msg));
      const cap = /maximum of 1000 expressions/.test(msg);
      // A refusal caused by the rules 1000-expression cap on a call that should succeed is tracked on its own:
      // it is a rules-cost problem (often data or contention dependent), not a plain permission bug.
      const outcome = e && e.code === "stress-timeout" ? "timeout"
        : denied ? (expect === "deny" ? "denied-expected" : cap ? "denied-exprcap" : "denied-unexpected") : aborted ? "aborted" : "error";
      this.add(name, ms, outcome, e);
      return { ok: false, e, outcome };
    }
  }
  note(s) { this.notes.push(s); }
  check(name, pass, detail = "") { this.integrity.push({ name, pass: !!pass, detail: String(detail).slice(0, 400) }); }
  summary() {
    const out = {};
    for (const [name, o] of this.ops) {
      const s = [...o.lat].sort((a, b) => a - b);
      const q = p => s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10 : 0;
      const bad = (o.outcomes["denied-unexpected"] || 0) + (o.outcomes["denied-exprcap"] || 0) + (o.outcomes["allowed-unexpected"] || 0) + (o.outcomes.error || 0) + (o.outcomes.timeout || 0);
      out[name] = { n: o.n, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1), outcomes: o.outcomes, errorRate: o.n ? Math.round(bad / o.n * 10000) / 100 : 0,
        errors: Object.fromEntries(Object.entries(o.errors).slice(0, 5)) };
    }
    return out;
  }
}

// Run tasks with at most `limit` in flight.
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  });
  await Promise.all(workers);
  return out;
}
