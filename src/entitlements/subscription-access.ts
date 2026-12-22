/**
 * What a blocked subscription may still reach.
 *
 * A tenant whose trial ran out, or whose company the platform suspended, has to
 * be able to sign in and pay. Everything else is closed: the business data of an
 * unpaid or suspended tenant is not theirs to read.
 *
 * The list lives in ONE place on purpose. A route is reachable while the
 * subscription is blocked only because it is named here with a reason, never
 * because someone forgot to guard it. When a new route has to work for a blocked
 * tenant, add it here and say why.
 */
export interface BlockedAccessRule {
  /** Path prefix, matched against the request path after the API prefix. */
  prefix: string;
  /** Why this stays open while the subscription is blocked. */
  why: string;
}

export const ALLOWED_WHEN_BLOCKED: readonly BlockedAccessRule[] = [
  { prefix: "/auth", why: "sign-in, refresh, password reset: a person must be able to reach the payment screen" },
  { prefix: "/health", why: "liveness and readiness probes" },
  { prefix: "/subscription", why: "the tenant reads its own subscription to renew it" },
  { prefix: "/subscriptions", why: "same, for the routes mounted under the plural path" },
  { prefix: "/billing", why: "invoices, payment methods and checkout for the renewal" },
  { prefix: "/payments", why: "the payment attempt itself" },
  { prefix: "/entitlements", why: "the app asks what it may show so it can render the paywall" },
  { prefix: "/me/entitlements", why: "same, per member" },
  { prefix: "/notifications", why: "the renewal notice and the suspension notice have to reach the person" },
  { prefix: "/users/me", why: "name, avatar and language for the shell around the paywall" },
  { prefix: "/settings/profile", why: "the person's own profile, same reason" },
  { prefix: "/platform", why: "the platform operator fixes the subscription from here" },
];

/** Strips the API prefix so the rules match on a stable path. */
export function normalizeAccessPath(path: string): string {
  const withoutQuery = path.split("?")[0];
  const apiIndex = withoutQuery.indexOf("/api/");
  if (apiIndex === 0) {
    const afterApi = withoutQuery.slice("/api".length);
    const versionMatch = /^\/v\d+/.exec(afterApi);
    return versionMatch ? afterApi.slice(versionMatch[0].length) || "/" : afterApi;
  }
  return withoutQuery;
}

export function isAllowedWhenBlocked(path: string): BlockedAccessRule | null {
  const normalized = normalizeAccessPath(path);
  return (
    ALLOWED_WHEN_BLOCKED.find(
      (rule) => normalized === rule.prefix || normalized.startsWith(`${rule.prefix}/`),
    ) ?? null
  );
}

export interface BlockedAccess {
  /** Machine code the app switches on: TRIAL_EXPIRED, COMPANY_SUSPENDED, ... */
  code: string;
  /** What the person reads. A different sentence per reason, never one generic line. */
  message: string;
}

/**
 * One sentence per reason. "This module is not enabled" is reserved for a module
 * that is genuinely not on the plan: a finished trial and a suspended company are
 * different facts and the person has to be told which one they are looking at.
 */
export function blockedAccessMessage(
  reason: string,
  details: { trialEndsAt?: Date | null; periodEndsAt?: Date | null; companyStatus?: string | null } = {},
): BlockedAccess {
  const dateSource = details.trialEndsAt ?? details.periodEndsAt ?? null;
  const date = dateSource
    // Latin digits, Arabic month: the product rule is 0-9 everywhere, including
    // error messages that carry a date.
    ? dateSource.toLocaleDateString("ar-EG-u-nu-latn", { year: "numeric", month: "long", day: "numeric" })
    : null;
  switch (reason) {
    case "TRIAL_EXPIRED":
      return {
        code: "TRIAL_EXPIRED",
        message: date
          ? `انتهت تجربتك في ${date}. جدّد الاشتراك عشان تكمّل`
          : "انتهت تجربتك. جدّد الاشتراك عشان تكمّل",
      };
    case "COMPANY_SUSPENDED":
      return { code: "COMPANY_SUSPENDED", message: "حساب الشركة موقوف. كلّم المسؤول عندك" };
    case "COMPANY_ARCHIVED":
      return { code: "COMPANY_ARCHIVED", message: "حساب الشركة مؤرشف. كلّم المسؤول عندك" };
    case "COMPANY_DELETED":
      return { code: "COMPANY_DELETED", message: "حساب الشركة اتشال" };
    case "SUBSCRIPTION_SUSPENDED":
      return { code: "SUBSCRIPTION_SUSPENDED", message: "الاشتراك موقوف. جدّد الاشتراك عشان تكمّل" };
    case "SUBSCRIPTION_EXPIRED":
      return { code: "SUBSCRIPTION_EXPIRED", message: "الاشتراك انتهى. جدّد الاشتراك عشان تكمّل" };
    case "SUBSCRIPTION_PERIOD_ENDED":
      return {
        code: "SUBSCRIPTION_INACTIVE",
        message: date
          ? `انتهت الفترة المدفوعة في ${date}. ابعت طلب تجديد عشان تكمّل`
          : "انتهت الفترة المدفوعة. ابعت طلب تجديد عشان تكمّل",
      };
    case "NO_SUBSCRIPTION":
      return { code: "NO_SUBSCRIPTION", message: "مفيش اشتراك على الشركة. كلّم المسؤول عندك" };
    default:
      return { code: reason || "ACCESS_BLOCKED", message: "الوصول مقفول. كلّم المسؤول عندك" };
  }
}
