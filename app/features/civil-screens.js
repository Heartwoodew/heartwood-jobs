// Screens for Civil Foreman mode. Strings are escaped here. No map on the home weather card.
import { FIRST_WEEK, GLOSSARY, SOURCES, STOP_CALLOUT, TOPICS, YOU_WILL_NEED, topicById } from "./foreman/guide.js";
import { HOLD_POINTS, TOOLBOX_TALKS } from "./foreman/extras.js";
import { LOGS } from "./foreman/logs.js";
import { CHOICE_CARDS, FLASH_CARDS, topicLabel } from "./foreman/quiz.js";
import { UNIT_GROUPS } from "./foreman/units.js";
import {
  GRADE_FORMULA, TRENCH_FORMULA, PAD_FORMULA, LIME_FORMULA, DEWATER_FORMULA,
  COMPACTION_FORMULA, TRUCK_FORMULA, CONCRETE_FORMULA, SEEPAGE_RULE_OF_THUMB,
} from "./foreman/calcs.js";
import { formatDayLabel, formatDegrees, rainSentence, windSentence } from "./foreman/weather.js";
import { expiryLabel } from "./foreman-people.js";
import {
  DAILY_HAZARD_CHECKS, HAZARD_TYPES, PERMIT_KINDS, PLANT_CHECKS, SAFETY_REFERENCES,
  SWMS_AWAITING_BODY, SWMS_AWAITING_TITLE,
} from "./civil-safety.js";

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function blockHtml(block) {
  if (!block) return "";
  if (block.kind === "text") return `<p>${esc(block.text)}</p>`;
  if (block.kind === "list") return `<ul>${block.items.map(item => `<li>${esc(item)}</li>`).join("")}</ul>`;
  if (block.kind === "steps") return block.steps.map(step => `<h4>${esc(step.title)}</h4><p>${esc(step.detail)}</p>`).join("");
  if (block.kind === "qa") return block.items.map(item => `<details class="cf-qa"><summary>${esc(item.title)}</summary><p>${esc(item.detail)}</p></details>`).join("");
  if (block.kind === "table") {
    const rows = block.rows.map(row => `<tr><th>${esc(row[0])}</th><td>${esc(row[1])}</td></tr>`).join("");
    return `<table class="cf-table"><thead><tr><th>${esc(block.columns[0])}</th><th>${esc(block.columns[1])}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  return "";
}

export function guideHomeHtml() {
  const cards = TOPICS.map(topic => `<a class="cf-card" data-guide="${esc(topic.id)}"><b>${esc(topic.label)}</b><span>${esc(topic.short)}</span></a>`).join("");
  return `<div class="sm-head"><h1>Foreman guide</h1><p class="sub">Reference for industrial pads, bulk earthworks, stormwater, sewer and water, and traffic. The project spec and the ITP still govern.</p></div>
    <label class="cf-search">Search the guide <input id="guidesearch" type="search" placeholder="CCTV, lime, TGS" autocomplete="off"></label>
    <div id="guideresults"></div>
    <div class="cf-grid">${cards}</div>
    <section class="card"><h3>Stop and call</h3><p>${esc(STOP_CALLOUT)}</p></section>
    <section class="card"><h3>You will need</h3><ul>${YOU_WILL_NEED.map(item => `<li>${esc(item)}</li>`).join("")}</ul></section>
    <p class="sub"><button type="button" class="sm-btn" data-guide="glossary">Glossary</button>
      <button type="button" class="sm-btn" data-guide="week">First week</button>
      <button type="button" class="sm-btn" data-guide="holds">Hold points</button>
      <button type="button" class="sm-btn" data-guide="toolbox">Toolbox talks</button></p>`;
}

export function guideTopicHtml(id, ticks = {}) {
  if (id === "glossary") {
    const rows = GLOSSARY.map(entry => `<tr><th>${esc(entry.term)}</th><td>${esc(entry.meaning)}</td></tr>`).join("");
    return `<div class="sm-head"><h1>Glossary</h1></div><table class="cf-table"><tbody>${rows}</tbody></table>`;
  }
  if (id === "week") {
    const items = FIRST_WEEK.map(item => `<label class="ck"><input type="checkbox" data-week="${esc(item.id)}"${ticks[item.id] ? " checked" : ""}> ${esc(item.text)}</label>`).join("");
    return `<div class="sm-head"><h1>First week</h1></div><form id="weekform" class="card">${items}<button class="primary" type="submit">Save checklist</button></form>`;
  }
  if (id === "holds") {
    const items = HOLD_POINTS.map(item => `<label class="ck"><input type="checkbox" data-hold="${esc(item.id)}"${ticks[item.id] ? " checked" : ""}> <b>${esc(item.title)}</b><span class="sub">${esc(item.detail)}</span></label>`).join("");
    return `<div class="sm-head"><h1>Hold points and ITP</h1><p class="sub">Reminders only. The project ITP is the list that counts.</p></div><form id="holdform" class="card">${items}<button class="primary" type="submit">Save today's ticks</button></form>`;
  }
  if (id === "toolbox") {
    const cards = TOOLBOX_TALKS.map(talk => `<article class="card"><h3>${esc(talk.title)}</h3><p class="sub">${esc(topicLabel(talk.topic))} · ${esc(talk.minutes)}</p><ul>${talk.points.map(point => `<li>${esc(point)}</li>`).join("")}</ul><p><b>Stop:</b> ${esc(talk.stop)}</p></article>`).join("");
    return `<div class="sm-head"><h1>Toolbox talk</h1><p class="sub">Pick one five-minute topic. These are talk prompts, not a SWMS.</p></div>${cards}`;
  }
  const topic = topicById(id);
  if (!topic) return guideHomeHtml();
  const sections = topic.sections.map(section => `<section class="card"><h3>${esc(section.heading)}</h3>${section.caption ? `<p class="sub">${esc(section.caption)}</p>` : ""}${section.blocks.map(blockHtml).join("")}</section>`).join("");
  const sources = SOURCES.map(source => `<li><a href="${esc(source.href)}" rel="noopener">${esc(source.title)}</a> <span class="sub">${esc(source.site)}${source.note ? " · " + esc(source.note) : ""}</span></li>`).join("");
  return `<div class="sm-head"><h1>${esc(topic.label)}</h1><p class="sub">${esc(topic.short)}</p></div>${sections}<section class="card"><h3>Sources</h3><ul>${sources}</ul></section>`;
}

