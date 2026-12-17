import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { MODULE_CATALOG_KEYS, moduleCatalogRow } from "./module-catalog.data.js";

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

  async ensureCatalog(): Promise<number> {
    let written = 0;
    for (const key of MODULE_CATALOG_KEYS) {
      const label = moduleCatalogRow(key);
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
