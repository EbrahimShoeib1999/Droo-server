import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { SCOPE_CATALOG, ScopeLevel } from "./scope-catalog.js";
import type { AccessContext } from "./authorization.service.js";

/**
 * ScopeService: turns an AccessContext into a Prisma filter for a resource.
 *
 * Rules (file 05):
 *  - companyId is always ANDed by the caller; the scope is added with AND, never
 *    instead of it.
 *  - COMPANY returns no user filter (the caller's companyId is the only limit).
 *  - OWN/TEAM/DEPARTMENT/BRANCH resolve to a set of user ids once per request.
 *  - A record outside the scope is simply absent from the query (404 on read).
 *  - A missing scope row on a custom role means OWN (handled by AuthorizationService).
 */
@Injectable()
export class ScopeService {
  constructor(private readonly prisma: PrismaService) {}

  private entry(resource: string) {
    return SCOPE_CATALOG[resource];
  }

  /** Effective level for a resource for this member. */
  level(access: AccessContext, resource: string): ScopeLevel {
    const entry = this.entry(resource);
    if (!entry) return "COMPANY";
    return access.scopes[resource] ?? "OWN";
  }

  /** The set of user ids visible at `level`. null means "everyone in the company". */
  async visibleUserIds(access: AccessContext, level: ScopeLevel): Promise<string[] | null> {
    if (level === "COMPANY") return null;
    if (level === "OWN") return [access.userId];

    if (level === "COUNTRY") {
      const [employee, user] = await Promise.all([
        this.prisma.employee.findFirst({
          where: { userId: access.userId, companyId: access.companyId, deletedAt: null },
          select: { country: true },
        }),
        this.prisma.user.findUnique({
          where: { id: access.userId },
          select: { country: true },
        }),
      ]);
      const country = employee?.country ?? user?.country;
      if (!country) return [access.userId];
      const peers = await this.prisma.employee.findMany({
        where: { companyId: access.companyId, deletedAt: null, country },
        select: { userId: true },
      });
      return [...new Set([access.userId, ...peers.map((peer) => peer.userId)])];
    }

    // Resolve the acting employee once. Only Employee carries the hierarchy
    // (managerId/departmentId) and branch link used by TEAM/DEPARTMENT/BRANCH.
    const me = await this.prisma.employee.findFirst({
      where: { userId: access.userId, companyId: access.companyId, deletedAt: null },
      select: { id: true, managerId: true, departmentId: true, branchId: true },
    });

    if (!me) {
      // No employee record: TEAM/DEPARTMENT collapse to self; BRANCH keeps the
      // listed membership branches (file 05 rule 9).
      if (level === "BRANCH") {
        if (access.branchIds.length === 0) return [access.userId];
        const rows = await this.prisma.employee.findMany({
          where: { companyId: access.companyId, deletedAt: null, branchId: { in: [...access.branchIds] } },
          select: { userId: true },
        });
        return [...new Set([access.userId, ...rows.map((r) => r.userId)])];
      }
      return [access.userId];
    }

    switch (level) {
      case "TEAM": {
        // Direct reports + self, not the whole tree.
        const reports = await this.prisma.employee.findMany({
          where: { companyId: access.companyId, deletedAt: null, managerId: me.id },
          select: { userId: true },
        });
        return [...new Set([access.userId, ...reports.map((r) => r.userId)])];
      }
      case "DEPARTMENT": {
        if (!me.departmentId) return [access.userId];
        const peers = await this.prisma.employee.findMany({
          where: {
            companyId: access.companyId,
            deletedAt: null,
            departmentId: me.departmentId,
            id: { not: me.id },
          },
          select: { userId: true },
        });
        return [...new Set([access.userId, ...peers.map((p) => p.userId)])];
      }
      case "BRANCH": {
        const branchIds = new Set<string>();
        const membership = await this.prisma.companyMembership.findUnique({
          where: { id: access.membershipId },
          select: { branchId: true },
        });
        if (membership?.branchId) branchIds.add(membership.branchId);
        for (const b of access.branchIds) branchIds.add(b);
        if (branchIds.size === 0) return [access.userId];
        const rows = await this.prisma.employee.findMany({
          where: { companyId: access.companyId, deletedAt: null, branchId: { in: [...branchIds] } },
          select: { userId: true },
        });
        return [...new Set([access.userId, ...rows.map((r) => r.userId)])];
      }
      default:
        return [access.userId];
    }
  }

  /** Build a nested Prisma filter from a dotted owner path, e.g. "employee.userId". */
  private nested(path: string, value: unknown): Record<string, any> {
    const segments = path.split(".");
    const build = (idx: number): any => {
      if (idx === segments.length - 1) return { [segments[idx]]: { in: value as string[] } };
      return { [segments[idx]]: build(idx + 1) };
    };
    return build(0);
  }

  /**
   * A Prisma `where` fragment for `resource` restricted to `ownerPath` (the
   * dotted path from the record to the User id, e.g. "employee.userId" or
   * "userId"). Returns null when the effective level is COMPANY (no extra filter).
   */
  async where(
    access: AccessContext,
    resource: string,
    ownerPath: string,
  ): Promise<Record<string, any> | null> {
    const level = this.level(access, resource);
    if (level === "COMPANY") return null;
    const ids = await this.visibleUserIds(access, level);
    if (ids === null) return null;
    if (ids.length === 0) return this.nested(ownerPath, []);
    return this.nested(ownerPath, ids);
  }

  /** Convenience: combine the tenant filter with a scope fragment. */
  async scopedWhere(
    access: AccessContext,
    resource: string,
    ownerPath: string,
    base: Record<string, any> = {},
  ): Promise<Record<string, any>> {
    const scope = await this.where(access, resource, ownerPath);
    return scope ? { AND: [base, scope] } : base;
  }

