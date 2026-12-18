import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { ProjectsModule } from "./projects/projects.module.js";
import { UnitsModule } from "./units/units.module.js";
import { RealEstateController } from "./real-estate.controller.js";
import { RealEstateService } from "./real-estate.service.js";
import { LeasesController } from "./leasing/leases.controller.js";
import { LeasingModule } from "./leasing/leasing.module.js";
import { CollectionController } from "./collection/collection.controller.js";
import { CollectionModule } from "./collection/collection.module.js";
import { MaintenanceController } from "./maintenance/maintenance.controller.js";
import { MaintenanceModule } from "./maintenance/maintenance.module.js";
import { OwnersModule } from "./owners/owners.module.js";
import { RealEstateServicesModule } from "./services/services.module.js";

/**
 * The real-estate module is split by slice (docs/SPLIT.md). Each slice owns its
 * own controller; the slice controllers are declared before the legacy
 * `RealEstateController` so the newer, contract-complete routes win for any path
 * both of them declare (leases, payments, deposits, inspections).
 */
@Module({
  imports: [
    AuditModule,
    EntitlementsModule,
    UnitsModule,
    ProjectsModule,
    LeasingModule,
    CollectionModule,
    MaintenanceModule,
    OwnersModule,
    RealEstateServicesModule,
  ],
  // Order is the route resolution order: the slice controllers must be declared
  // before the legacy controller so their paths win where both declare one.
  controllers: [LeasesController, CollectionController, MaintenanceController, RealEstateController],
  providers: [RealEstateService, PrismaService],
  exports: [
    RealEstateService,
    LeasingModule,
    CollectionModule,
    MaintenanceModule,
    OwnersModule,
    RealEstateServicesModule,
  ],
})
export class RealEstateModule {}
