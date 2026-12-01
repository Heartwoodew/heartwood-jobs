// Tutorial videos: one list, deterministic matching, crew never pointed at office-only videos,
// plain YouTube links (no embeds), and helperAsk only ever names ids from the same list.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  TUTORIAL_VIDEOS, matchVideo, videoById, videoListForModel, videoUrl, videosFor,
} from "../../app/features/tutorial-videos.js";
import { askHelp, helpAnswerHtml, helpPanelHtml, helpVideosHtml, matchHelp, videoLinkHtml } from "../../app/features/help.js";
import { handleHelperAsk, pickVideo } from "../functions/helper/ask.js";
import { memoryReader, recordingModel, sampleStore, TODAY } from "./helper-fixture.js";

const office = { role: "admin", canSeeMoney: true };
const supervisor = { role: "supervisor", canSeeMoney: true };
const manager = { role: "manager", canSeeMoney: true };
const crew = { role: "operator", staffRole: "labourer", canSeeMoney: false };
const operator = { role: "operator", canSeeMoney: false };

test("the video list is well formed and unique", () => {
  assert.ok(TUTORIAL_VIDEOS.length >= 3);
  const ns = new Set(), ids = new Set();
  for (const v of TUTORIAL_VIDEOS) {
    assert.equal(Number.isInteger(v.n) && v.n > 0, true, "n");
    assert.match(v.youtubeId, /^[A-Za-z0-9_-]{11}$/, v.title);
    assert.ok(["all", "office"].includes(v.audience), v.title);
    assert.ok(v.title && v.keywords.length, v.title);
    assert.equal(ns.has(v.n), false, "duplicate n " + v.n);
    assert.equal(ids.has(v.youtubeId), false, "duplicate id " + v.youtubeId);
    ns.add(v.n); ids.add(v.youtubeId);
  }
  assert.equal(videoUrl(TUTORIAL_VIDEOS[0]), "https://youtu.be/DvWc6O-Keq4");
  assert.equal(videoUrl(TUTORIAL_VIDEOS.find(v => v.n === 5)), "https://youtu.be/aJs2Gsunet0");
  assert.equal(videoUrl(TUTORIAL_VIDEOS.find(v => v.n === 6)), "https://youtu.be/jHNTdyxts5U");
  assert.equal(videoUrl(TUTORIAL_VIDEOS.find(v => v.n === 7)), "https://youtu.be/j7sGIRRXNkA");
  assert.equal(videoUrl(TUTORIAL_VIDEOS.find(v => v.n === 8)), "https://youtu.be/K3C_Mi3q8_8");
  assert.equal(videoUrl(TUTORIAL_VIDEOS.find(v => v.n === 9)), "https://youtu.be/sQLnh8dBD1s");
  assert.equal(videoUrl(TUTORIAL_VIDEOS.find(v => v.n === 10)), "https://youtu.be/bgo_WB5diDU");
  assert.equal(videoUrl(TUTORIAL_VIDEOS.find(v => v.n === 11)), "https://youtu.be/jJ2RLxS-QrQ");
  assert.equal(videoUrl(TUTORIAL_VIDEOS.find(v => v.n === 12)), "https://youtu.be/JxdJoLF8SzY");
  assert.equal(TUTORIAL_VIDEOS.find(v => v.n === 12).audience, "office");
  assert.deepEqual(TUTORIAL_VIDEOS.find(v => v.n === 12).keywords, ["quote", "quotes", "guided quote", "pricing", "estimate"]);
  assert.equal(videoUrl({ youtubeId: "bad id\"><script>" }), "");
});

