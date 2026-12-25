import { deviceOnline, needsSignal } from "./offline.js";
import { isOfficeViewer, matchVideo, videoById, videoUrl, videosFor } from "./tutorial-videos.js";
import { asksAboutRain, rainHelpText } from "./site-weather.js";

// Basic in-app Help for every CallUp company and every role.
// Answers come from this knowledge list. helperAsk is tried only when a caller
// is passed; if it is switched off, offline, or would show money to crew, the
// knowledge answer is used instead. This bot does not change any data.

export const HELP_CALL = "helperAsk";

export const SUGGESTED_QUESTIONS = Object.freeze([
  "How do I add a job?",
  "How do I make a quote?",
  "How do I add staff?",
  "How do I do a prestart?",
  "How do I email a job?",
]);

const TOPICS = Object.freeze([
  {
    id: "signup",
    keywords: ["sign up", "signup", "create a company", "create company", "trial", "abn", "required field"],
    go: "",
    goLabel: "",
    office: "On Create your company, fields with a * are required. Your name, sign-in email, a password of at least 8 characters, at least one trade, company name, legal name, ABN, address and company email are required. The ABN is required even on a trial. Accounts email starts as the company email; change it if hours spreadsheets should go somewhere else. Fix the messages under the fields, then tap Create company.",
    officeUs: "On Create your company, fields with a * are required. Your name, sign-in email, a password of at least 8 characters, at least one trade, company name, legal name, address and company email are required. EIN is optional. Leave it blank, or enter 9 digits such as 12-3456789. Accounts email starts as the company email; change it if hours spreadsheets should go somewhere else. Fix the messages under the fields, then tap Create company.",
    crew: "A company admin creates the company. If you work here, ask them for an invite link rather than creating another company.",
  },
  {
    id: "clients",
    keywords: ["client", "add client", "add a client", "add new client", "customer", "contact"],
    go: "clients",
    goLabel: "Take me to Clients",
    office: "Open Clients and tap Add client, or on New Job open the client list and choose + Add new client. Enter the company or client name (required), then contact name, phone, email, address and notes if you have them. Save client stores the contact with the client. Adding one from a job keeps the rest of that job as you left it. You can add more contacts on the client card afterwards. Each builder keeps one colour on the planner. Change it on the client card, or leave it on Automatic.",
    crew: "Clients are kept by the office. Ask an admin to add a client if a name is missing on your job. Your jobs are coloured by builder.",
  },
  {
    id: "jobs",
    keywords: ["add a job", "add job", "new job", "create a job", "category", "book a job"],
    go: "jobs",
    goLabel: "Take me to Jobs",
    office: "Open Jobs and tap New Job. Choose a category (it starts blank unless this company is earthworks, which starts on Spoil removal). Categories are grouped by trade, so Plumbing – Other and Earthworks – Other are different. Fill in the client, address and date, then Save Job. If the client is not in the list, choose + Add new client. That saves the client for this company only.",
    crew: "Your jobs are on Today and This week. Open a job to see the address, start it, add a note, or add photos. Adding a new job is done in the office.",
  },
  {
    id: "repeat",
    keywords: ["repeating job", "repeating jobs", "recurring", "this job repeats", "stop this series", "stop a series", "stop the series", "skip this visit"],
    go: "jobs",
    goLabel: "Take me to Jobs",
    office: "On the first job, tick This job repeats and choose how often. Visits are added for the next 60 days. An admin stops the series with Stop this series, on the first job or on a later visit, or by unticking This job repeats. That asks you to confirm, then removes future visits that nobody has edited, skipped, started, or added notes, photos, documents, a timesheet, an invoice or a purchase order to. Visits today and earlier stay. Visits that were changed are listed and kept. A skipped visit stays on the planner as In progress. It is not marked Unsuccessful. Managers, supervisors and crew cannot stop a series.",
    crew: "A repeating visit is set by an admin. You see your visit on the planner. Skipping a visit, or stopping the series, is done by an admin. A skipped visit shows as In progress. Prices are not shown on your login.",
  },
  {
    id: "quotes",
    keywords: ["quote", "quoting", "make a quote", "new quote", "wizard"],
    go: "quotes",
    goLabel: "Take me to Quotes",
    office: "Open Quotes and tap New quote. It starts on the job's trade when you quote from a job, otherwise on the company's first trade. Tick only the categories you want. Nothing is added until you tick it, and an empty section is not saved. Then enter measurements or plant, review, and save the draft or accept it.",
    crew: "Quotes are prepared in the office. On a job you see the work and the quantities. Prices are not shown on your login.",
  },
  {
    id: "rates",
    keywords: ["rate", "rates needed", "quote rates", "price list", "set a price", "prices"],
    go: "settings",
    goLabel: "Take me to Company",
    office: "Rates needed means that trade has no saved price yet. Open Quote rates for that trade from the quote list, or from Company, and enter the prices you use. Nothing is filled in for you. Crew never see these prices.",
    crew: "Prices and quote rates are office-only. They are not shown on your login.",
  },
  {
    id: "staff",
    keywords: ["staff", "invite", "add staff", "add a person", "team member", "login for"],
    go: "staff",
    goLabel: "Take me to Staff",
    office: "Open Staff and send an invite. Pick the job title: that sets whether they are a labourer, operator, supervisor, manager or admin. They join only this company. You cannot invite someone into another company.",
    crew: "Staff invites are sent by an admin, manager or supervisor. Ask them if you need a login for someone else.",
  },
  {
    id: "timesheet",
    keywords: ["timesheet", "time sheet", "clock on", "clock off", "hours"],
    go: "timesheet",
    goLabel: "Take me to Hours",
    office: "Hours are under Timesheet (on a phone, More → Hours). Clock on and off, or add hours manually. Hours on a job do not replace the timesheet.",
    crew: "On Home, Clock on when you start and Clock off when you finish. Break, machine and manual hours stay under More → Hours. The hours on a job card do not change your timesheet.",
  },
  {
    id: "leave",
    keywords: ["leave", "sick", "annual leave", "holiday", "day off"],
    go: "leave",
    goLabel: "Take me to Leave",
    office: "Open Leave to request annual leave, sick leave or other leave. An admin or manager can approve it. Approved leave shows when you allocate that person to a job.",
    crew: "Open More, then Leave. Choose annual, sick or other, add the dates, and send the request. Your supervisor decides it.",
  },
  {
    id: "prestart",
    keywords: ["prestart", "pre-start", "machine", "plant", "checklist", "coi", "certificate"],
    go: "prestart",
    goLabel: "Take me to Prestart",
    office: "A prestart is a short check of a machine before anyone uses it. Open Prestart. If there are no machines, tap Add your first machine. Only the name and type are required. Certificate of inspection (COI) is optional: it is the Queensland inspection certificate for some heavy vehicles and trailers, not insurance.",
    crew: "A prestart is a short check before you use a machine. Open More, then Prestart, pick the machine and work through the checklist. If the list is empty, ask a supervisor to add the machine.",
  },
  {
    id: "take5",
    keywords: ["take 5", "take5", "take five", "hazard"],
    go: "take5",
    goLabel: "Take me to Take 5s",
    office: "A Take 5 is the five-step check before work starts: stop, look, assess, control, proceed. It is on by default. Open a job and tap Start Take 5. Take 5s is also in the menu, not only in Company settings. An admin can turn them off under Company.",
    crew: "Before you start a job, tap Start Take 5 on that job. Tick all five steps and note the hazards and what you will do. You can also open Take 5 from More.",
  },
  {
    id: "documents",
    keywords: ["document", "photo", "photos", "swms", "upload", "picture", "add photos", "job photos", "job documents", "site photos", "office only", "crew can see"],
    go: "jobs",
    goLabel: "Take me to Jobs",
    office: "Open the job. Photos are added with Add photos. Documents sit on the job card for the office, and crew documents are the ones marked for the crew. SWMS, when this company has one, is on the job and under SWMS.",
    crew: "Open the job and tap Add photos. Cloud photos are the private copies stored for that job. SWMS, when your company has one, is on the job.",
  },
  {
    id: "email",
    keywords: ["email a job", "email job", "mail the job", "send the job", "share the job", "other mail app"],
    go: "jobs",
    goLabel: "Take me to Jobs",
    office: "Open the job and tap Email job. The client's email is filled in when there is one. Add a Cc if you want one, then tap Send. CallUp sends the email. Other mail app opens your own mail app instead. Nothing is sent until you tap Send.",
    crew: "Open the job and tap Email job. Add the client's email if the box is empty, then tap Send. CallUp sends the email. Other mail app is there if you want your own mail app. Nothing is sent until you tap Send.",
  },
  {
    id: "billing",
    keywords: ["billing", "subscribe", "subscription", "card", "trial end", "payment", "invoice the company"],
    go: "settings",
    goLabel: "Take me to Company",
    office: "Billing is under Company, for an admin. A new company starts a 14-day trial and is not charged on the sign-up screen. Subscribe before the trial ends if you want to keep the account. Card details are optional at sign-up.",
    crew: "Billing is handled by your admin. Ask them if the account says it is paused.",
  },
  {
    id: "chat",
    keywords: ["team chat", "chat", "message the crew", "help assistant", "help bot"],
    go: "chat",
    goLabel: "Take me to Team chat",
    office: "Team chat is the message list for everyone signed in at this company. This Help button answers how to use CallUp. Team chat does not.",
    crew: "Team chat is for messages to people at your company. This Help button answers how to use CallUp.",
  },
  {
    id: "install",
    keywords: ["install", "download the app", "download callup", "home screen", "get the app", "desktop app"],
    go: "",
    goLabel: "",
    office: "CallUp runs in the browser and can be installed on a phone or computer. On iPhone open app.callupapp.com.au in Safari, tap Share, then Add to Home Screen. On Android open it in Chrome and tap Install app. The video shows each step.",
    crew: "On iPhone open app.callupapp.com.au in Safari, tap Share, then Add to Home Screen. On Android open it in Chrome and tap Install app. Then sign in with the login your company sent you.",
  },
  {
    id: "planner",
    keywords: ["weekly planner", "the planner", "planner", "dispatch board", "dispatch", "the schedule", "my schedule", "weekly schedule", "today's schedule", "job schedule", "schedule a job", "schedule jobs", "schedule my", "scheduling", "today screen", "today's jobs", "jobs today", "on today", "what's on today", "what is on today", "today", "unallocated", "drag a job"],
    go: "",
    goLabel: "",
    office: "Open Dispatch Board. That is the weekly planner: the crew are down the side and the days of the week run across the top. Jobs sit on the day they are booked, including work with nobody allocated. Drag a job onto the person who will do it, or onto another day. Today shows each person the jobs assigned to them, in order, with the start time and the address. Open a job for the details.",
    crew: "Open Today. It lists the jobs assigned to you, in order, with the start time and the address. Open a job for the details. The weekly planner is Dispatch Board, which the office uses to put a job on a day and a person.",
  },
  {
    id: "capacity",
    keywords: ["day view", "start times", "start time", "who's free", "who is free", "capacity", "crew capacity"],
    go: "",
    goLabel: "",
    office: "Open Dispatch Board and choose Day. That day is an hour grid from 6am to 6pm. Leave the start blank and the board spaces the job. Change the start time on the job to pin it. Hours on the job do not change timesheets. Capacity is in the Jobs menu. It shows who is free, booked, or on approved leave for the week, from the job bookings and approved leave already on this phone. Hours sheets stay separate.",
    crew: "Today shows the start time on your job. The office sets it. Capacity, who is free or booked, is for the office and is not on your login.",
  },
]);

