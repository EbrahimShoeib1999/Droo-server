import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { PrismaService } from "../../common/prisma.service.js";
import { EntitlementsModule } from "../../entitlements/entitlements.module.js";
import { LeasesService } from "./leases.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule],
  providers: [LeasesService, PrismaService],
  exports: [LeasesService],
})
export class LeasingModule {}
