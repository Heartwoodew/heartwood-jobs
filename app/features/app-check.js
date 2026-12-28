// Guarded Firebase App Check hook. Empty site key means App Check stays off,
// so existing sign-in and Firestore traffic keep working until a key is set.

export function appCheckSettings(siteKey, provider = "enterprise") {
  const key = String(siteKey || "").trim();
  if (!key) return null;
  const kind = String(provider || "enterprise").trim().toLowerCase() === "v3" ? "v3" : "enterprise";
  return { siteKey: key, provider: kind };
}

export function shouldInitAppCheck({ siteKey, useEmulator = false } = {}) {
  if (useEmulator) return false;
  return !!appCheckSettings(siteKey);
}
