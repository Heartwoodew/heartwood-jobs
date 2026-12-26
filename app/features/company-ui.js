// Screens for company signup, company details, and the platform-owner Master page.
// Master rows are account-level only. This file does not read jobs, photos, or money.

import { POWERED_BY, PRODUCT_NAME } from "../org-settings.js";
import { addressFieldsFromCompany, companyFieldErrors, derivedJobPrefix, filterMaster, friendInviteLink, masterTotals } from "./company.js";
import { companyRegion, guessSignupRegion, label, statesFor } from "./region.js";
import { loadRoutingConfig, routingSettingsHtml } from "./vehicle-profile.js";
import { inputAttrs } from "./autofill.js";
import { LOGO_ACCEPT, acceptLogoValue, isLogoStoragePath } from "./company-logo.js";
import { signupTradesHtml, tradeSettingsHtml } from "./trades.js";
import { referralLink } from "./referral.js";
import { LAUNCH_PROMO_LABEL, companyLaunchPromo, launchPromoSignupCopy } from "./launch-promo.js";
import { friendInviteExpiresAt, friendInviteState, friendMailLabel } from "./friend-invites.js";

const jobPrefixHint = org => derivedJobPrefix(org && org.name);

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function when(ms) {
  if (!ms) return "—";
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Brisbane",
  }).format(new Date(ms));
}


export function logoFieldHtml(org = {}, { canEdit = false, signup = false } = {}) {
  const lock = canEdit || signup ? "" : " disabled";
  const current = acceptLogoValue((org && org.logoUrl) || "", org && org.companyId);
  const preview = !current ? "" : isLogoStoragePath(current, org && org.companyId)
    ? `<img class="orglogo-preview" data-logo-path="${esc(current)}" alt="Company logo">`
    : `<img class="orglogo-preview" src="${esc(current)}" alt="Company logo">`;
  const remove = (canEdit || signup) && current ? `<button type="button" class="sm-btn" id="logoremove">Remove logo</button>` : "";
  return `<div class="logofield">
    <span>Logo</span>
    <span class="sub">Optional. JPEG or PNG from your photos or files. We'll resize it. Leave empty to keep the name as text.</span>
    <div class="logopreview"${preview ? "" : " hidden"}>${preview}</div>
    <input type="file" name="logoFile" accept="${LOGO_ACCEPT}"${lock}>
    ${fieldErr("logo")}
    ${remove}
    <input type="hidden" name="logoUrl" value="${esc(current)}">
  </div>`;
}

function req(label) {
  return `${label} <abbr class="req" title="required">*</abbr>`;
}

function fieldErr(name) {
  return `<p class="field-err" data-err="${name}" hidden></p>`;
}

function addressFieldsHtml(fields = {}, { required = false, locked = false, region = "AU" } = {}) {
  const lock = locked ? " disabled" : "";
  const star = text => (required ? req(text) : text);
  const must = required ? " required" : "";
  const state = String(fields.state || "");
  const us = companyRegion({ region }) === "US";
  const options = statesFor(region).map(([code, name]) => `<option value="${code}"${code === state ? " selected" : ""}>${code} — ${esc(name)}</option>`).join("");
  const postMax = us ? 10 : 4;
  const postMode = us ? "text" : "numeric";
  const postPattern = us ? "[0-9]{5}(-[0-9]{4})?" : "[0-9]{4}";
  return `<div class="addr-fields">
    <label>${star("Street address")}<input name="street" maxlength="160" autocomplete="street-address" value="${esc(fields.street || "")}"${must}${lock}></label>
    ${required ? fieldErr("street") : ""}
    <label>${star(label("suburb", region))}<input name="suburb" maxlength="40" autocomplete="address-level2" value="${esc(fields.suburb || "")}"${must}${lock}></label>
    ${required ? fieldErr("suburb") : ""}
    <div class="addr-line">
      <label>${star("State")}<select name="state" autocomplete="address-level1"${must}${lock}><option value="">Choose state</option>${options}</select></label>
      <label>${star(label("postcode", region))}<input name="postcode" maxlength="${postMax}" inputmode="${postMode}" autocomplete="postal-code" pattern="${postPattern}" value="${esc(fields.postcode || "")}"${must}${lock}></label>
    </div>
    ${required ? fieldErr("state") + fieldErr("postcode") + fieldErr("address") : ""}
  </div>`;
}

function regionChoiceHtml(region, { locked = false } = {}) {
  const lock = locked ? " disabled" : "";
  const current = companyRegion({ region });
  return `<fieldset class="regionpick" data-no-localize>
    <legend>${req("Country")}</legend>
    <p class="sub">Australia keeps ABN, GST, metric units and Australian spelling. United States uses EIN, sales tax, US customary units and US spelling.</p>
    <label class="ck"><input type="radio" name="region" value="AU"${current === "AU" ? " checked" : ""}${lock}> Australia</label>
    <label class="ck"><input type="radio" name="region" value="US"${current === "US" ? " checked" : ""}${lock}> United States</label>
  </fieldset>`;
}

