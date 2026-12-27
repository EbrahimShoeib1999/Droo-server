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
