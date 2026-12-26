// First 5 CallUp signups (AU + US combined) get 6 months free.
// The counter lives on promos/launch_first_5. Clients cannot write it.
// Heartwood, test companies, friend trials and later signups are refused.
// Claim window matches the referral attach window: shortly after signup only.

export const LAUNCH_PROMO_ID = "launch_first_5";
export const LAUNCH_PROMO_CAP = 5;
export const LAUNCH_PROMO_DAYS = 180;
export const LAUNCH_PROMO_LABEL = "6 months free — Founding Crew promo";
export const LAUNCH_PROMO_CLAIM_WINDOW_MS = 30 * 60 * 1000;
export const LAUNCH_PROMO_COLLECTION = "promos";
export const LAUNCH_PROMO_CLAIMS = "launchPromoClaims";

export function launchPromoEndMs(fromMs) {
  const start = Number(fromMs);
  const at = Number.isFinite(start) ? start : Date.now();
  return at + LAUNCH_PROMO_DAYS * 24 * 60 * 60 * 1000;
}

export function millisOf(value) {
  if (!value) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  const n = new Date(value).getTime();
  return Number.isNaN(n) ? null : n;
}

export function launchPromoClaimedCount(data) {
  const n = Math.floor(Number(data && data.claimed) || 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

export function launchPromoPublicStatus(data) {
  const claimed = Math.min(LAUNCH_PROMO_CAP, Math.max(0, launchPromoClaimedCount(data)));
  const remaining = Math.max(0, LAUNCH_PROMO_CAP - claimed);
  return { id: LAUNCH_PROMO_ID, cap: LAUNCH_PROMO_CAP, days: LAUNCH_PROMO_DAYS, claimed, remaining, open: remaining > 0 };
}

export function companyLaunchPromo(company) {
  const promo = company && company.launchPromo;
  if (!promo || typeof promo !== "object") return null;
  const slot = Math.floor(Number(promo.slot) || 0);
  if (promo.id !== LAUNCH_PROMO_ID || slot < 1 || slot > LAUNCH_PROMO_CAP) return null;
  return { id: LAUNCH_PROMO_ID, slot, days: LAUNCH_PROMO_DAYS };
}

export function launchPromoEligible(company, companyId) {
  const id = companyId || (company && (company.companyId || company.id)) || "";
  if (!company) return "missing-company";
  if (id === "heartwood") return "heartwood";
  if (company.isTest === true) return "test-company";
  if (company.origin === "test" || company.origin === "friend") return "not-signup";
  if (company.plan === "friend") return "friend-trial";
  if (company.origin && company.origin !== "signup") return "not-signup";
  if (company.plan && company.plan !== "trial") return "not-trial";
  return "";
}

export function configuredLaunchCoupon(env = {}) {
  const coupon = String(env.STRIPE_LAUNCH_PROMO_COUPON || "").trim();
  return /^[A-Za-z0-9_-]{1,80}$/.test(coupon) ? coupon : "";
}

export function configuredLaunchPromoCode(env = {}) {
  const code = String(env.STRIPE_LAUNCH_PROMO_CODE || "").trim();
  return /^[A-Za-z0-9_-]{1,80}$/.test(code) ? code : "";
}

// Pure decision used by the Firestore transaction and by unit tests.
export function planLaunchPromoClaim({
  uid, companyId, profile, company, promo, existingClaim, now = Date.now(),
} = {}) {
  if (!uid) return { ok: false, code: "unauthenticated", reason: "sign-in" };
  const id = String(companyId || "");
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) || id === "heartwood") {
    return { ok: false, code: "invalid-argument", reason: "company" };
  }
  const role = profile && profile.role;
  const home = (profile && (profile.companyId || profile.tenantId)) || "";
  if (role !== "admin" || home !== id) return { ok: false, code: "permission-denied", reason: "company-admin" };
  if (!company) return { ok: false, code: "not-found", reason: "missing-company" };
  if (company.ownerUid !== uid) return { ok: false, code: "permission-denied", reason: "not-owner" };
  const skip = launchPromoEligible(company, id);
  if (skip) return { ok: false, code: "failed-precondition", reason: skip };

  const already = existingClaim || companyLaunchPromo(company);
  if (already && already.slot) {
    return {
      ok: true,
      claimed: true,
      already: true,
      slot: already.slot,
      trialEndsAt: millisOf(company.trialEndsAt),
      days: LAUNCH_PROMO_DAYS,
    };
  }

  const signed = millisOf(company.signedUpAt) || millisOf(now);
  const at = now instanceof Date ? now.getTime() : Number(now);
  if (signed != null && at - signed > LAUNCH_PROMO_CLAIM_WINDOW_MS) {
    return { ok: false, code: "failed-precondition", reason: "after-creation" };
  }

  const claimed = launchPromoClaimedCount(promo);
  if (claimed >= LAUNCH_PROMO_CAP) {
    return { ok: true, claimed: false, reason: "full", remaining: 0, slot: 0 };
  }
  const slot = claimed + 1;
  const trialEndsAt = launchPromoEndMs(signed || at);
  return {
    ok: true,
    claimed: true,
    already: false,
    slot,
    remaining: LAUNCH_PROMO_CAP - slot,
    trialEndsAt,
    days: LAUNCH_PROMO_DAYS,
    promoWrite: {
      id: LAUNCH_PROMO_ID,
      cap: LAUNCH_PROMO_CAP,
      days: LAUNCH_PROMO_DAYS,
      claimed: slot,
    },
    claimWrite: {
      companyId: id,
      slot,
      ownerUid: uid,
      region: company.region === "US" ? "US" : "AU",
    },
    companyPatch: {
      trialEndsAt,
      launchPromo: {
        id: LAUNCH_PROMO_ID,
        slot,
        days: LAUNCH_PROMO_DAYS,
        label: LAUNCH_PROMO_LABEL,
      },
    },
  };
}

export async function claimLaunchPromo({ db, uid, companyId, now = Date.now(), timestampFromMillis }) {
  if (!db || typeof db.runTransaction !== "function") {
    return { ok: false, code: "failed-precondition", reason: "store" };
  }
  const stamp = typeof timestampFromMillis === "function"
    ? timestampFromMillis
    : (ms) => new Date(ms);
  return db.runTransaction(async (tx) => {
    const companyRef = db.collection("companies").doc(companyId);
    const profileRef = db.collection("users").doc(uid);
    const promoRef = db.collection(LAUNCH_PROMO_COLLECTION).doc(LAUNCH_PROMO_ID);
    const claimRef = db.collection(LAUNCH_PROMO_CLAIMS).doc(companyId);
    const [companySnap, profileSnap, promoSnap, claimSnap] = await Promise.all([
      tx.get(companyRef),
      tx.get(profileRef),
      tx.get(promoRef),
      tx.get(claimRef),
    ]);
    const plan = planLaunchPromoClaim({
      uid,
      companyId,
      profile: profileSnap.exists ? profileSnap.data() : null,
      company: companySnap.exists ? companySnap.data() : null,
      promo: promoSnap.exists ? promoSnap.data() : { claimed: 0 },
      existingClaim: claimSnap.exists ? claimSnap.data() : null,
      now,
    });
    if (!plan.ok || plan.already || plan.claimed !== true) return plan;
    tx.set(promoRef, plan.promoWrite, { merge: true });
    tx.set(claimRef, { ...plan.claimWrite, claimedAt: stamp(now instanceof Date ? now.getTime() : Number(now)) });
    tx.update(companyRef, {
      trialEndsAt: stamp(plan.trialEndsAt),
      launchPromo: plan.companyPatch.launchPromo,
    });
    return plan;
  });
}