test("questions map to the matching video", () => {
  assert.equal(matchVideo("how do I invite staff", office).n, 2);
  assert.equal(matchVideo("How do I add staff?", office).n, 2);
  assert.equal(matchVideo("How do I create a company?", office).n, 1);
  assert.equal(matchVideo("how do i install the app on my phone", office).n, 3);
  assert.equal(matchVideo("how do I install callup", crew).n, 3);
  assert.equal(matchVideo("how do I turn on notifications", office).n, 4);
  assert.equal(matchVideo("how do I turn on notifications", crew).n, 4);
  assert.equal(matchVideo("how do I add a client", office).n, 5);
  assert.equal(matchVideo("How do I add a customer?", office).n, 5);
  assert.equal(matchVideo("how do I book a job", office).n, 5);
  assert.equal(matchVideo("how do I create a job", office).n, 5);
  assert.equal(matchVideo("How do I add a job?", office).n, 5);
  assert.equal(matchVideo("how do I add a client", crew), null);
  assert.equal(matchVideo("how do I book a job", crew), null);
  assert.equal(matchVideo("how do I use the planner", office).n, 6);
  assert.equal(matchVideo("How do I open the dispatch board?", office).n, 6);
  assert.equal(matchVideo("how do I use the schedule", office).n, 6);
  assert.equal(matchVideo("how do I schedule a job", office).n, 6);
  assert.equal(matchVideo("What's on today?", office).n, 6);
  assert.equal(matchVideo("how do I see today's jobs", crew).n, 6);
  assert.equal(matchVideo("how do I drag a job", office).n, 6);
  assert.equal(matchVideo("how do I use the day view", office).n, 7);
  assert.equal(matchVideo("how do I set the start times", office).n, 7);
  assert.equal(matchVideo("Who's free?", office).n, 7);
  assert.equal(matchVideo("who is free", office).n, 7);
  assert.equal(matchVideo("how do I see crew capacity", office).n, 7);
  assert.equal(matchVideo("how do I add photos", crew).n, 8);
  assert.equal(matchVideo("which files are office only", office).n, 8);
  assert.equal(matchVideo("mark it crew can see", office).n, 8);
  assert.equal(matchVideo("how do I email a job", crew).n, 9);
  assert.equal(matchVideo("where is the other mail app", office).n, 9);
  assert.equal(matchVideo("how do repeating jobs work", office).n, 10);
  assert.equal(matchVideo("tick this job repeats", office).n, 10);
  assert.equal(matchVideo("how do I stop this series", office).n, 10);
  assert.equal(matchVideo("how do I open the crew map", office).n, 11);
  assert.equal(matchVideo("where is the live crew map", office).n, 11);
  assert.equal(matchVideo("who is clocked on", office).n, 11);
  assert.equal(matchVideo("how do I open the crew map", crew), null);
  assert.equal(matchVideo("How do I make a quote?", office).n, 12);
  assert.equal(matchVideo("how do I make a guided quote", office).n, 12);
  assert.equal(matchVideo("where are the quotes", supervisor).n, 12);
  assert.equal(matchVideo("how does pricing work", manager).n, 12);
  assert.equal(matchVideo("how do I write an estimate", office).n, 12);
  assert.equal(matchVideo("How do I make a quote?", crew), null);
  assert.equal(matchVideo("how do I make a guided quote", crew), null);
  assert.equal(matchVideo("how does pricing work", operator), null);
  assert.equal(matchVideo("how do I write an estimate", crew), null);
  assert.equal(matchVideo("how do I set the start times", crew), null);
  assert.equal(matchVideo("how do I stop this series", crew), null);
  assert.equal(matchVideo("how do I clock on", office), null);
  assert.equal(matchVideo("", office), null);
  assert.equal(matchVideo("staffing levels for leave", office), null);
});

