import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { EntitlementsModule } from "../../entitlements/entitlements.module.js";
import { MaintenanceService } from "./maintenance.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule],
  providers: [MaintenanceService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
