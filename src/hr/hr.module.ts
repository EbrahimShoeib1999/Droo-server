import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { EntitlementsModule } from "../entitlements/entitlements.module";
import { AuditModule } from "../audit/audit.module";
import { EmployeesController } from "./employees.controller";
import { EmployeesService } from "./employees.service";
import { AttendanceController } from "./attendance.controller";
import { AttendanceService } from "./attendance.service";
import { LeaveRequestsController } from "./leave-requests.controller";
import { LeaveRequestsService } from "./leave-requests.service";
import { LeaveBalancesController } from "./leave-balances.controller";
import { LeaveBalancesService } from "./leave-balances.service";
import { AttendanceLatePoliciesController } from "./attendance-late-policies.controller";
import { AttendanceLatePoliciesService } from "./attendance-late-policies.service";
import { WorkLocationsController } from "./work-locations.controller";
import { WorkLocationsService } from "./work-locations.service";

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
