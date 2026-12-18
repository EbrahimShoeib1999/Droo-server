import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { PrismaService } from "../../common/prisma.service.js";
import { EntitlementsModule } from "../../entitlements/entitlements.module.js";
import { AvailabilityController, UnitsController } from "./units.controller.js";
import { UnitsService } from "./units.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule],
  controllers: [UnitsController, AvailabilityController],
  providers: [UnitsService, PrismaService],
  exports: [UnitsService],
})
export class UnitsModule {}
