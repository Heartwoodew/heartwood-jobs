// CallUp launch promo: the first 5 new companies (Australia and United States combined)
// get 6 months free. This module does not write Firestore. The claim itself is a
// Cloud Function transaction on promos/launch_first_5.

export const LAUNCH_PROMO_ID = "launch_first_5";
export const LAUNCH_PROMO_CAP = 5;
export const LAUNCH_PROMO_DAYS = 180;
export const LAUNCH_PROMO_LABEL = "6 months free — Founding Crew promo";
export const LAUNCH_PROMO_DOC = `promos/${LAUNCH_PROMO_ID}`;

export function launchPromoEnd(from) {
  const start = from instanceof Date ? from : new Date(from || Date.now());
  return new Date(start.getTime() + LAUNCH_PROMO_DAYS * 24 * 60 * 60 * 1000);
}

export function launchPromoClaimedCount(data) {
  const n = Math.floor(Number(data && data.claimed) || 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(LAUNCH_PROMO_CAP, n);
}

export function launchPromoStatus(data) {
  const claimed = launchPromoClaimedCount(data);
  const remaining = Math.max(0, LAUNCH_PROMO_CAP - claimed);
  return {
    id: LAUNCH_PROMO_ID,
    cap: LAUNCH_PROMO_CAP,
    days: LAUNCH_PROMO_DAYS,
    claimed,
    remaining,
    open: remaining > 0,
  };
}

export function launchPromoOpen(status) {
  return !!(status && status.open === true && Number(status.remaining) > 0);
}

export function companyLaunchPromo(company) {
  const promo = company && company.launchPromo;
  if (!promo || typeof promo !== "object") return null;
  const slot = Math.floor(Number(promo.slot) || 0);
  if (promo.id !== LAUNCH_PROMO_ID || slot < 1 || slot > LAUNCH_PROMO_CAP) return null;
  return { id: LAUNCH_PROMO_ID, slot, days: LAUNCH_PROMO_DAYS, label: LAUNCH_PROMO_LABEL };
}

export function launchPromoSignupCopy(status) {
  if (!launchPromoOpen(status)) {
    return {
      open: false,
      banner: "",
      trialLine: "A 14-day trial starts today. Payments are not taken on this screen.",
      cardLine: "You won't be charged until the 14-day trial ends. Skip this and you can add a card later in Settings.",
    };
  }
  const left = status.remaining === 1 ? "1 spot left" : `${status.remaining} spots left`;
  return {
    open: true,
    banner: `Launch offer: first 5 companies get 6 months free. ${left}.`,
    trialLine: "If a founding spot is still open when you create the company, 6 months free starts today. Otherwise a 14-day trial starts today. Payments are not taken on this screen.",
    cardLine: "You won't be charged until the free period ends. Skip this and you can add a card later in Settings.",
  };
}
