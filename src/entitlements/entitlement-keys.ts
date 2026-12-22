/**
 * Central module-key taxonomy and usage-limit semantics.
 *
 * These keys are the ACTUAL catalog keys used by @RequireModule / PlanEntitlement.
 * Product display names may differ; do not equate them with keys.
 *
 * Approved product decisions (2026-12-06):
 * - Core modules are available on ALL plans (STARTER/PRO/ENTERPRISE).
 * - Real Estate + Agency are optional per-company add-ons.
 * - Chat/Meetings/Notifications are shared capabilities.
 * - Facilities/Automation/Custom Modules are catalogued as unclassified, but
 *   they are modules like any other: each carries @RequireModule.
 */

import { graceDeadline } from "./subscription-policy.js";

export const REAL_ESTATE_MODULE_KEY = "real_estate";
export const RETAIL_MODULE_KEY = "retail";
export const AGENCY_MODULE_KEY = "agency";

/** Core company-management modules — required on every plan. */
export const CORE_MODULE_KEYS = [
  "crm",
  "tasks",
  "hr_core", // HR/People + Attendance (attendance shares hr_core; no separate key)
  "finance",
  "projects",
  "payroll",
] as const;

/** Optional, independently-enabled per-company add-ons. */
export const OPTIONAL_ADDON_MODULE_KEYS = [REAL_ESTATE_MODULE_KEY, AGENCY_MODULE_KEY, RETAIL_MODULE_KEY] as const;

/** Shared capabilities — not paid add-ons. */
export const SHARED_MODULE_KEYS = ["chat", "meetings", "notifications", "whatsapp"] as const;

/** Unclassified in the catalog — but still a module: every one of these carries a
 *  @RequireModule guard, so a plan that does not include it cannot reach it.
 *  "Unclassified" describes the catalog category, not a licence to skip the guard. */
export const UNCLASSIFIED_MODULE_KEYS = ["facilities", "automation", "custom_modules"] as const;

export type LimitKind = "UNSET" | "UNLIMITED" | "LIMITED";

export interface ResolvedLimit {
  kind: LimitKind;
  /** Numeric value when kind === "LIMITED"; otherwise null. */
  value: number | null;
}

/**
 * Explicit usage-limit semantics (never treat missing data as unlimited):
 * - null / undefined  -> UNSET  (not configured; callers must fail closed)
 * - 0                 -> UNLIMITED (explicit)
 * - > 0               -> LIMITED (numeric)
 * - < 0 (invalid)     -> UNSET
 */
export function resolveLimit(value: number | null | undefined): ResolvedLimit {
  if (value === null || value === undefined) return { kind: "UNSET", value: null };
  if (value === 0) return { kind: "UNLIMITED", value: null };
  if (value > 0) return { kind: "LIMITED", value };
  return { kind: "UNSET", value: null };
}

export function isCoreModule(key: string): boolean {
  return (CORE_MODULE_KEYS as readonly string[]).includes(key);
}

export function isOptionalAddon(key: string): boolean {
  return (OPTIONAL_ADDON_MODULE_KEYS as readonly string[]).includes(key);
}

export function isSharedModule(key: string): boolean {
  return (SHARED_MODULE_KEYS as readonly string[]).includes(key);
}

export function isUnclassifiedModule(key: string): boolean {
  return (UNCLASSIFIED_MODULE_KEYS as readonly string[]).includes(key);
}

/** Standard plan codes; every one of these MUST include all core modules. */
export const STANDARD_PLAN_CODES = ["STARTER", "PRO", "ENTERPRISE"] as const;
export type StandardPlanCode = (typeof STANDARD_PLAN_CODES)[number];

export function isStandardPlanCode(code: string | null | undefined): boolean {
  return !!code && (STANDARD_PLAN_CODES as readonly string[]).includes(code.toUpperCase());
}

/**
 * D2 core rule, enforced in calculation (not only in stored data):
 * a module is plan-entitled when it is a core module — on EVERY plan —
 * or when an included PlanEntitlement row names it.
 */
export function planIncludesModule(
  entitlements: readonly { moduleKey: string; isIncluded: boolean }[] | null | undefined,
  moduleKey: string,
): boolean {
  if (isCoreModule(moduleKey)) return true;
  return !!entitlements?.some((e) => e.moduleKey === moduleKey && e.isIncluded);
}

/** Union of core modules with the included entitlement keys (deduped, core first). */
export function effectivePlanModuleKeys(
  entitlements: readonly { moduleKey: string; isIncluded: boolean }[] | null | undefined,
): string[] {
  const out: string[] = [...CORE_MODULE_KEYS];
  for (const e of entitlements ?? []) {
    if (e.isIncluded && !out.includes(e.moduleKey)) out.push(e.moduleKey);
  }
  return out;
}

