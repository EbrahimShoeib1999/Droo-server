import {
  CORE_MODULE_KEYS,
  OPTIONAL_ADDON_MODULE_KEYS,
  SHARED_MODULE_KEYS,
  UNCLASSIFIED_MODULE_KEYS,
} from "./entitlement-keys.js";

/**
 * Module catalog taxonomy — reference data for the platform screens, plan
 * entitlements and CompanyModule rows.
 *
 * One source for both writers: the API bootstraps the catalog at startup
 * (ModuleCatalogBootstrap) and `prisma/seed.ts` writes it on a fresh database,
 * so a seed run without a booting API still leaves plans something to point at.
 */
export interface ModuleCatalogLabel {
  name: string;
  nameAr: string;
  description: string;
  category: "CORE" | "ADDON" | "SHARED" | "UNCLASSIFIED";
}

export const MODULE_CATALOG_LABELS: Record<string, ModuleCatalogLabel> = {
  crm: { name: "CRM", nameAr: "إدارة العملاء", description: "العملاء المحتملون والصفقات والعروض والعقود", category: "CORE" },
  tasks: { name: "Tasks", nameAr: "المهام", description: "المهام ودورات التطوير والأهداف", category: "CORE" },
  hr_core: { name: "HR", nameAr: "الموارد البشرية", description: "الموظفون والحضور والإجازات والرواتب", category: "CORE" },
  finance: { name: "Finance", nameAr: "المالية", description: "الفواتير والقيود والتقارير المالية", category: "CORE" },
  projects: { name: "Projects", nameAr: "المشاريع", description: "المشاريع وفرق العمل والتسليم", category: "CORE" },
  payroll: { name: "Payroll", nameAr: "الرواتب", description: "مسيرات الرواتب والقسائم والترحيل", category: "CORE" },
  real_estate: { name: "Real Estate", nameAr: "العقارات", description: "الوحدات والإيجارات والتحصيل", category: "ADDON" },
  agency: { name: "Agency", nameAr: "الوكالة", description: "الحملات والمحتوى والتسليمات", category: "ADDON" },
  retail: { name: "Retail", nameAr: "المخزون والكاشير", description: "المنتجات بالمقاسات والباركود، المخزون لكل مستودع، التحويلات والجرد، والكاشير بالورديات والفواتير", category: "ADDON" },
  chat: { name: "Chat", nameAr: "المحادثات", description: "محادثات الفريق والقنوات", category: "SHARED" },
  meetings: { name: "Meetings", nameAr: "الاجتماعات", description: "جدولة الاجتماعات وتذكيراتها", category: "SHARED" },
  notifications: { name: "Notifications", nameAr: "الإشعارات", description: "إشعارات المستخدمين", category: "SHARED" },
  whatsapp: { name: "WhatsApp", nameAr: "واتساب", description: "مراسلات العملاء والرد الآلي", category: "SHARED" },
  facilities: { name: "Facilities", nameAr: "المرافق", description: "المرافق والأصول وأوامر العمل", category: "UNCLASSIFIED" },
  automation: { name: "Automation", nameAr: "الأتمتة", description: "قواعد الأتمتة والأحداث", category: "UNCLASSIFIED" },
  custom_modules: { name: "Custom modules", nameAr: "موديولات مخصصة", description: "موديولات يبنيها العميل", category: "UNCLASSIFIED" },
};

export const MODULE_CATALOG_KEYS: readonly string[] = [
  ...CORE_MODULE_KEYS,
  ...OPTIONAL_ADDON_MODULE_KEYS,
  ...SHARED_MODULE_KEYS,
  ...UNCLASSIFIED_MODULE_KEYS,
];

export function moduleCatalogRow(key: string) {
  return MODULE_CATALOG_LABELS[key] ?? { name: key, nameAr: key, description: "", category: "UNCLASSIFIED" as const };
}
