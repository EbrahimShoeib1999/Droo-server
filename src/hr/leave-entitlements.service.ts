import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { countryKeyOf, normalizeCountryKey } from "../common/country.js";
import { LeaveType } from "@prisma/client";

const MINOR = 100; // 1 day = 100 minor units, the same scale as balances

/**
 * The entitlement defaults a new company starts with, in days.
 *
 * Basis: Egyptian Labour Law 12/2003 — 21 days of annual leave (art. 47), 90 days
 * of sick leave (art. 54), 7 days of casual leave (art. 51). Unpaid leave is not
 * capped by a balance at all (null). Every value is stored per company and can be
 * changed through the API; these are the starting numbers, not a fixed policy.
 */
export const DEFAULT_LEAVE_POLICIES: Array<{
  leaveType: LeaveType;
  annualDays: number | null;
  basis: string;
}> = [
  { leaveType: "ANNUAL", annualDays: 21, basis: "قانون العمل ١٢/٢٠٠٣ م.٤٧: ٢١ يومًا سنويًا" },
  { leaveType: "SICK", annualDays: 90, basis: "قانون العمل ١٢/٢٠٠٣ م.٥٤: ٩٠ يومًا مرضيًا في السنة" },
  { leaveType: "EMERGENCY", annualDays: 7, basis: "قانون العمل ١٢/٢٠٠٣ م.٥١: ٧ أيام عارضة في السنة" },
  { leaveType: "UNPAID", annualDays: null, basis: "إجازة بدون أجر: غير محدودة برصيد" },
];

export interface UpsertLeavePolicyDto {
  leaveType: string;
  /** Days; null means the leave type is not capped by a balance. */
  annualDays: number | null;
  /** Only employees of this country; empty sets the company default. */
  countryKey?: string | null;
}

export interface UpsertEntitlementDto {
  employeeId: string;
  leaveType: string;
  /** Days; null means this employee is not capped for this leave type. */
  annualDays: number | null;
}

@Injectable()
export class LeaveEntitlementsService {
  constructor(private readonly prisma: PrismaService, private readonly auditService: AuditService) {}

  toMinor(days: number): number {
    return Math.round(days * MINOR);
  }

  fromMinor(minor: number | null): number | null {
    return minor === null ? null : minor / MINOR;
  }

  private assertLeaveType(value: string): LeaveType {
    if (!Object.values(LeaveType).includes(value as LeaveType)) {
      throw new BadRequestException(
        `Unknown leave type "${value}"; expected one of ${Object.values(LeaveType).join(", ")}`,
      );
    }
    return value as LeaveType;
  }

  /** Writes the starting policies the first time a company is asked about them. */
  async ensureCompanyDefaults(companyId: string): Promise<void> {
    const existing = await this.prisma.leaveTypePolicy.count({ where: { companyId } });
    if (existing > 0) return;
    for (const policy of DEFAULT_LEAVE_POLICIES) {
      await this.prisma.leaveTypePolicy.upsert({
        where: { companyId_leaveType: { companyId, leaveType: policy.leaveType } },
        update: {},
        create: {
          companyId,
          leaveType: policy.leaveType,
          annualAllocated: policy.annualDays === null ? null : this.toMinor(policy.annualDays),
        },
      });
    }
  }

  async listPolicies(companyId: string) {
    await this.ensureCompanyDefaults(companyId);
    const rows = await this.prisma.leaveTypePolicy.findMany({
      where: { companyId },
      orderBy: { leaveType: "asc" },
    });
    return rows.map((r) => ({
      id: r.id,
      leaveType: r.leaveType,
      annualDays: this.fromMinor(r.annualAllocated),
      annualAllocatedMinor: r.annualAllocated,
      unlimited: r.annualAllocated === null,
      isActive: r.isActive,
      basis: DEFAULT_LEAVE_POLICIES.find((d) => d.leaveType === r.leaveType)?.basis ?? null,
    }));
  }

  async listCountryPolicies(companyId: string) {
    const rows = await this.prisma.leaveCountryPolicy.findMany({
      where: { companyId },
      orderBy: [{ countryKey: "asc" }, { leaveType: "asc" }],
    });
    return rows.map((row) => ({
      id: row.id,
      countryKey: row.countryKey,
      leaveType: row.leaveType,
      annualDays: this.fromMinor(row.annualAllocated),
      unlimited: row.annualAllocated === null,
    }));
  }

  async upsertPolicy(companyId: string, actorId: string, dto: UpsertLeavePolicyDto) {
    const leaveType = this.assertLeaveType(dto.leaveType);
    if (dto.annualDays !== null && (!Number.isFinite(dto.annualDays) || dto.annualDays < 0)) {
      throw new BadRequestException("annualDays must be zero or more, or null for an uncapped leave type");
    }
    const annualAllocated = dto.annualDays === null ? null : this.toMinor(dto.annualDays);
    if (dto.countryKey?.trim()) {
      const countryKey = normalizeCountryKey(dto.countryKey);
      const row = await this.prisma.leaveCountryPolicy.upsert({
        where: { companyId_countryKey_leaveType: { companyId, countryKey, leaveType } },
        update: { annualAllocated },
        create: { companyId, countryKey, leaveType, annualAllocated },
      });
      await this.auditService.record(companyId, actorId, {
        action: "LEAVE_POLICY_UPDATED",
        resourceType: "LeaveCountryPolicy",
        resourceId: row.id,
        after: { countryKey, leaveType, annualDays: dto.annualDays },
      });
      return {
        id: row.id,
        countryKey,
        leaveType: row.leaveType,
        annualDays: this.fromMinor(row.annualAllocated),
        annualAllocatedMinor: row.annualAllocated,
        unlimited: row.annualAllocated === null,
      };
    }
    const row = await this.prisma.leaveTypePolicy.upsert({
      where: { companyId_leaveType: { companyId, leaveType } },
      update: { annualAllocated, isActive: true },
      create: { companyId, leaveType, annualAllocated },
    });
    await this.auditService.record(companyId, actorId, {
      action: "LEAVE_POLICY_UPDATED",
      resourceType: "LeaveTypePolicy",
      resourceId: row.id,
      after: { leaveType, annualDays: dto.annualDays },
    });
    return {
      id: row.id,
      leaveType: row.leaveType,
      annualDays: this.fromMinor(row.annualAllocated),
      annualAllocatedMinor: row.annualAllocated,
      unlimited: row.annualAllocated === null,
    };
  }

