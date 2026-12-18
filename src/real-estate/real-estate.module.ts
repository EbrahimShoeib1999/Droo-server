import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { ProjectsModule } from "./projects/projects.module.js";
import { UnitsModule } from "./units/units.module.js";
import { RealEstateController } from "./real-estate.controller.js";
import { RealEstateService } from "./real-estate.service.js";
import { OwnersModule } from "./owners/owners.module.js";
import { RealEstateServicesModule } from "./services/services.module.js";

@Module({
  imports: [
    AuditModule,
    EntitlementsModule,
    UnitsModule,
    ProjectsModule,
    OwnersModule,
    RealEstateServicesModule,
  ],
  controllers: [RealEstateController],
  providers: [RealEstateService, PrismaService],
  exports: [RealEstateService, OwnersModule, RealEstateServicesModule],
})
export class RealEstateModule {}
