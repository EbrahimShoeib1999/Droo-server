/**
 * Features and usage limits: the finer grain under a module.
 *
 * A module answers "may this tenant open the real-estate screens at all". A
 * feature answers "may it use the sales screens inside them", and a limit
 * answers "how many". Both hang off the same rows the module already uses, so
 * there is no second entitlement system to keep in step:
 *
 *   module access   Subscription -> plan -> PlanEntitlement.moduleKey
 *   feature access  PlanEntitlement.features on that module's row
 *   limits          PlanEntitlement.limits, then CompanyModule.limits, then the
 *                   plan's own columns
 *
 * The rule that keeps today's tenants working: a plan that names NO features for
 * a module grants the module whole; a plan that names features restricts the
 * module to them. Default deny belongs to modules, where "not assigned" already
 * means "closed" and no live tenant is relying on the opposite. Inventing that
 * rule for features would have closed real-estate sales for every existing
 * tenant the day this shipped.
 */

import { isCoreModule, isOptionalAddon, isSharedModule, isUnclassifiedModule } from "./entitlement-keys.js";

export interface FeatureDefinition {
  key: string;
  moduleKey: string;
  name: string;
  nameAr: string;
}

function feature(moduleKey: string, suffix: string, name: string, nameAr: string): FeatureDefinition {
  return { key: `${moduleKey}.${suffix}`, moduleKey, name, nameAr };
}

/**
 * Every feature the backend can enforce today, each bound to a controller that
 * really asks for it. A key that no route requires would be a screen that lies
 * about what it sells, so this list grows with the decorators, not ahead of them.
 */
export const FEATURES: readonly FeatureDefinition[] = [
  feature("real_estate", "sales", "Sales pipeline", "مسار البيع"),
  feature("real_estate", "collections", "Rent collection", "التحصيل"),
  feature("real_estate", "maintenance", "Maintenance requests", "طلبات الصيانة"),
  feature("real_estate", "owners", "Owner statements", "كشوف الملاك"),
  feature("agency", "retainers", "Retainers", "العقود الشهرية"),
  feature("agency", "content", "Content approvals", "اعتماد المحتوى"),
  feature("hr_core", "performance", "Performance cycles", "دورات الأداء"),
  feature("custom_modules", "records", "Custom module records", "سجلات الموديولات"),
] as const;

const FEATURE_BY_KEY = new Map(FEATURES.map((f) => [f.key, f]));

export function getFeature(key: string): FeatureDefinition | undefined {
  return FEATURE_BY_KEY.get(key);
}

export function featuresOfModule(moduleKey: string): FeatureDefinition[] {
  return FEATURES.filter((f) => f.moduleKey === moduleKey);
}

export function isKnownFeature(key: string): boolean {
  return FEATURE_BY_KEY.has(key);
}

/** The module a feature lives under, or null for a key the registry does not know. */
export function moduleOfFeature(key: string): string | null {
  return FEATURE_BY_KEY.get(key)?.moduleKey ?? null;
}

/**
 * Numeric limits a plan (or a tenant override) may set.
 *
 * The three plan columns keep their own names because they predate this list and
 * the platform console already writes them; the rest live in the JSON columns.
 */
export const LIMIT_KEYS = {
  users: "max_users",
  branches: "max_branches",
  storageMb: "max_storage_mb",
  customModules: "max_custom_modules",
} as const;

export type LimitKey = (typeof LIMIT_KEYS)[keyof typeof LIMIT_KEYS];

export const LIMIT_LABELS: Record<string, { name: string; nameAr: string; moduleKey: string }> = {
  [LIMIT_KEYS.users]: { name: "Users", nameAr: "المستخدمون", moduleKey: "hr_core" },
  [LIMIT_KEYS.branches]: { name: "Branches", nameAr: "الفروع", moduleKey: "crm" },
  [LIMIT_KEYS.storageMb]: { name: "Storage (MB)", nameAr: "التخزين (ميجا)", moduleKey: "tasks" },
  [LIMIT_KEYS.customModules]: { name: "Custom modules", nameAr: "الموديولات المخصصة", moduleKey: "custom_modules" },
};

export function isKnownLimit(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(LIMIT_LABELS, key);
}

/** Every module key the catalog knows, in one place for validation. */
export function isKnownModuleKey(key: string): boolean {
  return isCoreModule(key) || isOptionalAddon(key) || isSharedModule(key) || isUnclassifiedModule(key);
}