export function signupRegionFromLocation(search, timeZone) {
  return guessSignupRegion({ search, timeZone });
}

export function signupFormHtml({ friend = false, region, launchPromo } = {}) {
  const picked = companyRegion({ region: region || (typeof location !== "undefined" ? guessSignupRegion({ search: location.search }) : "AU") });
  const promo = friend ? { open: false, banner: "", trialLine: "", cardLine: "" } : launchPromoSignupCopy(launchPromo);
  return `<form id="signup" class="card login signup" novalidate>
    <div class="login-brand"><div class="wordmark" aria-label="${esc(PRODUCT_NAME)}">Call<span>Up</span></div>
      <p class="orgline">${friend ? "Friend trial" : "New company"}</p></div>
    <h2>${friend ? "Start your friend trial" : "Create your company"}</h2>
    ${!friend && promo.open ? `<p class="launch-promo" id="launchpromo" role="status">${esc(promo.banner)}</p>` : ""}
    <p class="sub">${friend
      ? "You become the admin of your own company. Your emails work as usual. This friend trial is not billed."
      : `You become the admin. Staff join only this company, from an invite. ${promo.trialLine} `}</p>
    <p class="sub">Fields marked <abbr class="req" title="required">*</abbr> are required.</p>
    <p id="signuperr" class="err" role="alert" tabindex="-1"></p>
    <h3>Your login</h3>
    <label>${req("Your name")}<input name="ownerName" required maxlength="80" autocomplete="name"></label>
    ${fieldErr("ownerName")}
    <label>${req("Email")}<input name="ownerEmail" type="email" required maxlength="120" autocomplete="username"></label>
    ${fieldErr("ownerEmail")}
    <label>${req("Password")}<span class="sub">At least 8 characters.</span><input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password"></label>
    ${fieldErr("password")}
    <h3>Company</h3>
    ${regionChoiceHtml(picked)}
    ${signupTradesHtml([])}
    ${fieldErr("trades")}
    <label>${req("Company name")}<input name="name" required maxlength="80"></label>
    ${fieldErr("name")}
    <label>${req("Legal name")}<input name="legalName" required maxlength="120"></label>
    ${fieldErr("legalName")}
    <label>${picked === "US" ? esc(label("taxId", picked)) : req(label("taxId", picked))}<span class="sub">${esc(label("taxIdHint", picked))}</span><input name="abn"${picked === "US" ? "" : " required"} maxlength="20" inputmode="numeric" placeholder="${esc(label("taxIdPlaceholder", picked))}"></label>
    ${fieldErr("abn")}
    ${picked === "US" ? `<label>Sales tax rate %<span class="sub">Optional. Leave blank for 0%. Used on quotes and invoices.</span><input name="taxRate" type="number" min="0" max="100" step="0.001" inputmode="decimal" placeholder="0"></label>` : ""}
    ${addressFieldsHtml({}, { required: true, region: picked })}
    <label>Phone<span class="sub">Optional. ${esc(label("phonePlaceholder", picked))}.</span><input name="phone" maxlength="40" inputmode="tel" placeholder="${esc(label("phonePlaceholder", picked))}"></label>
    ${fieldErr("phone")}
    <label>${req("Email")}<input name="email" type="email" required maxlength="120"></label>
    ${fieldErr("email")}
    <label>${req("Accounts email")}<span class="sub">Hours spreadsheets are sent here. This starts as the company email. Change it if accounts should go somewhere else.</span><input name="accountsEmail" type="email" required maxlength="120"></label>
    ${fieldErr("accountsEmail")}
    <label>Hubdoc address<span class="sub">Optional. Must end in @app.hubdoc.com.</span><input name="hubdocAddress" maxlength="120" placeholder="name@app.hubdoc.com"></label>
    ${fieldErr("hubdocAddress")}
    ${logoFieldHtml({}, { signup: true })}
    ${friend ? "" : `<fieldset class="cardopt">
      <legend>Card details, optional</legend>
      <p class="sub">${esc(promo.cardLine)}</p>
      <label class="ck"><input type="checkbox" name="addCard"> Add a card now</label>
    </fieldset>`}
    <button class="big primary" type="submit">Create company</button>
    <button class="big ghost" type="button" id="signupback">Back to sign in</button>
    <p class="powered">${esc(POWERED_BY)}</p>
  </form>`;
}

