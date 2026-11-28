// One pass over the other main app features with the app's write shapes (taken from the passing emulator suites),
// each through the production rules: Take 5, live location, job documents, chat, push tokens, support tickets,
// client error reports, performance settings. Plus a cross-company probe for each.
import { doc, getDoc, getDocs, setDoc, collection, query, where, serverTimestamp } from "../lib/fs.mjs";
import { clientDb } from "../lib/env.mjs";
import { pool } from "../lib/metrics.mjs";
import { THIS_WEEK, jobIdOf, entryIdOf } from "../lib/seed.mjs";

const steps = { stop: true, look: true, assess: true, control: true, proceed: true };
const weights = { hours: 1, money: 1, jobs: 1, prestart: 1, take5: 1, incidents: 1, sick: 1, annual: 0 };
const rid = (p, n) => p + Array.from({ length: n }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

export async function features(S, t, m) {
  await pool(S.companies, t.conc, async co => {
    const other = S.companies.find(x => x.id !== co.id) || co;
    const adm = clientDb(co.adm);
    await m.time("feature.take5Settings", () => setDoc(doc(adm, `take5Settings/${co.id}`), { companyId: co.id, enabled: true, updatedBy: co.adm, updatedAt: serverTimestamp() }));
    await m.time("feature.performanceSettings", () => setDoc(doc(adm, `performanceSettings/${co.id}`), { companyId: co.id, excludeLeaders: true, weights, updatedBy: co.adm, updatedAt: serverTimestamp() }));
    await m.time("attack.crew.readPerformanceSettings", () => getDoc(doc(clientDb(co.staff[0]), `performanceSettings/${co.id}`)), "deny");
    await pool(co.staff.slice(0, Math.min(8, co.staff.length)), 8, async (uid, i) => {
      const d = clientDb(uid);
      await m.time("feature.take5.submit", () => setDoc(doc(d, "take5s", rid("t5", 16)), { companyId: co.id, uid, name: uid, jobId: jobIdOf(co.id, i), jobNo: String(i), day: THIS_WEEK,
        note: "Wet ground. Cones out.", steps, photoPath: "", createdAt: serverTimestamp() }));
      await m.time("feature.pushToken.register", () => setDoc(doc(d, `users/${uid}/fcmTokens/${"a".repeat(29)}${String(i).padStart(3, "0")}`), { token: "fcm-" + "x".repeat(40), companyId: co.id, origin: "https://app.callupapp.com.au", platform: "web", updatedAt: serverTimestamp() }));
      await m.time("feature.chat.staffMessage", () => setDoc(doc(d, `tenants/${co.id}/chats/staff/messages/${rid("m", 15)}`), { senderUid: uid, senderName: uid, text: "On site now", createdAt: serverTimestamp() }));
      await m.time("attack.chat.otherCompanyThread", () => setDoc(doc(d, `tenants/${other.id}/chats/staff/messages/${rid("m", 15)}`), { senderUid: uid, senderName: uid, text: "hi", createdAt: serverTimestamp() }), "deny");
      await m.time("attack.liveLocation.otherCompany", () => setDoc(doc(d, `companies/${other.id}/liveLocations/${uid}`), { uid, name: uid, companyId: other.id, clockedOn: true, sharing: "off",
        updatedAt: serverTimestamp(), weekStart: THIS_WEEK, entryId: entryIdOf(uid, THIS_WEEK) }), "deny");
      await m.time("feature.clientError.report", () => setDoc(doc(d, `companies/${co.id}/clientErrors/${rid("err", 12)}`), { createdAt: serverTimestamp(), uid, role: "operator",
        appVersion: "callup-shell-v168-profile-lock", swVersion: "callup-shell-v168-profile-lock", screen: "/app/ hours", message: "stress", stack: "stress", userAgent: "stress", online: true }));
    });
    await m.time("feature.liveLocation.adminMap", () => getDocs(query(collection(adm, `companies/${co.id}/liveLocations`), where("companyId", "==", co.id))));
    await m.time("attack.liveLocation.crewMap", () => getDocs(query(collection(clientDb(co.staff[0]), `companies/${co.id}/liveLocations`), where("companyId", "==", co.id))), "deny");
    await m.time("feature.chat.readStaffThread", () => getDocs(collection(clientDb(co.staff[1]), `tenants/${co.id}/chats/staff/messages`)));
    // Job documents: office adds a crew-visible plan and an office-only invoice. Crew see only the plan.
    const jobId = jobIdOf(co.id, 0), crewDoc = rid("d", 15), officeDoc = rid("d", 15);
    const body = (id, visibility, name) => ({ companyId: co.id, tenantId: co.id, jobId, name, fileName: "plan.pdf", contentType: "application/pdf", size: 4, visibility,
      storagePath: `tenants/${co.id}/jobs/${jobId}/documents/${id}`, uploaderUid: co.sup, uploaderName: "Sup", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    await m.time("feature.jobDocument.add", () => setDoc(doc(clientDb(co.sup), `jobs/${jobId}/documents/${crewDoc}`), body(crewDoc, "crew", "Site plan")));
    await m.time("feature.jobDocument.add", () => setDoc(doc(clientDb(co.sup), `jobs/${jobId}/documents/${officeDoc}`), body(officeDoc, "office", "Invoice 12")));
    await m.time("feature.jobDocument.crewReadPlan", () => getDoc(doc(clientDb(co.staff[0]), `jobs/${jobId}/documents/${crewDoc}`)));
    await m.time("attack.jobDocument.crewReadOfficeOnly", () => getDoc(doc(clientDb(co.staff[0]), `jobs/${jobId}/documents/${officeDoc}`)), "deny");
    await m.time("attack.jobDocument.otherCompanyRead", () => getDoc(doc(clientDb(other.adm), `jobs/${jobId}/documents/${crewDoc}`)), "deny");
    // Support ticket from crew.
    await m.time("feature.supportTicket.create", () => setDoc(doc(clientDb(co.staff[0]), `supportTickets/${rid("S", 19)}`), { subject: "Map pin missing", description: "Stress ticket", uid: co.staff[0], name: "Crew",
      email: "callup932+ticket@gmail.com", role: "operator", companyId: co.id, companyName: "Stress", appVersion: "callup-shell-v168-profile-lock", swVersion: "callup-shell-v168-profile-lock",
      userAgent: "stress", page: "/app/ more", createdAt: serverTimestamp(), status: "open", screenshotPath: "" }));
    await m.time("attack.supportTicket.listAll", () => getDocs(collection(clientDb(co.adm), "supportTickets")), "deny");
  });
}
