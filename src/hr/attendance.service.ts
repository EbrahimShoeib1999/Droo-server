import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Type } from "class-transformer";
import { PrismaService } from "../common/prisma.service.js";
import { companyTimeZone, wallClockMinutes } from "../common/company-time.js";
import { AuditService } from "../audit/audit.service.js";
import { AttendanceLatePoliciesService } from "./attendance-late-policies.service.js";
import { assertStateValues } from "../common/state-values.js";
import {
  evaluateGeo,
  isValidCoords,
  resolveCheckInBlockReason,
  type GeoEmployeeConfig,
  type GeoWorkLocation,
} from "./attendance-geo.util.js";

export class CreateAttendanceDto {
  employeeId!: string;
  companyId!: string;

  @Type(() => Date)
  date?: Date;

  @Type(() => Date)
  checkIn?: Date;

  @Type(() => Date)
  checkOut?: Date;

  status?: string;
  location?: string;
  notes?: string;
}

export class UpdateAttendanceDto {
  @Type(() => Date)
  checkIn?: Date;
  @Type(() => Date)
  checkOut?: Date;
  status?: string;
  notes?: string;
  /** Runtime break state (timer). Not a validation result. */
  shiftStatus?: string;
  /** Raw client coordinates for the check-out geo trail (optional). */
  @Type(() => Number)
  lat?: number;
  @Type(() => Number)
  lng?: number;
  @Type(() => Number)
  accuracyMeters?: number;
}

export class CheckInDto {
  employeeId?: string;
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  /** BIOMETRIC, MANUAL, MOBILE or WEB */
  source?: string;
}