const SIGNUP_FIELD_TEXT = {
  ownerName: "Enter your name.",
  ownerEmail: "Enter the email you will use to sign in.",
  password: "Use a password of at least 8 characters.",
  trades: "Choose at least one trade.",
};

/** Every problem on the sign-up form. Accounts email may fall back to the company email. */
export function signupFieldErrors(input = {}) {
  const errors = [];
  const add = (field, message) => {
    if (!errors.some(row => row.field === field)) errors.push({ field, message });
  };
  const ownerName = String(input.ownerName || "").trim();
  const ownerEmail = String(input.ownerEmail || "").trim();
  if (!ownerName) add("ownerName", SIGNUP_FIELD_TEXT.ownerName);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) add("ownerEmail", SIGNUP_FIELD_TEXT.ownerEmail);
  if (String(input.password || "").length < 8) add("password", SIGNUP_FIELD_TEXT.password);
  const trades = Array.isArray(input.trades) ? input.trades.filter(Boolean) : [];
  if (!trades.length) add("trades", SIGNUP_FIELD_TEXT.trades);
  const email = String(input.email || "").trim();
  const accountsEmail = String(input.accountsEmail || "").trim() || email;
  const region = companyRegion({ region: input.region });
  for (const code of companyFieldErrors({
    ...input,
    region,
    street: input.street ?? "",
    suburb: input.suburb ?? "",
    state: input.state ?? "",
    postcode: input.postcode ?? "",
    legalName: input.legalName,
    accountsEmail,
    signoff: input.name,
  })) {
    const field = code === "hubdoc" ? "hubdocAddress" : code;
    const message = code === "abn"
      ? label("taxIdSignupError", region)
      : failureText(code, region);
    add(field, message);
  }
  return errors;
}

export function clientCreateMessage(reason) {
  if (reason === "email") return "Check the email address.";
  if (reason === "phone") return "Check the phone number.";
  return "Enter the company or client name.";
}

export function clientFormHtml({ name = "" } = {}) {
  return `<form method="dialog" id="clientnew" class="jf" novalidate>
    <h2>Add client</h2>
    <p class="sub">The company or client name is required. Contact details are saved with it.</p>
    <p id="clienterr" class="err" role="alert" tabindex="-1"></p>
    <label>Company / client name <abbr class="req" title="required">*</abbr><input name="name" required maxlength="120" value="${esc(name)}" ${inputAttrs("client")}></label>
    <p class="field-err" data-err="name" hidden></p>
    <label>Contact name<input name="contactName" maxlength="80" ${inputAttrs("contactName")}></label>
    <label>Phone<input name="phone" maxlength="40" ${inputAttrs("phone")}></label>
    <p class="field-err" data-err="phone" hidden></p>
    <label>Email<input name="email" maxlength="120" ${inputAttrs("email")}></label>
    <p class="field-err" data-err="email" hidden></p>
    <label>Address<input name="address" maxlength="160" ${inputAttrs("address")}></label>
    <label>Notes<textarea name="notes" rows="3" maxlength="500"></textarea></label>
    <div class="btns"><button value="cancel" formnovalidate class="ghost big">Cancel</button><button value="ok" class="primary big">Save client</button></div>
  </form>`;
}

