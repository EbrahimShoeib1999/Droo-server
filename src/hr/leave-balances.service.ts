import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { LeaveType } from "@prisma/client";

const MINOR = 100; // 1 day = 100 minor units (supports half-days)

export class UpsertLeaveBalanceDto {
  employeeId!: string;
  companyId!: string;
  leaveType!: string;
  year!: number;
  allocated!: number; // minor units
}

@Injectable()
export class LeaveBalancesService {
  constructor(private readonly prisma: PrismaService, private readonly auditService: AuditService) {}

  toMinor(days: number): number {
    return Math.round(days * MINOR);
  }

  fromMinor(minor: number): number {
    return minor / MINOR;
  }

  /** Inclusive day count between two dates. */
  daysBetween(start: Date, end: Date): number {
    const ms = end.getTime() - start.getTime();
    return Math.floor(ms / (1000 * 60 * 60 * 24)) + 1;
  }

  async list(companyId: string, employeeId?: string, year?: number) {
    const balances = await this.prisma.employeeLeaveBalance.findMany({
      where: {
        companyId,
        ...(employeeId ? { employeeId } : {}),
        ...(year ? { year } : {}),
      },
      include: { employee: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
      orderBy: [{ year: "desc" }, { leaveType: "asc" }],
    });
    return balances.map((b) => this.withRemaining(b));
  }

  async findOne(id: string, companyId: string) {
    const balance = await this.prisma.employeeLeaveBalance.findFirst({
      where: { id, companyId },
      include: { employee: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });
    if (!balance) {
      throw new NotFoundException("Leave balance not found");
    }
    return this.withRemaining(balance);
  }

  async upsert(data: UpsertLeaveBalanceDto, requestingCompanyId: string) {
    if (data.companyId !== requestingCompanyId) {
      throw new ForbiddenException("Cannot manage balances for another company");
    }
    if (!Number.isInteger(data.year) || data.year < 2000 || data.year > 2100) {
      throw new BadRequestException("Invalid year");
    }
    if (!Number.isFinite(data.allocated) || data.allocated < 0) {
      throw new BadRequestException("Allocated must be a non-negative number");
    }
    const leaveType = data.leaveType as LeaveType;
    if (!Object.values(LeaveType).includes(leaveType)) {
      throw new BadRequestException("Invalid leave type");
    }

    const employee = await this.prisma.employee.findFirst({
      where: { id: data.employeeId, companyId: data.companyId, deletedAt: null },
    });
    if (!employee) {
      throw new NotFoundException("Employee not found");
    }

    const allocatedMinor = this.toMinor(data.allocated);

    const balance = await this.prisma.employeeLeaveBalance.upsert({
      where: {
        employeeId_leaveType_year: {
          employeeId: data.employeeId,
          leaveType,
          year: data.year,
        },
      },
      update: { allocated: allocatedMinor },
      create: {
        employeeId: data.employeeId,
        companyId: data.companyId,
        leaveType,
        year: data.year,
        allocated: allocatedMinor,
      },
      include: { employee: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });
    return this.withRemaining(balance);
  }

  async remove(id: string, companyId: string) {
    const balance = await this.prisma.employeeLeaveBalance.findFirst({
      where: { id, companyId },
    });
    if (!balance) {
      throw new NotFoundException("Leave balance not found");
    }
    await this.prisma.employeeLeaveBalance.delete({ where: { id } });
    return { removed: true };
  }

  /**
   * Apply a status transition delta to an employee's balance for the given
   * leave type/year. `usedDelta` and `pendingDelta` are in minor units and may
   * be negative. Runs inside the caller's transaction when a tx client is
   * supplied. If no balance record exists, the delta is skipped (backward
   * compatible: balances are opt-in).
   */
  async applyDelta(
    tx: any,
    employeeId: string,
    companyId: string,
    leaveType: LeaveType,
    year: number,
    usedDeltaMinor: number,
    pendingDeltaMinor: number,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    const existing = await client.employeeLeaveBalance.findUnique({
      where: { employeeId_leaveType_year: { employeeId, leaveType, year } },
    });
    if (!existing) {
      return; // opt-in balances; nothing to adjust
    }
    const newUsed = existing.used + usedDeltaMinor;
    const newPending = existing.pending + pendingDeltaMinor;
    if (newUsed < 0 || newPending < 0) {
      throw new BadRequestException("Insufficient leave balance for this transition");
    }
    await client.employeeLeaveBalance.update({
      where: { id: existing.id },
      data: { used: newUsed, pending: newPending },
    });
  }

  /**
   * The employee's own annual entitlement for a leave type: the allocation they
   * already hold in the most recent year that has one. null when they have never
   * been allocated this leave type, which is the only case a request is refused
   * for a missing allocation.
   */
  async resolveEntitlement(
    employeeId: string,
    companyId: string,
    leaveType: LeaveType,
    year: number,
  ): Promise<number | null> {
    const prior = await this.prisma.employeeLeaveBalance.findFirst({
      where: { employeeId, companyId, leaveType, year: { not: year } },
      orderBy: { year: "desc" },
      select: { allocated: true },
    });
    return prior ? prior.allocated : null;
  }

  /**
   * Makes sure the employee holds a balance row for the year before a request is
   * checked against it, creating it from their entitlement on the first request
   * of that year. Returns the row, or null when the employee has no entitlement
   * to seed it from.
   */
  async ensureAllocation(
    employeeId: string,
    companyId: string,
    leaveType: LeaveType,
    year: number,
  ) {
    const existing = await this.prisma.employeeLeaveBalance.findUnique({
      where: { employeeId_leaveType_year: { employeeId, leaveType, year } },
    });
    if (existing) return existing;

    const entitlement = await this.resolveEntitlement(employeeId, companyId, leaveType, year);
    if (entitlement === null) return null;

    return this.prisma.employeeLeaveBalance.create({
      data: { employeeId, companyId, leaveType, year, allocated: entitlement, used: 0, pending: 0 },
    });
  }

  /** Check (and optionally reserve) balance for a new PENDING request. */
  async assertSufficient(
    employeeId: string,
    companyId: string,
    leaveType: LeaveType,
    year: number,
    daysMinor: number,
  ): Promise<void> {
    const existing = await this.prisma.employeeLeaveBalance.findUnique({
      where: { employeeId_leaveType_year: { employeeId, leaveType, year } },
    });
    if (!existing) {
      // ensureAllocation runs first, so this only happens when the employee has
      // no entitlement at all; a request must not slip through without a balance
      throw new BadRequestException(
        `No ${leaveType} leave balance allocated for ${year}: set the employee's annual entitlement first`,
      );
    }
    const remaining = existing.allocated - existing.used - existing.pending;
    if (remaining < daysMinor) {
      throw new BadRequestException(
        `Insufficient ${leaveType} leave balance (remaining ${this.fromMinor(
          remaining,
        )} days, requested ${this.fromMinor(daysMinor)} days)`,
      );
    }
  }

  private withRemaining(balance: any) {
    const remaining = balance.allocated - balance.used - balance.pending;
    return {
      ...balance,
      // the people screens bind to these names
      annualDays: this.fromMinor(balance.allocated),
      carriedOverDays: 0,
      allocatedDays: this.fromMinor(balance.allocated),
      usedDays: this.fromMinor(balance.used),
      pendingDays: this.fromMinor(balance.pending),
      remainingDays: this.fromMinor(remaining),
    };
  }
}

