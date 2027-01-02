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
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { dayKeyIn, weekdayIn } from "../common/company-time.js";
import { employeePayCurrency, normalizeCountryKey } from "../common/country.js";
import { ScheduleAssignmentsService } from "./schedule.service.js";

export interface OvertimePolicyInput {
  countryKey: string;
  timezone: string;
  salaryDivisorDays: number;
  standardDailyMinutes: number;
  multiplierBasisPoints: number;
  minimumOvertimeMinutes?: number;
  maxDailyMinutes?: number | null;
  roundingIncrementMinutes: number;
  isActive: boolean;
}

export interface CreateOvertimeRequestInput {
  date: string;
  requestedMinutes: number;
  reason: string;
}

export interface OvertimeDecisionInput {
  minutes?: number;
  comment?: string;
}

export type OvertimeRequestStatusValue =
  | "PENDING_PREAPPROVAL"
  | "PRE_APPROVED"
  | "REJECTED"
  | "APPROVED"
  | "REJECTED_AFTER_WORK";

type ScheduleSnapshot = {
  startTime: string;
  endTime: string;
  workingDays: number[];
  breakMinutes: number;
  breakCountsAsWork: boolean;
  requiredDailyMinutes: number;
  overtimeEnabled: boolean;
  overtimeAfterWorkMinutes: number;
  timezone: string;
};

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === "P2002"
  );
}

function recordValue(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function integerValue(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) ? value : fallback;
}

function timeMinutes(value: unknown): number {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new BadRequestException("The assigned schedule has an invalid time");
  }
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function assertDateKey(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException("date must use YYYY-MM-DD");
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException("date is invalid");
  }
  return date;
}

function localMidnight(dateKey: string, timeZone: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const targetWallClock = Date.UTC(year, month - 1, day);
  let candidate = targetWallClock;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = Object.fromEntries(
      formatter
        .formatToParts(new Date(candidate))
        .map(({ type, value }) => [type, value]),
    );
    const observedWallClock = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
    const adjustment = targetWallClock - observedWallClock;
    candidate += adjustment;
    if (adjustment === 0) break;
  }
  return new Date(candidate);
}

function scheduleValues(assignment: {
  snapshot: Prisma.JsonValue;
  overrides: Prisma.JsonValue | null;
}): ScheduleSnapshot {
  const snapshot = recordValue(assignment.snapshot);
  const overrides = recordValue(assignment.overrides);
  const values = { ...snapshot, ...overrides };
  const breakMinutes = integerValue(values.breakMinutes, 0);
  const breakCountsAsWork = values.breakCountsAsWork === true;
  const start = timeMinutes(values.startTime);
  const end = timeMinutes(values.endTime);
  if (end <= start || breakMinutes < 0 || breakMinutes > 480) {
    throw new BadRequestException("The assigned schedule is not valid for overtime");
  }
  const configuredRequired = integerValue(values.requiredDailyMinutes, 0);
  const requiredDailyMinutes =
    configuredRequired > 0
      ? configuredRequired
      : Math.max(0, end - start - (breakCountsAsWork ? 0 : breakMinutes));
  const workingDays = Array.isArray(values.workingDays)
    ? values.workingDays.filter(
        (value): value is number =>
          typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6,
      )
    : [];
  const timezone =
    typeof values.timezone === "string" && values.timezone.trim()
      ? values.timezone
      : "Asia/Riyadh";
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    throw new BadRequestException("The assigned schedule has an invalid timezone");
  }
  return {
    startTime: String(values.startTime),
    endTime: String(values.endTime),
    workingDays,
    breakMinutes,
    breakCountsAsWork,
    requiredDailyMinutes,
    overtimeEnabled: values.overtimeEnabled === true,
    overtimeAfterWorkMinutes: Math.max(
      0,
      integerValue(values.overtimeAfterWorkMinutes, 0),
    ),
    timezone,
  };
}

