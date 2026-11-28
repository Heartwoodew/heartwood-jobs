// firebase/firestore with server-only reads. The client SDK's getDocs/getDoc silently fall back to an empty
// cache when its stream to the emulator stalls (~10 s "could not reach backend"), which would turn an emulator
// hiccup into a false "admin sees 0 timesheets". These wrappers always read from the server, give each attempt
// STRESS_READ_ATTEMPT_MS (default 12 s) and retry a stalled read up to twice. Rule denials are never retried.
// Every stall is counted in readStalls so REPORT.md shows how often the emulator hiccuped.
import * as F from "firebase/firestore";
export * from "firebase/firestore";

const ATTEMPT_MS = Number(process.env.STRESS_READ_ATTEMPT_MS || 12000);
export const readStalls = { count: 0, recovered: 0 };

async function serverRead(fn, ...args) {
  for (let attempt = 0; ; attempt++) {
    let timer;
    try {
      const v = await Promise.race([fn(...args), new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error("read stalled"), { code: "stress-read-stall" })), ATTEMPT_MS); })]);
      if (attempt) readStalls.recovered++;
      return v;
    } catch (e) {
      const transient = e && (e.code === "stress-read-stall" || e.code === "unavailable" || e.code === "deadline-exceeded");
      if (!transient || attempt >= 2) throw e;
      readStalls.count++;
    } finally { clearTimeout(timer); }
  }
}
export const getDocs = q => serverRead(F.getDocsFromServer, q);
export const getDoc = r => serverRead(F.getDocFromServer, r);
export const getCountFromServer = q => serverRead(F.getCountFromServer, q);