  /**
   * Assert that a reassignment stays inside the actor's scope. The target
   * employee must already be visible, and any change to branch, department or
   * country must land inside the same scope (a BRANCH manager cannot move a
   * report to another branch, a DEPARTMENT manager cannot move them out of the
   * department, and so on).
   */
  async assertEmployeeMoveInScope(
    access: AccessContext,
    employee: { userId: string; branchId: string | null; departmentId: string | null; country: string | null },
    destination: { branchId?: string | null; departmentId?: string | null; country?: string | null },
  ): Promise<void> {
    await this.assertInScope(access, "people.employees", "userId", employee.userId);

    const level = this.level(access, "people.employees");
    if (level === "COMPANY") return;

    const nextBranch = destination.branchId === undefined ? employee.branchId : destination.branchId;
    const nextDepartment =
      destination.departmentId === undefined ? employee.departmentId : destination.departmentId;
    const nextCountry = destination.country === undefined ? employee.country : destination.country;

    if (
      nextBranch === employee.branchId &&
      nextDepartment === employee.departmentId &&
      nextCountry === employee.country
    ) {
      return;
    }

    const allowed = await this.allowedLocations(access);
    if (!allowed) return;
    if (nextBranch !== null && allowed.branchIds && !allowed.branchIds.includes(nextBranch)) {
      throw new NotFoundException("Record not found or not available to you");
    }
    if (nextDepartment !== null && allowed.departmentIds && !allowed.departmentIds.includes(nextDepartment)) {
      throw new NotFoundException("Record not found or not available to you");
    }
    if (nextCountry !== null && allowed.country && allowed.country !== nextCountry) {
      throw new NotFoundException("Record not found or not available to you");
    }
  }

  /** Location sets the actor may write into for people.employees. null = whole company. */
  private async allowedLocations(
    access: AccessContext,
    resource = "people.employees",
  ): Promise<{ branchIds: string[] | null; departmentIds: string[] | null; country: string | null } | null> {
    const level = this.level(access, resource);
    if (level === "COMPANY") return null;

    const me = await this.prisma.employee.findFirst({
      where: { userId: access.userId, companyId: access.companyId, deletedAt: null },
      select: { id: true, branchId: true, departmentId: true, country: true },
    });

    if (level === "BRANCH") {
      const branchIds = new Set<string>();
      const membership = await this.prisma.companyMembership.findUnique({
        where: { id: access.membershipId },
        select: { branchId: true },
      });
      if (membership?.branchId) branchIds.add(membership.branchId);
      for (const b of access.branchIds) branchIds.add(b);
      const branches = [...branchIds];
      const departments = branches.length
        ? await this.prisma.department.findMany({
            where: { companyId: access.companyId, deletedAt: null, branchId: { in: branches } },
            select: { id: true },
          })
        : [];
      return {
        branchIds: branches,
        departmentIds: departments.map((d) => d.id),
        country: me?.country ?? null,
      };
    }

    if (level === "DEPARTMENT") {
      if (!me?.departmentId) return { branchIds: [], departmentIds: [], country: me?.country ?? null };
      const department = await this.prisma.department.findFirst({
        where: { id: me.departmentId, companyId: access.companyId, deletedAt: null },
        select: { branchId: true },
      });
      return {
        branchIds: department?.branchId ? [department.branchId] : [],
        departmentIds: [me.departmentId],
        country: me?.country ?? null,
      };
    }

    if (level === "TEAM") {
      const reports = await this.prisma.employee.findMany({
        where: { companyId: access.companyId, deletedAt: null, managerId: me?.id ?? "__no_employee__" },
        select: { branchId: true, departmentId: true },
      });
      return {
        branchIds: [...new Set(reports.map((r) => r.branchId).filter((b): b is string => Boolean(b)))],
        departmentIds: [...new Set(reports.map((r) => r.departmentId).filter((d): d is string => Boolean(d)))],
        country: null,
      };
    }

    // OWN
    return {
      branchIds: me?.branchId ? [me.branchId] : [],
      departmentIds: me?.departmentId ? [me.departmentId] : [],
      country: me?.country ?? null,
    };
  }

  /**
   * Assert a destination location (branch/department/country) is inside the
   * actor's people.employees scope. Used when creating a new employee, who has
   * no existing row to assert against.
   */
  async assertLocationInScope(
    access: AccessContext,
    location: { branchId?: string | null; departmentId?: string | null; country?: string | null },
    resource = "people.employees",
  ): Promise<void> {
    const allowed = await this.allowedLocations(access, resource);
    if (!allowed) return;
    if (location.branchId !== null && location.branchId !== undefined && allowed.branchIds && !allowed.branchIds.includes(location.branchId)) {
      throw new NotFoundException("Record not found or not available to you");
    }
    if (
      location.departmentId !== null &&
      location.departmentId !== undefined &&
      allowed.departmentIds &&
      !allowed.departmentIds.includes(location.departmentId)
    ) {
      throw new NotFoundException("Record not found or not available to you");
    }
    if (location.country !== null && location.country !== undefined && allowed.country && allowed.country !== location.country) {
      throw new NotFoundException("Record not found or not available to you");
    }
  }

  /**
   * Assert a create/reassignment lands inside the scope. Throws NotFoundException
   * (404) when the target employee/owner is outside the acting member's scope.
   */
  async assertInScope(
    access: AccessContext,
    resource: string,
    ownerPath: string,
    targetUserId: string,
  ): Promise<void> {
    const level = this.level(access, resource);
    if (level === "COMPANY") return;
    const ids = await this.visibleUserIds(access, level);
    if (ids === null) return;
    if (!ids.includes(targetUserId)) {
      throw new NotFoundException("Record not found or not available to you");
    }
  }
}
