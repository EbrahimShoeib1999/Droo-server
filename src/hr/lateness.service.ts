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
import { callerUserId, holdsAny } from "./own-records.js";
import { employeePayCurrency } from "../common/country.js";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma, ThresholdMode, ThresholdActionKind, DayWageBasis, ScheduleMode } from "@prisma/client";

export interface LatenessThresholdDto {
  id: string;
  afterMinutes: number;
  action: {
    kind: ThresholdActionKind;
    deductionDays?: number | null;
    basis?: DayWageBasis | null;
    fraction?: number | null;
  };
  automatic: boolean;
}

export class CreateLatenessPolicyDto {
  name!: string;
  description?: string;
  appliesToWorkModes?: ScheduleMode[];
  appliesToDepartments?: string[];
  period?: string;
  effectiveFrom?: string;
  thresholds!: LatenessThresholdDto[];
  thresholdMode?: ThresholdMode;
  workingDaysPerMonth?: number;
  hoursPerDeductionDay?: number | null;
  maxMonthlyDeductionAmount?: number;
  maxMonthlyDeductionGrossFraction?: number;
  legalBasis?: string | null;
  isActive?: boolean;
}

export class UpdateLatenessPolicyDto {
  name?: string;
  description?: string;
  appliesToWorkModes?: ScheduleMode[];
  appliesToDepartments?: string[];
  effectiveFrom?: string;
  thresholds?: LatenessThresholdDto[];
  thresholdMode?: ThresholdMode;
  workingDaysPerMonth?: number;
  hoursPerDeductionDay?: number | null;
  maxMonthlyDeductionAmount?: number;
  maxMonthlyDeductionGrossFraction?: number;
  legalBasis?: string | null;
  isActive?: boolean;
}

export interface DeductionCaseTransitionDto {
  action: "approve" | "reject" | "post" | "reverse";
  note?: string;
}

function validateThresholds(thresholds: LatenessThresholdDto[], hoursPerDeductionDay?: number | null) {
  for (const t of thresholds) {
    if (t.afterMinutes <= 0) throw new BadRequestException("afterMinutes must be positive");
    if (t.action.kind === ThresholdActionKind.PROPOSE_DEDUCTION) {
      if (!t.action.basis) {
        throw new BadRequestException("PROPOSE_DEDUCTION requires basis");
      }
      if (t.action.basis === DayWageBasis.SALARY_FRACTION) {
        if (!t.action.fraction) throw new BadRequestException("SALARY_FRACTION basis requires fraction");
      } else if (!hoursPerDeductionDay && (t.action.deductionDays === undefined || t.action.deductionDays === null)) {
        // hoursPerDeductionDay derives the days from the accumulated minutes
        throw new BadRequestException("PROPOSE_DEDUCTION requires deductionDays or hoursPerDeductionDay");
      }
    }
    if (t.automatic && t.action.kind === ThresholdActionKind.REVIEW) {
      throw new BadRequestException("REVIEW thresholds cannot be automatic");
    }
  }
}

/** Which schedule modes a policy may name to reach an employee's work mode. */
const MODES_OF_WORK: Record<string, ScheduleMode[]> = {
  OFFICE: [ScheduleMode.OFFICE],
  REMOTE: [ScheduleMode.ONLINE],
  HYBRID: [ScheduleMode.OFFICE, ScheduleMode.ONLINE, ScheduleMode.CUSTOM],
};