const CALCS = [
  ["grade", "Pipe grade and inverts", GRADE_FORMULA],
  ["trench", "Trench and backfill", TRENCH_FORMULA],
  ["pad", "Cut and fill", PAD_FORMULA],
  ["lime", "ASS lime dosing", LIME_FORMULA],
  ["dewater", "Indicative dewatering", DEWATER_FORMULA],
  ["compaction", "Compaction and moisture", COMPACTION_FORMULA],
  ["trucks", "Truck cycles", TRUCK_FORMULA],
  ["concrete", "Concrete for pits and headwalls", CONCRETE_FORMULA],
  ["units", "Units", ["Length, area, volume, mass, density, flow, and grade."]],
];

function numField(name, label, placeholder = "") {
  return `<label>${esc(label)}<input name="${esc(name)}" inputmode="decimal" placeholder="${esc(placeholder)}" autocomplete="off"></label>`;
}

export function calcsHomeHtml(which = "") {
  const links = CALCS.map(([id, label]) => `<button type="button" class="cf-card" data-calc="${id}"><b>${esc(label)}</b></button>`).join("");
  const current = CALCS.find(row => row[0] === which);
  const formula = current ? `<section class="card"><h3>${esc(current[1])}</h3><ul>${current[2].map(line => `<li>${esc(line)}</li>`).join("")}</ul></section>` : "";
  let form = "";
  if (which === "grade") form = `<form id="calcform" data-calc="grade" class="card">${numField("upstream", "Upstream invert (m AHD)", "12.450")}${numField("downstream", "Downstream invert (m AHD)", "12.200")}${numField("length", "Length (m)", "50")}${numField("chainage", "Chainage from upstream (m)", "20")}<button class="primary" type="submit">Calculate</button><div id="calcout"></div></form>`;
  if (which === "trench") form = `<form id="calcform" data-calc="trench" class="card">${numField("length", "Length (m)")}${numField("depth", "Depth (m)")}${numField("width", "Bottom width (m)")}${numField("batter", "Batter, horizontal per 1 vertical", "0")}${numField("bedding", "Bedding depth (m)", "0.1")}${numField("od", "Pipe outside diameter (m)")}${numField("bulk", "Bulking factor", "1.25")}${numField("imp", "Import factor", "1.3")}<button class="primary" type="submit">Calculate</button><div id="calcout"></div></form>`;
  if (which === "pad") form = `<form id="calcform" data-calc="pad" class="card">${numField("area", "Area (m²)")}${numField("cut", "Cut depth (m)")}${numField("fill", "Fill depth (m)")}${numField("bulk", "Bulking factor", "1.25")}${numField("imp", "Import factor", "1.3")}<button class="primary" type="submit">Calculate</button><div id="calcout"></div></form>`;
  if (which === "lime") form = `<form id="calcform" data-calc="lime" class="card"><label>Acidity unit<select name="unit"><option value="percentS">%S</option><option value="molH">mol H+/t</option></select></label>${numField("acidity", "Net acidity")}${numField("safety", "Safety factor", "1.5")}${numField("volume", "Volume (m³)")}${numField("density", "Bulk density (t/m³)", "1.6")}${numField("nv", "Neutralising value (%)", "95")}${numField("fine", "Fineness factor", "1")}${numField("area", "Pad area for guard layer (m²)")}<button class="primary" type="submit">Calculate</button><div id="calcout"></div></form>`;
  if (which === "dewater") {
    const grounds = Object.entries(SEEPAGE_RULE_OF_THUMB).map(([id, row]) => `<option value="${esc(id)}">${esc(row.label)}</option>`).join("");
    form = `<form id="calcform" data-calc="dewater" class="card">${numField("length", "Length (m)")}${numField("width", "Width (m)")}${numField("depth", "Water depth (m)")}${numField("pump", "Pump (L/s)")}${numField("inflow", "Inflow (L/s)", "0")}<label>Ground<select name="ground"><option value="">Not estimating seepage</option>${grounds}</select></label>${numField("floor", "Floor area (m²)")}<button class="primary" type="submit">Calculate</button><div id="calcout"></div></form>`;
  }
  if (which === "compaction") form = `<form id="calcform" data-calc="compaction" class="card">${numField("wet", "Wet density (t/m³)")}${numField("moisture", "Moisture (%)")}${numField("mdd", "MDD (t/m³)")}${numField("target", "Target density ratio (%)", "95")}<button class="primary" type="submit">Calculate</button><div id="calcout"></div></form>`;
  if (which === "trucks") form = `<form id="calcform" data-calc="trucks" class="card">${numField("volume", "Volume (m³)")}${numField("truck", "Truck capacity (m³)")}${numField("cycle", "Cycle (minutes)")}${numField("trucks", "Number of trucks", "1")}<button class="primary" type="submit">Calculate</button><div id="calcout"></div></form>`;
  if (which === "concrete") form = `<form id="calcform" data-calc="concrete" class="card"><p class="sub">Pit. Leave zeros for a part you are not pouring.</p>${numField("el", "External length (m)")}${numField("ew", "External width (m)")}${numField("wt", "Wall thickness (m)")}${numField("wh", "Wall height (m)")}${numField("base", "Base thickness (m)")}${numField("lid", "Lid thickness (m)")}${numField("ol", "Opening length (m)")}${numField("ow", "Opening width (m)")}${numField("waste", "Waste factor", "0.05")}<button class="primary" type="submit">Calculate pit</button><div id="calcout"></div></form>`;
  if (which === "units") {
    const groups = UNIT_GROUPS.map(group => `<label>${esc(group.label)}<select name="g-${esc(group.id)}">${group.units.map(unit => `<option value="${esc(unit.id)}">${esc(unit.label)}</option>`).join("")}</select></label>`).join("");
    form = `<form id="calcform" data-calc="units" class="card">${numField("value", "Value")}${groups}<button class="primary" type="submit">Convert to the group's base</button><div id="calcout"></div></form>`;
  }
  return `<div class="sm-head"><h1>Field calculators</h1><p class="sub">Indicative. The drawing and the ASS or dewatering plan govern.</p></div><div class="cf-grid">${links}</div>${formula}${form}`;
}

