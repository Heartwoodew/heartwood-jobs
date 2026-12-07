// Display-only GST companion for PO values and invoice amounts.
// jobMoney.poAmount and invoiceAmount stay ex GST. Nothing here is stored.
// Inclusive = ex × 1.1, rounded to cents. Typing an inclusive figure converts back with ÷ 1.1, also to cents.

/** Whole cents, half a cent away from zero. Blank and non-numbers are null. */
export function toCents(value) {
  if (value == null) return null;
  const raw = typeof value === "number" ? String(value) : String(value).trim();
  if (raw === "" || raw === "-" || raw === "." || raw === "-.") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100 + Math.sign(n) * 1e-6);
}

/** Inclusive dollars from an ex-GST amount. Null when the ex figure is blank or not a number. */
export function incFromEx(ex) {
  const cents = toCents(ex);
  if (cents == null) return null;
  return Math.round(cents * 11 / 10) / 100;
}

/** Ex-GST dollars from an inclusive amount, for the field that is actually saved. */
export function exFromInc(inc) {
  const cents = toCents(inc);
  if (cents == null) return null;
  return Math.round(cents * 10 / 11) / 100;
}

export function formatAud(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "";
  return "$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "$1,450.00 ex GST / $1,595.00 inc GST", or "" when there is no amount. */
export function exIncText(ex) {
  const cents = toCents(ex);
  if (cents == null) return "";
  const inc = Math.round(cents * 11 / 10) / 100;
  return `${formatAud(cents / 100)} ex GST / ${formatAud(inc)} inc GST`;
}

/** "$1,595.00 inc GST", or "" when there is no amount. */
export function incText(ex) {
  const inc = incFromEx(ex);
  if (inc == null) return "";
  return `${formatAud(inc)} inc GST`;
}

/**
 * Keep an ex-GST input (the saved value) and an optional inclusive input in step.
 * Typing inclusive writes the converted ex figure into the ex input. The inclusive
 * box is not rewritten while it is focused, so a partial number can be finished.
 * onEx runs after each change, with the ex input already updated.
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
