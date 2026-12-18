import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { FinanceModule } from "../finance/finance.module.js";
import { AgencyContentController } from "./agency-content.controller.js";
import { AgencyContentService } from "./agency-content.service.js";
import { AgencyController } from "./agency.controller.js";
import { AgencyPipelineController } from "./agency-pipeline.controller.js";
import { AgencyPipelineService } from "./agency-pipeline.service.js";
import { AgencyReportsController } from "./agency-reports.controller.js";
import { AgencyReportsService } from "./agency-reports.service.js";
import { AgencyRetainersController } from "./agency-retainers.controller.js";
import { AgencyRetainersService } from "./agency-retainers.service.js";
import { AgencyService } from "./agency.service.js";
import { AgencyTimeController } from "./agency-time.controller.js";
import { AgencyTimeService } from "./agency-time.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule, FinanceModule],
  controllers: [
    AgencyController,
    AgencyContentController,
    AgencyTimeController,
    AgencyRetainersController,
    AgencyPipelineController,
    AgencyReportsController,
  ],
  providers: [
    AgencyService,
    AgencyContentService,
    AgencyTimeService,
    AgencyRetainersService,
    AgencyPipelineService,
    AgencyReportsService,
    PrismaService,
  ],
  exports: [AgencyService, AgencyContentService, AgencyPipelineService, AgencyReportsService],
})
export class AgencyModule {}
