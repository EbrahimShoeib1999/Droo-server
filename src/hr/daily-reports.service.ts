import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { callerUserId, holdsAny } from "./own-records.js";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { Prisma, DailyReportStatus } from "@prisma/client";
import { dayBound } from "../common/date-bounds.js";

export interface TaskSummaryRefDto {
  id: string;
  title: string;
  status?: string;
  projectId?: string;
  projectTitle?: string;
}

export class CreateDailyReportDto {
  employeeId!: string;
  employeeName!: string;
  userPhotoUrl?: string;
  attendanceId!: string;
  checkInTime?: string;
  checkOutTime?: string;
  totalHours?: number;
  tasksCompleted!: TaskSummaryRefDto[];
  tasksInProgress!: TaskSummaryRefDto[];
  summary!: string;
  blockers?: string;
  planTomorrow?: string;
  productivityRating?: number;
  isSkipped?: boolean;
  skipReason?: string;
}

export class UpdateDailyReportDto {
  employeeName?: string;
  userPhotoUrl?: string;
  checkInTime?: string;
  checkOutTime?: string;
  totalHours?: number;
  tasksCompleted?: TaskSummaryRefDto[];
  tasksInProgress?: TaskSummaryRefDto[];
  summary?: string;
  blockers?: string;
  planTomorrow?: string;
  productivityRating?: number;
  isSkipped?: boolean;
  skipReason?: string;
}

export class ReviewDailyReportDto {
  managerComment?: string;
  managerRating?: number;
}

