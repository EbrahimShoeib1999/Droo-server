import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import {
  CreateScheduleTemplateBody,
  UpdateScheduleTemplateBody,
  CreateScheduleAssignmentBody,
  UpdateScheduleAssignmentBody,
} from "./schedule.controller.js";
import { ScheduleTemplatesService, ScheduleAssignmentsService } from "./schedule.service.js";
import { CreateLatenessPolicyBody, UpdateLatenessPolicyBody } from "./lateness.controller.js";
import { LatenessPoliciesService, DeductionCasesService } from "./lateness.service.js";
import { DailyReportsService } from "./daily-reports.service.js";
import { PrismaService } from "../common/prisma.service.js";
import { CreateDailyReportBody } from "./daily-reports.controller.js";

/**
 * The people screens call these paths; the logic already exists under other
 * paths. This controller mounts the names the frontend uses and delegates to
 * the same services, so there is one implementation and two ways in.
 *
 *   /hr/schedule-templates    -> hr/schedules/templates
 *   /hr/schedule-assignments  -> hr/schedules/assignments
 *   /hr/lateness-policies     -> hr/lateness/policies
 *   /hr/deduction-cases       -> hr/lateness/cases
 *   /daily-reports            -> hr/daily-reports
 */
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller()
export class HrCompatController {
  constructor(
    private readonly templates: ScheduleTemplatesService,
    private readonly assignments: ScheduleAssignmentsService,
    private readonly policies: LatenessPoliciesService,
    private readonly cases: DeductionCasesService,
    private readonly dailyReports: DailyReportsService,
    private readonly prisma: PrismaService,
  ) {}

  // ---------------- schedule templates ----------------

  @Get("hr/schedule-templates")
  @RequirePermission("people.view")
  listTemplates(@CurrentUser() user: any) {
    return this.templates.list(user.companyId);
  }

  @Get("hr/schedule-templates/:id")
  @RequirePermission("people.view")
  getTemplate(@Param("id") id: string, @CurrentUser() user: any) {
    return this.templates.get(user.companyId, id);
  }

  @Post("hr/schedule-templates")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule template created")
  createTemplate(@Body() body: CreateScheduleTemplateBody, @CurrentUser() user: any) {
    return this.templates.create(user.companyId, user.id, body);
  }

  @Put("hr/schedule-templates/:id")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule template updated")
  updateTemplate(
    @Param("id") id: string,
    @Body() body: UpdateScheduleTemplateBody,
    @Query("reason") reason: string,
    @CurrentUser() user: any,
  ) {
    return this.templates.update(user.companyId, user.id, id, body, reason || "—");
  }

  // ---------------- schedule assignments ----------------

  @Get("hr/schedule-assignments")
  @RequirePermission("people.view")
  listAssignments(@CurrentUser() user: any) {
    return this.assignments.list(user.companyId);
  }

  @Get("hr/schedule-assignments/:id")
  @RequirePermission("people.view")
  getAssignment(@Param("id") id: string, @CurrentUser() user: any) {
    return this.assignments.get(user.companyId, id);
  }

  @Post("hr/schedule-assignments")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule assignment created")
  createAssignment(@Body() body: CreateScheduleAssignmentBody, @CurrentUser() user: any) {
    return this.assignments.create(user.companyId, user.id, body);
  }

  @Put("hr/schedule-assignments/:id")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule assignment updated")
  updateAssignment(
    @Param("id") id: string,
    @Body() body: UpdateScheduleAssignmentBody,
    @CurrentUser() user: any,
  ) {
    return this.assignments.update(user.companyId, user.id, id, body);
  }

  // ---------------- lateness policies ----------------

  @Get("hr/lateness-policies")
  @RequirePermission("people.view")
  listPolicies(@CurrentUser() user: any) {
    return this.policies.list(user.companyId);
  }

  @Get("hr/lateness-policies/:id")
  @RequirePermission("people.view")
  getPolicy(@Param("id") id: string, @CurrentUser() user: any) {
    return this.policies.get(user.companyId, id);
  }

  @Post("hr/lateness-policies")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Lateness policy created")
  createPolicy(@Body() body: CreateLatenessPolicyBody, @CurrentUser() user: any) {
    return this.policies.create(user.companyId, user.id, body);
  }

  @Put("hr/lateness-policies/:id")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Lateness policy updated")
  updatePolicy(
    @Param("id") id: string,
    @Body() body: UpdateLatenessPolicyBody,
    @CurrentUser() user: any,
  ) {
    return this.policies.update(user.companyId, user.id, id, body);
  }

  // ---------------- deduction cases ----------------

  @Get("hr/deduction-cases")
  @RequirePermission("people.view")
  listCases(@CurrentUser() user: any, @Query("status") status?: string) {
    return this.cases.list(user.companyId, status);
  }

  @Get("hr/deduction-cases/:id")
  @RequirePermission("people.view")
  getCase(@Param("id") id: string, @CurrentUser() user: any) {
    return this.cases.get(user.companyId, id);
  }

  // ---------------- daily reports ----------------

  @Get("daily-reports")
  @RequirePermission("people.view")
  listDailyReports(
    @CurrentUser() user: any,
    @Query("employeeId") employeeId?: string,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.dailyReports.list(user.companyId, {
      employeeId,
      startDate,
      endDate,
      status: status as any,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get("daily-reports/attendance/:attendanceId")
  @RequirePermission("people.view")
  async getDailyReportByAttendance(
    @Param("attendanceId") attendanceId: string,
    @CurrentUser() user: any,
  ) {
    const report = await this.prisma.dailyReport.findFirst({
      where: { attendanceId, companyId: user.companyId },
    });
    if (!report) throw new NotFoundException("Daily report not found");
    return report;
  }

  @Post("daily-reports/today/completed-task")
  @RequirePermission("people.view")
  @ResponseMessage("Completed task added to today's report")
  async appendCompletedTask(@Body() body: any, @CurrentUser() user: any) {
    const taskId = String(body?.taskId ?? "");
    const actorId = String(user.id ?? user.userId ?? "");
    const employee = await this.prisma.employee.findFirst({
      where: { companyId: user.companyId, userId: actorId },
      select: { id: true },
    });
    if (!employee) throw new NotFoundException("Employee not found");
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 86400000);
    const report = await this.prisma.dailyReport.findFirst({
      where: { companyId: user.companyId, employeeId: employee.id, date: { gte: start, lt: end } },
      orderBy: { createdAt: "desc" },
    });
    if (!report) throw new NotFoundException("No daily report for today");
    const task = taskId
      ? await this.prisma.departmentTask.findFirst({
          where: { id: taskId, companyId: user.companyId },
          select: { id: true, title: true, status: true, projectId: true },
        })
      : null;
    const completed = Array.isArray(report.tasksCompleted) ? (report.tasksCompleted as any[]) : [];
    if (task && !completed.some((t) => t?.id === task.id)) {
      completed.push({ id: task.id, title: task.title, status: String(task.status), projectId: task.projectId ?? undefined });
    }
    return this.prisma.dailyReport.update({
      where: { id: report.id },
      data: { tasksCompleted: completed as any },
    });
  }

  @Get("daily-reports/:id")
  @RequirePermission("people.view")
  getDailyReport(@Param("id") id: string, @CurrentUser() user: any) {
    return this.dailyReports.get(user.companyId, id);
  }

  @Post("daily-reports")
  @RequirePermission("people.view")
  @ResponseMessage("Daily report created")
  createDailyReport(@Body() body: CreateDailyReportBody, @CurrentUser() user: any) {
    return this.dailyReports.create(user.companyId, user.id ?? user.userId, body);
  }
}
