import { Module } from "@nestjs/common";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { EmployeesController } from "./employees.controller.js";
import { HrCompatController } from "./hr-compat.controller.js";
import { EmployeesService } from "./employees.service.js";
import { AttendanceController } from "./attendance.controller.js";
import { AttendanceService } from "./attendance.service.js";
import { ShiftsService } from "./shifts.service.js";
import { ShiftsController } from "./shifts.controller.js";
import { LeaveRequestsController } from "./leave-requests.controller.js";
import { LeaveRequestsService } from "./leave-requests.service.js";
import { LeaveBalancesController } from "./leave-balances.controller.js";
import { LeaveBalancesService } from "./leave-balances.service.js";
import { LeaveEntitlementsController } from "./leave-entitlements.controller.js";
import { LeaveEntitlementsService } from "./leave-entitlements.service.js";
import { AttendanceLatePoliciesController } from "./attendance-late-policies.controller.js";
import { AttendanceLatePoliciesService } from "./attendance-late-policies.service.js";
import { WorkLocationsController } from "./work-locations.controller.js";
import { WorkLocationsService } from "./work-locations.service.js";
import { SchedulesController } from "./schedule.controller.js";
import { ScheduleTemplatesService, ScheduleAssignmentsService } from "./schedule.service.js";
import { LatenessController } from "./lateness.controller.js";
import { LatenessPoliciesService, DeductionCasesService } from "./lateness.service.js";
import { DailyReportsController } from "./daily-reports.controller.js";
import { DailyReportsService } from "./daily-reports.service.js";
import { AttendanceNotificationsController } from "./attendance-notifications.controller.js";
import { AttendanceNotificationsService } from "./attendance-notifications.service.js";
import { PerformanceCyclesController } from "./performance-cycles.controller.js";
import { AttendanceNotificationsCompatController } from "./attendance-notifications-compat.controller.js";
import { OvertimeController } from "./overtime.controller.js";
import { OvertimeService } from "./overtime.service.js";
import { AttendanceCorrectionsController } from "./attendance-corrections.controller.js";
import { AttendanceCorrectionsService } from "./attendance-corrections.service.js";
import { EmploymentRecordsController } from "./employment-records.controller.js";
import { EmploymentRecordsService } from "./employment-records.service.js";

@Module({
  imports: [EntitlementsModule, AuditModule, NotificationsModule],
  controllers: [
    HrCompatController,
    AttendanceNotificationsCompatController,
    OvertimeController,
    AttendanceCorrectionsController,
    EmploymentRecordsController,
    PerformanceCyclesController,
    EmployeesController,
    AttendanceController,
    ShiftsController,
    LeaveRequestsController,
    LeaveBalancesController,
    LeaveEntitlementsController,
    AttendanceLatePoliciesController,
    WorkLocationsController,
    SchedulesController,
    LatenessController,
    DailyReportsController,
    AttendanceNotificationsController,
  ],
  providers: [
    EmployeesService,
    AttendanceService,
    ShiftsService,
    LeaveRequestsService,
    LeaveBalancesService,
    AttendanceLatePoliciesService,
    WorkLocationsService,
    ScheduleTemplatesService,
    ScheduleAssignmentsService,
    LatenessPoliciesService,
    DeductionCasesService,
    DailyReportsService,
    AttendanceNotificationsService,
    LeaveEntitlementsService,
    OvertimeService,
    AttendanceCorrectionsService,
    EmploymentRecordsService,
  ],
  exports: [
    EmployeesService,
    ShiftsService,
    AttendanceService,
    LeaveRequestsService,
    LeaveBalancesService,
    AttendanceLatePoliciesService,
    WorkLocationsService,
    ScheduleTemplatesService,
    ScheduleAssignmentsService,
    LatenessPoliciesService,
    DeductionCasesService,
    DailyReportsService,
    AttendanceNotificationsService,
  ],
})
export class HrModule {}
