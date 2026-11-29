import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { PrismaService } from "../common/prisma.service";
import { PlatformController } from "./platform.controller";
import { PlatformAuditService } from "./platform-audit.service";
import { PlatformAnalyticsService } from "./platform-analytics.service";
import { PlatformOpsService } from "./platform-ops.service";
import { PlatformJobsService } from "./platform-jobs.service";
import { EntitlementsModule } from "../entitlements/entitlements.module";
import { ReconciliationModule } from "../reconciliation/reconciliation.module";

@Module({
  imports: [ScheduleModule.forRoot(), EntitlementsModule, ReconciliationModule],
  controllers: [PlatformController],
  providers: [PrismaService, PlatformAuditService, PlatformAnalyticsService, PlatformOpsService, PlatformJobsService],
  exports: [PlatformAuditService, PlatformAnalyticsService, PlatformOpsService, PlatformJobsService],
})
export class PlatformModule {}