@Injectable()
export class LatenessPoliciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async list(companyId: string) {
    return this.prisma.latenessPolicy.findMany({
      where: { companyId },
      orderBy: { createdAt: "desc" },
    });
  }

  async get(companyId: string, id: string) {
    const policy = await this.prisma.latenessPolicy.findFirst({
      where: { id, companyId },
    });
    if (!policy) throw new NotFoundException("Lateness policy not found");
    return policy;
  }

  async ensureDefaultPolicy(companyId: string, actorId: string) {
    const existing = await this.prisma.latenessPolicy.count({ where: { companyId } });
    if (existing > 0) return this.list(companyId);

    const defaultPolicy = await this.prisma.latenessPolicy.create({
      data: {
        companyId,
        name: "Default Lateness Policy",
        description: "Seeded default — edit to match your labor rules.",
        appliesToWorkModes: [],
        appliesToDepartments: [],
        period: "calendar_month",
        thresholds: [
          {
            id: "t1",
            afterMinutes: 60,
            action: { kind: ThresholdActionKind.WARNING, deductionDays: null, basis: null, fraction: null },
            automatic: true,
          },
          {
            id: "t2",
            afterMinutes: 180,
            action: { kind: ThresholdActionKind.REVIEW, deductionDays: null, basis: null, fraction: null },
            automatic: false,
          },
          {
            id: "t3",
            afterMinutes: 480,
            action: {
              kind: ThresholdActionKind.PROPOSE_DEDUCTION,
              deductionDays: 1,
              basis: DayWageBasis.WORKING_DAYS,
              fraction: null,
            },
            automatic: true,
          },
        ],
        thresholdMode: ThresholdMode.CUMULATIVE,
        workingDaysPerMonth: 26,
        hoursPerDeductionDay: 8,
        maxMonthlyDeductionAmount: 0,
        maxMonthlyDeductionGrossFraction: 0,
        legalBasis: null,
        isActive: true,
        version: 1,
        effectiveFrom: new Date(),
        createdBy: actorId,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    return [defaultPolicy];
  }

  async create(companyId: string, actorId: string, dto: CreateLatenessPolicyDto) {
    validateThresholds(dto.thresholds ?? [], dto.hoursPerDeductionDay);

    const policy = await this.prisma.latenessPolicy.create({
      data: {
        companyId,
        name: dto.name,
        description: dto.description ?? null,
        appliesToWorkModes: dto.appliesToWorkModes ?? [],
        appliesToDepartments: dto.appliesToDepartments ?? [],
        period: dto.period ?? "calendar_month",
        thresholds: dto.thresholds as unknown as Prisma.InputJsonValue,
        thresholdMode: dto.thresholdMode ?? ThresholdMode.CUMULATIVE,
        workingDaysPerMonth: dto.workingDaysPerMonth ?? 26,
        hoursPerDeductionDay: dto.hoursPerDeductionDay ?? null,
        maxMonthlyDeductionAmount: dto.maxMonthlyDeductionAmount ?? 0,
        maxMonthlyDeductionGrossFraction: dto.maxMonthlyDeductionGrossFraction ?? 0,
        legalBasis: dto.legalBasis ?? null,
        isActive: dto.isActive ?? true,
        version: 1,
        effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date(),
        createdBy: actorId,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: "LATENESS_POLICY_CREATED",
      resourceType: "LatenessPolicy",
      resourceId: policy.id,
      after: { name: policy.name, thresholdCount: (policy.thresholds as any[])?.length ?? 0 },
    });
    return policy;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateLatenessPolicyDto) {
    const current = await this.get(companyId, id);
    if (dto.thresholds !== undefined || dto.hoursPerDeductionDay !== undefined) {
      validateThresholds(
        dto.thresholds ?? (current.thresholds as unknown as LatenessThresholdDto[]),
        dto.hoursPerDeductionDay !== undefined ? dto.hoursPerDeductionDay : current.hoursPerDeductionDay,
      );
    }

    const data: Prisma.LatenessPolicyUpdateInput = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.appliesToWorkModes !== undefined && { appliesToWorkModes: dto.appliesToWorkModes }),
      ...(dto.appliesToDepartments !== undefined && { appliesToDepartments: dto.appliesToDepartments }),
      ...(dto.effectiveFrom !== undefined && { effectiveFrom: new Date(dto.effectiveFrom) }),
      ...(dto.thresholds !== undefined && { thresholds: dto.thresholds as unknown as Prisma.InputJsonValue }),
      ...(dto.thresholdMode !== undefined && { thresholdMode: dto.thresholdMode }),
      ...(dto.workingDaysPerMonth !== undefined && { workingDaysPerMonth: dto.workingDaysPerMonth }),
      ...(dto.hoursPerDeductionDay !== undefined && { hoursPerDeductionDay: dto.hoursPerDeductionDay }),
      ...(dto.maxMonthlyDeductionAmount !== undefined && { maxMonthlyDeductionAmount: dto.maxMonthlyDeductionAmount }),
      ...(dto.maxMonthlyDeductionGrossFraction !== undefined && { maxMonthlyDeductionGrossFraction: dto.maxMonthlyDeductionGrossFraction }),
      ...(dto.legalBasis !== undefined && { legalBasis: dto.legalBasis }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      version: current.version + 1,
      updatedBy: actorId,
      updatedAt: new Date(),
    };

    const updated = await this.prisma.latenessPolicy.update({ where: { id }, data });
    await this.auditService.record(companyId, actorId, {
      action: "LATENESS_POLICY_UPDATED",
      resourceType: "LatenessPolicy",
      resourceId: id,
      after: { name: updated.name, version: updated.version },
    });
    return updated;
  }

  async setActive(companyId: string, actorId: string, id: string, isActive: boolean) {
    await this.get(companyId, id);
    const updated = await this.prisma.latenessPolicy.update({
      where: { id },
      data: { isActive, updatedBy: actorId, updatedAt: new Date() },
    });
    await this.auditService.record(companyId, actorId, {
      action: isActive ? "LATENESS_POLICY_ACTIVATED" : "LATENESS_POLICY_DEACTIVATED",
      resourceType: "LatenessPolicy",
      resourceId: id,
      after: { isActive: updated.isActive },
    });
    return updated;
  }

  /** Removes a policy nothing was judged by; one with cases is history and can only be switched off. */
  async remove(companyId: string, actorId: string, id: string) {
    const policy = await this.get(companyId, id);
    const cases = await this.prisma.deductionCase.count({ where: { companyId, policyId: id } });
    if (cases > 0) {
      throw new ConflictException("This policy has deduction cases; deactivate it instead of deleting it");
    }
    await this.prisma.latenessPolicy.delete({ where: { id } });
    await this.auditService.record(companyId, actorId, {
      action: "LATENESS_POLICY_DELETED",
      resourceType: "LatenessPolicy",
      resourceId: id,
      before: { name: policy.name, version: policy.version },
    });
    return { removed: true };
  }
}

/** The policy an employee is judged by: one naming their department or work mode beats a general one. */
export function pickLatenessPolicy<
  P extends { appliesToWorkModes: ScheduleMode[]; appliesToDepartments: string[]; effectiveFrom: Date },
>(policies: P[], employee: { workMode: string | null; department: string | null }, until: Date): P | null {
  const modes = MODES_OF_WORK[employee.workMode ?? "OFFICE"] ?? [ScheduleMode.CUSTOM];
  const matching = policies.filter(
    (p) =>
      p.effectiveFrom < until &&
      (p.appliesToWorkModes.length === 0 || p.appliesToWorkModes.some((mode) => modes.includes(mode))) &&
      (p.appliesToDepartments.length === 0 ||
        (employee.department !== null && p.appliesToDepartments.includes(employee.department))),
  );
  const weight = (p: P) => (p.appliesToDepartments.length > 0 ? 2 : 0) + (p.appliesToWorkModes.length > 0 ? 1 : 0);
  matching.sort((a, b) => weight(b) - weight(a) || b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
  return matching[0] ?? null;
}

/**
 * What a month of lateness costs, in minor units. The days come from the
 * accumulated minutes when the policy states a conversion (24 late hours at 8
 * hours a day are 3 days; fractions are kept), otherwise from the threshold.
 * Caps are only the ones the policy sets.
 */
export function latenessDeduction(input: {
  salary: number;
  minutes: number;
  action: LatenessThresholdDto["action"];
  workingDaysPerMonth: number;
  hoursPerDeductionDay: number | null;
  maxAmount: number;
  maxGrossFraction: number;
  alreadyDeducted: number;
}): { days: number | null; dailyRate: number | null; amount: number } {
  let days: number | null = null;
  let dailyRate: number | null = null;
  let amount: number;
  if (input.action.basis === DayWageBasis.SALARY_FRACTION) {
    amount = Math.round(input.salary * Math.min(1, Math.max(0, input.action.fraction ?? 0)));
  } else {
    const denominator =
      input.action.basis === DayWageBasis.WORKING_DAYS ? Math.max(1, input.workingDaysPerMonth) : 30;
    days = input.hoursPerDeductionDay
      ? Math.round((input.minutes / (input.hoursPerDeductionDay * 60)) * 100) / 100
      : (input.action.deductionDays ?? 0);
    dailyRate = Math.round(input.salary / denominator);
    amount = Math.round((input.salary / denominator) * days);
  }
  const caps = [input.salary];
  if (input.maxAmount > 0) caps.push(input.maxAmount);
  if (input.maxGrossFraction > 0) caps.push(Math.round(input.salary * Math.min(1, input.maxGrossFraction)));
  return { days, dailyRate, amount: Math.max(0, Math.min(amount, ...caps) - input.alreadyDeducted) };
}

const UNDECIDED = ["PENDING_REVIEW", "PROPOSED"] as const;

function monthRange(periodKey: string): { start: Date; end: Date } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)) throw new BadRequestException("period must be YYYY-MM");
  const [year, month] = periodKey.split("-").map(Number);
  return { start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 1)) };
}