  /**
   * The entitlement an employee actually gets for a leave type: their own row if
   * one exists, else the company default. `null` minor value means uncapped;
   * `source` says which one answered.
   */
  async resolve(
    companyId: string,
    employeeId: string,
    leaveType: LeaveType,
  ): Promise<{ annualAllocatedMinor: number | null; source: "EMPLOYEE" | "COUNTRY" | "COMPANY_DEFAULT" } | null> {
    const own = await this.prisma.employeeLeaveEntitlement.findUnique({
      where: { employeeId_leaveType: { employeeId, leaveType } },
    });
    if (own) return { annualAllocatedMinor: own.annualAllocated, source: "EMPLOYEE" };

    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: { country: true },
    });
    const countryKey = countryKeyOf(employee?.country);
    if (countryKey) {
      const country = await this.prisma.leaveCountryPolicy.findUnique({
        where: { companyId_countryKey_leaveType: { companyId, countryKey, leaveType } },
      });
      if (country) return { annualAllocatedMinor: country.annualAllocated, source: "COUNTRY" };
    }

    await this.ensureCompanyDefaults(companyId);
    const policy = await this.prisma.leaveTypePolicy.findUnique({
      where: { companyId_leaveType: { companyId, leaveType } },
    });
    if (!policy || !policy.isActive) return null;
    return { annualAllocatedMinor: policy.annualAllocated, source: "COMPANY_DEFAULT" };
  }

  /** Employee entitlements, resolved: one line per employee per leave type. */
  async listEntitlements(companyId: string, employeeId?: string) {
    await this.ensureCompanyDefaults(companyId);
    const employees = await this.prisma.employee.findMany({
      where: { companyId, deletedAt: null, ...(employeeId ? { id: employeeId } : {}) },
      select: { id: true, employeeNumber: true, firstName: true, lastName: true, country: true },
      orderBy: { employeeNumber: "asc" },
      take: employeeId ? 1 : 200,
    });
    const own = await this.prisma.employeeLeaveEntitlement.findMany({
      where: { companyId, ...(employeeId ? { employeeId } : {}) },
    });
    const policies = await this.prisma.leaveTypePolicy.findMany({ where: { companyId } });
    const countryPolicies = new Map(
      (await this.prisma.leaveCountryPolicy.findMany({ where: { companyId } })).map((row) => [
        `${row.countryKey}:${row.leaveType}`,
        row,
      ]),
    );
    const ownKey = new Map(own.map((e) => [`${e.employeeId}:${e.leaveType}`, e]));

    const out: any[] = [];
    for (const employee of employees) {
      for (const policy of policies) {
        const mine = ownKey.get(`${employee.id}:${policy.leaveType}`);
        const country = countryPolicies.get(`${countryKeyOf(employee.country)}:${policy.leaveType}`);
        const allocatedMinor = (mine ?? country ?? policy).annualAllocated;
        out.push({
          employeeId: employee.id,
          employeeNumber: employee.employeeNumber,
          employeeName: [employee.firstName, employee.lastName].filter(Boolean).join(" "),
          leaveType: policy.leaveType,
          annualDays: this.fromMinor(allocatedMinor),
          annualAllocatedMinor: allocatedMinor,
          unlimited: allocatedMinor === null,
          source: mine ? "EMPLOYEE" : country ? "COUNTRY" : "COMPANY_DEFAULT",
        });
      }
    }
    return out;
  }

  async upsertEntitlement(companyId: string, actorId: string, dto: UpsertEntitlementDto) {
    const leaveType = this.assertLeaveType(dto.leaveType);
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, companyId, deletedAt: null },
      select: { id: true },
    });
    if (!employee) throw new NotFoundException("Employee not found");
    if (dto.annualDays !== null && (!Number.isFinite(dto.annualDays) || dto.annualDays < 0)) {
      throw new BadRequestException("annualDays must be zero or more, or null for an uncapped leave type");
    }
    const annualAllocated = dto.annualDays === null ? null : this.toMinor(dto.annualDays);
    const row = await this.prisma.employeeLeaveEntitlement.upsert({
      where: { employeeId_leaveType: { employeeId: dto.employeeId, leaveType } },
      update: { annualAllocated },
      create: { employeeId: dto.employeeId, companyId, leaveType, annualAllocated },
    });
    await this.auditService.record(companyId, actorId, {
      action: "LEAVE_ENTITLEMENT_UPDATED",
      resourceType: "EmployeeLeaveEntitlement",
      resourceId: row.id,
      after: { employeeId: dto.employeeId, leaveType, annualDays: dto.annualDays },
    });
    return {
      id: row.id,
      employeeId: row.employeeId,
      leaveType: row.leaveType,
      annualDays: this.fromMinor(row.annualAllocated),
      annualAllocatedMinor: row.annualAllocated,
      unlimited: row.annualAllocated === null,
    };
  }
}
