import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { companyTimeZone, dayKeyIn } from "../common/company-time.js";
import { AttendanceService } from "./attendance.service.js";

export interface CreateCorrectionInput {
  checkIn: string;
  checkOut: string;
  reason: string;
}

export type CorrectionStatus = "PENDING" | "APPROVED" | "REJECTED";

const MAX_SESSION_MS = 24 * 3600000;

/**
 * A forgotten or wrong punch, put right with a second pair of eyes: the employee
 * states the times, somebody with people.correct_attendance decides, and only an
 * approval touches the attendance row.
 */
@Injectable()
export class AttendanceCorrectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly attendance: AttendanceService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  async createMine(companyId: string, userId: string, input: CreateCorrectionInput) {
    const employee = await this.prisma.employee.findFirst({
      where: { companyId, userId, deletedAt: null },
      include: { manager: { select: { userId: true } } },
    });
    if (!employee) throw new NotFoundException("Employee not found");

    const checkIn = new Date(input.checkIn);
    const checkOut = new Date(input.checkOut);
    if (Number.isNaN(checkIn.getTime()) || Number.isNaN(checkOut.getTime())) {
      throw new BadRequestException("checkIn and checkOut must be valid dates");
    }
    if (checkOut <= checkIn) throw new BadRequestException("checkOut must be after checkIn");
    if (checkOut.getTime() - checkIn.getTime() > MAX_SESSION_MS) {
      throw new BadRequestException("A session cannot be longer than 24 hours");
    }
    if (checkOut.getTime() > Date.now()) {
      throw new BadRequestException("A correction cannot be in the future");
    }
    const reason = input.reason.trim();
    if (reason.length < 3) throw new BadRequestException("reason must contain at least 3 characters");

