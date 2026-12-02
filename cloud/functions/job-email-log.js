// Writes one emailsSent entry after a provider accepts or rejects a job email.
// Money kinds go to jobMoney so assigned crew never read the subject. Admin SDK only.
import { FieldValue } from "firebase-admin/firestore";
import { emailIsMoney } from "./shared/job-emails.js";

export async function persistJobEmail(db, { jobId, companyId, entry, money } = {}) {
  const id = String(jobId || "").trim();
  if (!db || !id || !entry || entry.type !== "email") return { ok: false, reason: "missing" };
  const onMoney = money === true || emailIsMoney(entry);
  const ref = onMoney ? db.collection("jobMoney").doc(id) : db.collection("jobs").doc(id);
  const patch = {
    emailsSent: FieldValue.arrayUnion(entry),
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (onMoney) {
    const company = String(companyId || "heartwood") || "heartwood";
    patch.jobId = id;
    patch.companyId = company;
    if (company !== "heartwood") patch.tenantId = company;
  } else if (entry.sentBy) {
    patch.updatedBy = entry.sentBy;
  }
  await ref.set(patch, { merge: true });
  return { ok: true, money: onMoney };
}
