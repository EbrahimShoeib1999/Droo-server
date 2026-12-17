import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";

export class UpsertLatePolicyDto {
  companyId!: string;
  branchId?: string | null;
  enabled?: boolean;
  standardStartTime?: string; // "HH:MM" 24h
  gracePeriodMinutes?: number;
  timezone?: string;
  effectiveFrom?: Date;
  effectiveTo?: Date | null;
}

export interface ResolvedLatePolicy {
  standardStartTime: string; // "HH:MM"
  gracePeriodMinutes: number;
  timezone: string;
  enabled: boolean;
}

const DEFAULT_POLICY: ResolvedLatePolicy = {
  standardStartTime: "09:00",
  gracePeriodMinutes: 0,
  timezone: "Asia/Riyadh",
  enabled: true,
};

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

@Injectable()
export class AttendanceLatePoliciesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(companyId: string) {
    const rows = await this.prisma.attendanceLatePolicy.findMany({
      where: { companyId },
      include: { branch: { select: { id: true, name: true } } },
      orderBy: [{ branchId: "asc" }, { effectiveFrom: "desc" }],
    });
    return rows.map((r) => this.present(r));
  }

  /** the attendance settings screen reads lateCutoffTime / lateThreshold */
  private present(policy: any) {
    return {
      ...policy,
      lateCutoffTime: policy.standardStartTime,
      lateThreshold: policy.gracePeriodMinutes,
    };
  }

  async findOne(id: string, companyId: string) {
    const policy = await this.prisma.attendanceLatePolicy.findFirst({
      where: { id, companyId },
      include: { branch: { select: { id: true, name: true } } },
    });
    if (!policy) {
      throw new NotFoundException("Attendance late policy not found");
    }
    return this.present(policy);
  }

  async upsert(data: UpsertLatePolicyDto, requestingCompanyId: string) {
    if (data.companyId !== requestingCompanyId) {
      throw new ForbiddenException("Cannot manage policies for another company");
    }

    const standardStartTime = data.standardStartTime ?? "09:00";
    if (!HHMM_RE.test(standardStartTime)) {
      throw new BadRequestException("standardStartTime must be in HH:MM 24h format");
    }
    const gracePeriodMinutes = data.gracePeriodMinutes ?? 0;
    if (!Number.isInteger(gracePeriodMinutes) || gracePeriodMinutes < 0) {
      throw new BadRequestException("gracePeriodMinutes must be a non-negative integer");
    }

    if (data.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: data.branchId, companyId: data.companyId, deletedAt: null },
      });
      if (!branch) {
        throw new BadRequestException("Branch does not belong to the company");
      }
    }

    // One policy per (company, branch) scope: update the latest if present,
    // else create. Scope uniqueness is enforced in application logic.
    const scopeWhere = {
      companyId: data.companyId,
      branchId: data.branchId ?? null,
    } as any;

    const existing = await this.prisma.attendanceLatePolicy.findFirst({
      where: scopeWhere,
      orderBy: { effectiveFrom: "desc" },
    });

    const payload = {
      enabled: data.enabled ?? true,
      standardStartTime,
      gracePeriodMinutes,
      timezone: data.timezone ?? "Asia/Riyadh",
      effectiveFrom: data.effectiveFrom ? new Date(data.effectiveFrom) : new Date(),
      effectiveTo: data.effectiveTo ? new Date(data.effectiveTo) : null,
    };

    if (existing) {
      return this.prisma.attendanceLatePolicy.update({
        where: { id: existing.id },
        data: payload,
        include: { branch: { select: { id: true, name: true } } },
      });
    }
    return this.prisma.attendanceLatePolicy.create({
      data: {
        companyId: data.companyId,
        branchId: data.branchId ?? null,
        ...payload,
      },
      include: { branch: { select: { id: true, name: true } } },
    });
  }

  async remove(id: string, companyId: string) {
    const policy = await this.prisma.attendanceLatePolicy.findFirst({
      where: { id, companyId },
    });
    if (!policy) {
      throw new NotFoundException("Attendance late policy not found");
    }
    await this.prisma.attendanceLatePolicy.delete({ where: { id } });
    return { removed: true };
  }

  /**
   * Resolve the effective policy for an employee on a given date.
   * Priority: branch-specific policy > company-wide policy > built-in default.
   * A policy is effective when enabled and within [effectiveFrom, effectiveTo].
   */
  async resolve(companyId: string, branchId: string | null, date: Date): Promise<ResolvedLatePolicy> {
    const candidates = await this.prisma.attendanceLatePolicy.findMany({
      where: {
        companyId,
        enabled: true,
        OR: [
          { branchId: branchId ?? "__none__" },
          { branchId: null },
        ],
      },
      orderBy: { effectiveFrom: "desc" },
    });

    // Compare at day granularity: a policy effective "from today" must cover
    // today's attendance record (stored at midnight), not just timestamps after
    // the policy's creation time.
    const startOfDay = (d: Date) => {
      const x = new Date(d);
      x.setHours(0, 0, 0, 0);
      return x.getTime();
    };
    const endOfDay = (d: Date) => {
      const x = new Date(d);
      x.setHours(23, 59, 59, 999);
      return x.getTime();
    };
    const inWindow = (p: any) => {
      const from = p.effectiveFrom ? startOfDay(new Date(p.effectiveFrom)) : 0;
      const to = p.effectiveTo ? endOfDay(new Date(p.effectiveTo)) : Infinity;
      const day = startOfDay(date);
      return day >= from && day <= to;
    };

    // Prefer a branch-specific match over the company-wide fallback.
    const branchMatch = candidates.find(
      (p) => p.branchId === branchId && branchId !== null && inWindow(p),
    );
    const companyMatch = candidates.find((p) => p.branchId === null && inWindow(p));

    const chosen = branchMatch ?? companyMatch;
    if (!chosen) {
      return { ...DEFAULT_POLICY };
    }
    return {
      standardStartTime: chosen.standardStartTime,
      gracePeriodMinutes: chosen.gracePeriodMinutes,
      timezone: chosen.timezone,
      enabled: chosen.enabled,
    };
  }

  /**
   * Compute late minutes for a check-in against a resolved policy.
   * `date` provides the calendar day; `checkIn` is the actual timestamp.
   */
  computeLateMinutes(checkIn: Date, policy: ResolvedLatePolicy, date: Date): number {
    if (!policy.enabled) {
      return 0;
    }
    const [h, m] = policy.standardStartTime.split(":").map((n) => parseInt(n, 10));
    const startOfDay = new Date(date);
    startOfDay.setHours(h, m, 0, 0);
    const graceMs = policy.gracePeriodMinutes * 60000;
    const diffMs = checkIn.getTime() - startOfDay.getTime() - graceMs;
    return diffMs > 0 ? Math.floor(diffMs / 60000) : 0;
  }
}