@Injectable()
export class DeductionCasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  async list(companyId: string, status?: string, subjectUserId?: string, access?: AccessContext) {
    const baseWhere: Prisma.DeductionCaseWhereInput = { companyId, subjectUserId };
    if (status) baseWhere.status = status as any;
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.deductions", "subjectUserId")
      : null;
    return this.prisma.deductionCase.findMany({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: { employee: { omit: { salary: true } }, policy: true },
      orderBy: { periodKey: "desc" },
    });
  }

  async get(companyId: string, id: string, access?: AccessContext) {
    const baseWhere: Prisma.DeductionCaseWhereInput = { id, companyId };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.deductions", "subjectUserId")
      : null;
    const case_ = await this.prisma.deductionCase.findFirst({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: { employee: { omit: { salary: true } }, policy: true },
    });
    if (!case_) throw new NotFoundException("Deduction case not found");
    return case_;
  }

  /** One case for a reader: a colleague's case looks like one that does not exist. */
  async getReadable(user: any, id: string) {
    const case_ = await this.get(user.companyId, id);
    if (!holdsAny(user, "people.view_lateness") && case_.subjectUserId !== callerUserId(user)) {
      throw new NotFoundException("Deduction case not found");
    }
    return case_;
  }

  async create(companyId: string, actorId: string, data: {
    employeeId: string;
    subjectUserId: string;
    periodKey: string;
    accumulatedMinutes: number;
    contributingAttendanceIds: string[];
    thresholdId: string;
    policyId: string;
    kind: ThresholdActionKind;
    deductionDays?: number | null;
    dailyRate?: number | null;
    amount?: number | null;
    currency?: string | null;
  }) {
    const policy = await this.prisma.latenessPolicy.findUnique({ where: { id: data.policyId } });
    if (!policy) throw new NotFoundException("Policy not found");

    const case_ = await this.prisma.deductionCase.create({
      data: {
        companyId,
        employeeId: data.employeeId,
        subjectUserId: data.subjectUserId,
        periodKey: data.periodKey,
        accumulatedMinutes: data.accumulatedMinutes,
        contributingAttendanceIds: data.contributingAttendanceIds,
        thresholdId: data.thresholdId,
        policyId: data.policyId,
        policySnapshot: {
          policyName: policy.name,
          policyVersion: policy.version,
          thresholdMinutes: data.accumulatedMinutes,
          action: data.kind,
          thresholdMode: policy.thresholdMode,
          workingDaysPerMonth: policy.workingDaysPerMonth,
          hoursPerDeductionDay: policy.hoursPerDeductionDay,
          legalBasisPresent: !!policy.legalBasis,
          currency: data.currency ?? "SAR",
        },
        kind: data.kind,
        status: "PENDING_REVIEW",
        deductionDays: data.deductionDays ?? null,
        dailyRate: data.dailyRate ?? null,
        amount: data.amount ?? null,
        currency: data.currency ?? "SAR",
        proposedBy: actorId,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      include: { employee: { omit: { salary: true } }, policy: true },
    });

    await this.auditService.record(companyId, actorId, {
      action: "DEDUCTION_CASE_CREATED",
      resourceType: "DeductionCase",
      resourceId: case_.id,
      after: { periodKey: case_.periodKey, status: case_.status },
    });
    return case_;
  }

  async transition(companyId: string, actorId: string, id: string, dto: DeductionCaseTransitionDto) {
    const case_ = await this.get(companyId, id);
    const transitions: Record<string, string[]> = {
      PENDING_REVIEW: ["APPROVED", "REJECTED"],
      PROPOSED: ["APPROVED", "REJECTED"],
      APPROVED: ["POSTED", "REJECTED"],
      REJECTED: [],
      POSTED: ["REVERSED"],
      REVERSED: [],
    };

    if (case_.subjectUserId === actorId) {
      throw new ForbiddenException("Employees cannot decide their own deduction cases");
    }
    if (dto.action === "reject" && !dto.note?.trim()) {
      throw new BadRequestException("A note is required to reject a deduction case");
    }
    if (
      dto.action === "approve" &&
      case_.kind === ThresholdActionKind.PROPOSE_DEDUCTION &&
      (await this.latenessCharged(companyId, case_.periodKey, [case_.employeeId])).size > 0
    ) {
      throw new ConflictException(
        "Payroll already deducted this month's lateness by the minute; cancel that run before approving the case",
      );
    }

    const currentStatus = case_.status;
    let nextStatus: string;

    switch (dto.action) {
      case "approve":
        nextStatus = "APPROVED";
        break;
      case "reject":
        nextStatus = "REJECTED";
        break;
      case "post":
        nextStatus = "POSTED";
        break;
      case "reverse":
        nextStatus = "REVERSED";
        break;
      default:
        throw new BadRequestException("Invalid action");
    }

    if (!transitions[currentStatus].includes(nextStatus)) {
      throw new BadRequestException(`Cannot transition from ${currentStatus} to ${nextStatus}`);
    }

    const updateData: Prisma.DeductionCaseUpdateInput = {
      status: nextStatus as any,
      decidedBy: ["APPROVED", "REJECTED", "POSTED"].includes(nextStatus) ? actorId : case_.decidedBy,
      decidedAt: ["APPROVED", "REJECTED", "POSTED"].includes(nextStatus) ? new Date() : case_.decidedAt,
      decisionNote: dto.note ?? case_.decisionNote,
      reversedBy: dto.action === "reverse" ? actorId : case_.reversedBy,
      reversedAt: dto.action === "reverse" ? new Date() : case_.reversedAt,
      reversalNote: dto.action === "reverse" ? dto.note : case_.reversalNote,
      updatedAt: new Date(),
    };

    // A run that already took the case into a payslip has to be cancelled first,
    // or the payslip keeps a deduction nobody stands behind.
    if ((dto.action === "reject" || dto.action === "reverse") && !case_.journalId) {
      const onPayslip = await this.prisma.payrollPayslip.findFirst({
        where: { companyId, deductionCaseIds: { has: id }, run: { deletedAt: null, status: { not: "CANCELLED" } } },
        select: { id: true },
      });
      if (onPayslip) {
        throw new ConflictException("This deduction is on a payroll run; cancel that run before undoing it");
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
    // claim the case first: of two people deciding at once, one gets a conflict
    const claimed = await tx.deductionCase.updateMany({
      where: { id, companyId, status: case_.status },
      data: { status: nextStatus as any },
    });
    if (claimed.count !== 1) throw new ConflictException("The case was decided by someone else; refresh and try again");

    // Reversing a deduction that a posted payroll already consumed cannot edit
    // that month: the money left the company. It creates a negative case in the
    // open period, which the next run adds to the payslip and books with its own
    // entry. The original only becomes REVERSED once that case exists.
    let reversalCaseId: string | null = null;
    if (dto.action === "reverse" && case_.journalId) {
      const openPeriodKey = new Date().toISOString().slice(0, 7);
      const reversal = await tx.deductionCase.create({
        data: {
          companyId,
          employeeId: case_.employeeId,
          subjectUserId: case_.subjectUserId,
          periodKey: openPeriodKey,
          accumulatedMinutes: -Math.abs(case_.accumulatedMinutes ?? 0),
          contributingAttendanceIds: [],
          thresholdId: `${case_.thresholdId}-reversal`,
          policyId: case_.policyId,
          policySnapshot: case_.policySnapshot as any,
          kind: case_.kind,
          status: "APPROVED",
          deductionDays: case_.deductionDays ? -Math.abs(case_.deductionDays) : null,
          dailyRate: case_.dailyRate,
          amount: -Math.abs(case_.amount ?? 0),
          currency: case_.currency,
          proposedBy: actorId,
          decidedBy: actorId,
          decidedAt: new Date(),
          decisionNote: `عكس الخصم ${case_.id}`,
        },
      });
      reversalCaseId = reversal.id;
    }

    return tx.deductionCase.update({
      where: { id },
      data: { ...updateData, ...(reversalCaseId ? { reversedByCaseId: reversalCaseId } : {}) },
    });
    });
    await this.auditService.record(companyId, actorId, {
      action: `DEDUCTION_CASE_${dto.action.toUpperCase()}`,
      resourceType: "DeductionCase",
      resourceId: id,
      after: { status: updated.status, note: dto.note },
    });
    return updated;
  }

  /** Employees whose late minutes of a month were already charged on a payslip that still counts. */
  private async latenessCharged(
    companyId: string,
    periodKey: string,
    employeeIds: string[],
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Set<string>> {
    const { start, end } = monthRange(periodKey);
    const payslips = await db.payrollPayslip.findMany({
      where: {
        companyId,
        employeeId: { in: employeeIds },
        run: {
          deletedAt: null,
          status: { not: "CANCELLED" },
          period: { startDate: { lt: end }, endDate: { gte: start } },
        },
      },
      select: { employeeId: true, lines: true },
    });
    return new Set(
      payslips
        .filter((p) => Array.isArray(p.lines) && p.lines.some((line: any) => line?.code === "LATENESS"))
        .map((p) => p.employeeId),
    );
  }

  /** Late minutes per employee for a month, always derived from the attendance rows. */
  private async lateMinutesOf(
    companyId: string,
    periodKey: string,
    employeeId?: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const { start, end } = monthRange(periodKey);
    const rows = await db.attendance.findMany({
      where: { companyId, employeeId, date: { gte: start, lt: end }, lateMinutes: { gt: 0 } },
      select: { id: true, employeeId: true, date: true, lateMinutes: true },
      orderBy: { date: "asc" },
    });
    const byEmployee = new Map<string, { minutes: number; ids: string[]; days: Set<string> }>();
    for (const row of rows) {
      const entry = byEmployee.get(row.employeeId) ?? { minutes: 0, ids: [], days: new Set<string>() };
      entry.minutes += row.lateMinutes ?? 0;
      entry.ids.push(row.id);
      entry.days.add(row.date.toISOString().slice(0, 10));
      byEmployee.set(row.employeeId, entry);
    }
    return byEmployee;
  }

  /**
   * Turns a month of lateness into cases a person decides. Nothing here touches
   * a salary: it proposes. Running it again after a correction recalculates the
   * undecided cases and leaves the decided ones alone.
   */
  async evaluateMonthly(companyId: string, periodKey: string, actorId: string, employeeId?: string) {
    const { end } = monthRange(periodKey);
    const [company, policies] = await Promise.all([
      this.prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { defaultCurrency: true } }),
      this.prisma.latenessPolicy.findMany({ where: { companyId, isActive: true } }),
    ]);
    if (policies.length === 0) throw new BadRequestException("Add an active lateness policy first");

    const result = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"lateness:" + companyId}))`;
        const lateness = await this.lateMinutesOf(companyId, periodKey, employeeId, tx);
        const employees = await tx.employee.findMany({
          where: { companyId, deletedAt: null, ...(employeeId ? { id: employeeId } : {}) },
          select: {
            id: true,
            userId: true,
            salary: true,
            currency: true,
            country: true,
            workMode: true,
            department: { select: { name: true } },
          },
        });
        if (employeeId && employees.length === 0) throw new NotFoundException("Employee not found");
        const existing = await tx.deductionCase.findMany({
          where: { companyId, periodKey, employeeId: { in: employees.map((e) => e.id) }, accumulatedMinutes: { gt: 0 } },
        });
        const charged = await this.latenessCharged(companyId, periodKey, [...lateness.keys()], tx);

        const createdCaseIds: string[] = [];
        const updatedCaseIds: string[] = [];
        const withdrawnCaseIds: string[] = [];
        const alreadyDeductedEmployeeIds: string[] = [];
        for (const employee of employees) {
          const late = lateness.get(employee.id);
          const own = existing.filter((c) => c.employeeId === employee.id);
          const policy = pickLatenessPolicy(
            policies,
            { workMode: employee.workMode, department: employee.department?.name ?? null },
            end,
          );
          const wanted = late && policy ? this.reachedThresholds(late.minutes, policy, own) : [];
          const keep = new Set<string>();
          for (const threshold of wanted) {
            const isDeduction = threshold.action.kind === ThresholdActionKind.PROPOSE_DEDUCTION;
            if (isDeduction && charged.has(employee.id)) {
              alreadyDeductedEmployeeIds.push(employee.id);
              continue;
            }
            keep.add(threshold.id);
            const current = own.find((c) => c.thresholdId === threshold.id);
            if (current && !UNDECIDED.includes(current.status as (typeof UNDECIDED)[number])) continue;
            const money =
              isDeduction && employee.salary
                ? latenessDeduction({
                    salary: employee.salary,
                    minutes: late!.minutes,
                    action: threshold.action,
                    workingDaysPerMonth: policy!.workingDaysPerMonth,
                    hoursPerDeductionDay: policy!.hoursPerDeductionDay,
                    maxAmount: policy!.maxMonthlyDeductionAmount,
                    maxGrossFraction: policy!.maxMonthlyDeductionGrossFraction,
                    alreadyDeducted: own
                      .filter((c) => c.status === "APPROVED" || c.status === "POSTED")
                      .reduce((sum, c) => sum + (c.amount ?? 0), 0),
                  })
                : null;
            const currency = employeePayCurrency(employee, company.defaultCurrency ?? "SAR");
            const values = {
              accumulatedMinutes: late!.minutes,
              contributingAttendanceIds: late!.ids,
              policyId: policy!.id,
              policySnapshot: {
                policyName: policy!.name,
                policyVersion: policy!.version,
                thresholdMinutes: threshold.afterMinutes,
                action: threshold.action,
                thresholdMode: policy!.thresholdMode,
                workingDaysPerMonth: policy!.workingDaysPerMonth,
                hoursPerDeductionDay: policy!.hoursPerDeductionDay,
                legalBasisPresent: !!policy!.legalBasis,
                currency,
              } as unknown as Prisma.InputJsonValue,
              kind: threshold.action.kind,
              // without a stated legal basis, or a salary, a person has to look first
              status:
                threshold.automatic && money && policy!.legalBasis
                  ? ("PROPOSED" as const)
                  : ("PENDING_REVIEW" as const),
              deductionDays: money?.days ?? null,
              dailyRate: money?.dailyRate ?? null,
              amount: money?.amount ?? null,
              currency,
              proposedBy: actorId,
            };
            if (current) {
              await tx.deductionCase.update({
                where: { id: current.id },
                data: { ...values, recalculatedAt: new Date() },
              });
              updatedCaseIds.push(current.id);
            } else {
              const created = await tx.deductionCase.create({
                data: {
                  ...values,
                  companyId,
                  employeeId: employee.id,
                  subjectUserId: employee.userId,
                  periodKey,
                  thresholdId: threshold.id,
                },
                select: { id: true },
              });
              createdCaseIds.push(created.id);
            }
          }
          for (const stale of own) {
            if (keep.has(stale.thresholdId)) continue;
            if (!UNDECIDED.includes(stale.status as (typeof UNDECIDED)[number])) continue;
            await tx.deductionCase.delete({ where: { id: stale.id } });
            withdrawnCaseIds.push(stale.id);
          }
        }
        return { createdCaseIds, updatedCaseIds, withdrawnCaseIds, alreadyDeductedEmployeeIds };
      },
      { timeout: 60_000 },
    );
    await this.auditService.record(companyId, actorId, {
      action: "LATENESS_MONTH_EVALUATED",
      resourceType: "DeductionCase",
      resourceId: periodKey,
      after: { periodKey, employeeId: employeeId ?? null, ...result },
    });
    return { periodKey, ...result };
  }

  /**
   * CUMULATIVE reports every threshold reached, STEPPED only the highest, and
   * RESET_AFTER_ACTION counts from the last threshold somebody decided. Only the
   * highest deduction is kept: each one is priced on the whole month, so two of
   * them would charge the same minutes twice.
   */
  private reachedThresholds(
    minutes: number,
    policy: { thresholds: unknown; thresholdMode: ThresholdMode },
    cases: Array<{ status: string; thresholdId: string }>,
  ): LatenessThresholdDto[] {
    const sorted = [...(policy.thresholds as LatenessThresholdDto[])].sort((a, b) => a.afterMinutes - b.afterMinutes);
    const decided = new Set(
      cases.filter((c) => !UNDECIDED.includes(c.status as (typeof UNDECIDED)[number])).map((c) => c.thresholdId),
    );
    let counted = minutes;
    if (policy.thresholdMode === ThresholdMode.RESET_AFTER_ACTION) {
      counted -= Math.max(0, ...sorted.filter((t) => decided.has(t.id)).map((t) => t.afterMinutes));
    }
    const reached = sorted.filter((t) => counted >= t.afterMinutes || decided.has(t.id));
    const considered = policy.thresholdMode === ThresholdMode.STEPPED ? reached.slice(-1) : reached;
    const topDeduction = considered.filter((t) => t.action.kind === ThresholdActionKind.PROPOSE_DEDUCTION).at(-1);
    return considered.filter((t) => t.action.kind !== ThresholdActionKind.PROPOSE_DEDUCTION || t === topDeduction);
  }

  async monthlyReport(companyId: string, periodKey: string) {
    const lateness = await this.lateMinutesOf(companyId, periodKey);
    const [employees, cases] = await Promise.all([
      this.prisma.employee.findMany({
        where: { companyId, id: { in: [...lateness.keys()] } },
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          user: { select: { name: true, nameAr: true } },
          department: { select: { name: true } },
        },
      }),
      this.prisma.deductionCase.findMany({ where: { companyId, periodKey } }),
    ]);
    return employees
      .map((employee) => {
        const late = lateness.get(employee.id)!;
        return {
          employeeId: employee.id,
          employeeName:
            [employee.firstName, employee.lastName].filter(Boolean).join(" ") ||
            employee.user?.name ||
            employee.employeeNumber,
          department: employee.department?.name ?? "",
          totalMinutes: late.minutes,
          lateDays: late.days.size,
          cases: cases.filter((c) => c.employeeId === employee.id),
        };
      })
      .sort((a, b) => b.totalMinutes - a.totalMinutes);
  }
}
