import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { companyTimeZone, dayKeyIn, weekdayIn } from "../common/company-time.js";
import { findScheduleAssignment, workingWindow } from "./schedule-resolver.js";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";

export class CreateShiftDto {
  name!: string;
  startTime!: string; // "09:00"
  endTime!: string; // "17:00"
  graceMinutes?: number;
  workDays?: number[]; // 0 Sunday .. 6 Saturday
  isActive?: boolean;
}

export class UpdateShiftDto {
  name?: string;
  startTime?: string;
  endTime?: string;
  graceMinutes?: number;
  workDays?: number[];
  isActive?: boolean;
}

export class AssignShiftDto {
  employeeId!: string;
  shiftId!: string;
  effectiveFrom?: string;
  effectiveTo?: string;
}

export interface AttendanceSummaryRow {
  employeeId: string;
  employeeNumber: string;
  name: string;
  shiftId: string | null;
  shiftName: string | null;
  expectedDays: number;
  presentDays: number;
  absentDays: number;
  /** Working days covered by an approved leave: not absences. */
  leaveDays: number;
  /** The part of leaveDays taken as unpaid leave. */
  unpaidLeaveDays: number;
  lateDays: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  workedMinutes: number;
  attendance: Array<{
    date: string;
    status: string;
    checkIn: string | null;
    checkOut: string | null;
    workedMinutes: number;
    lateMinutes: number;
    earlyLeaveMinutes: number;
    source: string;
  }>;
}

/** "09:30" -> 570 */
function minutesOfDay(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? "").trim());
  if (!match) throw new BadRequestException(`Time "${value}" must look like HH:MM`);
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) throw new BadRequestException(`Time "${value}" is out of range`);
  return hours * 60 + minutes;
}

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Shifts, the assignments that put an employee on one, and the day rules every
 * attendance number is measured against: expected days, lateness, early leave
 * and absence all come from here so the screen and the payroll cannot disagree.
 */