    const dateKey = dayKeyIn(checkIn, await companyTimeZone(this.prisma, companyId));
    const date = new Date(`${dateKey}T00:00:00.000Z`);

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${employee.id}))`;
      const pending = await tx.attendanceCorrection.findFirst({
        where: { companyId, employeeId: employee.id, date, status: "PENDING" },
        select: { id: true },
      });
      if (pending) {
        throw new ConflictException("A correction for this day is already waiting for a decision");
      }
      return tx.attendanceCorrection.create({
        data: {
          companyId,
          employeeId: employee.id,
          date,
          requestedCheckIn: checkIn,
          requestedCheckOut: checkOut,
          reason,
          requestedById: userId,
        },
      });
    });
    await this.audit.record(companyId, userId, {
      action: "ATTENDANCE_CORRECTION_REQUESTED",
      resourceType: "AttendanceCorrection",
      resourceId: created.id,
      after: { date: dateKey, checkIn: checkIn.toISOString(), checkOut: checkOut.toISOString(), reason },
    });

    const employeeName =
      [employee.firstName, employee.lastName].filter(Boolean).join(" ") || employee.employeeNumber;
    const notification = {
      companyId,
      type: "attendance_correction_needs_approval",
      titleKey: "notifications.attendance_correction_needs_approval.title",
      bodyKey: "notifications.attendance_correction_needs_approval.body",
      title: `Attendance correction needs approval — ${employeeName}`,
      message: `${employeeName} asked to correct their attendance on ${dateKey}.`,
      link: "/people/attendance-corrections",
      params: { correctionId: created.id, employeeName, date: dateKey },
    };
    const managerUserId = employee.manager?.userId;
    await (managerUserId && managerUserId !== userId
      ? this.notifications.notifyUser({ ...notification, userId: managerUserId })
      : this.notifications.notifyCompanyAdmins({ ...notification, excludeUserId: userId })
    ).catch(() => undefined);
    return created;
  }

  async listMine(companyId: string, userId: string) {
    return this.prisma.attendanceCorrection.findMany({
      where: { companyId, employee: { userId, deletedAt: null } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  async list(companyId: string, status?: CorrectionStatus, access?: AccessContext) {
    const baseWhere = { companyId, ...(status ? { status } : {}) };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.attendance", "employee.userId")
      : null;
    return this.prisma.attendanceCorrection.findMany({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: {
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            userId: true,
            firstName: true,
            lastName: true,
            user: { select: { name: true, nameAr: true } },
          },
        },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 200,
    });
  }

  async decide(
    companyId: string,
    actorId: string,
    id: string,
    decision: "APPROVED" | "REJECTED",
    comment?: string,
    access?: AccessContext,
  ) {
    const correction = await this.prisma.attendanceCorrection.findFirst({
      where: { id, companyId },
      include: {
        employee: {
          select: {
            id: true,
            userId: true,
            branchId: true,
            departmentId: true,
            department: { select: { name: true } },
          },
        },
      },
    });
    if (!correction) throw new NotFoundException("Attendance correction not found");

    // Scope enforcement: deciding a correction writes the employee's attendance
    // and pay-relevant hours, so the decider must be within the attendance scope.
    if (access && this.scopes) {
      await this.scopes.assertInScope(
        access,
        "people.attendance",
        "employee.userId",
        correction.employee.userId,
      );
    }
    if (correction.employee.userId === actorId) {
      throw new ForbiddenException("Employees cannot decide their own attendance corrections");
    }
    const reviewComment = comment?.trim() || null;
    if (decision === "REJECTED" && !reviewComment) {
      throw new BadRequestException("A comment is required to reject a correction");
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${correction.employeeId}))`;
      const claimed = await tx.attendanceCorrection.updateMany({
        where: { id, companyId, status: "PENDING" },
        data: { status: decision, reviewedById: actorId, reviewedAt: new Date(), reviewComment },
      });
      if (claimed.count !== 1) throw new ConflictException("This correction was already decided");
      if (decision === "REJECTED") {
        return tx.attendanceCorrection.findUniqueOrThrow({ where: { id } });
      }

      // The approved times are the whole day: they replace every punch recorded
      // on it, so a day can never be counted twice.
      const existing = await tx.attendance.findMany({
        where: {
          companyId,
          employeeId: correction.employeeId,
          date: {
            gte: correction.date,
            lt: new Date(correction.date.getTime() + 86400000),
          },
        },
        orderBy: { checkIn: "asc" },
      });
      const times = await this.attendance.timesFor(
        companyId,
        correction.employee,
        correction.date,
        correction.requestedCheckIn,
        correction.requestedCheckOut,
        0,
        tx,
      );
      const values = {
        date: correction.date,
        checkIn: correction.requestedCheckIn,
        checkOut: correction.requestedCheckOut,
        status: times.lateMinutes > 0 ? "late" : "present",
        shiftId: times.shift?.id ?? null,
        lateMinutes: times.lateMinutes,
        earlyLeaveMinutes: times.earlyLeaveMinutes,
        workedMinutes: times.workedMinutes,
        totalHours: times.totalHours,
        breakMinutes: 0,
        breakStartedAt: null,
        shiftStatus: null,
        source: "MANUAL",
      };
      const [first, ...rest] = existing;
      const row = first
        ? await tx.attendance.update({ where: { id: first.id }, data: values })
        : await tx.attendance.create({
            data: {
              ...values,
              companyId,
              employeeId: correction.employeeId,
              userId: correction.employee.userId,
            },
          });
      if (rest.length > 0) {
        await tx.attendance.deleteMany({ where: { id: { in: rest.map((r) => r.id) }, companyId } });
      }
      return tx.attendanceCorrection.update({
        where: { id },
        data: {
          attendanceId: row.id,
          previousValues: existing.map((r) => ({
            id: r.id,
            checkIn: r.checkIn?.toISOString() ?? null,
            checkOut: r.checkOut?.toISOString() ?? null,
            workedMinutes: r.workedMinutes,
            lateMinutes: r.lateMinutes,
          })),
        },
      });
    });

    await this.audit.record(companyId, actorId, {
      action: `ATTENDANCE_CORRECTION_${decision}`,
      resourceType: "AttendanceCorrection",
      resourceId: id,
      before: { sessions: result.previousValues ?? null },
      after: {
        status: decision,
        attendanceId: result.attendanceId,
        checkIn: correction.requestedCheckIn.toISOString(),
        checkOut: correction.requestedCheckOut.toISOString(),
        comment: reviewComment,
      },
    });
    const date = correction.date.toISOString().slice(0, 10);
    await this.notifications
      .notifyUser({
        companyId,
        userId: correction.employee.userId,
        type: "attendance_correction_decided",
        titleKey: "notifications.attendance_correction_decided.title",
        bodyKey: `notifications.attendance_correction_decided.${decision.toLowerCase()}`,
        title: "Attendance correction updated",
        message: `Your attendance correction for ${date} was ${decision.toLowerCase()}.`,
        link: "/people/attendance-corrections",
        params: { correctionId: id, date, status: decision },
      })
      .catch(() => undefined);
    return result;
  }
}