export function companySettingsHtml(org, { canEdit = false, trades = [], canEditTrades = false } = {}) {
  const lock = canEdit ? "" : " disabled";
  const address = addressFieldsFromCompany(org);
  const region = companyRegion(org);
  return `<div class="sm-head"><h1>Company</h1></div>
    <p class="sub">These details replace the company name on the header, hours spreadsheet, quotes, ${esc(label("safetyDoc", region))}, PDFs and emails for everyone in this company. Billing and these details stay with an admin. Admins and managers can change the trade list.</p>
    ${tradeSettingsHtml(trades, { canEdit: canEditTrades })}
    <form id="orgform" class="card jf">
      ${regionChoiceHtml(region, { locked: !canEdit })}
      <label>Company name<input name="name" required maxlength="80" value="${esc(org.name)}"${lock}></label>
      <label>Legal name<input name="legalName" required maxlength="120" value="${esc(org.legalName)}"${lock}></label>
      <label>${esc(label("taxId", region))}${region === "US" ? `<span class="sub">${esc(label("taxIdHint", region))}</span>` : ""}<input name="abn"${region === "US" ? "" : " required"} maxlength="20" value="${esc(org.abn || "")}" placeholder="${esc(label("taxIdPlaceholder", region))}"${lock}></label>
      ${region === "US" ? `<label>Sales tax rate %<span class="sub">Used on quotes and invoices. 0% shows amounts with no sales tax added.</span><input name="taxRate" type="number" min="0" max="100" step="0.001" inputmode="decimal" value="${esc(org.taxRate == null ? 0 : org.taxRate)}"${lock}></label>` : ""}
      ${addressFieldsHtml(address, { locked: !canEdit, region })}
      <label>Phone<input name="phone" maxlength="40" value="${esc(org.phone || "")}" placeholder="${esc(label("phonePlaceholder", region))}"${lock}></label>
      <label>Email<input name="email" type="email" required maxlength="120" value="${esc(org.email || "")}"${lock}></label>
      <label>Accounts email<span class="sub">Hours spreadsheets go here.</span><input name="accountsEmail" type="email" required maxlength="120" value="${esc(org.accountsEmail || "")}"${lock}></label>
      <label>Hubdoc address<span class="sub">${org.companyId === "heartwood" ? "Optional. Heartwood receipts still use the address on the Receipts page." : "Optional. Staff receipts and paid reimbursement claims are emailed here. Leave blank and nothing is sent to Hubdoc."}</span><input name="hubdocAddress" maxlength="120" value="${esc(org.hubdocAddress || "")}" placeholder="name@app.hubdoc.com"${lock}></label>
      ${org.companyId === "heartwood" ? "" : `<label>Accounts contact name<span class="sub">Optional. Timesheet emails start "Hi" and this name.</span><input name="accountsName" maxlength="80" value="${esc(org.accountsName || "")}"${lock}></label>`}
      <label>Email sign-off<input name="signoff" required maxlength="80" value="${esc(org.signoff)}"${lock}></label>
      ${org.companyId === "heartwood" ? "" : `<label>Job number prefix<span class="sub">Optional, up to 5 letters or numbers. Blank uses ${esc(jobPrefixHint(org))}.</span><input name="jobPrefix" maxlength="5" value="${esc(org.jobPrefix || "")}" placeholder="${esc(jobPrefixHint(org))}" autocapitalize="characters"${lock}></label>`}
      ${logoFieldHtml(org, { canEdit })}
      ${canEdit ? `<div class="btns"><button type="submit" class="primary">Save company details</button></div>` : `<p class="sub">Only a company admin can change these.</p>`}
      <p class="powered">${esc(POWERED_BY)}</p>
    </form>
    ${routingSettingsHtml(loadRoutingConfig(), { canEdit, region })}
    ${billingCard(org, canEdit)}`;
}

function billingCard(org, canEdit) {
  if (!canEdit || !org || org.companyId === "heartwood" || org.isTest || org.plan === "friend") return "";
  const status = (org.billing && org.billing.status) || "not-configured";
  const subscribed = !!(org.billing && org.billing.stripeCustomerId);
  const label = status === "active" ? "Active" : status === "trialing" ? "Trialing" : status === "past_due" ? "Past due" : status === "canceled" ? "Canceled" : "Not set up";
  const founding = companyLaunchPromo(org);
  const trialCopy = founding
    ? (companyRegion(org) === "US"
      ? `${LAUNCH_PROMO_LABEL}. After that, CallUp is $50 a month including 1 person, plus $5 a month for each extra staff member. Sales tax is added at checkout when it applies.`
      : `${LAUNCH_PROMO_LABEL}. After that, CallUp is A$50 a month including 1 person, plus A$5 a month for each extra staff member. GST is added at checkout.`)
    : (companyRegion(org) === "US"
      ? "The trial is 14 days and does not ask for a card. CallUp is $50 a month including 1 person, plus $5 a month for each extra staff member. Sales tax is added at checkout when it applies."
      : "The trial is 14 days and does not ask for a card. CallUp is A$50 a month including 1 person, plus A$5 a month for each extra staff member. GST is added at checkout.");
  return `<div class="card" id="billingcard">
    <h2>Billing</h2>
    ${founding ? `<p class="launch-promo" id="foundingcrew" role="status">${esc(LAUNCH_PROMO_LABEL)}</p>` : ""}
    <p class="sub">${trialCopy}</p>
    <p>Status: <b>${esc(label)}</b></p>
    ${subscribed
      ? `<button type="button" class="primary" id="billportal">Manage billing</button>`
      : `<button type="button" class="primary" id="billsub">Subscribe</button>`}
    ${referralBoxHtml()}
  </div>`;
}

// Admin billing card only. Crew never receive this markup, so they never see the price or the code.
export function referralBoxHtml(info) {
  const origin = typeof location !== "undefined" && location.origin ? location.origin : "https://app.callupapp.com.au";
  const link = info && info.link ? info.link : (info && info.code ? referralLink(info.code, origin) : "");
  if (!info || !info.code) {
    return `<div id="referralbox">
      <p>Refer another business. When they start paying, you get 2 months free.</p>
      <p class="sub" id="referralstatus">Loading your referral link…</p>
    </div>`;
  }
  const pending = Number(info.pending) || 0;
  const earned = Number(info.earned) || 0;
  return `<div id="referralbox">
    <p>Refer another business. When they start paying, you get 2 months free.</p>
    <p>Your code: <b id="refcode">${esc(info.code)}</b></p>
    <p class="ref-row"><input id="reflink" readonly value="${esc(link)}" aria-label="Referral link"> <button type="button" class="sm-btn" id="refcopy">Copy</button></p>
    <p class="sub" id="refcount">${esc(pending)} pending · ${esc(earned)} earned</p>
  </div>`;
}

