import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import {
  CORE_MODULE_KEYS,
  OPTIONAL_ADDON_MODULE_KEYS,
  SHARED_MODULE_KEYS,
  UNCLASSIFIED_MODULE_KEYS,
} from "./entitlement-keys.js";

/**
 * The module catalog is reference data: the platform screens list it, plans
 * grant entitlements against it and CompanyModule rows point at it by key. It
 * was never seeded, so /platform/modules and /platform/company-modules answered
 * with empty arrays and provisioning had no keys to attach to.
 *
 * This writes the taxonomy from entitlement-keys.ts at startup, idempotently.
 * The keys come from that one file so the catalog cannot drift from the guards.
 */
@Injectable()
export class ModuleCatalogBootstrap implements OnModuleInit {
  private readonly logger = new Logger(ModuleCatalogBootstrap.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      const written = await this.ensureCatalog();
      if (written > 0) this.logger.log(`[modules] catalog synced: ${written} keys`);
    } catch (error) {
      // a missing database must not stop the API from booting
      this.logger.warn(`[modules] catalog sync skipped: ${(error as Error).message}`);
    }
  }

  private static readonly LABELS: Record<string, { name: string; nameAr: string; description: string; category: string }> = {
    crm: { name: "CRM", nameAr: "إدارة العملاء", description: "العملاء المحتملون والصفقات والعروض والعقود", category: "CORE" },
    tasks: { name: "Tasks", nameAr: "المهام", description: "المهام ودورات التطوير والأهداف", category: "CORE" },
    hr_core: { name: "HR", nameAr: "الموارد البشرية", description: "الموظفون والحضور والإجازات والرواتب", category: "CORE" },
    finance: { name: "Finance", nameAr: "المالية", description: "الفواتير والقيود والتقارير المالية", category: "CORE" },
    projects: { name: "Projects", nameAr: "المشاريع", description: "المشاريع وفرق العمل والتسليم", category: "CORE" },
    real_estate: { name: "Real Estate", nameAr: "العقارات", description: "الوحدات والإيجارات والتحصيل", category: "ADDON" },
    agency: { name: "Agency", nameAr: "الوكالة", description: "الحملات والمحتوى والتسليمات", category: "ADDON" },
    chat: { name: "Chat", nameAr: "المحادثات", description: "محادثات الفريق والقنوات", category: "SHARED" },
    meetings: { name: "Meetings", nameAr: "الاجتماعات", description: "جدولة الاجتماعات وتذكيراتها", category: "SHARED" },
    notifications: { name: "Notifications", nameAr: "الإشعارات", description: "إشعارات المستخدمين", category: "SHARED" },
    facilities: { name: "Facilities", nameAr: "المرافق", description: "المرافق والأصول وأوامر العمل", category: "UNCLASSIFIED" },
    automation: { name: "Automation", nameAr: "الأتمتة", description: "قواعد الأتمتة والأحداث", category: "UNCLASSIFIED" },
    custom_modules: { name: "Custom modules", nameAr: "موديولات مخصصة", description: "موديولات يبنيها العميل", category: "UNCLASSIFIED" },
  };

  async ensureCatalog(): Promise<number> {
    const keys = [
      ...CORE_MODULE_KEYS,
      ...OPTIONAL_ADDON_MODULE_KEYS,
      ...SHARED_MODULE_KEYS,
      ...UNCLASSIFIED_MODULE_KEYS,
    ];
    let written = 0;
    for (const key of keys) {
      const label = ModuleCatalogBootstrap.LABELS[key] ?? {
        name: key,
        nameAr: key,
        description: "",
        category: "UNCLASSIFIED",
      };
      await this.prisma.moduleCatalog.upsert({
        where: { key },
        update: { name: label.name, nameAr: label.nameAr, description: label.description, category: label.category },
        create: { key, ...label, isActive: true },
      });
      written += 1;
    }
    return written;
  }
}