export function weatherHomeHtml(days) {
  if (!days || !days.length) return `<section class="hsec wx-home" id="wxhome" aria-label="Five day forecast"><div class="hsec-h">Next 5 days <small>Yatala</small></div><p class="muted pad">Forecast loads when this phone has a signal.</p></section>`;
  const cards = days.map(day => `<article class="wx-day"><b>${esc(formatDayLabel(day.date))}</b><span>${esc(day.summary)} ${esc(formatDegrees(day.maxC))}</span><span class="sub">${esc(rainSentence(day))}</span><span class="sub">${esc(windSentence(day))}</span>${day.wet ? `<span class="qpill q-alert">Wet day</span>` : ""}${day.windy ? `<span class="qpill q-alert">Windy</span>` : ""}</article>`).join("");
  return `<section class="hsec wx-home" id="wxhome" aria-label="Five day forecast"><div class="hsec-h">Next 5 days <small>site forecast</small></div><div class="wx-row">${cards}</div><p class="sub pad">Indicative only. Open-Meteo. No map on this card.</p></section>`;
}

export function weatherPageHtml(days) {
  return `<div class="sm-head"><h1>Weather</h1><p class="sub">Five-day forecast. The radar below is not on Home.</p></div>
    ${weatherHomeHtml(days)}
    <section class="card"><h3>Rain radar</h3><p class="sub">RainViewer frames for the last two hours, then the nowcast. SEQ view.</p><div id="radarmap" class="radar-map" role="region" aria-label="Rain radar"></div><p id="radarnote" class="sub"></p></section>`;
}