@Injectable()
export class OvertimeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly schedules: ScheduleAssignmentsService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  async listPolicies(companyId: string) {
    return this.prisma.overtimePolicy.findMany({
      where: { companyId },
      orderBy: { countryKey: "asc" },
    });
  }

  async savePolicy(
    companyId: string,
    actorId: string,
    input: OvertimePolicyInput,
  ) {
    const countryKey = normalizeCountryKey(input.countryKey);
    if (countryKey.length < 2 || countryKey.length > 40) {
      throw new BadRequestException("countryKey must contain 2 to 40 characters");
    }
    if (
      !Number.isInteger(input.salaryDivisorDays) ||
      input.salaryDivisorDays < 1 ||
      input.salaryDivisorDays > 366
    ) {
      throw new BadRequestException("salaryDivisorDays must be between 1 and 366");
    }
    if (
      !Number.isInteger(input.standardDailyMinutes) ||
      input.standardDailyMinutes < 1 ||
      input.standardDailyMinutes > 1440
    ) {
      throw new BadRequestException("standardDailyMinutes must be between 1 and 1440");
    }
    if (
      !Number.isInteger(input.multiplierBasisPoints) ||
      input.multiplierBasisPoints < 1 ||
      input.multiplierBasisPoints > 1000000
    ) {
      throw new BadRequestException("multiplierBasisPoints must be between 1 and 1000000");
    }
    if (
      !Number.isInteger(input.roundingIncrementMinutes) ||
      input.roundingIncrementMinutes < 1 ||
      input.roundingIncrementMinutes > 1440
    ) {
      throw new BadRequestException(
        "roundingIncrementMinutes must be between 1 and 1440",
      );
    }
    if (
      input.maxDailyMinutes !== undefined &&
      input.maxDailyMinutes !== null &&
      (!Number.isInteger(input.maxDailyMinutes) || input.maxDailyMinutes < 1)
    ) {
      throw new BadRequestException("maxDailyMinutes must be a positive integer");
    }
    const minimumOvertimeMinutes = input.minimumOvertimeMinutes ?? 0;
    if (
      !Number.isInteger(minimumOvertimeMinutes) ||
      minimumOvertimeMinutes < 0 ||
      minimumOvertimeMinutes > 1440
    ) {
      throw new BadRequestException("minimumOvertimeMinutes must be between 0 and 1440");
    }
    try {
      new Intl.DateTimeFormat("en", { timeZone: input.timezone });
    } catch {
      throw new BadRequestException("timezone must be a valid IANA timezone");
    }

    const policy = await this.prisma.overtimePolicy.upsert({
      where: { companyId_countryKey: { companyId, countryKey } },
      create: {
        companyId,
        countryKey,
        timezone: input.timezone,
        salaryDivisorDays: input.salaryDivisorDays,
        standardDailyMinutes: input.standardDailyMinutes,
        multiplierBasisPoints: input.multiplierBasisPoints,
        minimumOvertimeMinutes,
        maxDailyMinutes: input.maxDailyMinutes ?? null,
        roundingIncrementMinutes: input.roundingIncrementMinutes,
        isActive: input.isActive,
        createdById: actorId,
      },
      update: {
        timezone: input.timezone,
        salaryDivisorDays: input.salaryDivisorDays,
        standardDailyMinutes: input.standardDailyMinutes,
        multiplierBasisPoints: input.multiplierBasisPoints,
        minimumOvertimeMinutes,
        maxDailyMinutes: input.maxDailyMinutes ?? null,
        roundingIncrementMinutes: input.roundingIncrementMinutes,
        isActive: input.isActive,
        updatedById: actorId,
      },
    });
    await this.audit.record(companyId, actorId, {
      action: "OVERTIME_POLICY_SAVED",
      resourceType: "OvertimePolicy",
      resourceId: policy.id,
      after: {
        countryKey,
        timezone: policy.timezone,
        salaryDivisorDays: policy.salaryDivisorDays,
        standardDailyMinutes: policy.standardDailyMinutes,
        multiplierBasisPoints: policy.multiplierBasisPoints,
        minimumOvertimeMinutes: policy.minimumOvertimeMinutes,
        maxDailyMinutes: policy.maxDailyMinutes,
        roundingIncrementMinutes: policy.roundingIncrementMinutes,
        isActive: policy.isActive,
      },
    });
    return policy;
  }

  async createMyRequest(
    companyId: string,
    userId: string,
    input: CreateOvertimeRequestInput,
  ) {
    const date = assertDateKey(input.date);
    if (
      !Number.isInteger(input.requestedMinutes) ||
      input.requestedMinutes < 1 ||
      input.requestedMinutes > 1440
    ) {
      throw new BadRequestException("requestedMinutes must be between 1 and 1440");
    }
    const reason = input.reason.trim();
    if (reason.length < 3 || reason.length > 1000) {
      throw new BadRequestException("reason must contain 3 to 1000 characters");
    }
    const employee = await this.prisma.employee.findFirst({
      where: { companyId, userId, deletedAt: null, employmentStatus: "ACTIVE" },
      select: {
        id: true,
        country: true,
        departmentId: true,
        managerId: true,
        currency: true,
        firstName: true,
        lastName: true,
        department: { select: { name: true } },
        manager: { select: { userId: true } },
        company: { select: { defaultCurrency: true } },
      },
    });
    if (!employee) throw new NotFoundException("Employee not found");
    if (!employee.country?.trim()) {
      throw new BadRequestException("Set the employee country before requesting overtime");
    }
    const countryKey = normalizeCountryKey(employee.country);
    const policy = await this.prisma.overtimePolicy.findFirst({
      where: { companyId, countryKey, isActive: true },
    });
    if (!policy) {
      throw new BadRequestException(
        "No active overtime policy is configured for the employee country",
      );
    }
    if (dayKeyIn(new Date(), policy.timezone) >= input.date) {
      throw new BadRequestException("Overtime must be requested before the scheduled workday");
    }

    const assignment = await this.schedules.resolveAssignment(
      companyId,
      employee.id,
      [employee.department?.name, employee.departmentId],
      input.date,
    );
    if (!assignment) {
      throw new BadRequestException("No work schedule is assigned for this date");
    }
    const schedule = scheduleValues(assignment);
    if (!schedule.overtimeEnabled) {
      throw new BadRequestException("Overtime is disabled for the assigned schedule");
    }
    const workday = weekdayIn(new Date(`${input.date}T12:00:00.000Z`), policy.timezone);
    if (!schedule.workingDays.includes(workday)) {
      throw new BadRequestException("The selected date is not a scheduled workday");
    }
    if (
      policy.maxDailyMinutes !== null &&
      input.requestedMinutes > policy.maxDailyMinutes
    ) {
      throw new BadRequestException("requestedMinutes exceeds the configured daily limit");
    }
    const plannedMinutes = schedule.requiredDailyMinutes;
    const currency = employeePayCurrency(employee, employee.company.defaultCurrency ?? "SAR");
    const thresholdMinutes = Math.max(
      plannedMinutes,
      schedule.overtimeAfterWorkMinutes,
    );
    const policySnapshot = {
      countryKey: policy.countryKey,
      timezone: policy.timezone,
      salaryDivisorDays: policy.salaryDivisorDays,
      standardDailyMinutes: policy.standardDailyMinutes,
      multiplierBasisPoints: policy.multiplierBasisPoints,
      minimumOvertimeMinutes: policy.minimumOvertimeMinutes,
      maxDailyMinutes: policy.maxDailyMinutes,
      roundingIncrementMinutes: policy.roundingIncrementMinutes,
      currency,
    };
    const values = {
      policyId: policy.id,
      requestedMinutes: input.requestedMinutes,
      scheduledMinutes: plannedMinutes,
      breakMinutes: schedule.breakMinutes,
      breakCountsAsWork: schedule.breakCountsAsWork,
      thresholdMinutes,
      currency,
      reason,
      policySnapshot,
      requestedById: userId,
    };

    try {
      const request = await this.prisma.$transaction(async (tx) => {
        // A rejected request may be corrected and sent again for the same day:
        // the row is reopened (one per day), and the audit keeps the history.
        const reopened = await tx.overtimeRequest.updateMany({
          where: { companyId, employeeId: employee.id, date, status: "REJECTED" },
          data: {
            ...values,
            status: "PENDING_PREAPPROVAL",
            preApprovedById: null,
            preApprovedAt: null,
            managerComment: null,
          },
        });
        if (reopened.count === 1) {
          return tx.overtimeRequest.findUniqueOrThrow({
            where: { companyId_employeeId_date: { companyId, employeeId: employee.id, date } },
          });
        }
        return tx.overtimeRequest.create({
          data: { companyId, employeeId: employee.id, date, ...values },
        });
      });
      await this.audit.record(companyId, userId, {
        action: "OVERTIME_REQUESTED",
        resourceType: "OvertimeRequest",
        resourceId: request.id,
        after: {
          employeeId: employee.id,
          date: input.date,
          requestedMinutes: request.requestedMinutes,
        },
      });
      const employeeName =
        [employee.firstName, employee.lastName].filter(Boolean).join(" ") || "Employee";
      const notification = {
        companyId,
        type: "overtime_needs_approval",
        titleKey: "notifications.overtime_needs_approval.title",
        bodyKey: "notifications.overtime_needs_approval.body",
        title: `Overtime request needs approval — ${employeeName}`,
        message: `${employeeName} asked for ${request.requestedMinutes} overtime minute(s) on ${input.date}.`,
        link: "/people/overtime",
        params: {
          overtimeRequestId: request.id,
          employeeName,
          minutes: request.requestedMinutes,
          date: input.date,
        },
      };
      const managerUserId = employee.manager?.userId;
      await (managerUserId && managerUserId !== userId
        ? this.notifications.notifyUser({ ...notification, userId: managerUserId })
        : this.notifications.notifyCompanyAdmins({ ...notification, excludeUserId: userId })
      ).catch(() => undefined);
      return request;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException("An overtime request already exists for this workday");
      }
      throw error;
    }
  }

  async listMyRequests(companyId: string, userId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { companyId, userId, deletedAt: null },
      select: { id: true },
    });
    if (!employee) return [];
    return this.prisma.overtimeRequest.findMany({
      where: { companyId, employeeId: employee.id },
      orderBy: { date: "desc" },
      take: 100,
    });
  }

  async listRequests(
    companyId: string,
    actorId: string,
    permissions: string[],
    status?: OvertimeRequestStatusValue,
    access?: AccessContext,
  ) {
    const actor = await this.prisma.employee.findFirst({
      where: { companyId, userId: actorId, deletedAt: null },
      select: { id: true },
    });
    const canManageAll = permissions.includes("people.manage_overtime");
    const baseWhere: any = {
      companyId,
      ...(status ? { status } : {}),
      ...(!canManageAll
        ? { employee: { managerId: actor?.id ?? "__no_employee__" } }
        : {}),
    };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.attendance", "employee.userId")
      : null;
    const requests = await this.prisma.overtimeRequest.findMany({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: {
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            user: { select: { id: true, name: true, nameAr: true, email: true } },
          },
        },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 200,
    });
    return requests;
  }

  async preapprove(
    companyId: string,
    actorId: string,
    permissions: string[],
    requestId: string,
    input: OvertimeDecisionInput,
    access?: AccessContext,
  ) {
    const request = await this.getReviewableRequest(companyId, actorId, permissions, requestId, access);
    if (request.status !== "PENDING_PREAPPROVAL") {
      throw new ConflictException("Only pending requests can be preapproved");
    }
    const minutes = input.minutes ?? request.requestedMinutes;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > request.requestedMinutes) {
      throw new BadRequestException("Preapproved minutes must be within the requested amount");
    }
    const changed = await this.prisma.overtimeRequest.updateMany({
      where: { id: request.id, companyId, status: "PENDING_PREAPPROVAL" },
      data: {
        status: "PRE_APPROVED",
        preApprovedMinutes: minutes,
        preApprovedById: actorId,
        preApprovedAt: new Date(),
        managerComment: input.comment?.trim() || null,
      },
    });
    if (changed.count !== 1) throw new ConflictException("Request was already decided");
    await this.audit.record(companyId, actorId, {
      action: "OVERTIME_PREAPPROVED",
      resourceType: "OvertimeRequest",
      resourceId: request.id,
      after: { preApprovedMinutes: minutes },
    });
    await this.notifyDecision(companyId, request, "PRE_APPROVED");
    return this.prisma.overtimeRequest.findFirstOrThrow({ where: { id: request.id, companyId } });
  }

  async reject(
    companyId: string,
    actorId: string,
    permissions: string[],
    requestId: string,
    comment?: string,
    access?: AccessContext,
  ) {
    const request = await this.getReviewableRequest(companyId, actorId, permissions, requestId, access);
    if (request.status !== "PENDING_PREAPPROVAL") {
      throw new ConflictException("Only pending requests can be rejected");
    }
    const changed = await this.prisma.overtimeRequest.updateMany({
      where: { id: request.id, companyId, status: "PENDING_PREAPPROVAL" },
      data: {
        status: "REJECTED",
        preApprovedById: actorId,
        preApprovedAt: new Date(),
        managerComment: comment?.trim() || null,
      },
    });
    if (changed.count !== 1) throw new ConflictException("Request was already decided");
    await this.audit.record(companyId, actorId, {
      action: "OVERTIME_REJECTED",
      resourceType: "OvertimeRequest",
      resourceId: request.id,
      after: { status: "REJECTED", comment: comment?.trim() || null },
    });
    await this.notifyDecision(companyId, request, "REJECTED");
    return this.prisma.overtimeRequest.findFirstOrThrow({ where: { id: request.id, companyId } });
  }

  async finalize(
    companyId: string,
    actorId: string,
    permissions: string[],
    requestId: string,
    input: OvertimeDecisionInput,
    access?: AccessContext,
  ) {
    const request = await this.getReviewableRequest(companyId, actorId, permissions, requestId, access);
    if (request.status !== "PRE_APPROVED") {
      throw new ConflictException("Only preapproved requests can be reconciled");
    }
    const policySnapshot = recordValue(request.policySnapshot);
    const timezone =
      typeof policySnapshot.timezone === "string" ? policySnapshot.timezone : "UTC";
    if (dayKeyIn(new Date(), timezone) <= request.date.toISOString().slice(0, 10)) {
      throw new BadRequestException("Attendance can only be reconciled after the workday");
    }
    const attendance = await this.attendanceForDay(
      companyId,
      request.employeeId,
      request.date.toISOString().slice(0, 10),
      timezone,
    );
    if (attendance.openSession) {
      throw new BadRequestException("The employee still has an open attendance session");
    }
    if (attendance.sessions.length === 0) {
      throw new BadRequestException("No completed attendance sessions were found for this day");
    }

    const paidBreakMinutes = request.breakCountsAsWork
      ? Math.min(request.breakMinutes, attendance.breakGapMinutes)
      : 0;
    const actualMinutes = attendance.workedMinutes + paidBreakMinutes;
    const eligibleMinutes = Math.max(
      0,
      actualMinutes - request.thresholdMinutes,
    );
    const increment = integerValue(policySnapshot.roundingIncrementMinutes, 1);
    // below the policy's minimum the extra time is not overtime at all
    const minimum = integerValue(policySnapshot.minimumOvertimeMinutes, 0);
    const roundedEligible =
      eligibleMinutes < minimum ? 0 : Math.floor(eligibleMinutes / increment) * increment;
    const preApprovedMinutes = request.preApprovedMinutes ?? 0;
    const policyMax = integerValue(policySnapshot.maxDailyMinutes, 0);
    const limits = [
      roundedEligible,
      preApprovedMinutes,
      ...(policyMax > 0 ? [policyMax] : []),
    ];
    const maximumApprovedMinutes = Math.floor(Math.min(...limits) / increment) * increment;
    const approvedMinutes = input.minutes ?? maximumApprovedMinutes;
    if (
      !Number.isInteger(approvedMinutes) ||
      approvedMinutes < 0 ||
      approvedMinutes > maximumApprovedMinutes ||
      approvedMinutes % increment !== 0
    ) {
      throw new BadRequestException(
        "Approved minutes must be within actual eligible attendance, preapproval and policy limits",
      );
    }
    if (approvedMinutes === 0 && !input.comment?.trim()) {
      throw new BadRequestException("A comment is required when no overtime is approved");
    }

    const employee = await this.prisma.employee.findFirst({
      where: { id: request.employeeId, companyId, deletedAt: null },
      select: {
        salary: true,
        salaryBasis: true,
        currency: true,
        country: true,
        company: { select: { defaultCurrency: true } },
      },
    });
    if (!employee) throw new NotFoundException("Employee not found");
    if (employee.salary === null || employee.salary < 0) {
      throw new BadRequestException("Employee salary must be configured before overtime approval");
    }
    if (employeePayCurrency(employee, employee.company.defaultCurrency ?? "SAR") !== request.currency) {
      throw new ConflictException("Employee currency changed after the overtime request");
    }
    const divisorDays = integerValue(policySnapshot.salaryDivisorDays, 0);
    const standardDailyMinutes = integerValue(policySnapshot.standardDailyMinutes, 0);
    const multiplierBasisPoints = integerValue(policySnapshot.multiplierBasisPoints, 0);
    if (divisorDays < 1 || standardDailyMinutes < 1 || multiplierBasisPoints < 1) {
      throw new BadRequestException("The saved overtime policy snapshot is incomplete");
    }
    const salaryBasis = employee.salaryBasis ?? "MONTHLY";
    const salaryDivisor = salaryBasis === "MONTHLY"
      ? divisorDays * standardDailyMinutes
      : salaryBasis === "DAILY"
        ? standardDailyMinutes
        : 60;
    const approvedAmountMinor =
      approvedMinutes === 0
        ? 0
        : Math.round(
            (employee.salary *
              approvedMinutes *
              multiplierBasisPoints) /
              (salaryDivisor * 10000),
          );
    if (!Number.isSafeInteger(approvedAmountMinor)) {
      throw new BadRequestException("Calculated overtime amount exceeds the supported range");
    }
    const status = approvedMinutes > 0 ? "APPROVED" : "REJECTED_AFTER_WORK";
    const attendanceSnapshot = {
      workedMinutes: attendance.workedMinutes,
      breakGapMinutes: attendance.breakGapMinutes,
      paidBreakMinutes,
      actualMinutes,
      thresholdMinutes: request.thresholdMinutes,
      eligibleMinutes,
      sessions: attendance.sessions,
    } satisfies Prisma.InputJsonObject;

    const changed = await this.prisma.overtimeRequest.updateMany({
      where: { id: request.id, companyId, status: "PRE_APPROVED" },
      data: {
        status,
        actualMinutes,
        approvedMinutes,
        approvedAmountMinor,
        attendanceSnapshot,
        finalApprovedById: actorId,
        finalApprovedAt: new Date(),
        managerComment: input.comment?.trim() || request.managerComment,
      },
    });
    if (changed.count !== 1) throw new ConflictException("Request was already reconciled");
    await this.audit.record(companyId, actorId, {
      action: status === "APPROVED" ? "OVERTIME_APPROVED" : "OVERTIME_REJECTED_AFTER_WORK",
      resourceType: "OvertimeRequest",
      resourceId: request.id,
      after: { actualMinutes, approvedMinutes, approvedAmountMinor, currency: request.currency },
    });
    await this.notifyDecision(companyId, request, status);
    return this.prisma.overtimeRequest.findFirstOrThrow({ where: { id: request.id, companyId } });
  }

  private async notifyDecision(
    companyId: string,
    request: { id: string; date: Date; employee: { userId: string } },
    status: OvertimeRequestStatusValue,
  ) {
    const date = request.date.toISOString().slice(0, 10);
    await this.notifications
      .notifyUser({
        companyId,
        userId: request.employee.userId,
        type: "overtime_decided",
        titleKey: "notifications.overtime_decided.title",
        bodyKey: `notifications.overtime_decided.${status.toLowerCase()}`,
        title: "Overtime request updated",
        message: `Your overtime request for ${date} is now ${status.toLowerCase().replace(/_/g, " ")}.`,
        link: "/people/overtime",
        params: { overtimeRequestId: request.id, date, status },
      })
      .catch(() => undefined);
  }

  private async getReviewableRequest(
    companyId: string,
    actorId: string,
    permissions: string[],
    requestId: string,
    access?: AccessContext,
  ) {
    const request = await this.prisma.overtimeRequest.findFirst({
      where: { id: requestId, companyId },
      include: { employee: { select: { userId: true, managerId: true } } },
    });
    if (!request) throw new NotFoundException("Overtime request not found");

    // Scope enforcement: approving overtime changes the employee's pay, so the
    // decider must be within the attendance scope of the requesting employee.
    if (access && this.scopes) {
      await this.scopes.assertInScope(
        access,
        "people.attendance",
        "employee.userId",
        request.employee.userId,
      );
    }
    if (request.employee.userId === actorId) {
      throw new ForbiddenException("Employees cannot approve their own overtime requests");
    }
    const actor = await this.prisma.employee.findFirst({
      where: { companyId, userId: actorId, deletedAt: null },
      select: { id: true },
    });
    const canManageAll = permissions.includes("people.manage_overtime");
    if (!canManageAll && (!actor || request.employee.managerId !== actor.id)) {
      throw new ForbiddenException("Only the employee's manager or HR can decide this request");
    }
    return request;
  }

  private async attendanceForDay(
    companyId: string,
    employeeId: string,
    dateKey: string,
    timezone: string,
  ) {
    const start = localMidnight(dateKey, timezone);
    const [year, month, day] = dateKey.split("-").map(Number);
    const nextDateKey = new Date(Date.UTC(year, month - 1, day + 1))
      .toISOString()
      .slice(0, 10);
    const end = localMidnight(nextDateKey, timezone);
    const rows = await this.prisma.attendance.findMany({
      where: {
        companyId,
        employeeId,
        checkIn: { gte: start, lt: end },
      },
      orderBy: { checkIn: "asc" },
      select: {
        id: true,
        checkIn: true,
        checkOut: true,
        workedMinutes: true,
        breakMinutes: true,
      },
    });
    const openSession = rows.some((row) => row.checkOut === null);
    const closed = rows.filter(
      (row): row is typeof row & { checkIn: Date; checkOut: Date } =>
        row.checkIn !== null && row.checkOut !== null,
    );
    const workedMinutes = closed.reduce(
      (sum, row) =>
        sum +
        (row.workedMinutes > 0
          ? row.workedMinutes
          : Math.max(
              0,
              Math.round((row.checkOut.getTime() - row.checkIn.getTime()) / 60000) -
                row.breakMinutes,
            )),
      0,
    );
    // time off the clock: breaks inside a session, plus gaps between sessions
    const breakGapMinutes = closed.reduce((sum, row, index) => {
      const previous = closed[index - 1];
      const gap = previous
        ? Math.max(0, Math.round((row.checkIn.getTime() - previous.checkOut.getTime()) / 60000))
        : 0;
      return sum + gap + row.breakMinutes;
    }, 0);
    return {
      openSession,
      workedMinutes,
      breakGapMinutes,
      sessions: closed.map((row) => ({
        id: row.id,
        checkIn: row.checkIn.toISOString(),
        checkOut: row.checkOut.toISOString(),
        workedMinutes: row.workedMinutes,
        breakMinutes: row.breakMinutes,
      })),
    };
  }
}