@Injectable()
export class DailyReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly scopes: ScopeService,
  ) {}

  private async loadOwned(companyId: string, id: string) {
    const report = await this.prisma.dailyReport.findFirst({
      where: { id, companyId },
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });
    if (!report) throw new NotFoundException("Daily report not found");
    return report;
  }

  async list(companyId: string, filters: {
    employeeId?: string;
    ownerUserId?: string;
    startDate?: string;
    endDate?: string;
    status?: DailyReportStatus;
    hasBlockers?: boolean;
    limit?: number;
    offset?: number;
  }) {
    const where: Prisma.DailyReportWhereInput = { companyId };
    if (filters.ownerUserId !== undefined) where.employee = { userId: filters.ownerUserId };
    if (filters.employeeId) where.employeeId = filters.employeeId;
    if (filters.startDate || filters.endDate) {
      where.date = {};
      if (filters.startDate) where.date.gte = dayBound(filters.startDate, "start");
      if (filters.endDate) where.date.lte = dayBound(filters.endDate, "end");
    }
    if (filters.status) where.status = filters.status;
    if (filters.hasBlockers) where.blockers = { not: { equals: "" } };

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.dailyReport.findMany({
        where,
        orderBy: { date: "desc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.dailyReport.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async get(companyId: string, id: string) {
    return this.loadOwned(companyId, id);
  }

  /** One report for a reader: a colleague's report looks like one that does not exist. */
  async getReadable(user: any, where: { id: string } | { attendanceId: string }) {
    const report = await this.prisma.dailyReport.findFirst({
      where: { ...where, companyId: user.companyId },
      select: { id: true, employee: { select: { userId: true } } },
    });
    const visible =
      report && (holdsAny(user, "people.view_all_reports") || report.employee.userId === callerUserId(user));
    if (!visible) throw new NotFoundException("Daily report not found");
    return this.loadOwned(user.companyId, report.id);
  }

  async create(companyId: string, actorId: string, dto: CreateDailyReportDto) {
    // Verify employee belongs to company
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, companyId, deletedAt: null },
    });
    if (!employee) throw new NotFoundException("Employee not found in this company");

    // Verify attendance record exists and belongs to employee
    const attendance = await this.prisma.attendance.findFirst({
      where: { id: dto.attendanceId, employeeId: dto.employeeId, companyId },
    });
    if (!attendance) throw new BadRequestException("Attendance record not found for this employee");

    // Check for existing report for this attendance
    const existing = await this.prisma.dailyReport.findFirst({
      where: { companyId, attendanceId: dto.attendanceId },
    });
    if (existing) throw new BadRequestException("Daily report already exists for this attendance record");

    const report = await this.prisma.dailyReport.create({
      data: {
        companyId,
        employeeId: dto.employeeId,
        employeeName: dto.employeeName,
        userPhotoUrl: dto.userPhotoUrl ?? null,
        date: attendance.date,
        attendanceId: dto.attendanceId,
        checkInTime: dto.checkInTime ?? null,
        checkOutTime: dto.checkOutTime ?? null,
        totalHours: dto.totalHours ?? null,
        tasksCompleted: dto.tasksCompleted as unknown as Prisma.InputJsonValue,
        tasksInProgress: dto.tasksInProgress as unknown as Prisma.InputJsonValue,
        summary: dto.summary,
        blockers: dto.blockers ?? null,
        planTomorrow: dto.planTomorrow ?? null,
        productivityRating: dto.productivityRating ?? null,
        status: dto.isSkipped ? DailyReportStatus.SKIPPED : DailyReportStatus.SUBMITTED,
        isSkipped: dto.isSkipped ?? false,
        skipReason: dto.skipReason ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });

    // Mark attendance as having daily report
    await this.prisma.attendance.update({
      where: { id: dto.attendanceId },
      data: { hasDailyReport: true },
    });

    await this.auditService.record(companyId, actorId, {
      action: "DAILY_REPORT_CREATED",
      resourceType: "DailyReport",
      resourceId: report.id,
      after: { date: report.date.toISOString().slice(0, 10), status: report.status },
    });
    return report;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateDailyReportDto, callerUser?: any) {
    const report = await this.loadOwned(companyId, id);

    // Authorization: employee can edit own report; manager can edit any
    if (callerUser) {
      const callerUserId = callerUser.userId || callerUser.id;
      const canManage = callerUser.permissions?.includes("people.manage_employees");
      if (!canManage && report.employee.userId !== callerUserId) {
        throw new ForbiddenException("Cannot edit another employee's daily report");
      }
    }

    const before = {
      summary: report.summary,
      status: report.status,
      isSkipped: report.isSkipped,
    };

    const updateData: Prisma.DailyReportUpdateInput = {
      ...(dto.employeeName !== undefined && { employeeName: dto.employeeName }),
      ...(dto.userPhotoUrl !== undefined && { userPhotoUrl: dto.userPhotoUrl }),
      ...(dto.checkInTime !== undefined && { checkInTime: dto.checkInTime }),
      ...(dto.checkOutTime !== undefined && { checkOutTime: dto.checkOutTime }),
      ...(dto.totalHours !== undefined && { totalHours: dto.totalHours }),
      ...(dto.tasksCompleted !== undefined && { tasksCompleted: dto.tasksCompleted as unknown as Prisma.InputJsonValue }),
      ...(dto.tasksInProgress !== undefined && { tasksInProgress: dto.tasksInProgress as unknown as Prisma.InputJsonValue }),
      ...(dto.summary !== undefined && { summary: dto.summary }),
      ...(dto.blockers !== undefined && { blockers: dto.blockers }),
      ...(dto.planTomorrow !== undefined && { planTomorrow: dto.planTomorrow }),
      ...(dto.productivityRating !== undefined && { productivityRating: dto.productivityRating }),
      ...(dto.isSkipped !== undefined && { 
        isSkipped: dto.isSkipped, 
        status: dto.isSkipped ? DailyReportStatus.SKIPPED : DailyReportStatus.SUBMITTED 
      }),
      ...(dto.skipReason !== undefined && { skipReason: dto.skipReason }),
      updatedAt: new Date(),
    };

    const updated = await this.prisma.dailyReport.update({
      where: { id },
      data: updateData,
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });

    await this.auditService.record(companyId, actorId, {
      action: "DAILY_REPORT_UPDATED",
      resourceType: "DailyReport",
      resourceId: id,
      before,
      after: { summary: updated.summary, status: updated.status, isSkipped: updated.isSkipped },
    });
    return updated;
  }

  async review(companyId: string, actorId: string, id: string, dto: ReviewDailyReportDto) {
    const report = await this.loadOwned(companyId, id);

    const updated = await this.prisma.dailyReport.update({
      where: { id },
      data: {
        managerComment: dto.managerComment ?? null,
        managerRating: dto.managerRating ?? null,
        status: DailyReportStatus.REVIEWED,
        reviewedBy: actorId,
        reviewedByName: actorId, // Would need to lookup name
        reviewedAt: new Date(),
        updatedAt: new Date(),
      },
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });

    await this.auditService.record(companyId, actorId, {
      action: "DAILY_REPORT_REVIEWED",
      resourceType: "DailyReport",
      resourceId: id,
      after: { managerComment: updated.managerComment, managerRating: updated.managerRating },
    });
    return updated;
  }

  async remove(companyId: string, actorId: string, id: string) {
    const report = await this.loadOwned(companyId, id);

    await this.prisma.dailyReport.delete({ where: { id } });

    // Update attendance hasDailyReport
    const remaining = await this.prisma.dailyReport.count({ where: { attendanceId: report.attendanceId } });
    if (remaining === 0) {
      await this.prisma.attendance.update({
        where: { id: report.attendanceId },
        data: { hasDailyReport: false },
      });
    }

    await this.auditService.record(companyId, actorId, {
      action: "DAILY_REPORT_DELETED",
      resourceType: "DailyReport",
      resourceId: id,
      before: { date: report.date.toISOString().slice(0, 10), employeeId: report.employeeId },
    });
    return { removed: true };
  }

  // ---- Scope-engine (Step 3A) paths: replace Phase 0 own-record checks ----

  /** List daily reports inside the acting member's scope for the resource. */
  async listScoped(access: AccessContext, filters: {
    employeeId?: string;
    ownerUserId?: string;
    startDate?: string;
    endDate?: string;
    status?: DailyReportStatus;
    hasBlockers?: boolean;
    limit?: number;
    offset?: number;
  }) {
    const level = this.scopes.level(access, "people.daily_reports");
    if (filters.employeeId && level !== "COMPANY") {
      const target = await this.prisma.employee.findFirst({
        where: { id: filters.employeeId, companyId: access.companyId, deletedAt: null },
        select: { userId: true },
      });
      const ids = await this.scopes.visibleUserIds(access, level);
      if (!target || !ids || !ids.includes(target.userId)) {
        throw new ForbiddenException("You do not have access to this employee's reports");
      }
    }
    const scope = await this.scopes.where(access, "people.daily_reports", "employee.userId");
    const where: Prisma.DailyReportWhereInput = {
      companyId: access.companyId,
      ...(scope ?? {}),
      ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
    };
    if (filters.startDate || filters.endDate) {
      where.date = {};
      if (filters.startDate) where.date.gte = dayBound(filters.startDate, "start");
      if (filters.endDate) where.date.lte = dayBound(filters.endDate, "end");
    }
    if (filters.status) where.status = filters.status;
    if (filters.hasBlockers) where.blockers = { not: { equals: "" } };

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.dailyReport.findMany({ where, orderBy: { date: "desc" }, skip: offset, take: limit }),
      this.prisma.dailyReport.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  /** One report for a reader, or 404 when outside the acting member's scope. */
  async getScoped(access: AccessContext, id: string) {
    const scope = await this.scopes.where(access, "people.daily_reports", "employee.userId");
    const report = await this.prisma.dailyReport.findFirst({
      where: { id, companyId: access.companyId, ...(scope ?? {}) },
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });
    if (!report) throw new NotFoundException("Daily report not found");
    return report;
  }

  /** One report for an employee on a date, scoped to the acting member. */
  async getByEmployeeAndDateScoped(access: AccessContext, employeeId: string, dateIso: string) {
    const level = this.scopes.level(access, "people.daily_reports");
    if (level !== "COMPANY") {
      // The route param is the employee record id; scope is on the user id.
      const employee = await this.prisma.employee.findFirst({
        where: { id: employeeId, companyId: access.companyId, deletedAt: null },
        select: { userId: true },
      });
      const ids = await this.scopes.visibleUserIds(access, level);
      if (!employee || !ids || !ids.includes(employee.userId)) {
        throw new ForbiddenException("You do not have access to this employee's report");
      }
    }
    return this.prisma.dailyReport.findFirst({
      where: { companyId: access.companyId, employeeId, date: { gte: new Date(dateIso), lt: new Date(new Date(dateIso).getTime() + 24 * 60 * 60 * 1000) } },
    });
  }

  /** Create a daily report. A caller without people.manage_employees may only
   *  create for themselves, and only when their scope covers that employee. */
  async createScoped(access: AccessContext, actorId: string, dto: CreateDailyReportDto) {
    const canManageOthers = access.permissions.has("people.manage_employees");
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, companyId: access.companyId, deletedAt: null },
      select: { userId: true },
    });
    if (!employee) throw new NotFoundException("Employee not found in this company");

    if (!canManageOthers) {
      if (employee.userId !== actorId) {
        throw new ForbiddenException("You can only create a daily report for yourself");
      }
      const level = this.scopes.level(access, "people.daily_reports");
      if (level !== "COMPANY") {
        const ids = await this.scopes.visibleUserIds(access, level);
        if (ids && !ids.includes(actorId)) {
          throw new ForbiddenException("You can only create a daily report for yourself");
        }
      }
    }
    return this.create(access.companyId, actorId, dto);
  }

  // Get report for employee on specific date
  async getByEmployeeAndDate(companyId: string, employeeId: string, dateIso: string) {
    return this.prisma.dailyReport.findFirst({
      where: { companyId, employeeId, date: { gte: new Date(dateIso), lt: new Date(new Date(dateIso).getTime() + 24 * 60 * 60 * 1000) } },
    });
  }
}
