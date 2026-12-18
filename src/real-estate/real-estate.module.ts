import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { ProjectsModule } from "./projects/projects.module.js";
import { UnitsModule } from "./units/units.module.js";
import { RealEstateController } from "./real-estate.controller.js";
import { RealEstateService } from "./real-estate.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule, UnitsModule, ProjectsModule],
  controllers: [RealEstateController],
  providers: [RealEstateService, PrismaService],
  exports: [RealEstateService],
})
export class RealEstateModule {}
