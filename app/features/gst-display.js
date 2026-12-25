// Display-only tax companion for PO values and invoice amounts.
// jobMoney.poAmount and invoiceAmount stay exclusive of tax. Nothing here is stored.
// Australia: inclusive = ex × 1.1, rounded to cents. Typing an inclusive figure converts back with ÷ 1.1.
// United States: sales tax uses the company rate (default 0%). A 0% rate shows the amount only.

import {
  activeCompanyRegion, activeTaxRate, formatMoney, taxLineLabels,
} from "./region.js";

/** Whole cents, half a cent away from zero. Blank and non-numbers are null. */
export function toCents(value) {
  if (value == null) return null;
  const raw = typeof value === "number" ? String(value) : String(value).trim();
  if (raw === "" || raw === "-" || raw === "." || raw === "-.") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100 + Math.sign(n) * 1e-6);
}

function taxMultiplier(rate = activeTaxRate()) {
  return 1 + rate;
}

/** Inclusive dollars from an exclusive amount. Null when the ex figure is blank or not a number. */
export function incFromEx(ex, rate = activeTaxRate()) {
  const cents = toCents(ex);
  if (cents == null) return null;
  return Math.round(cents * taxMultiplier(rate)) / 100;
}

/** Exclusive dollars from an inclusive amount, for the field that is actually saved. */
export function exFromInc(inc, rate = activeTaxRate()) {
  const cents = toCents(inc);
  if (cents == null) return null;
  const mult = taxMultiplier(rate);
  if (mult === 0) return cents / 100;
  return Math.round(cents / mult) / 100;
}

export function formatAud(amount) {
  return formatMoney(amount, activeCompanyRegion());
}

/** "$1,450.00 ex GST / $1,595.00 inc GST", or "" when there is no amount. */
export function exIncText(ex, region = activeCompanyRegion(), rate = activeTaxRate()) {
  const cents = toCents(ex);
  if (cents == null) return "";
  const labels = taxLineLabels(region, rate * 100);
  const inc = Math.round(cents * taxMultiplier(rate)) / 100;
  if (region === "US" && rate === 0) return formatMoney(cents / 100, region);
  if (region === "US") {
    return `${formatMoney(cents / 100, region)} ${labels.ex} / ${formatMoney(inc, region)} ${labels.inc}`;
  }
  return `${formatMoney(cents / 100, region)} ex GST / ${formatMoney(inc, region)} inc GST`;
}

/** "$1,595.00 inc GST", or "" when there is no amount. */
export function incText(ex, region = activeCompanyRegion(), rate = activeTaxRate()) {
  const inc = incFromEx(ex, rate);
  if (inc == null) return "";
  if (region === "US" && rate === 0) return formatMoney(inc, region);
  const labels = taxLineLabels(region, rate * 100);
  if (region === "US") return `${formatMoney(inc, region)} ${labels.inc}`;
  return `${formatMoney(inc, region)} inc GST`;
}

/**
 * Keep an exclusive input (the saved value) and an optional inclusive input in step.
 * Typing inclusive writes the converted exclusive figure into the exclusive input. The inclusive
 * box is not rewritten while it is focused, so a partial number can be finished.
 * onEx runs after each change, with the exclusive input already updated.
 */
export function bindExIncPair(exInput, incInput, liveEl, onEx) {
  if (!exInput) return;
  let writing = false;
  const paint = () => {
    if (liveEl) {
      const text = exIncText(exInput.value);
      liveEl.textContent = text;
      liveEl.hidden = !text;
    }
    if (onEx) onEx();
  };
  const fromEx = () => {
    if (writing) return;
    writing = true;
    try {
      if (incInput && typeof document !== "undefined" && document.activeElement !== incInput) {
        const inc = incFromEx(exInput.value);
        incInput.value = exInput.value === "" || inc == null ? "" : String(inc);
      }
      paint();
    } finally { writing = false; }
  };
  const fromInc = () => {
    if (writing || !incInput) return;
    writing = true;
    try {
      if (incInput.value.trim() === "") exInput.value = "";
      else {
        const ex = exFromInc(incInput.value);
        if (ex != null) exInput.value = String(ex);
      }
      paint();
    } finally { writing = false; }
  };
  exInput.addEventListener("input", fromEx);
  if (incInput) {
    incInput.addEventListener("input", fromInc);
    incInput.addEventListener("change", () => {
      const inc = incFromEx(exInput.value);
      if (incInput.value.trim() !== "" && inc != null) incInput.value = String(inc);
      exInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  if (incInput && exInput.value !== "") {
    const inc = incFromEx(exInput.value);
    if (inc != null) incInput.value = String(inc);
  }
  paint();
}
