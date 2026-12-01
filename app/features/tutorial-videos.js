// CallUp tutorial videos on YouTube (@callupapp). This is the one list.
// Help and helperAsk both read it. Links open YouTube in a new tab or the
// YouTube app; nothing is embedded, so the app's CSP does not change.
//
// To add a video, add one line to TUTORIAL_VIDEOS:
//   { n: 4, title: "Turn on phone alerts", youtubeId: "XXXXXXXXXXX", audience: "all", keywords: ["alert", "notification"] },
// n         order in the series (shown as "Video 4").
// youtubeId the part after https://youtu.be/
// audience  "all" for everyone, or "office" for admins/managers/supervisors who
//           can see prices. Crew (labourer/operator) never get "office" videos.
// keywords  words or phrases in a question that should point to this video.
// Then copy this file to cloud/functions/shared/tutorial-videos.js
// (cloud/test/bundle.test.js checks the two copies match).

export const TUTORIAL_VIDEOS = Object.freeze([
  { n: 1, title: "Create your CallUp company", youtubeId: "DvWc6O-Keq4", audience: "office", keywords: ["create a company", "create company", "create my company", "create your company", "sign up", "signup", "new company", "set up company", "set up my company", "register", "abn"] },
  { n: 2, title: "Invite your crew", youtubeId: "ftywiJMuqlI", audience: "office", keywords: ["invite", "add staff", "add a person", "add crew", "add my crew", "add team", "team member", "new staff", "crew login", "login for"] },
  { n: 3, title: "Install the app", youtubeId: "KEkXIp8eoyM", audience: "all", keywords: ["install", "download the app", "download callup", "home screen", "get the app", "add to phone", "app on my phone", "desktop app"] },
  { n: 4, title: "Turn on phone alerts", youtubeId: "GvZ84q2Qkmg", audience: "all", keywords: ["notifications", "alerts", "push", "turn on notifications", "mute", "morning job list"] },
  { n: 5, title: "Add a client and book a job", youtubeId: "aJs2Gsunet0", audience: "office", keywords: ["add a client", "add client", "new client", "add a customer", "add customer", "new customer", "book a job", "book job", "booking a job", "create a job", "create job", "creating a job", "add a job", "add job", "new job"] },
  { n: 6, title: "Today and the planner", youtubeId: "jHNTdyxts5U", audience: "all", keywords: ["weekly planner", "the planner", "planner", "dispatch board", "dispatch", "the schedule", "my schedule", "weekly schedule", "today's schedule", "job schedule", "schedule a job", "schedule jobs", "schedule my", "scheduling", "today screen", "today's jobs", "jobs today", "on today", "what's on today", "what is on today", "today", "unallocated", "drag a job"] },
  { n: 7, title: "Start times and who's free", youtubeId: "j7sGIRRXNkA", audience: "office", keywords: ["day view", "start times", "start time", "who's free", "who is free", "capacity", "crew capacity"] },
  { n: 8, title: "Job photos and documents", youtubeId: "K3C_Mi3q8_8", audience: "all", keywords: ["add photos", "job photos", "job documents", "site photos", "office only", "crew can see", "photos", "photo", "documents", "document", "picture"] },
  { n: 9, title: "Email a job to the client", youtubeId: "sQLnh8dBD1s", audience: "all", keywords: ["email a job", "email job", "mail the job", "other mail app", "send the job", "share the job"] },
  { n: 10, title: "Recurring jobs", youtubeId: "bgo_WB5diDU", audience: "office", keywords: ["recurring", "this job repeats", "repeating jobs", "repeating job", "stop this series", "stop a series", "stop the series", "skip this visit"] },
  { n: 11, title: "Live crew map", youtubeId: "jJ2RLxS-QrQ", audience: "office", keywords: ["crew map", "live crew map", "live crew", "who is clocked on", "who's clocked on", "clocked on right now"] },
  { n: 12, title: "Make a guided quote", youtubeId: "JxdJoLF8SzY", audience: "office", keywords: ["quote", "quotes", "guided quote", "pricing", "estimate"] },
].map(v => Object.freeze({ ...v, keywords: Object.freeze([...v.keywords]) })));

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CREW_ROLES = new Set(["labourer", "operator"]);

export function videoUrl(video) {
  const id = video && String(video.youtubeId || "");
  return ID_RE.test(id) ? "https://youtu.be/" + id : "";
}

// ctx: { role, staffRole, canSeeMoney } from the app, or { role, canSeeMoney } from membership.
export function isOfficeViewer(ctx) {
  const role = String((ctx && (ctx.staffRole || ctx.role)) || "");
  if (CREW_ROLES.has(role)) return false;
  return !!(ctx && ctx.canSeeMoney);
}

export function videosFor(ctx = {}) {
  const office = isOfficeViewer(ctx);
  return TUTORIAL_VIDEOS.filter(v => videoUrl(v) && (v.audience === "all" || (office && v.audience === "office")));
}

function normalise(text) {
  return " " + String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
}

// Deterministic: the video whose keywords cover the most characters of the question wins.
// Whole-word matching, so "staff" does not match "staffing" and "abn" does not match "cabnet".
export function matchVideo(question, ctx = {}) {
  const asked = normalise(question);
  if (asked.trim() === "") return null;
  let best = null;
  let score = 0;
  for (const video of videosFor(ctx)) {
    let n = 0;
    for (const word of video.keywords) {
      const w = normalise(word);
      if (w.trim() && asked.includes(w)) n += w.trim().length;
    }
    if (n > score) {
      score = n;
      best = video;
    }
  }
  return best;
}

export function videoById(id, ctx = {}) {
  return videosFor(ctx).find(v => String(v.n) === String(id)) || null;
}

// The short list given to helperAsk's model, already filtered for this viewer.
export function videoListForModel(ctx = {}) {
  return videosFor(ctx).map(v => ({ id: v.n, title: v.title, url: videoUrl(v) }));
}
