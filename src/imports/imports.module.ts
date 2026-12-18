import { Module } from "@nestjs/common";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { ImportsController } from "./imports.controller.js";
import { ImportsService } from "./imports.service.js";
import { DocumentSequencesService } from "../finance/fiscal-periods.service.js";

@Module({
  imports: [EntitlementsModule, AuditModule],
  controllers: [ImportsController],
  providers: [ImportsService, DocumentSequencesService],
})
export class ImportsModule {}
