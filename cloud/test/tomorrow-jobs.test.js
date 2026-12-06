// Next-working-day push for Alex. Heartwood jobs only, no prices and no supervisor details.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALEX_UID } from "../functions/chat-push.js";
import { planTomorrowJobs, runTomorrowJobs, tomorrowMessages } from "../functions/tomorrow-jobs.js";

const FRIDAY = "2026-12-04";
const TOKEN = "fcm-token-alex-000000000001";

function job(over = {}) {
  return {
    id: "j1",
    companyId: "heartwood",
    date: "2026-12-05",
    time: "07:00",
    status: "Scheduled",
    address: "14 Danica St, Glenvale",
    description: "Spoil removal $2,000. Call site.boss@orbit.com.au on 0412345678",
    type: "spoil",
    assignedNames: ["Sam", "Jo", "Site Boss"],
    supervisorName: "Site Boss",
    supervisorEmail: "site.boss@orbit.com.au",
    contactPhone: "0412345678",
    invoiceAmount: 8800,
    poAmount: 9000,
    ...over,
  };
}

test("Monday through Thursday look at the next day, and Friday adds Saturday only when it has work", () => {
  const monday = planTomorrowJobs("2026-12-07", [job({ date: "2026-12-08", address: "1 Creek Rd", description: "Site clean", assignedNames: ["Sam"] })]);
  assert.deepEqual(monday.dates, ["2026-12-08"]);
  assert.match(monday.messages[0].title, /Tue/);
  assert.match(monday.messages[0].body, /1 Creek Rd/);
  assert.match(monday.messages[0].body, /Sam/);

  const quietFriday = planTomorrowJobs(FRIDAY, [job({ date: "2026-12-07", address: "9 Palm St", description: "Backslab", assignedNames: ["Jo"] })]);
  assert.deepEqual(quietFriday.dates, ["2026-12-07"]);

  const busyFriday = planTomorrowJobs(FRIDAY, [
    job(),
    job({ id: "mon", date: "2026-12-07", address: "9 Palm St", description: "Backslab", assignedNames: ["Jo"], time: "08:00" }),
    job({ id: "acme", companyId: "acme", date: "2026-12-05", address: "Secret Other Co", description: "Not ours", invoiceAmount: 12345 }),
    job({ id: "done", date: "2026-12-05", status: "Done", address: "Finished St" }),
  ]);
  assert.deepEqual(busyFriday.dates, ["2026-12-05", "2026-12-07"]);
  const blob = JSON.stringify(busyFriday);
  assert.match(blob, /14 Danica St/);
  assert.match(blob, /Sam, Jo/);
  assert.match(blob, /9 Palm St/);
  assert.equal(blob.includes("Site Boss"), false);
  assert.equal(blob.includes("site.boss@"), false);
  assert.equal(blob.includes("0412345678"), false);
  assert.equal(blob.includes("8800"), false);
  assert.equal(blob.includes("9000"), false);
  assert.equal(blob.includes("12345"), false);
  assert.equal(blob.includes("Secret Other Co"), false);
  assert.equal(blob.includes("Finished St"), false);
  assert.equal(blob.includes("$"), false);
});

test("the push goes only to Alex and a second run does not send again", async () => {
  const sent = [];
  let claimed = false;
  const jobs = [job(), job({ id: "mon", date: "2026-12-07", address: "9 Palm St", description: "Backslab", assignedNames: ["Jo"] })];
  const deps = {
    today: () => FRIDAY,
    loadJobs: async date => jobs.filter(row => row.date === date),
    tokens: async () => [
      { id: "tok", uid: ALEX_UID, token: TOKEN },
      { id: "no", uid: "not-alex", token: TOKEN },
    ],
    claim: async (today, info) => {
      assert.equal(today, FRIDAY);
      assert.equal(JSON.stringify(info).includes("8800"), false);
      if (claimed) return false;
      claimed = true;
      return true;
    },
    sendEach: async messages => {
      sent.push(messages);
      return { responses: messages.map(() => ({ success: true })) };
    },
  };
  const first = await runTomorrowJobs(deps);
  assert.equal(first.action, "sent");
  assert.equal(first.sent, sent[0].length);
  assert.ok(first.sent >= 2);
  const blob = JSON.stringify(sent);
  assert.equal(sent[0].every(message => message.token === TOKEN), true);
  assert.match(blob, /14 Danica St/);
  assert.match(blob, /Sam, Jo/);
  assert.equal(blob.includes("Site Boss"), false);
  assert.equal(blob.includes("0412345678"), false);
  assert.equal(blob.includes("8800"), false);
  assert.equal(blob.includes("$"), false);
  const second = await runTomorrowJobs(deps);
  assert.equal(second.reason, "already-sent");
  assert.equal(sent.length, 1);

  const weekend = await runTomorrowJobs({ ...deps, today: () => "2026-12-06", loadJobs: async () => { throw new Error("should not load"); } });
  assert.equal(weekend.reason, "weekend");

  const plan = planTomorrowJobs(FRIDAY, jobs);
  const foreign = tomorrowMessages([{ uid: "not-alex", token: TOKEN }], plan);
  assert.equal(foreign.length, 0);
});

test("the schedule is weekdays at 7:49am Brisbane and is exported", () => {
  const src = readFileSync(new URL("../functions/tomorrow-jobs.js", import.meta.url), "utf8");
  const index = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  assert.match(src, /schedule: "49 7 \* \* 1-5"/);
  assert.match(src, /Australia\/Brisbane/);
  assert.match(index, /export \{ tomorrowJobsPush \} from "\.\/tomorrow-jobs\.js"/);
  assert.doesNotMatch(src, /sendViaResend|supervisorEmail|contactPhone/);
});
