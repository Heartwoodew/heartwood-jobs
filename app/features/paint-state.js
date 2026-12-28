// Preserve window scroll and the focused field across a full #app rewrite.
// paintApp() replaces root.innerHTML, which would otherwise drop caret and scroll.

export function readPaintState(root, view = globalThis) {
  const doc = view.document;
  const active = doc && doc.activeElement;
  const state = {
    x: view.scrollX || 0,
    y: view.scrollY || 0,
    rootScroll: root ? root.scrollTop || 0 : 0,
    id: "",
    name: "",
    tag: "",
    start: null,
    end: null,
  };
  if (!active || !root || typeof root.contains !== "function" || !root.contains(active)) return state;
  state.id = active.id || "";
  state.name = (active.getAttribute && active.getAttribute("name")) || "";
  state.tag = active.tagName || "";
  if (typeof active.selectionStart === "number") {
    state.start = active.selectionStart;
    state.end = active.selectionEnd;
  }
  return state;
}

export function writePaintState(state, root, view = globalThis) {
  if (!state) return;
  if (typeof view.scrollTo === "function") view.scrollTo(state.x, state.y);
  if (root) root.scrollTop = state.rootScroll || 0;
  const doc = view.document;
  if (!doc) return;
  let el = null;
  if (state.id && typeof doc.getElementById === "function") el = doc.getElementById(state.id);
  if (!el && state.name && root && typeof root.querySelector === "function") {
    const tag = String(state.tag || "input").toLowerCase();
    const safe = String(state.name).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    el = root.querySelector(`${tag}[name="${safe}"]`);
  }
  if (!el || typeof el.focus !== "function") return;
  try { el.focus({ preventScroll: true }); } catch { el.focus(); }
  if (state.start != null && typeof el.setSelectionRange === "function") {
    try { el.setSelectionRange(state.start, state.end == null ? state.start : state.end); } catch { /* some inputs cannot select */ }
  }
}