export function alertStripHtml(alerts) {
  const rows = (alerts || []).slice(0, 8);
  if (!rows.length) return "";
  const items = rows.map(row => `<li><b>${esc(row.who)}</b> · ${esc(row.what)} · ${esc(expiryLabel(row.state))}${row.expires ? " · " + esc(row.expires) : ""}</li>`).join("");
  return `<section class="hsec attn"><div class="hsec-h">Tickets and insurance</div><ul>${items}</ul></section>`;
}

export function qaPageHtml(records, jobs) {
  const tabs = LOGS.map(log => `<button type="button" class="sm-btn" data-qa="${esc(log.id)}">${esc(log.title)}</button>`).join("");
  const jobOpts = `<option value="">No job</option>` + (jobs || []).slice(0, 80).map(job => `<option value="${esc(job.id)}">${esc(job.label || job.id)}</option>`).join("");
  return `<div class="sm-head"><h1>QA logs</h1><p class="sub">Prestart, dewatering, ASS, pipe lots, compaction, traffic and the daily diary. Linked to a job. Export is CSV or print.</p></div>
    <div class="cf-grid">${tabs}</div>
    <form id="qaform" class="card" hidden>
      <h3 id="qatitle"></h3>
      <p class="sub" id="qablurb"></p>
      <label>Date<input name="date" type="date" required></label>
      <label>Job<select name="jobId">${jobOpts}</select></label>
      <div id="qafields"></div>
      <label>Notes<textarea name="notes" maxlength="2000"></textarea></label>
      <button class="primary" type="submit">Save log</button>
      <button type="button" class="sm-btn" id="qacsv">Download CSV</button>
      <button type="button" class="sm-btn" id="qaprint">Print</button>
    </form>
    <div id="qalist"></div>`;
}

export function quizHtml(card, score) {
  const totals = score || { correct: 0, wrong: 0 };
  if (!card) return `<div class="sm-head"><h1>Quiz</h1><p class="sub">${totals.correct} right, ${totals.wrong} to revisit.</p></div><p class="muted">No cards.</p>`;
  const choices = card.choices ? card.choices.map((choice, index) => `<button type="button" class="sm-btn" data-choice="${index}">${esc(choice)}</button>`).join("") : `<button type="button" class="sm-btn" id="quizshow">Show answer</button><p id="quizanswer" hidden>${esc(card.answer || "")}</p><button type="button" class="sm-btn" data-flash="1">I had it</button><button type="button" class="sm-btn" data-flash="0">Missed it</button>`;
  return `<div class="sm-head"><h1>Quiz</h1><p class="sub">${esc(topicLabel(card.topic))} · ${totals.correct} right, ${totals.wrong} to revisit.</p></div>
    <article class="card" data-quiz="${esc(card.id)}" data-topic="${esc(card.topic)}"><h3>${esc(card.prompt)}</h3>${choices}<p id="quizexplain" class="sub" hidden></p></article>`;
}

export function civilClientFieldHtml(value) {
  return `<div class="client-field"><label for="jf-client">Builder (optional)</label><input id="jf-client" name="client" value="${esc(value)}" autocomplete="off" autocapitalize="words" placeholder="Builder or principal, if you have the name"></div>`;
}