test("crew are never pointed at office-only videos", () => {
  assert.equal(matchVideo("how do I invite staff", crew), null);
  assert.equal(matchVideo("how do I create a company", operator), null);
  assert.deepEqual(videosFor(crew).map(v => v.n), [3, 4, 6, 8, 9]);
  assert.deepEqual(videosFor({ role: "admin", staffRole: "labourer", canSeeMoney: true }).map(v => v.n), [3, 4, 6, 8, 9]);
  assert.deepEqual(videosFor(supervisor).map(v => v.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(videosFor(manager).map(v => v.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(videoById(1, crew), null);
  assert.equal(videoById(5, crew), null);
  assert.equal(videoById(7, crew), null);
  assert.equal(videoById(10, crew), null);
  assert.equal(videoById(11, crew), null);
  assert.equal(videoById(12, crew), null);
  assert.equal(videoById(12, operator), null);
  assert.equal(videoById(12, { role: "labourer", canSeeMoney: true }), null);
  assert.equal(videoById(5, office).title, "Add a client and book a job");
  assert.equal(videoById(6, crew).title, "Today and the planner");
  assert.equal(videoById(7, office).title, "Start times and who's free");
  assert.equal(videoById(8, crew).title, "Job photos and documents");
  assert.equal(videoById(9, crew).title, "Email a job to the client");
  assert.equal(videoById(10, office).title, "Recurring jobs");
  assert.equal(videoById(11, office).title, "Live crew map");
  assert.equal(videoById(12, office).title, "Make a guided quote");
  assert.equal(videoById(12, supervisor).title, "Make a guided quote");
  assert.equal(videoById(12, manager).title, "Make a guided quote");
  assert.equal(videoById(3, crew).n, 3);
  assert.equal(videoById(4, crew).title, "Turn on phone alerts");
  assert.deepEqual(videoListForModel(crew), [
    { id: 3, title: "Install the app", url: "https://youtu.be/KEkXIp8eoyM" },
    { id: 4, title: "Turn on phone alerts", url: "https://youtu.be/GvZ84q2Qkmg" },
    { id: 6, title: "Today and the planner", url: "https://youtu.be/jHNTdyxts5U" },
    { id: 8, title: "Job photos and documents", url: "https://youtu.be/K3C_Mi3q8_8" },
    { id: 9, title: "Email a job to the client", url: "https://youtu.be/sQLnh8dBD1s" },
  ]);
});

test("Help answers carry a plain YouTube link, never an embed", () => {
  const staff = matchHelp("how do I invite staff", office);
  assert.equal(staff.topic, "staff");
  assert.equal(staff.video.n, 2);
  const html = helpAnswerHtml(staff);
  assert.match(html, /href="https:\/\/youtu\.be\/ftywiJMuqlI"/);
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /Video 2: Invite your crew/);
  assert.doesNotMatch(html, /iframe|youtube-nocookie|embed/i);
  const crewStaff = matchHelp("how do I invite staff", crew);
  assert.equal(crewStaff.video, null);
  assert.doesNotMatch(helpAnswerHtml(crewStaff), /youtu/);
  const install = matchHelp("How do I install the app?", crew);
  assert.equal(install.topic, "install");
  assert.equal(install.video.n, 3);
  assert.equal(videoLinkHtml({ n: 9, title: "x", url: "javascript:alert(1)" }), "");
  assert.equal(videoLinkHtml({ n: 9, title: "x", url: "https://evil.example/abcdefghijk" }), "");
  const client = matchHelp("how do I add a client", office);
  assert.equal(client.topic, "clients");
  assert.equal(client.video.n, 5);
  const clientHtml = helpAnswerHtml(client);
  assert.match(clientHtml, /href="https:\/\/youtu\.be\/aJs2Gsunet0"/);
  assert.match(clientHtml, /target="_blank" rel="noopener noreferrer"/);
  assert.match(clientHtml, /Video 5: Add a client and book a job/);
  assert.doesNotMatch(clientHtml, /iframe|youtube-nocookie|embed/i);
  const crewClient = matchHelp("how do I add a client", crew);
  assert.equal(crewClient.video, null);
  assert.doesNotMatch(helpAnswerHtml(crewClient), /youtu/);
  assert.equal(matchHelp("how do I book a job", office).video.n, 5);
  assert.equal(matchHelp("how do I create a job", office).video.n, 5);
  assert.equal(matchHelp("How do I add a customer?", office).video.n, 5);
  assert.equal(matchHelp("how do I book a job", crew).video, null);
  assert.equal(matchHelp("How do I add a job?", office).topic, "jobs");
  assert.equal(matchHelp("How do I add a job?", office).video.n, 5);
  const planner = matchHelp("how do I use the planner", office);
  assert.equal(planner.topic, "planner");
  assert.equal(planner.video.n, 6);
  const plannerHtml = helpAnswerHtml(planner);
  assert.match(plannerHtml, /href="https:\/\/youtu\.be\/jHNTdyxts5U"/);
  assert.match(plannerHtml, /target="_blank" rel="noopener noreferrer"/);
  assert.match(plannerHtml, /▶ Video 6: Today and the planner/);
  assert.match(plannerHtml, /\(YouTube\)/);
  assert.doesNotMatch(plannerHtml, /iframe|youtube-nocookie|embed/i);
  const today = matchHelp("how do I see today's jobs", crew);
  assert.equal(today.topic, "planner");
  assert.equal(today.video.n, 6);
  assert.match(helpAnswerHtml(today), /href="https:\/\/youtu\.be\/jHNTdyxts5U"/);
  assert.equal(matchHelp("How do I open the dispatch board?", office).topic, "planner");
  assert.equal(matchHelp("How do I open the dispatch board?", office).video.n, 6);
  assert.equal(matchHelp("how do I use the schedule", office).video.n, 6);
  assert.equal(matchHelp("how do I schedule a job", office).video.n, 6);
  assert.equal(matchHelp("What's on today?", crew).video.n, 6);
  assert.equal(matchHelp("how do I drag a job to another day", office).video.n, 6);
  assert.equal(matchHelp("How do I do a prestart?", office).topic, "prestart");
  assert.equal(matchHelp("How do I do a prestart?", office).video, null);
  assert.equal(matchHelp("where are the unscheduled jobs", office).video, null);
  const times = matchHelp("how do I set the start times", office);
  assert.equal(times.topic, "capacity");
  assert.equal(times.video.n, 7);
  const timesHtml = helpAnswerHtml(times);
  assert.match(timesHtml, /href="https:\/\/youtu\.be\/j7sGIRRXNkA"/);
  assert.match(timesHtml, /▶ Video 7: Start times and who&#39;s free/);
  assert.match(timesHtml, /\(YouTube\)/);
  assert.doesNotMatch(timesHtml, /\$|GST|per month/);
  assert.equal(matchHelp("Who's free?", office).video.n, 7);
  assert.equal(matchHelp("who is free today", office).topic, "capacity");
  assert.equal(matchHelp("how do I open the day view", office).video.n, 7);
  assert.equal(matchHelp("how do I see crew capacity", office).video.n, 7);
  const crewFree = matchHelp("who is free", crew);
  assert.equal(crewFree.topic, "capacity");
  assert.equal(crewFree.video, null);
  assert.doesNotMatch(crewFree.text, /\$|GST|per month/);
  const photos = matchHelp("how do I add photos", crew);
  assert.equal(photos.topic, "documents");
  assert.equal(photos.video.n, 8);
  assert.match(helpAnswerHtml(photos), /▶ Video 8: Job photos and documents/);
  assert.equal(matchHelp("which job documents are office only", office).video.n, 8);
  assert.equal(matchHelp("mark this crew can see", office).topic, "documents");
  const email = matchHelp("How do I email a job?", crew);
  assert.equal(email.topic, "email");
  assert.equal(email.video.n, 9);
  assert.match(helpAnswerHtml(email), /▶ Video 9: Email a job to the client/);
  assert.equal(matchHelp("where is other mail app", office).video.n, 9);
  const series = matchHelp("how do I stop this series", office);
  assert.equal(series.topic, "repeat");
  assert.equal(series.video.n, 10);
  assert.match(helpAnswerHtml(series), /▶ Video 10: Recurring jobs/);
  assert.equal(matchHelp("how do repeating jobs work", office).video.n, 10);
  assert.equal(matchHelp("tick this job repeats", office).video.n, 10);
  const crewSeries = matchHelp("how do I stop this series", crew);
  assert.equal(crewSeries.topic, "repeat");
  assert.equal(crewSeries.video, null);
  assert.doesNotMatch(crewSeries.text, /\$|GST|per month/);
  const crewMap = matchHelp("how do I open the crew map", office);
  assert.equal(crewMap.video.n, 11);
  const crewMapHtml = helpAnswerHtml(crewMap);
  assert.match(crewMapHtml, /href="https:\/\/youtu\.be\/jJ2RLxS-QrQ"/);
  assert.match(crewMapHtml, /▶ Video 11: Live crew map/);
  assert.doesNotMatch(crewMapHtml, /iframe|youtube-nocookie|embed/i);
  assert.equal(matchHelp("how do I open the crew map", crew).video, null);
  const quote = matchHelp("How do I make a quote?", office);
  assert.equal(quote.topic, "quotes");
  assert.equal(quote.video.n, 12);
  const quoteHtml = helpAnswerHtml(quote);
  assert.match(quoteHtml, /href="https:\/\/youtu\.be\/JxdJoLF8SzY"/);
  assert.match(quoteHtml, /target="_blank" rel="noopener noreferrer"/);
  assert.match(quoteHtml, /▶ Video 12: Make a guided quote/);
  assert.match(quoteHtml, /\(YouTube\)/);
  assert.doesNotMatch(quoteHtml, /iframe|youtube-nocookie|embed/i);
  assert.equal(matchHelp("how do I make a guided quote", supervisor).video.n, 12);
  assert.equal(matchHelp("how does pricing work", manager).video.n, 12);
  const crewQuote = matchHelp("How do I make a quote?", crew);
  assert.equal(crewQuote.topic, "quotes");
  assert.equal(crewQuote.video, null);
  assert.doesNotMatch(helpAnswerHtml(crewQuote), /youtu|JxdJoLF8SzY/);
  assert.doesNotMatch(crewQuote.text, /\$|GST|per month/);
  assert.equal(matchHelp("How do I create a company?", office).video.n, 1);
  assert.equal(matchHelp("how do I turn on notifications", crew).video.n, 4);
  assert.equal(matchHelp("how do I clock on", crew).topic, "timesheet");
  assert.equal(matchHelp("how do I clock on", crew).video, null);
});

test("the Help panel lists the videos this viewer may watch", () => {
  const officePanel = helpPanelHtml(office);
  assert.match(officePanel, /Video guides/);
  for (const id of ["DvWc6O-Keq4", "ftywiJMuqlI", "KEkXIp8eoyM", "GvZ84q2Qkmg", "aJs2Gsunet0", "jHNTdyxts5U", "j7sGIRRXNkA", "K3C_Mi3q8_8", "sQLnh8dBD1s", "bgo_WB5diDU", "jJ2RLxS-QrQ", "JxdJoLF8SzY"]) assert.match(officePanel, new RegExp("youtu\\.be/" + id));
  const crewPanel = helpPanelHtml(crew);
  assert.match(crewPanel, /KEkXIp8eoyM/);
  assert.match(crewPanel, /GvZ84q2Qkmg/);
  assert.match(crewPanel, /jHNTdyxts5U/);
  assert.match(crewPanel, /K3C_Mi3q8_8/);
  assert.match(crewPanel, /sQLnh8dBD1s/);
  assert.doesNotMatch(crewPanel, /DvWc6O-Keq4|ftywiJMuqlI|aJs2Gsunet0|j7sGIRRXNkA|bgo_WB5diDU|jJ2RLxS-QrQ|JxdJoLF8SzY/);
  assert.match(helpPanelHtml(manager), /JxdJoLF8SzY/);
  assert.match(helpPanelHtml(supervisor), /Make a guided quote/);
  assert.doesNotMatch(officePanel + crewPanel, /iframe|youtube-nocookie/i);
  assert.equal(helpVideosHtml({ role: "operator", canSeeMoney: false }).includes("Install the app"), true);
});

test("a helper reply keeps only video ids from the list for this viewer", async () => {
  const named = await askHelp("how do I invite staff", office, async () => ({ enabled: true, reply: "Open Staff and send an invite.", videoId: 2 }));
  assert.equal(named.source, "helper");
  assert.equal(named.video.url, "https://youtu.be/ftywiJMuqlI");
  const crewTry = await askHelp("how do I install the app", crew, async () => ({ enabled: true, reply: "Open it in Safari.", videoId: 1 }));
  assert.equal(crewTry.video.n, 3, "office-only id from the reply is ignored; keyword match stays");
  const off = await askHelp("how do I invite staff", office, async () => ({ enabled: false, reply: "Helper is switched off, so I didn't ask a model." }));
  assert.equal(off.source, "knowledge");
  assert.equal(off.video.n, 2);
});

test("helperAsk gives the model the filtered list and returns a checked videoId", async () => {
  assert.equal(pickVideo("Open Staff.\nVIDEO: 2", "how do I invite staff", office), 2);
  assert.equal(pickVideo("Sure.\nVIDEO: 99", "how do I invite staff", office), 2);
  assert.equal(pickVideo("Sure.\nVIDEO: 1", "how do I install", crew), 3);
  assert.equal(pickVideo("Open Clients and tap Add client.\nVIDEO: 5", "how do I add a client", office), 5);
  assert.equal(pickVideo("Sure.\nVIDEO: 99", "how do I add a customer", office), 5);
  assert.equal(pickVideo("Sure.\nVIDEO: 5", "how do I book a job", crew), null);
  assert.equal(pickVideo("Open Dispatch Board.\nVIDEO: 6", "how do I use the planner", office), 6);
  assert.equal(pickVideo("Sure.\nVIDEO: 99", "how do I see today's jobs", office), 6);
  assert.equal(pickVideo("Open Today.\nVIDEO: 6", "what's on today", crew), 6);
  assert.equal(pickVideo("Open the day view.\nVIDEO: 7", "how do I set the start times", office), 7);
  assert.equal(pickVideo("Sure.\nVIDEO: 99", "who is free", office), 7);
  assert.equal(pickVideo("Sure.\nVIDEO: 7", "how do I see capacity", crew), null);
  assert.equal(pickVideo("Add photos.\nVIDEO: 8", "how do I add photos", crew), 8);
  assert.equal(pickVideo("Email the job.\nVIDEO: 9", "how do I email a job", crew), 9);
  assert.equal(pickVideo("Stop this series.\nVIDEO: 10", "how do I stop this series", office), 10);
  assert.equal(pickVideo("Sure.\nVIDEO: 10", "this job repeats", crew), null);
  assert.equal(pickVideo("Open the crew map.\nVIDEO: 11", "how do I open the crew map", office), 11);
  assert.equal(pickVideo("Sure.\nVIDEO: 11", "how do I open the crew map", crew), null);
  assert.equal(pickVideo("Open Quotes and tap New quote.\nVIDEO: 12", "how do I make a guided quote", office), 12);
  assert.equal(pickVideo("Sure.\nVIDEO: 99", "how do I make a quote", supervisor), 12);
  assert.equal(pickVideo("Sure.\nVIDEO: 12", "how do I make a quote", crew), null);
  assert.equal(pickVideo("Sure.\nVIDEO: 12", "how does pricing work", operator), null);
  assert.equal(pickVideo("Sure.", "how do I write an estimate", manager), 12);
  assert.equal(pickVideo("Sure.", "how do I clock on", office), null);
  const store = sampleStore();
  const run = async (uid, question, reply) => {
    const seen = [];
    const result = await handleHelperAsk({
      auth: { uid }, data: { question }, reader: memoryReader(store, []), model: recordingModel(seen, reply),
      enabled: true, now: new Date(TODAY + "T02:00:00Z"), canary: "hw-testcanary",
    });
    return { result, payload: JSON.parse(seen[0].user), system: seen[0].system };
  };
  const sup = await run("sup1", "how do I invite staff to callup", "Open Staff and send an invite.\nVIDEO: 2");
  assert.equal(sup.result.videoId, 2);
  assert.doesNotMatch(sup.result.reply, /VIDEO:/);
  assert.deepEqual(sup.payload.tutorialVideos.map(v => v.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.match(sup.system, /VIDEO: <id>/);
  const lab = await run("lab1", "how do I invite staff", "Ask a supervisor.\nVIDEO: 2");
  assert.equal(lab.result.videoId, null);
  assert.deepEqual(lab.payload.tutorialVideos.map(v => v.id), [3, 4, 6, 8, 9]);
});

test("no embed: the CSP and hosting config are not widened for YouTube frames", () => {
  for (const path of ["../../app/index.html", "../../app/features/help.js", "../../app/features/tutorial-videos.js"]) {
    const src = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.doesNotMatch(src, /<iframe|youtube-nocookie\.com\/embed/i, path);
  }
});
