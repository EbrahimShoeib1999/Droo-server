import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { LeaveEntitlementsService } from "./leave-entitlements.service.js";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly entitlements: LeaveEntitlementsService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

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

  async list(companyId: string, employeeId?: string, year?: number, access?: AccessContext) {
    const baseWhere = {
      companyId,
      ...(employeeId ? { employeeId } : {}),
      ...(year ? { year } : {}),
    };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.leave", "employee.userId")
      : null;
    const balances = await this.prisma.employeeLeaveBalance.findMany({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
      orderBy: [{ year: "desc" }, { leaveType: "asc" }],
    });
    return balances.map((b) => this.withRemaining(b));
  }

  async findOne(id: string, companyId: string, access?: AccessContext) {
    const baseWhere = { id, companyId };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.leave", "employee.userId")
      : null;
    const balance = await this.prisma.employeeLeaveBalance.findFirst({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });
    if (!balance) {
      throw new NotFoundException("Leave balance not found");
    }
    return this.withRemaining(balance);
  }

  async upsert(
    data: UpsertLeaveBalanceDto,
    requestingCompanyId: string,
    access?: AccessContext,
  ) {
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

    // Scope enforcement: writing a balance changes the employee's entitlement
    // and therefore pay, so it requires the employee to be in scope.
    if (access && this.scopes) {
      await this.scopes.assertInScope(
        access,
        "people.leave",
        "employee.userId",
        employee.userId,
      );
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
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });
    return this.withRemaining(balance);
  }

  async remove(id: string, companyId: string, access?: AccessContext) {
    const balance = await this.prisma.employeeLeaveBalance.findFirst({
      where: { id, companyId },
      select: { id: true, employee: { select: { userId: true } } },
    });
    if (!balance) {
      throw new NotFoundException("Leave balance not found");
    }
    if (access && this.scopes) {
      await this.scopes.assertInScope(
        access,
        "people.leave",
        "employee.userId",
        balance.employee.userId,
      );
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
   * Makes sure the employee holds a balance row for the year before a request is
   * checked against it, creating it from their entitlement: their own row for
   * that leave type if one exists, else the company default.
   *
   * Returns null when neither exists (the request is refused), and
   * `enforced: false` for a leave type that is not capped by a balance.
   */
  async ensureAllocation(
    employeeId: string,
    companyId: string,
    leaveType: LeaveType,
    year: number,
  ): Promise<{ enforced: boolean } | null> {
    const resolved = await this.entitlements.resolve(companyId, employeeId, leaveType);
    if (!resolved) return null;
    if (resolved.annualAllocatedMinor === null) return { enforced: false };

    const existing = await this.prisma.employeeLeaveBalance.findUnique({
      where: { employeeId_leaveType_year: { employeeId, leaveType, year } },
    });
    if (existing) return { enforced: true };

    await this.prisma.employeeLeaveBalance.create({
      data: {
        employeeId,
        companyId,
        leaveType,
        year,
        allocated: resolved.annualAllocatedMinor,
        used: 0,
        pending: 0,
      },
    });
    return { enforced: true };
  }

  /** Check (and optionally reserve) balance for a new PENDING request. */
  async assertSufficient(
    employeeId: string,
    companyId: string,
    leaveType: LeaveType,
    year: number,
    daysMinor: number,
    db: any = this.prisma,
  ): Promise<void> {
    const existing = await db.employeeLeaveBalance.findUnique({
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

