import {
  BadRequestException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from "@nestjs/common";
import { callerUserId, holdsAny } from "./own-records.js";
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
    if (dto.thresholds && dto.thresholds.length > 0) {
      for (const t of dto.thresholds) {
        if (t.afterMinutes <= 0) throw new BadRequestException("afterMinutes must be positive");
        if (t.action.kind === ThresholdActionKind.PROPOSE_DEDUCTION) {
          if (t.action.deductionDays === undefined || t.action.deductionDays === null) {
            throw new BadRequestException("PROPOSE_DEDUCTION requires deductionDays");
          }
          if (!t.action.basis) {
            throw new BadRequestException("PROPOSE_DEDUCTION requires basis");
          }
          if (t.action.basis === DayWageBasis.SALARY_FRACTION && !t.action.fraction) {
            throw new BadRequestException("SALARY_FRACTION basis requires fraction");
          }
        }
        if (t.automatic && t.action.kind === ThresholdActionKind.REVIEW) {
          throw new BadRequestException("REVIEW thresholds cannot be automatic");
        }
      }
    }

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
        effectiveFrom: new Date(),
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
    await this.get(companyId, id);

    if (dto.thresholds !== undefined) {
      for (const t of dto.thresholds) {
        if (t.afterMinutes <= 0) throw new BadRequestException("afterMinutes must be positive");
        if (t.action.kind === ThresholdActionKind.PROPOSE_DEDUCTION) {
          if (t.action.deductionDays === undefined || t.action.deductionDays === null) {
            throw new BadRequestException("PROPOSE_DEDUCTION requires deductionDays");
          }
          if (!t.action.basis) {
            throw new BadRequestException("PROPOSE_DEDUCTION requires basis");
          }
          if (t.action.basis === DayWageBasis.SALARY_FRACTION && !t.action.fraction) {
            throw new BadRequestException("SALARY_FRACTION basis requires fraction");
          }
        }
        if (t.automatic && t.action.kind === ThresholdActionKind.REVIEW) {
          throw new BadRequestException("REVIEW thresholds cannot be automatic");
        }
      }
    }

    const current = await this.prisma.latenessPolicy.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Policy not found");

    const data: Prisma.LatenessPolicyUpdateInput = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.appliesToWorkModes !== undefined && { appliesToWorkModes: dto.appliesToWorkModes }),
      ...(dto.appliesToDepartments !== undefined && { appliesToDepartments: dto.appliesToDepartments }),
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

  // Resolve active policy for employee on date
  async resolvePolicy(companyId: string, employeeId: string, department: string | null, date: Date) {
    const policies = await this.prisma.latenessPolicy.findMany({
      where: { companyId, isActive: true },
    });

    for (const p of policies) {
      if (p.effectiveFrom > date) continue;
      if (p.appliesToWorkModes && p.appliesToWorkModes.length > 0) {
        // Would need employee workMode here - simplified for now
      }
      if (p.appliesToDepartments && p.appliesToDepartments.length > 0) {
        if (!department || !p.appliesToDepartments.includes(department)) continue;
      }
      return p;
    }
    return null;
  }
}

@Injectable()
export class DeductionCasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async list(companyId: string, status?: string, subjectUserId?: string) {
    const where: Prisma.DeductionCaseWhereInput = { companyId, subjectUserId };
    if (status) where.status = status as any;
    return this.prisma.deductionCase.findMany({
      where,
      include: { employee: true, policy: true },
      orderBy: { periodKey: "desc" },
    });
  }

  async get(companyId: string, id: string) {
    const case_ = await this.prisma.deductionCase.findFirst({
      where: { id, companyId },
      include: { employee: true, policy: true },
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
      include: { employee: true, policy: true },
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

    // Reversing a deduction that a posted payroll already consumed cannot edit
    // that month: the money left the company. It creates a negative case in the
    // open period, which the next run adds to the payslip and books with its own
    // entry. The original only becomes REVERSED once that case exists.
    let reversalCaseId: string | null = null;
    if (dto.action === "reverse" && case_.journalId) {
      const openPeriodKey = new Date().toISOString().slice(0, 7);
      const reversal = await this.prisma.deductionCase.create({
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

    const updated = await this.prisma.deductionCase.update({
      where: { id },
      data: { ...updateData, ...(reversalCaseId ? { reversedByCaseId: reversalCaseId } : {}) },
    });
    await this.auditService.record(companyId, actorId, {
      action: `DEDUCTION_CASE_${dto.action.toUpperCase()}`,
      resourceType: "DeductionCase",
      resourceId: id,
      after: { status: updated.status, note: dto.note },
    });
    return updated;
  }

  async evaluateMonthly(_companyId: string, _periodKey: string, _actorId: string): Promise<never> {
    throw new NotImplementedException("حساب التأخيرات الشهري غير متاح حاليًا.");
  }
}