function officeUser(ctx) {
  return isOfficeViewer(ctx);
}

// Tutorial video for this question and this viewer, or null. Crew never get office-only videos.
function videoFor(question, ctx) {
  const video = matchVideo(question, ctx);
  return video ? { n: video.n, title: video.title, url: videoUrl(video) } : null;
}

function normalise(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const MONEY_LEAK = /(?:a|au)?\$\s?\d|\bex gst\b|\ba\$\d|\bper month\b|\bunit price\b|\binvoice amount\b/i;

export function helpVisible(me) {
  return !!(me && (me.uid || me.role || me.staffRole));
}

export function matchHelp(question, ctx = {}) {
  const asked = normalise(question);
  const office = officeUser(ctx);
  let best = null;
  let score = 0;
  for (const topic of TOPICS) {
    let n = 0;
    for (const word of topic.keywords) {
      if (asked && normalise(word) && asked.includes(normalise(word))) n += word.length;
    }
    if (n > score) {
      score = n;
      best = topic;
    }
  }
  const video = videoFor(question, ctx);
  if (!best) {
    return {
      ok: true,
      topic: "",
      source: "knowledge",
      text: video
        ? "There's a short video on that. Tap it to watch on YouTube."
        : "I can help with jobs, quotes, clients, staff, hours, leave, prestarts, Take 5s, photos and emailing a job. Try one of the suggestions, or ask how to do one of those.",
      go: "",
      goLabel: "",
      video,
    };
  }
  return {
    ok: true,
    topic: best.id,
    source: "knowledge",
    text: office ? (String(ctx.region || "").toUpperCase() === "US" && best.officeUs ? best.officeUs : best.office) : best.crew,
    go: best.go,
    goLabel: best.go ? best.goLabel : "",
    video,
  };
}

export function replyShowsMoney(text) {
  return MONEY_LEAK.test(String(text || ""));
}

export async function askHelp(question, ctx = {}, caller) {
  // Rain is answered here, not by helperAsk, so a model reply cannot add prices.
  if (asksAboutRain(question)) {
    const office = officeUser(ctx);
    return {
      ok: true, topic: "rain", source: "knowledge",
      text: rainHelpText({ question, jobs: ctx.rainJobs, today: ctx.today, office, uid: ctx.uid }),
      go: office ? "jobs" : "", goLabel: office ? "Take me to Jobs" : "", video: null,
    };
  }
  const local = matchHelp(question, ctx);
  if (!deviceOnline()) {
    const gate = needsSignal("helper", false);
    return { ...local, text: local.text + " " + gate.message, source: "knowledge" };
  }
  if (typeof caller !== "function") return local;
  try {
    const remote = await caller(HELP_CALL, {
      question: String(question || "").slice(0, 2000),
      tenantId: ctx.companyId || "",
      businessId: ctx.companyId || "",
    });
    const reply = remote && typeof remote.reply === "string" ? remote.reply.trim() : "";
    const usable = remote && remote.enabled && reply && !/switched off|didn't ask a model|don't have access/i.test(reply);
    if (usable && (officeUser(ctx) || !replyShowsMoney(reply))) {
      // helperAsk may name a video by id. Only ids in this app's list for this viewer are shown,
      // so the link always comes from tutorial-videos.js, never from the reply.
      const named = remote.videoId != null ? videoById(remote.videoId, ctx) : null;
      const video = named ? { n: named.n, title: named.title, url: videoUrl(named) } : local.video;
      return { ...local, text: reply, source: "helper", video };
    }
  } catch {
    /* helper is off, offline, or refused — the knowledge answer still works */
  }
  return local;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function videoLinkHtml(video) {
  const url = video && /^https:\/\/youtu\.be\/[A-Za-z0-9_-]{11}$/.test(video.url || "") ? video.url : "";
  if (!url) return "";
  return `<a class="callup-help-video" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-help-video="${esc(video.n)}">▶ Video ${esc(video.n)}: ${esc(video.title)} <span class="sub">(YouTube)</span></a>`;
}

export function helpVideosHtml(ctx = {}) {
  const list = videosFor(ctx).map(v => `<li>${videoLinkHtml({ n: v.n, title: v.title, url: videoUrl(v) })}</li>`).join("");
  if (!list) return "";
  return `<details class="callup-help-videos" id="helpvideos"><summary>Video guides</summary><ul>${list}</ul></details>`;
}

export function helpPanelHtml(ctx = {}) {
  const ideas = SUGGESTED_QUESTIONS.map(q => `<button type="button" class="sm-btn" data-help-q="${esc(q)}">${esc(q)}</button>`).join("");
  return `<section class="callup-help" id="helppanel" role="dialog" aria-label="Help">
    <div class="callup-help-bar"><h2>Help</h2><button type="button" class="sm-btn" id="helpx">Close</button></div>
    <p class="sub">Ask how to use CallUp. This does not change any records.</p>
    <p><button type="button" class="sm-btn" data-raise-ticket>Raise ticket</button></p>
    <div class="callup-help-ideas" id="helpideas">${ideas}</div>
    ${helpVideosHtml(ctx)}
    <div class="callup-help-log" id="helplog" role="log"></div>
    <form id="helpform" class="callup-help-form">
      <input name="q" maxlength="2000" placeholder="How do I…" aria-label="Your question" autocomplete="off">
      <button class="sm-btn primary" type="submit">Ask</button>
    </form>
  </section>`;
}

export function helpAnswerHtml(answer) {
  const go = answer && answer.go && answer.goLabel
    ? `<button type="button" class="sm-btn" data-help-go="${esc(answer.go)}">${esc(answer.goLabel)}</button>`
    : "";
  const video = answer && answer.video ? videoLinkHtml(answer.video) : "";
  return `<article class="callup-help-answer"><p>${esc(answer && answer.text || "")}</p>${video}${go}</article>`;
}

export function teamChatHelpCard() {
  return `<div class="callup-help-card"><p><b>Need help using CallUp?</b> Ask the assistant how to add a job, make a quote, or do a prestart.</p><button type="button" class="sm-btn" data-open-help>Ask the assistant</button></div>`;
}
