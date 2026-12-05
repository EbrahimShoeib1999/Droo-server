import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { EmployeesController } from "./employees.controller.js";
import { EmployeesService } from "./employees.service.js";
import { AttendanceController } from "./attendance.controller.js";
import { AttendanceService } from "./attendance.service.js";
import { LeaveRequestsController } from "./leave-requests.controller.js";
import { LeaveRequestsService } from "./leave-requests.service.js";
import { LeaveBalancesController } from "./leave-balances.controller.js";
import { LeaveBalancesService } from "./leave-balances.service.js";
import { AttendanceLatePoliciesController } from "./attendance-late-policies.controller.js";
import { AttendanceLatePoliciesService } from "./attendance-late-policies.service.js";
import { WorkLocationsController } from "./work-locations.controller.js";
import { WorkLocationsService } from "./work-locations.service.js";

@Module({
  imports: [EntitlementsModule, AuditModule],
  controllers: [
    EmployeesController,
    AttendanceController,
    LeaveRequestsController,
    LeaveBalancesController,
    AttendanceLatePoliciesController,
    WorkLocationsController,
  ],
  providers: [
    EmployeesService,
    PrismaService,
    AttendanceService,
    LeaveRequestsService,
    LeaveBalancesService,
    AttendanceLatePoliciesService,
    WorkLocationsService,
  ],
  exports: [
    EmployeesService,
    AttendanceService,
    LeaveRequestsService,
    LeaveBalancesService,
    AttendanceLatePoliciesService,
    WorkLocationsService,
  ],
})
export class HrModule {}
