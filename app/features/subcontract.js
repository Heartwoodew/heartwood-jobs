// Subcontract screens. Admins link a company, send a job, and answer incoming work.
// Prices stay on a separate record. Crew names from the other company are not shown.
// This module does not talk to Firestore.

export const TRIAL_SIGNUP_URL = "https://app.callupapp.com.au/app/?signup=1";

const HIDDEN = ["notes", "assigned", "assignedNames", "completedBy", "completedByName", "log", "poAmount", "invoiceAmount", "quoteAmount", "xeroCheck"];

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function clip(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function sendJobView(job = {}) {
  return {
    id: String(job.id || ""),
    client: clip(job.client, 120),
    po: clip(job.po, 40),
    address: clip(job.address, 160),
    date: clip(job.date, 10),
    time: clip(job.time, 8),
    durationHrs: job.durationHrs == null || job.durationHrs === "" ? "" : String(job.durationHrs),
    description: clip(job.description, 400),
    contactName: clip(job.contactName || job.supervisorName, 80),
    contactPhone: clip(job.contactPhone || job.supervisorPhone, 40),
    contactEmail: clip(job.contactEmail || job.supervisorEmail, 120),
  };
}

export function linkedCompanies(rows = []) {
  return rows.filter(row => row && row.kind === "link" && row.status === "active" && row.otherCompanyId)
    .map(row => ({ id: row.otherCompanyId, name: row.otherCompanyName || row.otherCompanyId, linkId: row.linkId }));
}

export function pendingLinks(rows = []) {
  return rows.filter(row => row && row.kind === "link" && row.status === "pending");
}

// What an admin is allowed to see on an offer. Crew names and money fields are dropped
// even if a bad write put them on the document.
export function displayOffer(row = {}, price = null) {
  const share = row.share && typeof row.share === "object" ? row.share : {};
  const photos = Array.isArray(row.receiverPhotos) ? row.receiverPhotos.map(path => String(path).split("/").pop()).filter(Boolean) : [];
  const view = {
    offerId: row.offerId || "",
    role: row.role || "",
    status: row.status || "",
    fromCompanyName: row.fromCompanyName || "",
    toCompanyName: row.toCompanyName || "",
    otherCompanyName: row.role === "sender" ? (row.toCompanyName || "") : (row.fromCompanyName || ""),
    address: share.address || "",
    date: row.receiverDate || share.date || "",
    time: row.receiverTime || share.time || "",
    durationHrs: row.receiverDurationHrs != null ? row.receiverDurationHrs : (share.durationHrs != null ? share.durationHrs : ""),
    window: share.window || "",
    scope: share.scope || "",
    message: share.message || "",
    contactName: share.contactName || "",
    contactPhone: share.contactPhone || "",
    contactEmail: share.contactEmail || "",
    requirements: Array.isArray(share.requirements) ? share.requirements.map(item => item.text).filter(Boolean) : [],
    files: Array.isArray(row.files) ? row.files.map(file => file.name || "File") : [],
    swmsRequired: share.swmsRequired === true,
    inductionRequired: share.inductionRequired === true,
    customerName: share.customerName || "",
    po: share.po || "",
    receiverStatus: row.receiverStatus || "",
    photos,
    declineReason: row.declineReason || "",
    priceLabel: price && price.label ? price.label : (price && price.mode === "agreed" && price.amount != null ? "$" + Number(price.amount).toFixed(2) : "To be quoted"),
    priceAmount: price && price.mode === "agreed" ? price.amount : null,
  };
  for (const key of HIDDEN) delete view[key];
  return view;
}

function tick(name, label, detail, checked = true) {
  return `<label class="ck"><input type="checkbox" name="${esc(name)}" ${checked ? "checked" : ""}> <span>${esc(label)}${detail ? `<span class="sub"> ${esc(detail)}</span>` : ""}</span></label>`;
}

export function sendScreenHtml({ job, companies = [], files = [], error = "" } = {}) {
  const view = sendJobView(job || {});
  const options = companies.map(company => `<option value="${esc(company.id)}">${esc(company.name)}</option>`).join("");
  const docs = (files || []).filter(file => file.kind !== "photo");
  const docTicks = docs.map(file => `<label class="ck"><input type="checkbox" name="document" value="${esc(file.id)}" checked> <span>${esc(file.name || "Document")}</span></label>`).join("");
  return `<div class="sub-page" data-subcontract="send">
    <p class="sub"><button type="button" class="sm-btn" data-sub-back>Back</button></p>
    <h1>Send this job</h1>
    <p class="sub">Choose a linked company and tick what they should see. Crew never see the price. Their crew names do not come back to you.</p>
    <form id="subsend" class="sub-card">
      <label>Send to<select name="company" required>${options || `<option value="">No linked company yet</option>`}</select></label>
      <label>Price<select name="priceMode"><option value="quote">To be quoted</option><option value="agreed">Agreed price</option></select></label>
      <label data-agreed hidden>Agreed price $ (ex GST)<input name="amount" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <div class="sub-ticks">
        ${tick("customer", "Customer name", view.client, false)}
        ${tick("po", "Purchase order number", view.po, false)}
        ${tick("address", "Address", view.address)}
        ${tick("schedule", "Date, time and hours", [view.date, view.time, view.durationHrs ? view.durationHrs + "h" : ""].filter(Boolean).join(" · "))}
        ${tick("scope", "Scope", view.description)}
        ${tick("siteContact", "Site contact", [view.contactName, view.contactPhone].filter(Boolean).join(" · "))}
        ${tick("requirements", "Requirements", "")}
        ${tick("photos", "Photos on this job", "")}
        ${tick("swms", "SWMS required", "")}
        ${tick("induction", "Site induction required", "")}
      </div>
      ${docTicks ? `<h2>Documents</h2><div class="sub-ticks">${docTicks}</div>` : ""}
      <label>Message<textarea name="message" rows="3" maxlength="2000" placeholder="Anything the other company needs to know"></textarea></label>
      <p class="sub">Leave the price as “To be quoted” if you have not agreed a figure. The price is stored for admins only.</p>
      <p id="suberr" class="err">${esc(error)}</p>
      <div class="sub-actions"><button type="submit" class="sm-btn primary">Send job</button></div>
    </form>
  </div>`;
}

export function readSendForm(form) {
  const on = name => !!(form.querySelector && form.querySelector(`[name=${name}]`) && form.querySelector(`[name=${name}]`).checked);
  const value = name => (form[name] && form[name].value) || "";
  return {
    toCompanyId: value("company"),
    message: value("message"),
    include: {
      address: on("address"),
      schedule: on("schedule"),
      scope: on("scope"),
      siteContact: on("siteContact"),
      requirements: on("requirements"),
      photos: on("photos"),
      swms: on("swms"),
      induction: on("induction"),
      customer: on("customer"),
      po: on("po"),
      documents: [...form.querySelectorAll("[name=document]:checked")].length > 0,
      documentIds: [...form.querySelectorAll("[name=document]:checked")].map(el => el.value),
    },
    price: value("priceMode") === "agreed" ? { mode: "agreed", amount: value("amount") } : { mode: "quote" },
  };
}

function offerCard(view, { incoming = false } = {}) {
  const when = [view.date, view.time, view.durationHrs !== "" && view.durationHrs != null ? view.durationHrs + "h" : ""].filter(Boolean).join(" · ");
  const status = view.receiverStatus || view.status;
  return `<article class="sub-card" data-offer="${esc(view.offerId)}" data-status="${esc(view.status)}">
    <h2>${esc(view.otherCompanyName || "Company")}</h2>
    <p class="sub">${esc(status)}${when ? " · " + esc(when) : ""}</p>
    ${view.address ? `<p>${esc(view.address)}</p>` : ""}
    ${view.scope ? `<p>${esc(view.scope)}</p>` : ""}
    ${view.message ? `<p class="sub">${esc(view.message)}</p>` : ""}
    ${view.customerName ? `<p>Customer: ${esc(view.customerName)}</p>` : `<p class="sub">Customer name not shared</p>`}
    ${view.po ? `<p>PO ${esc(view.po)}</p>` : ""}
    <p class="sub">${esc(view.priceLabel || "To be quoted")}</p>
    ${incoming && view.status === "pending" ? `<div class="sub-actions"><button type="button" class="sm-btn primary" data-accept="${esc(view.offerId)}">Accept</button><button type="button" class="sm-btn" data-decline="${esc(view.offerId)}">Decline</button></div>` : ""}
    ${view.status === "accepted" ? `<div class="sub-actions"><button type="button" class="sm-btn" data-open-offer="${esc(view.offerId)}">View</button></div>` : ""}
  </article>`;
}

export function incomingScreenHtml({ offers = [], error = "" } = {}) {
  const waiting = offers.filter(row => row.status === "pending");
  const accepted = offers.filter(row => row.status === "accepted");
  const cards = waiting.map(row => offerCard(row, { incoming: true })).join("");
  const done = accepted.map(row => offerCard(row)).join("");
  return `<div class="sub-page" data-subcontract="incoming">
    <h1>Incoming jobs</h1>
    <p class="sub">Accept a job and it becomes a normal job for your crew. Decline it and the other company can send it somewhere else.</p>
    ${error ? `<p class="err">${esc(error)}</p>` : ""}
    ${cards || `<p class="sub">No jobs waiting.</p>`}
    ${done ? `<h2>Accepted</h2>${done}` : ""}
  </div>`;
}

export function acceptedScreenHtml(view = {}) {
  const when = [view.date, view.time, view.durationHrs !== "" && view.durationHrs != null ? view.durationHrs + "h" : ""].filter(Boolean).join(" · ");
  const photos = (view.photos || []).map(name => `<li>${esc(name)}</li>`).join("");
  return `<div class="sub-page" data-subcontract="accepted">
    <p class="sub"><button type="button" class="sm-btn" data-sub-back>Back</button></p>
    <h1>Accepted job</h1>
    <article class="sub-card">
      <h2>${esc(view.otherCompanyName || "Company")}</h2>
      <p>Status: ${esc(view.receiverStatus || view.status || "Accepted")}</p>
      <p>${when ? esc(when) : "No date yet"}</p>
      ${view.address ? `<p>${esc(view.address)}</p>` : ""}
      ${view.scope ? `<p>${esc(view.scope)}</p>` : ""}
      ${photos ? `<h2>Photos</h2><ul>${photos}</ul>` : `<p class="sub">No completion photos yet.</p>`}
      <p class="sub">Assign your own crew on the job. The other company does not see your crew names.</p>
      ${view.priceLabel ? `<p class="sub">${esc(view.priceLabel)}</p>` : ""}
    </article>
  </div>`;
}

export function inviteCardHtml(invite = {}) {
  if (!invite || !invite.url) return "";
  const mailed = invite.emailed ? "We also emailed them." : "Email is off, so share this link yourself.";
  return `<article class="sub-card" data-subcontract="invite">
    <h2>Not on CallUp yet</h2>
    <p>Send them this trial link.</p>
    <p><a href="${esc(invite.url)}">${esc(invite.url)}</a></p>
    <p class="sub">${esc(mailed)}</p>
  </article>`;
}

export function linkScreenHtml({ links = [], code = "", invite = null, error = "" } = {}) {
  const active = links.filter(row => row.kind === "link" && row.status === "active");
  const waiting = links.filter(row => row.kind === "link" && row.status === "pending");
  const rows = [...waiting, ...active].map(row => {
    const name = row.otherCompanyName || "Company";
    const accept = row.status === "pending" && row.direction === "in"
      ? `<div class="sub-actions"><button type="button" class="sm-btn primary" data-link-accept="${esc(row.linkId)}">Accept</button><button type="button" class="sm-btn" data-link-decline="${esc(row.linkId)}">Decline</button></div>`
      : "";
    const state = row.status === "active" ? "Linked" : (row.direction === "in" ? "Waiting for you" : "Waiting for them");
    return `<article class="sub-card"><h2>${esc(name)}</h2><p class="sub">${esc(state)}</p>${accept}</article>`;
  }).join("");
  return `<div class="sub-page" data-subcontract="links">
    <h1>Linked companies</h1>
    <p class="sub">Companies find each other with a connect code or an admin email. There is no public directory.</p>
    ${error ? `<p class="err">${esc(error)}</p>` : ""}
    ${code ? `<article class="sub-card"><p class="sub">Connect code</p><p class="sub-code">${esc(code)}</p><p class="sub">The other admin enters this code, then you accept.</p></article>` : ""}
    <form id="sublink" class="sub-card">
      <button type="button" class="sm-btn" id="subcode">Create a connect code</button>
      <label>Or their admin's email<input name="email" type="email" maxlength="120" placeholder="admin@company.com"></label>
      <div class="sub-actions"><button type="submit" class="sm-btn primary">Send link request</button></div>
    </form>
    ${inviteCardHtml(invite)}
    ${rows || `<p class="sub">No companies linked yet.</p>`}
  </div>`;
}

export function subcontractHubHtml(parts) {
  return `${incomingScreenHtml(parts)}${linkScreenHtml(parts)}`;
}

export function offerShowsCrew(html) {
  return /assignedNames|completedByName/.test(String(html || ""));
}
