// Phone screenshots of subcontract send, incoming and accepted.
// Emulator demo data only. No production project. No email.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUT = "/opt/cursor/artifacts";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const DAY = "2026-11-29";

if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "")) {
  console.error("Refusing screenshots without the local Firestore emulator.");
  process.exit(1);
}

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
if (!getApps().length) initializeApp({ projectId: "demo-heartwood" });
const db = getFirestore();

function start() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const path = normalize(join(ROOT, decodeURIComponent(url.pathname)));
    if (!path.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    try {
      const body = await readFile(path);
      res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("missing");
    }
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function signUp(email, password) {
  const res = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const body = await res.json();
  if (!body.localId) throw new Error("signup " + email + " " + JSON.stringify(body));
  return body.localId;
}

function company(name, email) {
  return {
    name, legalName: name + " Pty Ltd", abn: "51 824 753 556", signoff: name, logoUrl: "",
    address: "88 Depot Rd, Strathpine QLD 4500", phone: "07 3200 4455", email,
    accountsEmail: email, hubdocAddress: "", status: "active", plan: "paid", origin: "signup",
    isTest: false, staffCount: 2, jobCount: 1,
    billing: { provider: null, status: "active", stripeCustomerId: null, stripeSubscriptionId: null },
  };
}

async function seed(northUid, harborUid) {
  const billingCompany = company;
  await db.collection("companies").doc("northside").set({ ...billingCompany("Northside Plant", "office@northside.test"), ownerUid: northUid });
  await db.collection("companies").doc("harbor").set({ ...billingCompany("Harbor Civil", "office@harbor.test"), ownerUid: harborUid, address: "14 Wharf Rd, Pinkenba QLD" });
  await db.collection("users").doc(northUid).set({ role: "admin", name: "Riley North", companyId: "northside", tenantId: "northside", email: "riley@northside.test" });
  await db.collection("users").doc(harborUid).set({ role: "admin", name: "Ada Harbor", companyId: "harbor", tenantId: "harbor", email: "ada@harbor.test" });
  await db.collection("jobs").doc("subjobnorth1").set({
    companyId: "northside", tenantId: "northside", client: "Coral Homes", po: "PO-4412",
    address: "14 Wharf Rd, Pinkenba QLD", date: DAY, time: "07:00", durationHrs: 4, timeWindow: "7am-11am",
    description: "Excavate for the garage slab", notes: "INTERNAL ONLY NOTE", status: "Scheduled", type: "earthworks",
    contactName: "Sam Builder", contactPhone: "0400111222", assigned: [], assignedNames: ["Pat Crew"],
    source: "app",
  });
  await db.collection("jobMoney").doc("subjobnorth1").set({ companyId: "northside", poAmount: 9999.5, invoiceAmount: 111 });
  await db.collection("jobs").doc("subjobnorth1").collection("documents").doc("dSitePlan1").set({
    companyId: "northside", tenantId: "northside", jobId: "subjobnorth1", name: "Site plan.pdf", fileName: "Site plan.pdf",
    contentType: "application/pdf", size: 1200, visibility: "crew",
    storagePath: "tenants/northside/jobs/subjobnorth1/documents/dSitePlan1",
    uploaderUid: northUid, uploaderName: "Riley North",
  });
  const link = {
    kind: "link", linkId: "lnDEMO123456", status: "active", via: "email", createdAt: DAY, updatedAt: DAY,
  };
  await db.collection("companies").doc("northside").collection("partners").doc("link_lnDEMO123456").set({
    ...link, companyId: "northside", otherCompanyId: "harbor", otherCompanyName: "Harbor Civil", direction: "out",
  });
  await db.collection("companies").doc("harbor").collection("partners").doc("link_lnDEMO123456").set({
    ...link, companyId: "harbor", otherCompanyId: "northside", otherCompanyName: "Northside Plant", direction: "in",
  });
  await db.collection("companies").doc("harbor").collection("partners").doc("offer_ofINCOMING1").set({
    kind: "offer", offerId: "ofINCOMING1", role: "receiver", status: "pending", companyId: "harbor",
    fromCompanyId: "northside", fromCompanyName: "Northside Plant", toCompanyId: "harbor", toCompanyName: "Harbor Civil",
    senderJobId: "subjobnorth1",
    share: {
      address: "14 Wharf Rd, Pinkenba QLD", date: DAY, time: "07:00", durationHrs: 4,
      scope: "Excavate for the garage slab", message: "Spoil stays on site.", contactName: "Sam Builder",
      swmsRequired: true, inductionRequired: true,
    },
    files: [{ kind: "document", id: "dSitePlan1", name: "Site plan.pdf" }],
    assignedNames: ["Harbor Crew"], notes: "INTERNAL ONLY NOTE", completedByName: "Harbor Crew",
  });
  await db.collection("companies").doc("harbor").collection("partners").doc("price_ofINCOMING1").set({
    kind: "price", offerId: "ofINCOMING1", companyId: "harbor", mode: "quote", amount: null, label: "To be quoted",
  });
  await db.collection("companies").doc("harbor").collection("partners").doc("offer_ofACCEPTED1").set({
    kind: "offer", offerId: "ofACCEPTED1", role: "receiver", status: "accepted", companyId: "harbor",
    fromCompanyName: "Northside Plant", toCompanyName: "Harbor Civil",
    receiverStatus: "In progress", receiverDate: "2026-11-30", receiverTime: "08:30", receiverDurationHrs: 5,
    receiverPhotos: ["tenants/harbor/jobs/jobharbor1/photos/done1.jpg"],
    share: { address: "9 Pit Lane, Ipswich QLD", scope: "Trim the driveway", date: "2026-11-30", time: "08:30", durationHrs: 5 },
    assignedNames: ["Harbor Crew"], completedByName: "Harbor Crew",
  });
  await db.collection("companies").doc("harbor").collection("partners").doc("price_ofACCEPTED1").set({
    kind: "price", offerId: "ofACCEPTED1", companyId: "harbor", mode: "quote", amount: null, label: "To be quoted",
  });
}

async function signIn(page, email, password) {
  await page.goto(page.url().startsWith("http") ? page.url().split("?")[0] : "about:blank");
  await page.goto(page.context()._base + "/app/index.html", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Sign in" }).waitFor({ timeout: 20000 });
  await page.locator("input[name=e]").fill(email);
  await page.locator("input[name=p]").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function dismissBanners(page) {
  for (let i = 0; i < 4; i++) {
    const btn = page.getByRole("button", { name: "Not now" });
    if (!(await btn.count())) return;
    await btn.first().click();
    await page.waitForTimeout(250);
  }
}

function watch(page) {
  page.on("pageerror", err => console.log("pageerror", String(err)));
  page.on("console", msg => { if (msg.type() === "error") console.log("console", msg.text()); });
}

mkdirSync(OUT, { recursive: true });
const northUid = await signUp("riley@northside.test", "north-pass-1234");
const harborUid = await signUp("ada@harbor.test", "harbor-pass-1234");
await seed(northUid, harborUid);
const server = await start();
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome", headless: true });
try {
  const north = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1 });
  await north.addInitScript(() => { window.HW_TODAY = "2026-11-29"; });
  const send = await north.newPage();
  send.context()._base = base;
  watch(send);
  await signIn(send, "riley@northside.test", "north-pass-1234");
  await send.locator("[data-id=subjobnorth1]").waitFor({ timeout: 25000 });
  await send.locator("[data-id=subjobnorth1]").click();
  await send.locator("#sendco").waitFor({ timeout: 15000 });
  await send.locator("#sendco").click();
  await send.locator("[data-subcontract=send]").waitFor({ timeout: 15000 });
  await dismissBanners(send);
  await send.evaluate(() => window.scrollTo(0, 0));
  const sendText = await send.locator("[data-subcontract=send]").innerText();
  if (sendText.includes("INTERNAL ONLY NOTE") || sendText.includes("Pat Crew") || sendText.includes("9999")) {
    throw new Error("send screen leaked private text: " + sendText.slice(0, 400));
  }
  if (!sendText.includes("To be quoted") || !sendText.includes("Harbor Civil")) throw new Error("send screen missing choices");
  await send.screenshot({ path: `${OUT}/subcontract-send.png` });

  const harbor = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1 });
  await harbor.addInitScript(() => { window.HW_TODAY = "2026-11-29"; window.HW_PREVIEW_VIEW = "subcontract"; });
  const incoming = await harbor.newPage();
  incoming.context()._base = base;
  watch(incoming);
  await signIn(incoming, "ada@harbor.test", "harbor-pass-1234");
  await incoming.locator("[data-subcontract=incoming]").waitFor({ timeout: 25000 });
  await dismissBanners(incoming);
  await incoming.getByRole("button", { name: "Accept" }).waitFor({ timeout: 15000 });
  await incoming.getByRole("button", { name: "Accept" }).evaluate(el => el.scrollIntoView({ block: "center" }));
  const incomingText = await incoming.locator("[data-subcontract=incoming]").innerText();
  if (incomingText.includes("Harbor Crew") || incomingText.includes("Coral Homes") || incomingText.includes("PO-4412") || incomingText.includes("INTERNAL ONLY NOTE")) {
    throw new Error("incoming screen leaked private text: " + incomingText.slice(0, 500));
  }
  if (!incomingText.includes("Northside Plant") || !incomingText.includes("To be quoted")) throw new Error("incoming screen missing the job");
  await incoming.screenshot({ path: `${OUT}/subcontract-incoming.png` });
  await incoming.getByRole("button", { name: "View" }).click();
  await incoming.locator("[data-subcontract=accepted]").waitFor({ timeout: 10000 });
  await dismissBanners(incoming);
  await incoming.evaluate(() => window.scrollTo(0, 0));
  const acceptedText = await incoming.locator("[data-subcontract=accepted]").innerText();
  if (acceptedText.includes("Harbor Crew") || acceptedText.includes("Coral Homes")) {
    throw new Error("accepted screen leaked crew or customer: " + acceptedText.slice(0, 500));
  }
  if (!acceptedText.includes("In progress") || !acceptedText.includes("done1.jpg")) throw new Error("accepted screen missing status or photo");
  await incoming.screenshot({ path: `${OUT}/subcontract-accepted.png` });
  console.log("screenshots ok");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
