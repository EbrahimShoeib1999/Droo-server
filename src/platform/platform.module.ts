import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { PrismaService } from "../common/prisma.service.js";
import { PlatformController } from "./platform.controller.js";
import { PlatformAuditService } from "./platform-audit.service.js";
import { PlatformAnalyticsService } from "./platform-analytics.service.js";
import { PlatformOpsService } from "./platform-ops.service.js";
import { PlatformJobsService } from "./platform-jobs.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { ReconciliationModule } from "../reconciliation/reconciliation.module.js";

@Module({
  imports: [ScheduleModule.forRoot(), EntitlementsModule, ReconciliationModule],
  controllers: [PlatformController],
  providers: [PrismaService, PlatformAuditService, PlatformAnalyticsService, PlatformOpsService, PlatformJobsService],
  exports: [PlatformAuditService, PlatformAnalyticsService, PlatformOpsService, PlatformJobsService],
})
export class PlatformModule {}
