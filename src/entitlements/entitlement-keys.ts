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
 * - Facilities/Automation/Custom Modules remain unclassified (no guards yet).
 */

export const REAL_ESTATE_MODULE_KEY = "real_estate";
export const AGENCY_MODULE_KEY = "agency";

/** Core company-management modules — required on every plan. */
export const CORE_MODULE_KEYS = [
  "crm",
  "tasks",
  "hr_core", // HR/People + Attendance (attendance shares hr_core; no separate key)
  "finance",
  "projects",
] as const;

/** Optional, independently-enabled per-company add-ons. */
export const OPTIONAL_ADDON_MODULE_KEYS = [REAL_ESTATE_MODULE_KEY, AGENCY_MODULE_KEY] as const;

/** Shared capabilities — not paid add-ons. */
export const SHARED_MODULE_KEYS = ["chat", "meetings", "notifications"] as const;

/** Unclassified — preserve current behavior; do NOT add @RequireModule yet. */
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