export interface PlanCapabilitySummary {
  coreModules: string[];
  includedModules: string[];
  optionalAddonsIncluded: string[];
  sharedModulesIncluded: string[];
  unclassifiedModulesIncluded: string[];
}

/** Limits + capabilities view of a plan, with core modules guaranteed present. */
export function summarizePlan(
  plan: {
    maxUsers?: number | null;
    maxBranches?: number | null;
    storageQuotaMb?: number | null;
    trialDays?: number | null;
    entitlements?: readonly { moduleKey: string; isIncluded: boolean }[] | null;
  },
): {
  limits: {
    maxUsers: ResolvedLimit;
    maxBranches: ResolvedLimit;
    storageQuotaMb: ResolvedLimit;
    storageQuotaBytes: ResolvedLimit;
    trialDays: ResolvedLimit;
  };
  capabilities: PlanCapabilitySummary;
} {
  const included = effectivePlanModuleKeys(plan.entitlements);
  const storageMb = resolveLimit(plan.storageQuotaMb ?? null);
  return {
    limits: {
      maxUsers: resolveLimit(plan.maxUsers ?? null),
      maxBranches: resolveLimit(plan.maxBranches ?? null),
      storageQuotaMb: storageMb,
      storageQuotaBytes:
        storageMb.kind === "LIMITED" && storageMb.value !== null
          ? { kind: "LIMITED", value: storageMb.value * 1024 * 1024 }
          : storageMb,
      trialDays: resolveLimit(plan.trialDays ?? null),
    },
    capabilities: {
      coreModules: [...CORE_MODULE_KEYS],
      includedModules: included,
      optionalAddonsIncluded: included.filter((k) => isOptionalAddon(k)),
      sharedModulesIncluded: included.filter((k) => isSharedModule(k)),
      unclassifiedModulesIncluded: included.filter((k) => isUnclassifiedModule(k)),
    },
  };
}

/**
 * Subscription lifecycle gate shared by every entitlement calculation.
 * Returns the deterministic block reason, or null when modules are usable.
 * SUSPENDED/EXPIRED always block; CANCELLED blocks once the paid period ends
 * (access continues until currentPeriodEnd, preserving historical rights).
 *
 * A period that has ended closes the door only when the platform has turned
 * that policy on (see subscription-policy.ts): the row still says ACTIVE long
 * after the last paid month, and locking live tenants out is the platform's
 * decision, taken after it has seen the dry run.
 */
export function subscriptionBlockReason(
  status: string | null | undefined,
  currentPeriodEnd: Date | null | undefined,
  now: Date = new Date(),
  trialEndsAt: Date | null | undefined = null,
  options: {
    policy?: { enforcePeriodEnd: boolean; graceDays: number };
    graceEndsAt?: Date | null;
  } = {},
): string | null {
  if (!status) return "NO_SUBSCRIPTION";
  if (status === "SUSPENDED" || status === "EXPIRED") return `SUBSCRIPTION_${status}`;
  // A trial that ran out is over. Without this the row kept saying TRIALING
  // forever and the tenant kept full access months after the trial ended.
  if (status === "TRIALING" && trialEndsAt && trialEndsAt <= now) return "TRIAL_EXPIRED";
  if (status === "CANCELLED" && currentPeriodEnd && currentPeriodEnd <= now) {
    return "SUBSCRIPTION_EXPIRED";
  }

  // An explicit grace deadline is the platform's own word, so it holds whether
  // or not the general period-end policy is switched on.
  if (status === "GRACE_PERIOD" && options.graceEndsAt && options.graceEndsAt <= now) {
    return "SUBSCRIPTION_PERIOD_ENDED";
  }

  if (options.policy?.enforcePeriodEnd && ["ACTIVE", "PAST_DUE", "GRACE_PERIOD"].includes(status)) {
    if (currentPeriodEnd) {
      const deadline = graceDeadline(currentPeriodEnd, options.graceEndsAt, options.policy.graceDays);
      if (deadline && deadline <= now) return "SUBSCRIPTION_PERIOD_ENDED";
    }
  }

  return null;
}

/** When the current period stops granting access, or null when it is not time-bound. */
export function periodEndsAt(
  sub: { currentPeriodEnd?: Date | null; graceEndsAt?: Date | null; trialEndsAt?: Date | null; status?: string | null } | null | undefined,
  policy: { graceDays: number } = { graceDays: 0 },
): Date | null {
  if (!sub) return null;
  if (sub.status === "TRIALING") return sub.trialEndsAt ?? sub.currentPeriodEnd ?? null;
  return graceDeadline(sub.currentPeriodEnd ?? null, sub.graceEndsAt ?? null, policy.graceDays);
}

export function isSubscriptionUsable(
  status: string | null | undefined,
  currentPeriodEnd: Date | null | undefined,
  now: Date = new Date(),
  trialEndsAt: Date | null | undefined = null,
): boolean {
  return subscriptionBlockReason(status, currentPeriodEnd, now, trialEndsAt) === null;
}