export function directorySectionHtml(rows, { canSeeRates = false } = {}) {
  const cards = (rows || []).map(row => `<article class="card" data-directory="${esc(row.id)}"><b>${esc(row.company || "Subcontractor")}</b><div class="sub">${esc(row.trade || "")} · ${esc(row.contact || "")}</div><div class="sub">ABN ${esc(row.abn || "—")} · QBCC ${esc(row.qbcc || "—")}</div><p class="sub">${esc(row.plant || "")}</p></article>`).join("");
  return `<section class="card" id="directory"><h2>Subcontractor directory</h2>
    <p class="sub">Companies you bring in. Own crew stay on the list above, marked crew. Rates are office only.</p>
    <div class="seg" role="group" aria-label="Who"><button type="button" data-kindf="all">All</button><button type="button" data-kindf="crew">Crew</button><button type="button" data-kindf="subcontractor">Subcontractors</button></div>
    ${cards || `<p class="muted">No subcontractors yet.</p>`}
    <form id="dirform" class="invitef">
      <h3>Add a subcontractor</h3>
      <label>Company<input name="company" required maxlength="120"></label>
      <label>Contact<input name="contact" maxlength="80"></label>
      <label>Phone<input name="phone" maxlength="40"></label>
      <label>Trade<input name="trade" maxlength="80"></label>
      <label>ABN<input name="abn" maxlength="20"></label>
      <label>QBCC licence<input name="qbcc" maxlength="40"></label>
      <label>QBCC expiry<input name="qbccExpiry" type="date"></label>
      <label>Public liability expiry<input name="plExpiry" type="date"></label>
      <label>WorkCover expiry<input name="workcoverExpiry" type="date"></label>
      <label>Plant<textarea name="plant" maxlength="400"></textarea></label>
      ${canSeeRates ? `<label>Hourly rate<input name="hourly" inputmode="decimal"></label><label>Day rate<input name="day" inputmode="decimal"></label>` : ""}
      <button class="primary" type="submit">Save subcontractor</button>
    </form>
  </section>`;
}

export function safetyPageHtml({ swmsCount = 0, checks = DAILY_HAZARD_CHECKS } = {}) {
  const refs = SAFETY_REFERENCES.map(name => `<li>${esc(name)}</li>`).join("");
  const hazard = checks.map(([id, text]) => `<label class="ck"><input type="checkbox" data-hazard="${esc(id)}"> ${esc(text)}</label>`).join("");
  const plants = PLANT_CHECKS.map(plant => `<button type="button" class="sm-btn" data-plant="${esc(plant.id)}">${esc(plant.title)} prestart</button>`).join(" ");
  const permits = PERMIT_KINDS.map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join("");
  const types = HAZARD_TYPES.map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join("");
  const swms = swmsCount
    ? `<p class="sub">${swmsCount} employer SWMS on file. Sign-on is recorded against each PDF.</p>`
    : `<div class="card"><h3>${esc(SWMS_AWAITING_TITLE)}</h3><p>${esc(SWMS_AWAITING_BODY)}</p></div>`;
  return `<div class="sm-head"><h1>Safety</h1><p class="sub">Civil and industrial construction in Queensland. References are named only. No clause numbers are invented here.</p></div>
    <section class="card"><h3>Employer SWMS</h3>${swms}
      <form id="swmsform"><label>Title<input name="title" required maxlength="120"></label><label>Version<input name="version" maxlength="40"></label><label>Activity<input name="activity" maxlength="160" placeholder="Trenching over 1.5 m"></label><label>PDF<input name="file" type="file" accept="application/pdf"></label><button class="primary" type="submit">Add SWMS record</button></form>
    </section>
    <section class="card"><h3>Daily hazard check</h3><form id="hazardform">${hazard}<button class="primary" type="submit">Save today's check</button></form></section>
    <section class="card"><h3>Plant prestart</h3><p>${plants}</p><form id="plantform" hidden></form></section>
    <section class="card"><h3>Permits</h3><form id="permitform"><label>Type<select name="permitKind">${permits}</select></label><label>Location<input name="location" maxlength="160"></label><label>Holder<input name="holder" maxlength="80"></label><label>Notes<textarea name="notes" maxlength="1000"></textarea></label><button class="primary" type="submit">Save permit</button></form></section>
    <section class="card"><h3>Report a hazard or near miss</h3><form id="incidentform"><label>Type<select name="hazardType">${types}</select></label><label>What happened<textarea name="notes" required maxlength="2000"></textarea></label><button class="primary" type="submit">Save report</button></form><p class="sub">This sits with the company's incident record. It does not replace the employer's form.</p></section>
    <section class="card"><h3>Named references</h3><ul>${refs}</ul></section>`;
}

export function swmsAwaitingHtml() {
  return `<div class="sm-head"><h1>SWMS</h1></div><div class="card"><h3>${esc(SWMS_AWAITING_TITLE)}</h3><p>${esc(SWMS_AWAITING_BODY)}</p><p class="sub">Open Safety to add a title, version, activity and PDF, then record sign-on.</p><button type="button" class="sm-btn" data-view="safety">Open Safety</button></div>`;
}

export const FLASH_CARDS_EXPORT = FLASH_CARDS;
export const CHOICE_CARDS_EXPORT = CHOICE_CARDS;
