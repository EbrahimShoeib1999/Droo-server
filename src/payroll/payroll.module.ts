import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { HrModule } from "../hr/hr.module.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { PayrollController } from "./payroll.controller.js";
import { PayrollService } from "./payroll.service.js";

@Module({
  imports: [AuditModule, HrModule, NotificationsModule, EntitlementsModule],
  controllers: [PayrollController],
  providers: [PayrollService],
  exports: [PayrollService],
})
export class PayrollModule {}
