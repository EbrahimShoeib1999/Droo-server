import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { AgencyController } from "./agency.controller.js";
import { AgencyService } from "./agency.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule],
  controllers: [AgencyController],
  providers: [AgencyService, PrismaService],
  exports: [AgencyService],
})
export class AgencyModule {}