export interface CurrentAttendanceResponse {
  employee: {
    id: string;
    userId: string;
    companyId: string;
    branchId: string | null;
    employmentStatus: string;
  } | null;
  config: {
    attendanceCheckMode: string;
    allowRemoteTimer: boolean;
    workType: string | null;
    workMode: string | null;
  } | null;
  assignedWorkLocations: { id: string; name: string; isActive: boolean }[];
  /** Null when the employee has no shift: there is no lateness to report then. */
  shift: { id: string; name: string; startTime: string; endTime: string } | null;
  openSession: {
    id: string;
    date: string;
    checkIn: string | null;
    checkOut: string | null;
    shiftStatus: string | null;
    lateMinutes: number;
  } | null;
  state: "checked_in" | "on_break" | "off_duty";
  serverTime: string;
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly latePolicies: AttendanceLatePoliciesService,
    private readonly auditService: AuditService,
  ) {}

  async findEmployeeByUserId(userId: string, companyId: string) {
    return this.prisma.employee.findFirst({
      where: { userId, companyId, deletedAt: null },
    });
  }

  /**
   * A person who joined the company through a membership is staff from day one:
   * without an employee file the attendance screen answered 404 "Employee not
   * found" and the new hire could not punch in, and payroll and the attendance
   * reports stayed empty with nothing on screen explaining why.
   *
   * The file is created on first use from the membership that already grants
   * access. HR can then edit the title, department, salary and shift; this only
   * supplies the identity link attendance needs. A user with no active
   * membership in the company gets no file.
   */
  private async ensureEmployee(companyId: string, userId: string) {
    const existing = await this.findEmployeeByUserId(userId, companyId);
    if (existing) return existing;

    const membership = await this.prisma.companyMembership.findFirst({
      where: { userId, companyId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!membership) return null;

    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { code: true, defaultCurrency: true },
    });
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, nameAr: true },
    });
    const [firstName, ...rest] = (user?.nameAr?.trim() || user?.name?.trim() || "").split(/\s+/);
    const prefix = (company?.code ?? "EMP").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "EMP";

    // The number is allocated by the database's unique constraint: a concurrent
    // first punch loses the race and simply reads the file the winner wrote.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const last = await this.prisma.employee.findMany({
        where: { companyId, employeeNumber: { startsWith: `${prefix}-` } },
        select: { employeeNumber: true },
      });
      const highest = last.reduce((max, row) => {
        const match = /-(\d+)$/.exec(row.employeeNumber ?? "");
        return match ? Math.max(max, Number(match[1])) : max;
      }, 0);
      try {
        return await this.prisma.employee.create({
          data: {
            userId,
            companyId,
            employeeNumber: `${prefix}-${String(highest + attempt + 1).padStart(4, "0")}`,
            jobTitle: "Employee",
            jobTitleAr: "موظف",
            firstName: firstName || null,
            lastName: rest.join(" ") || null,
            joiningDate: new Date(),
            employmentStatus: "ACTIVE",
            currency: company?.defaultCurrency ?? "SAR",
          },
        });
      } catch (error: any) {
        if (error?.code !== "P2002") throw error;
        const raced = await this.findEmployeeByUserId(userId, companyId);
        if (raced) return raced;
      }
    }
    return this.findEmployeeByUserId(userId, companyId);
  }

  async create(data: CreateAttendanceDto, requestingUserCompanyId: string, callerUser?: any) {
    assertStateValues("Attendance", data);
    // The user can only record attendance for employees in their own company
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot record attendance for a company you are not a member of");
    }

    const employee = await this.prisma.employee.findUnique({
      where: { id: data.employeeId, companyId: data.companyId },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }

    // Block suspended/terminated employees from recording attendance
    if (employee.employmentStatus === "TERMINATED" || employee.employmentStatus === "SUSPENDED") {
      throw new BadRequestException("Employee employment is inactive");
    }

    // Verify self-service vs people.correct_attendance
    if (callerUser) {
      const callerUserId = callerUser.userId || callerUser.id;
      if (employee.userId !== callerUserId) {
        const hasCorrectPerm = callerUser.permissions?.includes("people.correct_attendance");
        if (!hasCorrectPerm) {
          throw new ForbiddenException(
            "Cannot record attendance for another employee without people.correct_attendance permission",
          );
        }
      }
    }

    // Parse date fields that arrive as ISO strings from JSON request bodies
    const parsedDate = data.date ? new Date(data.date) : new Date();
    const parsedCheckIn = data.checkIn ? new Date(data.checkIn) : null;
    const parsedCheckOut = data.checkOut ? new Date(data.checkOut) : null;

    const date = parsedDate;
    const existing = await this.prisma.attendance.findFirst({
      where: { employeeId: data.employeeId, date },
    });
    if (existing) {
      throw new BadRequestException("Attendance record already exists for this date");
    }

    let lateMinutes = 0;
    if (parsedCheckIn) {
      // Only an assigned shift defines the working day: no shift, no lateness.
      const shift = await this.shiftFor(data.companyId, data.employeeId, date);
      if (shift) {
        const tz = await companyTimeZone(this.prisma, data.companyId);
        const expectedStart = this.minutesOfDay(shift.startTime) + (shift.graceMinutes ?? 0);
        lateMinutes = Math.max(0, wallClockMinutes(parsedCheckIn, tz) - expectedStart);
      }
    }

    return this.prisma.attendance.create({
      data: {
        employeeId: data.employeeId,
        companyId: data.companyId,
        date,
        checkIn: parsedCheckIn ?? null,
        checkOut: parsedCheckOut ?? null,
        status: data.status ?? "present",
        lateMinutes,
        location: data.location ?? null,
        notes: data.notes ?? null,
        userId: callerUser ? (callerUser.userId || callerUser.id) : employee.userId,
      },
      include: { employee: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });
  }

  async findAll(companyId: string, employeeId?: string) {
    return this.prisma.attendance.findMany({
      where: {
        companyId,
        ...(employeeId ? { employeeId } : {}),
      },
      include: { employee: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
      orderBy: { date: "desc" },
    });
  }

  async findOne(id: string, companyId: string) {
    const attendance = await this.prisma.attendance.findFirst({
      where: { id, companyId },
      include: { employee: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });
    if (!attendance) {
      throw new NotFoundException("Attendance record not found");
    }
    return attendance;
  }

  async update(
    id: string,
    data: UpdateAttendanceDto,
    companyId: string,
    callerUser?: any,
  ) {
    const attendance = await this.prisma.attendance.findFirst({
      where: { id, companyId },
      include: { employee: { select: { userId: true } } },
    });
    if (!attendance) {
      throw new NotFoundException("Attendance record not found");
    }

    // Authorization: an employee may close their own session; correcting another
    // employee's record requires people.correct_attendance.
    if (callerUser) {
      const callerUserId = callerUser.userId || callerUser.id;
      if (attendance.employee?.userId !== callerUserId) {
        const hasCorrect = callerUser.permissions?.includes("people.correct_attendance");
        if (!hasCorrect) {
          throw new ForbiddenException(
            "Cannot modify another employee's attendance without people.correct_attendance permission",
          );
        }
      }
    }

    // a corrected check-in recomputes lateness: the row must not keep the
    // lateness of a time it no longer holds
    let recomputedLateMinutes: number | undefined;
    if (data.checkIn !== undefined) {
      const correctedIn = new Date(data.checkIn);
      if (!Number.isNaN(correctedIn.getTime())) {
        const shift = await this.shiftFor(companyId, attendance.employeeId, attendance.date);
        if (shift) {
          const tz = await companyTimeZone(this.prisma, companyId);
          const expectedStart = this.minutesOfDay(shift.startTime) + (shift.graceMinutes ?? 0);
          recomputedLateMinutes = Math.max(
            0,
            wallClockMinutes(correctedIn, tz) - expectedStart,
          );
        }
      }
    }

    const isCheckout = data.checkOut !== undefined;
    const isBreak = !isCheckout && data.shiftStatus !== undefined;

    // A completed check-out requires an open session and a valid timestamp.
    let computedCheckout: Date | null = null;
    let totalHours: number | undefined;
    if (isCheckout) {
      if (attendance.checkOut) {
        throw new BadRequestException("Attendance session is already closed");
      }
      if (!attendance.checkIn) {
        throw new BadRequestException("Cannot check out before check-in");
      }
      computedCheckout = data.checkOut ? new Date(data.checkOut) : new Date();
      if (computedCheckout < attendance.checkIn) {
        throw new BadRequestException("checkOut must not be before checkIn");
      }
      totalHours =
        Math.round(
          ((computedCheckout.getTime() - attendance.checkIn.getTime()) / 3600000) * 100,
        ) / 100;
    }

    // the worked time and the part of the shift that was missed
    let workedMinutes: number | undefined;
    let earlyLeaveMinutes: number | undefined;
    if (isCheckout && attendance.checkIn && computedCheckout) {
      workedMinutes = Math.max(
        0,
        Math.round((computedCheckout.getTime() - attendance.checkIn.getTime()) / 60000),
      );
      const shift = await this.shiftFor(companyId, attendance.employeeId, attendance.date);
      if (shift) {
        const tz = await companyTimeZone(this.prisma, companyId);
        const expectedEnd = this.minutesOfDay(shift.endTime);
        const actual = wallClockMinutes(computedCheckout, tz);
        earlyLeaveMinutes = Math.max(0, expectedEnd - actual);
      } else {
        earlyLeaveMinutes = 0;
      }
    }

    // Optional check-out geo trail (validated for shape only; never trusted as a
    // validation verdict).
    const geoTrail =
      isValidCoords({ lat: data.lat, lng: data.lng }) && isCheckout
        ? { checkOutLat: data.lat, checkOutLng: data.lng }
        : {};

    const updated = await this.prisma.attendance.update({
      where: { id },
      data: {
        ...(isCheckout && { checkOut: computedCheckout }),
        ...(isCheckout && totalHours !== undefined && { totalHours }),
        ...(workedMinutes !== undefined && { workedMinutes }),
        ...(earlyLeaveMinutes !== undefined && { earlyLeaveMinutes }),
        ...(recomputedLateMinutes !== undefined && { lateMinutes: recomputedLateMinutes }),
        ...(data.status !== undefined && { status: data.status }),
        ...(data.notes !== undefined && { notes: data.notes }),
        ...(data.shiftStatus !== undefined && { shiftStatus: data.shiftStatus }),
        // A completed checkout clears the runtime break state.
        ...(isCheckout ? { shiftStatus: null } : {}),
        ...geoTrail,
      },
    });

    if (isCheckout) {
      await this.auditService.record(companyId, callerUser ? (callerUser.userId || callerUser.id) : attendance.employee?.userId ?? "", {
        action: "ATTENDANCE_CHECK_OUT",
        resourceType: "Attendance",
        resourceId: id,
        after: { checkOut: computedCheckout?.toISOString(), totalHours },
      });
    } else if (isBreak) {
      await this.auditService.record(companyId, callerUser ? (callerUser.userId || callerUser.id) : attendance.employee?.userId ?? "", {
        action: "ATTENDANCE_BREAK",
        resourceType: "Attendance",
        resourceId: id,
        after: { shiftStatus: data.shiftStatus },
      });
    }

    return updated;
  }

  // ---- Server-side geo check-in -----------------------------------------

  private toGeoConfig(employee: {
    employmentStatus: string;
    workType: string | null;
    workMode: string | null;
    allowRemoteTimer: boolean;
    attendanceCheckMode: string;
    requireGps: boolean;
    mandatoryGps: boolean;
    geofenceEnabled: boolean;
    workLocationId: string | null;
  }): GeoEmployeeConfig {
    return {
      employmentStatus: employee.employmentStatus,
      workType: employee.workType,
      workMode: employee.workMode,
      allowRemoteTimer: employee.allowRemoteTimer,
      attendanceCheckMode: employee.attendanceCheckMode,
      requireGps: employee.requireGps,
      mandatoryGps: employee.mandatoryGps,
      geofenceEnabled: employee.geofenceEnabled,
      workLocationId: employee.workLocationId,
    };
  }

  private async loadGeoContext(companyId: string, employeeId: string) {
    const [assignedRows, activeCompanyLocations] = await Promise.all([
      this.prisma.employeeWorkLocation.findMany({
        where: { companyId, employeeId, workLocation: { deletedAt: null } },
        include: { workLocation: true },
      }),
      this.prisma.workLocation.findMany({
        where: { companyId, deletedAt: null, isActive: true },
      }),
    ]);
    const assigned: GeoWorkLocation[] = assignedRows
      .map((r) => r.workLocation)
      .filter((l) => l.isActive)
      .map((l) => ({
        id: l.id,
        name: l.name,
        lat: l.lat,
        lng: l.lng,
        radiusMeters: l.radiusMeters,
        isActive: l.isActive,
        geofenceEnabled: l.geofenceEnabled,
      }));
    const activeGeo: GeoWorkLocation[] = activeCompanyLocations.map((l) => ({
      id: l.id,
      name: l.name,
      lat: l.lat,
      lng: l.lng,
      radiusMeters: l.radiusMeters,
      isActive: l.isActive,
      geofenceEnabled: l.geofenceEnabled,
    }));
    return { assigned, rawAssignedCount: assignedRows.length, activeCompanyLocations: activeGeo };
  }


  /**
   * The shift decides lateness when the employee is assigned one: the policy
   * covers the companies that never set shifts up, and the shift wins because it
   * is the more specific statement of the working day.
   */
  private async shiftFor(companyId: string, employeeId: string, date: Date) {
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

  private minutesOfDay(value: string) {
    const [h, m] = value.split(":").map(Number);
    return h * 60 + m;
  }

  async checkIn(companyId: string, callerUser: any, dto: CheckInDto) {
    const callerUserId = callerUser.userId || callerUser.id;

    // Resolve the employee from the authenticated user (self) or an explicit
    // target with people.correct_attendance. Never trust a client companyId.
    // A self punch works from the first day of the membership: the employee
    // file is created here if HR has not made one yet.
    const ownEmployee = await this.ensureEmployee(companyId, callerUserId);

    let employee = ownEmployee;
    if (dto.employeeId && dto.employeeId !== ownEmployee?.id) {
      const hasCorrect = callerUser.permissions?.includes("people.correct_attendance");
      if (!hasCorrect) {
        throw new ForbiddenException(
          "Cannot record attendance for another employee without people.correct_attendance permission",
        );
      }
      employee = await this.prisma.employee.findFirst({
        where: { id: dto.employeeId, companyId, deletedAt: null },
      });
    }
    if (!employee) {
      // Cross-company / unknown employee: do not reveal existence.
      throw new NotFoundException("Employee not found");
    }

    const config = this.toGeoConfig(employee);
    if (config.employmentStatus === "terminated" || config.employmentStatus === "suspended") {
      throw new BadRequestException("Employee employment is inactive");
    }

    const ctx = await this.loadGeoContext(companyId, employee.id);
    const decision = evaluateGeo({
      config,
      assigned: ctx.assigned,
      rawAssignedCount: ctx.rawAssignedCount,
      activeCompanyLocations: ctx.activeCompanyLocations,
      coords: isValidCoords({ lat: dto.lat, lng: dto.lng })
        ? { lat: dto.lat as number, lng: dto.lng as number, accuracyMeters: dto.accuracyMeters }
        : undefined,
    });

    if (!decision.allowed) {
      const extra = decision.extra ?? {};
      const errors: Record<string, string[]> = {};
      if (extra.radiusMeters !== undefined) errors.radiusMeters = [String(extra.radiusMeters)];
      if (extra.distanceMeters !== undefined) errors.distanceMeters = [String(extra.distanceMeters)];
      if (extra.locationName !== undefined) errors.locationName = [extra.locationName];
      throw new BadRequestException({
        message: decision.code,
        errors: Object.keys(errors).length > 0 ? errors : undefined,
      });
    }

    const now = new Date();
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);

    // Transaction + per-employee advisory lock prevents concurrent double
    // check-in (two open sessions for the same employee).
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${employee.id}))`;
      const open = await tx.attendance.findFirst({
        where: { employeeId: employee.id, checkOut: null },
        select: { id: true },
      });
      if (open) {
        throw new BadRequestException("An open attendance session already exists for this employee");
      }
      // Lateness is measured against the employee's own shift and nothing else.
      // Without an assigned shift there is no working day to be late for, so the
      // record carries zero instead of a number payroll would inherit from a
      // company-wide default nobody agreed to.
      const shift = await this.shiftFor(companyId, employee.id, date);
      let lateMinutes = 0;
      if (shift) {
        const tz = await companyTimeZone(tx, companyId);
        const expectedStart = this.minutesOfDay(shift.startTime) + (shift.graceMinutes ?? 0);
        const actual = wallClockMinutes(now, tz);
        lateMinutes = Math.max(0, actual - expectedStart);
      }
      return tx.attendance.create({
        data: {
          employeeId: employee.id,
          companyId,
          date,
          checkIn: now,
          source: (dto.source ?? "MOBILE").toUpperCase(),
          shiftId: shift?.id ?? null,
          status: lateMinutes > 0 ? "late" : "present",
          lateMinutes,
          userId: callerUserId,
          checkInLat: decision.trail.lat ?? null,
          checkInLng: decision.trail.lng ?? null,
          checkInLocationId: decision.trail.locationId ?? null,
          checkInLocationName: decision.trail.locationName ?? null,
          checkInDistanceMeters: decision.trail.distanceMeters ?? null,
          location: decision.trail.locationName ?? null,
        },
      include: { employee: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
      });
    });

    await this.auditService.record(companyId, callerUserId, {
      action: "ATTENDANCE_CHECK_IN",
      resourceType: "Attendance",
      resourceId: created.id,
      after: { checkIn: created.checkIn?.toISOString(), lateMinutes: created.lateMinutes, locationId: created.checkInLocationId },
    });

    return created;
  }

  // ---- Current attendance (timer bootstrap) -----------------------------

  async getCurrent(companyId: string, userId: string): Promise<CurrentAttendanceResponse> {
    const employee = await this.ensureEmployee(companyId, userId);

    if (!employee) {
      return {
        employee: null,
        config: null,
        assignedWorkLocations: [],
        shift: null,
        openSession: null,
        state: "off_duty",
        serverTime: new Date().toISOString(),
      };
    }

    const ctx = await this.loadGeoContext(companyId, employee.id);
    const open = await this.prisma.attendance.findFirst({
      where: { employeeId: employee.id, checkOut: null },
      orderBy: { date: "desc" },
    });
    // The screen shows a lateness figure only when there is a shift to be late
    // for; otherwise it says the shift is not set instead of inventing a number.
    const todayShift = await this.shiftFor(companyId, employee.id, new Date());

    const state: CurrentAttendanceResponse["state"] = open
      ? open.shiftStatus === "on-break"
        ? "on_break"
        : "checked_in"
      : "off_duty";

    return {
      employee: {
        id: employee.id,
        userId: employee.userId,
        companyId: employee.companyId,
        branchId: employee.branchId,
        employmentStatus: employee.employmentStatus,
      },
      config: {
        attendanceCheckMode: employee.attendanceCheckMode,
        allowRemoteTimer: employee.allowRemoteTimer,
        workType: employee.workType,
        workMode: employee.workMode,
      },
      assignedWorkLocations: ctx.assigned.map((l) => ({
        id: l.id,
        name: l.name,
        isActive: l.isActive,
      })),
      shift: todayShift
        ? { id: todayShift.id, name: todayShift.name, startTime: todayShift.startTime, endTime: todayShift.endTime }
        : null,
      openSession: open
        ? {
            id: open.id,
            date: open.date.toISOString(),
            checkIn: open.checkIn?.toISOString() ?? null,
            checkOut: open.checkOut?.toISOString() ?? null,
            shiftStatus: open.shiftStatus,
            lateMinutes: open.lateMinutes,
          }
        : null,
      state,
      serverTime: new Date().toISOString(),
    };
  }

  // ---- Self-service check-out / break (timer) ---------------------------

  private async resolveOpenSession(
    companyId: string,
    callerUser: any,
    dto: { employeeId?: string; attendanceId?: string },
  ) {
    const callerUserId = callerUser.userId || callerUser.id;
    // A self punch works from the first day of the membership: the employee
    // file is created here if HR has not made one yet.
    const ownEmployee = await this.ensureEmployee(companyId, callerUserId);

    let employee = ownEmployee;
    if (dto.employeeId && dto.employeeId !== ownEmployee?.id) {
      const hasCorrect = callerUser.permissions?.includes("people.correct_attendance");
      if (!hasCorrect) {
        throw new ForbiddenException(
          "Cannot modify another employee's attendance without people.correct_attendance permission",
        );
      }
      employee = await this.prisma.employee.findFirst({
        where: { id: dto.employeeId, companyId, deletedAt: null },
      });
    }
    if (!employee) {
      throw new NotFoundException("Employee not found");
    }

    const session = await this.prisma.attendance.findFirst({
      where: {
        companyId,
        employeeId: employee.id,
        checkOut: null,
        ...(dto.attendanceId ? { id: dto.attendanceId } : {}),
      },
      include: { employee: { select: { userId: true } } },
    });
    if (!session) {
      throw new BadRequestException("No open attendance session");
    }
    return session;
  }

  async selfCheckOut(
    companyId: string,
    callerUser: any,
    dto: { employeeId?: string; attendanceId?: string; lat?: number; lng?: number },
  ) {
    const session = await this.resolveOpenSession(companyId, callerUser, dto);
    return this.update(
      session.id,
      { checkOut: new Date(), lat: dto.lat, lng: dto.lng },
      companyId,
      callerUser,
    );
  }

  async selfBreak(
    companyId: string,
    callerUser: any,
    dto: { attendanceId?: string },
  ) {
    const session = await this.resolveOpenSession(companyId, callerUser, dto);
    return this.update(session.id, { shiftStatus: "on-break" }, companyId, callerUser);
  }
}

