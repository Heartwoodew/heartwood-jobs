// HTML and URL helpers. esc() is for text and quoted attributes. safeHttpUrl()
// is for href/src values: HTML escaping does not stop javascript: or data: URLs.

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function safeHttpUrl(value) {
  const text = String(value || "").trim();
  if (!text || text.length > 500) return "";
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

export function safeImgSrc(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(text)) return text;
  if (text.startsWith("blob:")) return text;
  return safeHttpUrl(text);
}

export function safePngSignature(value) {
  const text = String(value || "");
  return /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(text) ? text : "";
}