@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  async list(companyId: string) {
    const records = await this.prisma.shift.findMany({
      where: { companyId },
      orderBy: { name: "asc" },
      include: { assignments: { where: { isActive: true }, select: { id: true, employeeId: true } } },
    });
    return { records, total: records.length };
  }

  async create(companyId: string, dto: CreateShiftDto, actorId?: string) {
    const start = minutesOfDay(dto.startTime);
    const end = minutesOfDay(dto.endTime);
    if (end <= start) throw new BadRequestException("endTime must be after startTime");
    const shift = await this.prisma.shift.create({
      data: {
        companyId,
        name: dto.name,
        startTime: dto.startTime,
        endTime: dto.endTime,
        graceMinutes: dto.graceMinutes ?? 0,
        workDays: dto.workDays ?? [0, 1, 2, 3, 4],
        isActive: dto.isActive ?? true,
      },
    });
    await this.audit.record(companyId, actorId ?? "system", {
      action: "SHIFT_CREATED",
      resourceType: "Shift",
      resourceId: shift.id,
      after: { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
    });
    return shift;
  }

  async update(companyId: string, id: string, dto: UpdateShiftDto, actorId?: string, access?: AccessContext) {
    const shift = await this.prisma.shift.findFirst({ where: { id, companyId } });
    if (!shift) throw new NotFoundException("Shift not found");
    if (access && this.scopes) {
      const assignments = await this.prisma.employeeShiftAssignment.findMany({
        where: { companyId, shiftId: id, isActive: true },
        select: { employee: { select: { userId: true } } },
      });
      for (const assignment of assignments) {
        await this.scopes.assertInScope(access, "people.schedules", "userId", assignment.employee.userId);
      }
    }
    const start = dto.startTime ?? shift.startTime;
    const end = dto.endTime ?? shift.endTime;
    if (minutesOfDay(end) <= minutesOfDay(start)) {
      throw new BadRequestException("endTime must be after startTime");
    }
    const updated = await this.prisma.shift.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.startTime !== undefined && { startTime: dto.startTime }),
        ...(dto.endTime !== undefined && { endTime: dto.endTime }),
        ...(dto.graceMinutes !== undefined && { graceMinutes: dto.graceMinutes }),
        ...(dto.workDays !== undefined && { workDays: dto.workDays }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      },
    });
    await this.audit.record(companyId, actorId ?? "system", {
      action: "SHIFT_UPDATED",
      resourceType: "Shift",
      resourceId: id,
      before: { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
      after: { name: updated.name, startTime: updated.startTime, endTime: updated.endTime },
    });
    return updated;
  }

  async assign(companyId: string, dto: AssignShiftDto, actorId?: string, access?: AccessContext) {
    const [employee, shift] = await Promise.all([
      this.prisma.employee.findFirst({ where: { id: dto.employeeId, companyId, deletedAt: null } }),
      this.prisma.shift.findFirst({ where: { id: dto.shiftId, companyId } }),
    ]);
    if (!employee) throw new NotFoundException("Employee not found in this company");
    if (!shift) throw new NotFoundException("Shift not found in this company");
    if (access && this.scopes) {
      await this.scopes.assertInScope(access, "people.schedules", "userId", employee.userId);
    }

    const effectiveFrom = dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date();
    if (Number.isNaN(effectiveFrom.getTime())) {
      throw new BadRequestException("effectiveFrom is not a valid date");
    }
    const effectiveTo = dto.effectiveTo ? new Date(dto.effectiveTo) : null;
    if (effectiveTo && effectiveTo < effectiveFrom) {
      throw new BadRequestException("effectiveTo must not be before effectiveFrom");
    }

    // one shift at a time: the previous open assignment ends the day before
    await this.prisma.employeeShiftAssignment.updateMany({
      where: { companyId, employeeId: employee.id, isActive: true, effectiveTo: null },
      data: {
        isActive: false,
        effectiveTo: new Date(effectiveFrom.getTime() - 86400000),
      },
    });

    const assignment = await this.prisma.employeeShiftAssignment.create({
      data: {
        companyId,
        employeeId: employee.id,
        shiftId: shift.id,
        effectiveFrom,
        effectiveTo,
        isActive: true,
      },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "SHIFT_ASSIGNED",
      resourceType: "EmployeeShiftAssignment",
      resourceId: assignment.id,
      after: { employeeId: employee.id, shiftId: shift.id, effectiveFrom },
    });

    return { ...assignment, shift };
  }

  async listAssignments(companyId: string, employeeId?: string) {
    const records = await this.prisma.employeeShiftAssignment.findMany({
      where: { companyId, ...(employeeId ? { employeeId } : {}) },
      orderBy: { effectiveFrom: "desc" },
      include: { shift: true },
    });
    return { records, total: records.length };
  }

  /** The shift an employee is on for a given day, if any. */
  async activeShiftFor(companyId: string, employeeId: string, date: Date) {
    const assignment = await this.prisma.employeeShiftAssignment.findFirst({
      where: {
        companyId,
        employeeId,
        effectiveFrom: { lte: date },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: date } }],
      },
      orderBy: { effectiveFrom: "desc" },
      include: { shift: true },
    });
    return assignment?.shift ?? null;
  }

  /**
   * The numbers a screen shows for a period: expected days from the shift's work
   * days, present and absent days from the attendance rows, and the lateness and
   * early leave the rows already carry.
   */
  async summary(
    companyId: string,
    from: Date,
    to: Date,
    employeeId?: string,
  ): Promise<{ from: string; to: string; employees: AttendanceSummaryRow[]; totals: Record<string, number> }> {
    const employees = await this.prisma.employee.findMany({
      where: { companyId, deletedAt: null, ...(employeeId ? { id: employeeId } : {}) },
      orderBy: { employeeNumber: "asc" },
      include: { department: { select: { name: true } } },
    });
    if (employees.length === 0) {
      return { from: dayKey(from), to: dayKey(to), employees: [], totals: {} };
    }

    const records = await this.prisma.attendance.findMany({
      where: {
        companyId,
        employeeId: { in: employees.map((e) => e.id) },
        date: { gte: from, lte: to },
      },
      orderBy: { date: "asc" },
    });
    const shifts = await this.prisma.employeeShiftAssignment.findMany({
      where: {
        companyId,
        employeeId: { in: employees.map((e) => e.id) },
        effectiveFrom: { lte: to },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: from } }],
      },
      include: { shift: true },
      orderBy: { effectiveFrom: "desc" },
    });

    const shiftFor = (employee: (typeof employees)[number], date: Date) =>
      shifts.find(
        (row) =>
          row.employeeId === employee.id &&
          row.effectiveFrom <= date &&
          (!row.effectiveTo || row.effectiveTo >= date),
      )?.shift ?? null;

    const [leaves, scheduleAssignments] = await Promise.all([
      this.prisma.leaveRequest.findMany({
        where: {
          companyId,
          employeeId: { in: employees.map((e) => e.id) },
          status: "APPROVED",
          startDate: { lte: to },
          endDate: { gte: from },
        },
        select: { employeeId: true, type: true, startDate: true, endDate: true },
      }),
      this.prisma.scheduleAssignment.findMany({
        where: { companyId, status: "active" },
        orderBy: { effectiveFrom: "desc" },
      }),
    ]);

    const timeZone = await companyTimeZone(this.prisma, companyId);
    const today = new Date();
    const rows: AttendanceSummaryRow[] = [];
    const totals = {
      expectedDays: 0,
      presentDays: 0,
      absentDays: 0,
      leaveDays: 0,
      unpaidLeaveDays: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      workedMinutes: 0,
    };

    for (const employee of employees) {
      const own = records.filter((row) => row.employeeId === employee.id);
      const byDay = new Map(own.map((row) => [dayKeyIn(row.date, timeZone), row]));
      let expectedDays = 0;
      let absentDays = 0;
      let leaveDays = 0;
      let unpaidLeaveDays = 0;
      const ownLeaves = leaves
        .filter((leave) => leave.employeeId === employee.id)
        .map((leave) => ({
          type: leave.type,
          from: dayKey(leave.startDate),
          to: dayKey(leave.endDate),
        }));
      for (let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
        cursor.getTime() <= to.getTime();
        cursor = new Date(cursor.getTime() + 86400000)) {
        const shift = shiftFor(employee, cursor);
        const cursorKey = dayKey(cursor);
        const schedule = shift
          ? null
          : findScheduleAssignment(
              scheduleAssignments,
              employee.id,
              [employee.department?.name, employee.departmentId],
              cursorKey,
            );
        const window = schedule ? workingWindow(schedule) : null;
        const workDays =
          shift?.workDays ?? (window?.workingDays.length ? window.workingDays : [0, 1, 2, 3, 4]);
        if (!workDays.includes(weekdayIn(cursor, timeZone))) continue;
        expectedDays += 1;
        // a day that has not happened yet is not an absence
        if (cursor > today) continue;
        if (byDay.has(dayKeyIn(cursor, timeZone))) continue;
        const leave = ownLeaves.find((row) => cursorKey >= row.from && cursorKey <= row.to);
        if (!leave) {
          absentDays += 1;
          continue;
        }
        leaveDays += 1;
        if (leave.type === "UNPAID") unpaidLeaveDays += 1;
      }

      const lateMinutes = own.reduce((sum, row) => sum + (row.lateMinutes ?? 0), 0);
      const earlyLeaveMinutes = own.reduce((sum, row) => sum + (row.earlyLeaveMinutes ?? 0), 0);
      const workedMinutes = own.reduce(
        (sum, row) => sum + (row.workedMinutes ?? Math.round((row.totalHours ?? 0) * 60)),
        0,
      );
      const shift = shiftFor(employee, from);

      rows.push({
        employeeId: employee.id,
        employeeNumber: employee.employeeNumber,
        name: [employee.firstName, employee.lastName].filter(Boolean).join(" ") || employee.employeeNumber,
        shiftId: shift?.id ?? null,
        shiftName: shift?.name ?? null,
        expectedDays,
        presentDays: own.filter((row) => row.checkIn).length,
        absentDays,
        leaveDays,
        unpaidLeaveDays,
        lateDays: own.filter((row) => (row.lateMinutes ?? 0) > 0).length,
        lateMinutes,
        earlyLeaveMinutes,
        workedMinutes,
        attendance: own.map((row) => ({
          date: dayKeyIn(row.date, timeZone),
          status: row.status,
          checkIn: row.checkIn?.toISOString() ?? null,
          checkOut: row.checkOut?.toISOString() ?? null,
          workedMinutes: row.workedMinutes ?? Math.round((row.totalHours ?? 0) * 60),
          lateMinutes: row.lateMinutes ?? 0,
          earlyLeaveMinutes: row.earlyLeaveMinutes ?? 0,
          source: row.source,
        })),
      });

      totals.expectedDays += expectedDays;
      totals.presentDays += own.filter((row) => row.checkIn).length;
      totals.absentDays += absentDays;
      totals.leaveDays += leaveDays;
      totals.unpaidLeaveDays += unpaidLeaveDays;
      totals.lateMinutes += lateMinutes;
      totals.earlyLeaveMinutes += earlyLeaveMinutes;
      totals.workedMinutes += workedMinutes;
    }

    return { from: dayKey(from), to: dayKey(to), employees: rows, totals };
  }

  /** Minutes of the shift that were worked late, beyond the shift's grace. */
  shiftTimes(shift: { startTime: string; endTime: string; graceMinutes: number }) {
    return { start: minutesOfDay(shift.startTime), end: minutesOfDay(shift.endTime), grace: shift.graceMinutes ?? 0 };
  }
}