function dayWord(n) {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

// Small admin reminder from day one. Last 3 days use the shorter line. Dismiss is for this session only.
export function trialBannerHtml(access = {}) {
  const n = access.daysLeft || 1;
  const text = access.remind ? `Trial ends in ${dayWord(n)}:` : `${dayWord(n)} left in your free trial.`;
  const button = access.remind ? "Subscribe" : "Subscribe now";
  return `<div class="trial-banner" id="trialbanner" role="status"><span>${esc(text)}</span> <button type="button" class="sm-btn" id="trialsub">${button}</button> <button type="button" class="sm-btn" id="trialdismiss">Dismiss</button></div>`;
}

export function pausedAdminHtml(access = {}) {
  const until = access.deleteAt
    ? `Your data is kept until ${when(access.deleteAt)}. Subscribe before then and everything comes back.`
    : "Subscribe to restore this company.";
  return `<form class="card login" id="paused">
    <h2>Your free trial has ended</h2>
    <p>This account is paused. CallUp is A$50 a month including 1 person, plus A$5 a month for each extra staff member. GST is added at checkout.</p>
    <p>${esc(until)}</p>
    ${access.manageBilling
      ? `<button class="big primary" type="button" id="billportal">Manage billing</button>`
      : `<button class="big primary" type="button" id="billsub">Subscribe</button>`}
    <button class="big ghost" type="button" data-raise-ticket>Raise ticket</button>
    <button class="big ghost" type="button" id="pausedout">Sign out</button>
  </form>`;
}

export function pausedStaffHtml() {
  return `<form class="card login" id="paused">
    <h2>Account paused</h2>
    <p>This company's account is paused. Ask your admin to subscribe.</p>
    <button class="big ghost" type="button" data-raise-ticket>Raise ticket</button>
    <button class="big ghost" type="button" id="pausedout">Sign out</button>
  </form>`;
}

export function pausedOwnerHtml({ platformOwner = false } = {}) {
  return `<form class="card login" id="paused">
    <h2>Account paused</h2>
    <p>This account has been paused.</p>
    ${platformOwner ? `<button class="big primary" type="button" id="pausedhome">Back to Master</button>` : ""}
    <button class="big ghost" type="button" data-raise-ticket>Raise ticket</button>
    <button class="big ghost" type="button" id="pausedout">Sign out</button>
  </form>`;
}

// The platform owner is inside a company opened from Master. The session doc is the only switch.
export const RETURN_MASTER_KEY = "callup.returnMaster";
export const IN_COMPANY_VIEW_KEY = "callup.inCompanyView";
export const ADMIN_VIEW_PARAM = "adminView";

export function viewingAnotherCompany({ platformOwner = false, sessionCompanyId = "" } = {}) {
  return platformOwner === true && String(sessionCompanyId || "").trim().length > 0;
}

// Dark brown Admin view bar. The master button is only for the platform owner while that session is open.
// An admin on My jobs still gets the existing Admin view button, with nothing extra.
export function adminViewBannerHtml({ platformOwner = false, sessionCompanyId = "", companyName = "", operatorAdmin = false } = {}) {
  const viewing = viewingAnotherCompany({ platformOwner, sessionCompanyId });
  const adminButton = operatorAdmin
    ? `<button class="mback adminback" id="toadmin" type="button">Admin view</button>`
    : "";
  if (!viewing) return adminButton;
  const name = String(companyName || "").trim();
  const label = `Admin view${name ? " · " + esc(name) : ""}`;
  const title = operatorAdmin ? "" : `<span class="adminview-label">${label}</span>`;
  return `<div class="adminview-banner" role="status">${title}${adminButton}<button type="button" class="adminview-back" id="backmaster">Back to master page</button></div>`;
}

export function clearedCompanySession() {
  return { companyId: "" };
}

export function companyHistoryState(companyId) {
  return { callupView: "company", companyId: String(companyId || "").trim() };
}

export function masterHistoryState() {
  return { callupView: "master" };
}

export function historyStepOnEnter(current, companyId) {
  const next = companyHistoryState(companyId);
  if (current && current.callupView === "company" && current.companyId === next.companyId) return { action: "keep", state: next };
  return { action: "push", state: next };
}

export function historyStepOnMasterReturn(current) {
  if (current && current.callupView === "company") return { action: "replace", state: masterHistoryState() };
  return { action: "push", state: masterHistoryState() };
}

export function urlMarksCompanyView(search) {
  const raw = String(search || "");
  const q = raw.includes("?") ? raw.slice(raw.indexOf("?")) : raw;
  return new URLSearchParams(q).get(ADMIN_VIEW_PARAM) === "1";
}

export function withCompanyViewParam(href, on) {
  const url = new URL(href, "https://app.callupapp.com.au");
  if (on) url.searchParams.set(ADMIN_VIEW_PARAM, "1");
  else url.searchParams.delete(ADMIN_VIEW_PARAM);
  return url.pathname + url.search + url.hash;
}

export function takeReturnMasterFlag(storage) {
  if (!storage || typeof storage.getItem !== "function") return false;
  let on = false;
  try { on = storage.getItem(RETURN_MASTER_KEY) === "1"; } catch { return false; }
  if (!on) return false;
  try { storage.removeItem(RETURN_MASTER_KEY); } catch { /* still leave the company view */ }
  return true;
}

// How to treat the saved session on a fresh load.
// A reload keeps the company view. Back onto an address without the mark leaves it and opens Master.
export function bootCompanyView({ platformOwner = false, sessionCompanyId = "", urlMarked = false, navType = "", returnMaster = false } = {}) {
  const companyId = String(sessionCompanyId || "").trim();
  if (platformOwner !== true) return { action: "ignore", clearSession: false, companyId: "" };
  if (returnMaster) return { action: "master", clearSession: companyId.length > 0, companyId: "" };
  if (!companyId) return { action: urlMarked ? "strip-mark" : "ignore", clearSession: false, companyId: "" };
  if (urlMarked) return { action: "stay", clearSession: false, companyId };
  if (navType === "back_forward") return { action: "master", clearSession: true, companyId: "" };
  return { action: "stay-and-mark", clearSession: false, companyId };
}

function accountBadgeHtml(row) {
  const label = (row && row.accountBadge) || "Active";
  const cls = label === "Paused (owner)" ? "co-owner-pause"
    : label === "Paused (trial ended)" ? "co-trial-pause"
    : label === "Trial" ? "co-trial"
    : "co-active";
  return `<span class="co-badge ${cls}">${esc(label)}</span>`;
}

function ownerActions(row, ownCompanyId) {
  if (!row || row.id === "heartwood" || (ownCompanyId && row.id === ownCompanyId)) {
    return `<p class="sub">This company cannot be paused or deleted.</p>`;
  }
  const pause = row.ownerPaused
    ? `<button type="button" class="primary" id="ownerreactivate">Reactivate</button>`
    : `<button type="button" class="primary" id="ownerpause">Pause</button>`;
  const held = row.ownerPausedBy
    ? `<p class="sub">Owner pause: ${row.ownerPaused ? "paused" : "reactivated"} by ${esc(row.ownerPausedBy)}${row.ownerPausedAt ? " · " + esc(when(row.ownerPausedAt)) : ""}. Data is kept.</p>`
    : "";
  return `<div class="btns owner-actions">${pause}<button type="button" class="ghost" id="ownerdeleteopen">Delete</button></div>
    ${held}
    <dialog class="owner-delete" id="ownerdelete">
      <form id="ownerdeleteform">
        <h3>Delete ${esc(row.name)}</h3>
        <p>Type the company name exactly. This deletes the company and all of its data.</p>
        <label>Company name<input name="confirmName" autocomplete="off" aria-label="Type the company name to confirm"></label>
        <p id="ownerdeleteerr" class="err"></p>
        <div class="btns"><button type="button" class="ghost" id="ownerdeletecancel">Cancel</button><button type="submit" class="primary" id="ownerdeletego">Delete company</button></div>
      </form>
    </dialog>`;
}

function badge(row) {
  if (row.isTest) return `<span class="co-badge co-test">TEST</span>`;
  if (row.plan === "friend") return `<span class="co-badge co-friend">FRIEND</span>`;
  return "";
}

export function masterPageHtml(companies, filters = {}, invites = [], currentOrigin = "", justCreated = "", now = Date.now()) {
  const rows = filterMaster(companies, filters);
  const totals = masterTotals(companies);
  const q = filters.q || "";
  const status = filters.status || "all";
  const plan = filters.plan || "all";
  const opt = (value, current, label) => `<option value="${value}"${value === current ? " selected" : ""}>${label}</option>`;
  const body = rows.map(row => `<tr data-company="${esc(row.id)}" class="master-row">
      <td><b>${esc(row.name)}</b> ${badge(row)}<div class="sub">${esc(row.email)}${row.phone ? " · " + esc(row.phone) : ""}</div></td>
      <td>${esc(row.abn)}</td>
      <td>${esc(when(row.signedUpAt))}</td>
      <td>${esc(row.planLabel)}${row.trialEndsAt && row.plan === "trial" && !row.isTest ? `<div class="sub">until ${esc(when(row.trialEndsAt))}</div>` : ""}${row.plan === "friend" ? `<div class="sub">${row.friendEndsAt ? "until " + esc(when(row.friendEndsAt)) : "no expiry"}</div>` : ""}<div class="sub">${esc(row.billingStatus || "")}</div></td>
      <td>${row.staffCount}</td>
      <td>${row.jobCount}</td>
      <td>${esc(when(row.lastActivityAt))}</td>
      <td>${accountBadgeHtml(row)}${row.status !== "active" ? `<div class="sub">${esc(row.status)}</div>` : ""}</td>
    </tr>`).join("");
  const rank = state => state === "pending" ? 0 : state === "used" ? 1 : state === "expired" ? 2 : 3;
  const inviteRows = (invites || []).map(inv => ({ inv, state: friendInviteState(inv, now) }))
    .sort((a, b) => rank(a.state) - rank(b.state) || String(a.inv.id).localeCompare(String(b.inv.id))).map(({ inv, state }) => {
    const pending = state === "pending";
    const link = pending ? friendInviteLink(inv.id, currentOrigin, inv.email || "") : "";
    const ends = friendInviteExpiresAt(inv);
    const mail = pending ? friendMailLabel(inv) : (inv.email ? esc(inv.email) : "");
    return `<li class="friend-invite" data-friend-status="${esc(state)}">
      <div>
        <code>${esc(inv.id)}</code> · ${esc(state)}${inv.companyId ? " · " + esc(inv.companyId) : ""}${pending && ends ? ` <span class="sub">until ${esc(when(ends))}</span>` : ""}
        ${mail ? `<p class="sub friend-mail" data-friend-mail="${esc(inv.id)}">${esc(mail)}</p>` : ""}
        ${link ? `<p class="invite-link">${esc(link)}</p>` : ""}
      </div>
      ${pending ? `<div class="inviteacts"><button type="button" data-friend-copy="${esc(link)}">Copy link</button>${inv.email ? `<button type="button" data-friend-resend="${esc(inv.id)}">Resend email</button>` : ""}<button type="button" class="ghost" data-friend-revoke="${esc(inv.id)}">Revoke</button></div>` : ""}
    </li>`;
  }).join("");
  return `<div class="sm-head"><h1>Master</h1><span class="sub">Platform owner · account details only</span></div>
    <div class="master-totals">
      <div class="tile"><span class="big">${totals.companies}</span><span class="nm">Companies</span></div>
      <div class="tile"><span class="big">${totals.activeTrials}</span><span class="nm">Active trials</span></div>
      <div class="tile"><span class="big">${totals.paying}</span><span class="nm">Paying customers</span></div>
      <div class="tile"><span class="big">${totals.friends || 0}</span><span class="nm">Friend trials</span></div>
      <div class="tile"><span class="big">${totals.staff}</span><span class="nm">Total staff</span></div>
    </div>
    <div class="card master-tools">
      <form id="testco" class="jf">
        <h2>Test company</h2>
        <p class="sub">Not a customer. No emails are sent and nothing is billed. Archive keeps the record.</p>
        <label>Name<input name="name" required maxlength="80" placeholder="Yard demo"></label>
        <label class="ck"><input type="checkbox" name="demo"> Add sample jobs and staff names</label>
        <button class="primary" type="submit">Create test company</button>
        <p id="testerr" class="err"></p>
      </form>
      <form id="friendinv" class="jf">
        <h2>Friend trial invite</h2>
        <p class="sub">A real company that is never billed. One use, works for 14 days, and you can revoke it before it is used. Enter their email and CallUp emails them the link, or leave it blank and copy the link to send yourself.</p>
        <label>Friend's email<span class="sub">Optional.</span><input name="friendEmail" type="email" maxlength="120" autocomplete="off" placeholder="name@example.com"></label>
        <button class="primary" type="submit">Create friend invite</button>
        <p id="friendout" class="sub">${esc(justCreated || "")}</p>
        <ul class="friend-codes">${inviteRows || `<li class="muted">No invites yet.</li>`}</ul>
      </form>
    </div>
    <form id="masterf" class="bar master-filters">
      <input id="masterq" type="search" placeholder="Search name, ABN, email" value="${esc(q)}" aria-label="Search companies">
      <select id="masterstatus" aria-label="Status">${opt("all", status, "All statuses")}${opt("active", status, "Active")}${opt("suspended", status, "Suspended")}${opt("archived", status, "Archived")}</select>
      <select id="masterplan" aria-label="Plan">${opt("all", plan, "All plans")}${opt("trial", plan, "Active trial")}${opt("trial-ended", plan, "Trial ended")}${opt("friend", plan, "Friend")}${opt("paid", plan, "Paying")}${opt("test", plan, "Test")}</select>
    </form>
    <div class="card master-table-wrap"><table class="jt master-table"><thead><tr>
      <th>Company</th><th>ABN</th><th>Signed up</th><th>Plan</th><th>Staff</th><th>Jobs</th><th>Last activity</th><th>Status</th>
    </tr></thead><tbody>${body || `<tr><td colspan="8" class="muted">No companies match.</td></tr>`}</tbody></table></div>
    <div id="masterdetail"></div>`;
}

export function masterDetailHtml(row, { ownCompanyId = "" } = {}) {
  if (!row) return "";
  const testActions = row.isTest && row.status !== "archived"
    ? `<div class="btns"><button type="button" id="testopen">Open as admin</button><button type="button" id="testreset">Reset demo data</button><button type="button" id="testarchive">Archive</button></div>`
    : "";
  const friendActions = !row.isTest && row.plan === "friend"
    ? `<form id="friendplan" class="jf"><label>Friend end date<span class="sub">Leave blank for no expiry.</span><input name="end" type="date"></label>
        <div class="btns"><button type="submit" name="act" value="extend">Save end date</button><button type="submit" name="act" value="trial">Convert to trial</button><button type="submit" name="act" value="paid">Convert to paid</button></div></form>`
    : "";
  return `<article class="card master-detail" id="mastercard">
    <div class="sm-head"><h2>${esc(row.name)} ${badge(row)} ${accountBadgeHtml(row)}</h2><button type="button" class="ghost" id="masterclose">Close</button></div>
    <p class="sub">${row.isTest ? "Test company. Opening it does not show another company's jobs. Nothing is emailed or billed." : "Account details only. Job descriptions, photos and amounts are not shown."}</p>
    ${ownerActions(row, ownCompanyId)}
    ${testActions}${friendActions}
    <dl class="master-dl">
      <div><dt>Legal name</dt><dd>${esc(row.legalName)}</dd></div>
      <div><dt>ABN</dt><dd>${esc(row.abn)}</dd></div>
      <div><dt>Contact</dt><dd>${esc(row.phone || "—")} · ${esc(row.email)}</dd></div>
      <div><dt>Address</dt><dd>${esc(row.address)}</dd></div>
      <div><dt>Accounts email</dt><dd>${esc(row.accountsEmail)}</dd></div>
      <div><dt>Hubdoc</dt><dd>${esc(row.hubdocAddress || "—")}</dd></div>
      <div><dt>Signed up</dt><dd>${esc(when(row.signedUpAt))}</dd></div>
      <div><dt>Plan</dt><dd>${esc(row.planLabel)}</dd></div>
      <div><dt>Billing</dt><dd>${esc(row.billingStatus || "")}</dd></div>
      <div><dt>Trial ends</dt><dd>${row.plan === "trial" ? esc(when(row.trialEndsAt)) : "—"}</dd></div>
      <div><dt>Staff</dt><dd>${row.staffCount}</dd></div>
      <div><dt>Jobs</dt><dd>${row.jobCount}</dd></div>
      <div><dt>Last activity</dt><dd>${esc(when(row.lastActivityAt))}</dd></div>
      <div><dt>Status</dt><dd>${esc(row.status)}</dd></div>
    </dl>
  </article>`;
}

export function failureText(code, region = "AU") {
  const map = {
    name: "Enter the company name.",
    legalName: "Enter the legal name.",
    abn: label("taxIdError", region),
    address: "Enter the company address.",
    street: "Enter the street address.",
    suburb: label("suburbError", region),
    state: "Choose a state.",
    postcode: label("postcodeError", region),
    phone: "Check the phone number.",
    email: "Enter a valid company email.",
    accountsEmail: "Enter the accounts email that should receive hours spreadsheets.",
    hubdoc: "Hubdoc addresses end in @app.hubdoc.com, or leave the field blank.",
    logo: "Use a JPEG or PNG photo or file.",
    jobPrefix: "Job number prefix: up to 5 letters or numbers.",
    accountsName: "Check the accounts contact name.",
    "email-in-use": "That login email is already in use.",
    "weak-password": "Use a password of at least 8 characters.",
    "permission-denied": "That company could not be saved.",
    "name-taken": "That company name is already taken. Add something to make it different, such as your suburb or trade.",
    invite: "This friend invite has already been used or was revoked. Ask for a new link.",
    "invite-expired": "This friend invite has expired. Ask for a new link.",
  };
  return map[code] || "That didn't work. Try again.";
}
