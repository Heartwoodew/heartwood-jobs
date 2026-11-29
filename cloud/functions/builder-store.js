// Firestore reads for builder and hipages pickup (Admin SDK, Heartwood only).
// The rules in shared/builder-mail.js decide what to do. This file only fetches.
import { HEARTWOOD_COMPANY, leadRowOf, normPhone, poBase } from "./shared/builder-mail.js";

const isHeartwood = data => String((data && (data.companyId || data.tenantId)) || HEARTWOOD_COMPANY) === HEARTWOOD_COMPANY;
const rowOf = doc => ({ id: doc.id, data: doc.data() });

function dayString(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function createBuilderStore(db, { now = () => Date.now(), windowDays = 120 } = {}) {
  const jobs = db.collection("jobs");
  const mail = db.collection("companies").doc(HEARTWOOD_COMPANY).collection("builderMail");
  let recent = null;
  async function recentJobs() {
    if (recent) return recent;
    const from = dayString(now() - windowDays * 86400000);
    const snap = await jobs.where("date", ">=", from).limit(3000).get();
    recent = snap.docs.map(rowOf).filter(row => isHeartwood(row.data));
    return recent;
  }
  return {
    recentJobs,
    async jobsByPo(keys) {
      const out = [];
      for (const key of keys) {
        const snap = await jobs.where("po", ">=", key).where("po", "<=", key + "\uf8ff").limit(50).get();
        for (const doc of snap.docs) {
          const row = rowOf(doc);
          if (isHeartwood(row.data) && poBase(row.data.po) === key) out.push(row);
        }
      }
      return out;
    },
    async hipagesLeads({ postcode }) {
      const snap = await mail.where("hpType", "==", "lead").where("hpPostcode", "==", postcode).limit(200).get();
      return snap.docs.map(doc => leadRowOf(doc.data()));
    },
    async hipagesMessages({ first }) {
      if (!first) return [];
      const snap = await mail.where("hpType", "==", "message").where("hpFirst", "==", first).limit(200).get();
      return snap.docs.map(doc => leadRowOf(doc.data()));
    },
    async hipagesJobs() {
      const snap = await jobs.where("source", "==", "hipages").limit(500).get();
      return snap.docs.map(rowOf).filter(row => isHeartwood(row.data));
    },
    // Same test as the old box sync: the customer's phone on any Heartwood job.
    async phoneJob(phone) {
      const direct = await jobs.where("contactPhone", "==", phone).limit(5).get();
      for (const doc of direct.docs) if (isHeartwood(doc.data())) return doc.id;
      for (const row of await recentJobs()) {
        const found = JSON.stringify(row.data, (_k, v) => (v && typeof v.toDate === "function" ? "" : v)).match(/(?:\+?61|0)[\d\s]{8,12}/g) || [];
        if (found.some(p => normPhone(p) === phone)) return row.id;
      }
      return "";
    },
  };
}
