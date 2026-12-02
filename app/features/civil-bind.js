// Event wiring for Civil Foreman screens. Firestore writes stay in app.js.
import { searchContent } from "./foreman/search.js";
import { parseLooseNumber } from "./foreman/number.js";
import { formatNumber } from "./foreman/number.js";
import {
  gradeFromInverts, trenchVolumes, padVolumes, limeDose, dewateringEstimate,
  dryDensityFromWet, densityRatio, truckLoads, pitConcrete,
} from "./foreman/calcs.js";
import { UNIT_GROUPS, convert } from "./foreman/units.js";
import { logById } from "./foreman/logs.js";
import { CHOICE_CARDS } from "./foreman/quiz.js";
import { plantById } from "./civil-safety.js";

function num(form, name) {
  const el = form.elements[name];
  return parseLooseNumber(el ? String(el.value || "") : "");
}

function lines(result) {
  if (!result) return "";
  if (!result.ok) return `<p class="err">${esc(result.error)}</p>`;
  const bits = Object.entries(result.value).filter(([, value]) => typeof value === "number" || value === null).map(([key, value]) => `<li>${esc(key)}: ${value === null ? "—" : esc(formatNumber(value))}</li>`);
  const warn = (result.warnings || []).map(warning => `<li>${esc(warning)}</li>`).join("");
  return `<ul>${bits.join("")}</ul>${warn ? `<ul class="sub">${warn}</ul>` : ""}`;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function bindGuide(root, handlers) {
  root.querySelectorAll("[data-guide]").forEach(button => {
    button.onclick = () => handlers.onOpen(button.dataset.guide);
  });
  const search = root.querySelector("#guidesearch");
  const results = root.querySelector("#guideresults");
  if (search && results) {
    search.oninput = () => {
      const hits = searchContent(search.value).slice(0, 12);
      results.innerHTML = hits.map(hit => `<button type="button" class="cf-hit" data-guide-hit="${esc(hit.href)}"><b>${esc(hit.title)}</b><span class="sub">${esc(hit.kind)} · ${esc(hit.snippet)}</span></button>`).join("");
      results.querySelectorAll("[data-guide-hit]").forEach(button => {
        button.onclick = () => {
          const href = button.dataset.guideHit || "";
          const topic = href.split("/").pop();
          handlers.onOpen(topic || "dewatering");
        };
      });
    };
  }
  const week = root.querySelector("#weekform");
  if (week) week.onsubmit = event => {
    event.preventDefault();
    const ticks = {};
    week.querySelectorAll("[data-week]").forEach(box => { ticks[box.dataset.week] = box.checked; });
    handlers.onSaveWeek(ticks);
  };
  const holds = root.querySelector("#holdform");
  if (holds) holds.onsubmit = event => {
    event.preventDefault();
    const ticks = {};
    holds.querySelectorAll("[data-hold]").forEach(box => { ticks[box.dataset.hold] = box.checked; });
    handlers.onSaveHolds(ticks);
  };
}

export function runCalc(form) {
  const which = form.dataset.calc;
  if (which === "grade") {
    return lines(gradeFromInverts({
      upstreamInvertM: num(form, "upstream"),
      downstreamInvertM: num(form, "downstream"),
      lengthM: num(form, "length"),
      chainageM: form.elements.chainage.value.trim() ? num(form, "chainage") : null,
    }));
  }
  if (which === "trench") {
    return lines(trenchVolumes({
      lengthM: num(form, "length"), depthM: num(form, "depth"), bottomWidthM: num(form, "width"),
      batterHperV: num(form, "batter") || 0, beddingDepthM: num(form, "bedding") || 0, pipeOdM: num(form, "od"),
      bulkingFactor: num(form, "bulk"), importFactor: num(form, "imp"),
    }));
  }
  if (which === "pad") {
    return lines(padVolumes({
      areaM2: num(form, "area"), cutDepthM: num(form, "cut") || 0, fillDepthM: num(form, "fill") || 0,
      bulkingFactor: num(form, "bulk"), importFactor: num(form, "imp"),
    }));
  }
  if (which === "lime") {
    return lines(limeDose({
      acidity: num(form, "acidity"), acidityUnit: form.elements.unit.value === "molH" ? "molH" : "percentS",
      safetyFactor: num(form, "safety"), volumeM3: num(form, "volume"), bulkDensityTPerM3: num(form, "density"),
      neutralisingValuePercent: num(form, "nv"), finenessFactor: num(form, "fine"),
      padAreaM2: form.elements.area.value.trim() ? num(form, "area") : null,
    }));
  }
  if (which === "dewater") {
    return lines(dewateringEstimate({
      lengthM: num(form, "length"), widthM: num(form, "width"), waterDepthM: num(form, "depth"),
      pumpLs: num(form, "pump"), inflowLs: num(form, "inflow") || 0,
      ground: form.elements.ground.value || null,
      floorAreaM2: form.elements.floor.value.trim() ? num(form, "floor") : null,
    }));
  }
  if (which === "compaction") {
    const dry = dryDensityFromWet(num(form, "wet"), num(form, "moisture"));
    if (!dry.ok) return lines(dry);
    return lines(densityRatio({ fieldDryTPerM3: dry.value, mddTPerM3: num(form, "mdd"), targetPercent: num(form, "target") }));
  }
  if (which === "trucks") {
    return lines(truckLoads({
      volumeM3: num(form, "volume"), truckM3: num(form, "truck"), cycleMin: num(form, "cycle"), trucks: num(form, "trucks"),
    }));
  }
  if (which === "concrete") {
    return lines(pitConcrete({
      externalLengthM: num(form, "el"), externalWidthM: num(form, "ew"), wallThicknessM: num(form, "wt"),
      wallHeightM: num(form, "wh") || 0, baseThicknessM: num(form, "base") || 0, lidThicknessM: num(form, "lid") || 0,
      openingLengthM: num(form, "ol") || 0, openingWidthM: num(form, "ow") || 0, wasteFactor: num(form, "waste") || 0,
    }));
  }
  if (which === "units") {
    const group = UNIT_GROUPS.find(item => form.elements["g-" + item.id] && form.elements["g-" + item.id].value);
    const value = num(form, "value");
    if (!group || value === null) return `<p class="err">Enter a value.</p>`;
    const from = form.elements["g-" + group.id].value;
    const base = group.units.find(unit => unit.toBase === 1) || group.units[0];
    const converted = convert(value, from, base.id, group);
    return `<p>${esc(formatNumber(converted))} ${esc(base.label)}</p>`;
  }
  return "";
}

export function bindCalcs(root) {
  const form = root.querySelector("#calcform");
  if (form) form.onsubmit = event => {
    event.preventDefault();
    const out = form.querySelector("#calcout");
    if (out) out.innerHTML = runCalc(form);
  };
  root.querySelectorAll("[data-calc]").forEach(button => {
    if (button.tagName !== "BUTTON") return;
    button.onclick = () => {
      const id = button.dataset.calc;
      if (root._openCalc) root._openCalc(id);
    };
  });
}

export function qaFieldHtml(logId) {
  const cfg = logById(logId);
  if (!cfg) return "";
  const ticks = cfg.ticks.map(tick => `<label class="ck"><input type="checkbox" data-tick="${esc(tick.id)}"> ${esc(tick.text)}</label>`).join("");
  const fields = cfg.fields.map(field => {
    if (field.kind === "select") {
      const options = (field.options || []).map(option => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join("");
      return `<label>${esc(field.label)}<select name="${esc(field.key)}">${options}</select></label>`;
    }
    if (field.kind === "textarea") return `<label>${esc(field.label)}<textarea name="${esc(field.key)}" maxlength="2000"></textarea></label>`;
    return `<label>${esc(field.label)}${field.unit ? " (" + esc(field.unit) + ")" : ""}<input name="${esc(field.key)}" maxlength="200" placeholder="${esc(field.placeholder || "")}"></label>`;
  }).join("");
  return fields + ticks;
}

export function bindQuiz(root, { onAnswer }) {
  const card = root.querySelector("[data-quiz]");
  if (!card) return;
  const id = card.dataset.quiz;
  const topic = card.dataset.topic;
  const choice = CHOICE_CARDS.find(row => row.id === id);
  card.querySelectorAll("[data-choice]").forEach(button => {
    button.onclick = () => {
      const picked = Number(button.dataset.choice);
      const correct = !!(choice && picked === choice.answer);
      const explain = card.querySelector("#quizexplain");
      if (explain && choice) {
        explain.hidden = false;
        explain.textContent = (correct ? "Right. " : "Not that one. ") + choice.explain;
      }
      onAnswer({ id, topic, correct });
    };
  });
  const show = card.querySelector("#quizshow");
  if (show) show.onclick = () => { const answer = card.querySelector("#quizanswer"); if (answer) answer.hidden = false; };
  card.querySelectorAll("[data-flash]").forEach(button => {
    button.onclick = () => onAnswer({ id, topic, correct: button.dataset.flash === "1" });
  });
}

export function bindDirectory(root, { onSave, onFilter }) {
  const form = root.querySelector("#dirform");
  if (form) form.onsubmit = event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    onSave(data);
  };
  root.querySelectorAll("[data-kindf]").forEach(button => {
    button.onclick = () => onFilter(button.dataset.kindf);
  });
}

export function bindSafety(root, handlers) {
  const swms = root.querySelector("#swmsform");
  if (swms) swms.onsubmit = event => { event.preventDefault(); handlers.onSwms(new FormData(swms)); };
  const hazard = root.querySelector("#hazardform");
  if (hazard) hazard.onsubmit = event => {
    event.preventDefault();
    const ticks = {};
    hazard.querySelectorAll("[data-hazard]").forEach(box => { ticks[box.dataset.hazard] = box.checked; });
    handlers.onHazard(ticks);
  };
  root.querySelectorAll("[data-plant]").forEach(button => {
    button.onclick = () => {
      const plant = plantById(button.dataset.plant);
      const form = root.querySelector("#plantform");
      if (!plant || !form) return;
      form.hidden = false;
      form.innerHTML = `<h3>${esc(plant.title)}</h3>` + plant.items.map(([id, text]) => `<label class="ck"><input type="checkbox" data-plant-item="${esc(id)}"> ${esc(text)}</label>`).join("") + `<button class="primary" type="submit">Save prestart</button>`;
      form.onsubmit = event => {
        event.preventDefault();
        const ticks = {};
        form.querySelectorAll("[data-plant-item]").forEach(box => { ticks[box.dataset.plantItem] = box.checked; });
        handlers.onPlant({ plantId: plant.id, ticks });
      };
    };
  });
  const permit = root.querySelector("#permitform");
  if (permit) permit.onsubmit = event => { event.preventDefault(); handlers.onPermit(Object.fromEntries(new FormData(permit).entries())); };
  const incident = root.querySelector("#incidentform");
  if (incident) incident.onsubmit = event => { event.preventDefault(); handlers.onIncident(Object.fromEntries(new FormData(incident).entries())); };
}
