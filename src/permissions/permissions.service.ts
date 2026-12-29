import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { MembershipChangesService } from "../authorization/membership-changes.service.js";
import { AuthorizationService } from "../authorization/authorization.service.js";
import { RoleSlug, MembershipStatus } from "@prisma/client";
import { SCOPE_CATALOG, ScopeLevel } from "../authorization/scope-catalog.js";
import { DEPRECATED_ATOMS, PERMISSION_ATOMS } from "./manifest.js";
import { PermissionAtom } from "./manifest.js";

export const ALL_ROLE_SLUGS: RoleSlug[] = [
  RoleSlug.PLATFORM_ADMIN,
  RoleSlug.SUPER_ADMIN,
  RoleSlug.ADMIN,
  RoleSlug.MANAGER,
  RoleSlug.GLOBAL_HR_MANAGER,
  RoleSlug.EMPLOYEE,
  RoleSlug.VIEWER,
];

/** Roles present in the schema enum are system-managed and immutable. */
export const SYSTEM_ROLES: RoleSlug[] = ALL_ROLE_SLUGS;

function isSystemRole(value: string): value is RoleSlug {
  return SYSTEM_ROLES.includes(value as RoleSlug);
}

type CustomRoleInput = {
  nameAr?: string;
  nameEn?: string;
  description?: string;
  permissions?: string[];
  scopes?: Array<{ resource: string; level: string }>;
};

const SCOPE_LEVELS: readonly ScopeLevel[] = [
  "OWN",
  "TEAM",
  "DEPARTMENT",
  "BRANCH",
  "COUNTRY",
  "COMPANY",
];

@Injectable()
export class PermissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional()
    private readonly memberships: MembershipChangesService = new MembershipChangesService(prisma),
    @Optional() private readonly authz?: AuthorizationService,
  ) {}

  // C1 — list all permission atoms
  async listPermissions() {
    const permissions = await this.prisma.permission.findMany({
      select: { atom: true },
      orderBy: { atom: "asc" },
    });
    // A switch nobody can honour is worse than a shorter list: atoms with no
    // route behind them are not offered to the roles screen.
    const atoms = permissions.map((p) => p.atom).filter((atom) => !DEPRECATED_ATOMS.includes(atom));
    return {
      atoms,
      count: atoms.length,
      deprecated: [...DEPRECATED_ATOMS],
      scopes: Object.values(SCOPE_CATALOG).map(
        ({ resource, labelAr, labelEn, module, levels }) => ({
          resource,
          labelAr,
          labelEn,
          module,
          levels,
        }),
      ),
    };
  }

  // C2 — permissions granted to a role
  async rolePermissions(role: RoleSlug) {
    const grants = await this.prisma.rolePermission.findMany({
      where: { role },
      include: { permission: true },
      orderBy: { atom: "asc" },
    });
    return {
      role,
      permissions: grants.map((g) => g.permission.atom),
      count: grants.length,
    };
  }

  // C4/C6 guard — system-managed roles are immutable
  private ensureMutableRole(role: RoleSlug): void {
    if (isSystemRole(role)) {
      throw new ForbiddenException(`System-managed role "${role}" permissions are immutable`);
    }
  }

  private normalizeAtoms(atoms: readonly string[] = []): string[] {
    const invalid = atoms.filter((atom) => !PERMISSION_ATOMS.includes(atom as PermissionAtom));
    if (invalid.length) {
      throw new BadRequestException(`Unknown permission atoms: ${[...new Set(invalid)].join(", ")}`);
    }
    return [...new Set(atoms)];
  }

  private normalizeScopes(
    scopes: readonly { resource: string; level: string }[] = [],
  ): Array<{ resource: string; level: ScopeLevel }> {
    const normalized = new Map<string, ScopeLevel>();
    for (const scope of scopes) {
      const resource = SCOPE_CATALOG[scope.resource];
      if (!resource || !SCOPE_LEVELS.includes(scope.level as ScopeLevel)) {
        throw new BadRequestException(`Invalid scope: ${scope.resource}=${scope.level}`);
      }
      if (scope.level !== "COUNTRY" && !resource.levels.includes(scope.level as ScopeLevel)) {
        throw new BadRequestException(`Scope ${scope.level} is not supported for ${scope.resource}`);
      }
      normalized.set(scope.resource, scope.level as ScopeLevel);
    }
    return [...normalized].map(([resource, level]) => ({ resource, level }));
  }

  private async actorAccess(companyId: string, actorId: string) {
    if (!this.authz) {
      throw new ForbiddenException("Authorization context is unavailable");
    }
    const membership = await this.prisma.companyMembership.findUnique({ where: { userId: actorId } });
    if (
      !membership ||
      membership.companyId !== companyId ||
      membership.status !== MembershipStatus.ACTIVE
    ) {
      throw new ForbiddenException("Active company membership required");
    }
    const access = await this.authz.load(actorId);
    if (access.companyId !== companyId || !access.permissions.has("users.manage_roles")) {
      throw new ForbiddenException("Role management permission required");
    }
    return access;
  }

  private assertCanConfigureRole(
    actorScopes: Readonly<Record<string, ScopeLevel>>,
    atoms: readonly string[],
    scopes: readonly { resource: string; level: ScopeLevel }[],
    actorPermissions: ReadonlySet<string>,
  ): void {
    const unheld = atoms.filter((atom) => !actorPermissions.has(atom));
    if (unheld.length) {
      throw new ForbiddenException({
        message: "You cannot assign permissions you do not hold",
        code: "ASSIGNMENT_NOT_ALLOWED",
      });
    }
    const mayDelegate = (actor: ScopeLevel, assigned: ScopeLevel): boolean => {
      if (actor === "COMPANY" || actor === assigned) return true;
      if (actor === "COUNTRY") return ["BRANCH", "DEPARTMENT", "TEAM", "OWN"].includes(assigned);
      if (actor === "BRANCH" || actor === "DEPARTMENT") return ["TEAM", "OWN"].includes(assigned);
      if (actor === "TEAM") return assigned === "OWN";
      return false;
    };
    const tooBroad = scopes.some(
      ({ resource, level }) => !mayDelegate(actorScopes[resource] ?? "OWN", level),
    );
    if (tooBroad) {
      throw new ForbiddenException({
        message: "You cannot assign a scope broader than your own",
        code: "ASSIGNMENT_NOT_ALLOWED",
      });
    }
  }

  private async customRole(companyId: string, roleId: string) {
    const role = await this.prisma.companyRole.findFirst({
      where: { id: roleId, companyId, deletedAt: null },
      include: {
        permissions: { select: { atom: true } },
        scopes: { select: { resource: true, level: true } },
      },
    });
    if (!role) throw new NotFoundException("Custom role not found");
    return role;
  }

  async listCustomRoles(companyId: string) {
    return this.prisma.companyRole.findMany({
      where: { companyId, deletedAt: null },
      include: {
        permissions: { select: { atom: true } },
        scopes: { select: { resource: true, level: true } },
      },
      orderBy: [{ nameEn: "asc" }, { id: "asc" }],
    });
  }

  async getCustomRole(companyId: string, roleId: string) {
    return this.customRole(companyId, roleId);
  }

  async createCustomRole(companyId: string, actorId: string, input: CustomRoleInput) {
    const actor = await this.actorAccess(companyId, actorId);
    const atoms = this.normalizeAtoms(input.permissions);
    const scopes = this.normalizeScopes(input.scopes);
    this.assertCanConfigureRole(actor.scopes, atoms, scopes, actor.permissions);

    const role = await this.prisma.companyRole.create({
      data: {
        companyId,
        nameAr: input.nameAr!,
        nameEn: input.nameEn!,
        description: input.description ?? "",
        createdByUserId: actorId,
        updatedByUserId: actorId,
        permissions: { create: atoms.map((atom) => ({ atom })) },
        scopes: { create: scopes },
      } as any,
      include: {
        permissions: { select: { atom: true } },
        scopes: { select: { resource: true, level: true } },
      },
    });
    await this.auditService.record(companyId, actorId, {
      action: "COMPANY_ROLE_CREATED",
      resourceType: "CompanyRole",
      resourceId: role.id,
      after: { nameAr: role.nameAr, nameEn: role.nameEn, permissions: atoms, scopes },
    });
    return role;
  }

  async updateCustomRole(
    companyId: string,
    actorId: string,
    roleId: string,
    input: CustomRoleInput,
  ) {
    const actor = await this.actorAccess(companyId, actorId);
    const before = await this.customRole(companyId, roleId);
    const atoms =
      input.permissions === undefined
        ? before.permissions.map((permission: { atom: string }) => permission.atom)
        : this.normalizeAtoms(input.permissions);
    const scopes =
      input.scopes === undefined
        ? before.scopes.map((scope: { resource: string; level: string }) => ({
            resource: scope.resource,
            level: scope.level as ScopeLevel,
          }))
        : this.normalizeScopes(input.scopes);
    this.assertCanConfigureRole(actor.scopes, atoms, scopes, actor.permissions);

    const role = await this.prisma.$transaction(async (tx: any) => {
      await tx.companyRole.update({
        where: { id: roleId },
        data: {
          ...(input.nameAr === undefined ? {} : { nameAr: input.nameAr }),
          ...(input.nameEn === undefined ? {} : { nameEn: input.nameEn }),
          ...(input.description === undefined ? {} : { description: input.description }),
          updatedByUserId: actorId,
          version: { increment: 1 },
        },
      });
      if (input.permissions !== undefined) {
        await tx.companyRolePermission.deleteMany({ where: { roleId } });
        if (atoms.length) {
          await tx.companyRolePermission.createMany({ data: atoms.map((atom) => ({ roleId, atom })) });
        }
      }
      if (input.scopes !== undefined) {
        await tx.companyRoleScope.deleteMany({ where: { roleId } });
        if (scopes.length) {
          await tx.companyRoleScope.createMany({ data: scopes.map((scope) => ({ roleId, ...scope })) });
        }
      }
      return tx.companyRole.findFirst({
        where: { id: roleId, companyId, deletedAt: null },
        include: {
          permissions: { select: { atom: true } },
          scopes: { select: { resource: true, level: true } },
        },
      });
    });
    await this.auditService.record(companyId, actorId, {
      action: "COMPANY_ROLE_UPDATED",
      resourceType: "CompanyRole",
      resourceId: roleId,
      before: {
        nameAr: before.nameAr,
        nameEn: before.nameEn,
        description: before.description,
        permissions: before.permissions.map((permission: { atom: string }) => permission.atom),
        scopes: before.scopes,
      },
      after: { nameAr: role.nameAr, nameEn: role.nameEn, permissions: atoms, scopes },
    });
    return role;
  }

  async deleteCustomRole(companyId: string, actorId: string, roleId: string) {
    await this.actorAccess(companyId, actorId);
    const role = await this.customRole(companyId, roleId);
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { ownerId: true },
    });
    const affected = await this.prisma.$transaction(async (tx: any) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "CompanyMembership"
        WHERE "companyId" = ${companyId} AND "customRoleId" = ${roleId}
        ORDER BY "id"
        FOR UPDATE
      `;
      const members = await tx.companyMembership.findMany({
        where: { companyId, customRoleId: roleId },
        select: { id: true, userId: true, role: true, customRoleId: true },
      });
      await tx.companyMembership.updateMany({
        where: {
          companyId,
          customRoleId: roleId,
          ...(company?.ownerId ? { userId: { not: company.ownerId } } : {}),
        },
        data: { customRoleId: null, role: RoleSlug.VIEWER },
      });
      await tx.companyRole.update({
        where: { id: roleId },
        data: { deletedAt: new Date(), updatedByUserId: actorId, version: { increment: 1 } },
      });
      return members.filter((member: { userId: string }) => member.userId !== company?.ownerId);
    });
    for (const member of affected) {
      await this.auditService.record(companyId, actorId, {
        action: "MEMBER_CUSTOM_ROLE_REMOVED",
        resourceType: "CompanyMembership",
        resourceId: member.userId,
        before: { role: member.role, customRoleId: roleId },
        after: { role: RoleSlug.VIEWER, customRoleId: null },
      });
    }
    await this.auditService.record(companyId, actorId, {
      action: "COMPANY_ROLE_DELETED",
      resourceType: "CompanyRole",
      resourceId: roleId,
      before: { nameAr: role.nameAr, nameEn: role.nameEn },
    });
    return { id: roleId, deleted: true };
  }

  async assignCustomRole(
    companyId: string,
    actorId: string,
    targetUserId: string,
    roleId: string | null,
  ) {
    const actor = await this.actorAccess(companyId, actorId);
    const role = roleId ? await this.customRole(companyId, roleId) : null;
    if (role) {
      const atoms = role.permissions.map((permission: { atom: string }) => permission.atom);
      const scopes = role.scopes.map((scope: { resource: string; level: string }) => ({
        resource: scope.resource,
        level: scope.level as ScopeLevel,
      }));
      this.assertCanConfigureRole(actor.scopes, atoms, scopes, actor.permissions);
    }
    const { result, before } = await this.memberships.manage(
      companyId,
      actorId,
      targetUserId,
      {},
      async (tx, target) => {
        if (roleId) {
          const currentRole = await tx.companyRole.findFirst({
            where: { id: roleId, companyId, deletedAt: null },
            select: { id: true },
          });
          if (!currentRole) throw new NotFoundException("Custom role not found");
        }
        const existing = await tx.companyMembership.findUnique({
          where: { id: target.membershipId },
          select: { customRoleId: true },
        });
        if ((existing as any)?.customRoleId === roleId) {
          return { changed: false, previousRoleId: roleId };
        }
        await tx.companyMembership.update({
          where: { id: target.membershipId },
          data: {
            customRoleId: roleId,
            ...(roleId === null ? { role: RoleSlug.VIEWER } : {}),
          } as any,
        });
        return {
          changed: true,
          previousRoleId: (existing as any)?.customRoleId ?? null,
          nextSystemRole: roleId === null ? RoleSlug.VIEWER : target.role,
        };
      },
    );
    if (result.changed) {
      await this.auditService.record(companyId, actorId, {
        action: "MEMBER_CUSTOM_ROLE_UPDATED",
        resourceType: "CompanyMembership",
        resourceId: targetUserId,
        before: { role: before.role, customRoleId: result.previousRoleId },
        after: { role: result.nextSystemRole ?? before.role, customRoleId: roleId },
      });
    }
    return { userId: targetUserId, customRoleId: roleId, changed: result.changed };
  }

  async updateMemberPermissions(
    companyId: string,
    actorId: string,
    targetUserId: string,
    input: { grants?: string[]; denials?: string[] },
  ) {
    const actor = await this.actorAccess(companyId, actorId);
    if (input.grants === undefined && input.denials === undefined) {
      throw new BadRequestException("Provide grants, denials, or both");
    }
    const grants = input.grants === undefined ? undefined : this.normalizeAtoms(input.grants);
    const denials = input.denials === undefined ? undefined : this.normalizeAtoms(input.denials);
    if (grants) {
      const unheld = grants.filter((atom) => !actor.permissions.has(atom));
      if (unheld.length) {
        throw new ForbiddenException({
          message: "You cannot grant permissions you do not hold",
          code: "ASSIGNMENT_NOT_ALLOWED",
        });
      }
    }
    const { result } = await this.memberships.manage(
      companyId,
      actorId,
      targetUserId,
      {},
      async (tx, target) => {
        const current: any = await tx.companyMembership.findUnique({
          where: { id: target.membershipId },
          select: { customPermissions: true, customPermissionDenials: true } as any,
        } as any);
        const beforeGrants = current?.customPermissions ?? [];
        const beforeDenials = current?.customPermissionDenials ?? [];
        const afterGrants = grants ?? beforeGrants;
        const afterDenials = denials ?? beforeDenials;
        await tx.companyMembership.update({
          where: { id: target.membershipId },
          data: {
            customPermissions: afterGrants,
            customPermissionDenials: afterDenials,
          } as any,
        });
        return {
          changed:
            JSON.stringify(beforeGrants) !== JSON.stringify(afterGrants) ||
            JSON.stringify(beforeDenials) !== JSON.stringify(afterDenials),
          beforeGrants,
          beforeDenials,
          afterGrants,
          afterDenials,
        };
      },
    );
    if (result.changed) {
      await this.auditService.record(companyId, actorId, {
        action: "MEMBER_PERMISSIONS_UPDATED",
        resourceType: "CompanyMembership",
        resourceId: targetUserId,
        before: { grants: result.beforeGrants, denials: result.beforeDenials },
        after: { grants: result.afterGrants, denials: result.afterDenials },
      });
    }
    return {
      userId: targetUserId,
      grants: result.afterGrants,
      denials: result.afterDenials,
    };
  }

  // C4 — update role (protected: system roles cannot be changed)
  async updateRole(companyId: string, actorId: string, role: RoleSlug) {
    this.ensureMutableRole(role);
    throw new ForbiddenException(`System-managed role "${role}" cannot be updated`);
  }

  // C6 — assign permissions to a role (protected: system roles rejected)
  async assignRolePermissions(
    companyId: string,
    actorId: string,
    role: RoleSlug,
    atoms: string[],
  ) {
    this.ensureMutableRole(role);
    const invalid = atoms.filter((a) => !PERMISSION_ATOMS.includes(a as PermissionAtom));
    if (invalid.length) {
      throw new BadRequestException(`Unknown permission atoms: ${invalid.join(", ")}`);
    }
    const unique = [...new Set(atoms)];
    await this.prisma.rolePermission.createMany({
      data: unique.map((atom) => ({ role, atom })),
      skipDuplicates: true,
    });
    await this.auditService.record(companyId, actorId, {
      action: "ROLE_PERMISSIONS_ASSIGNED",
      resourceType: "Role",
      resourceId: role,
      after: { role, atoms: unique },
    });
    return this.rolePermissions(role);
  }

  // C6 — remove a permission from a role (protected: system roles rejected)
  async removeRolePermission(companyId: string, actorId: string, role: RoleSlug, atom: string) {
    this.ensureMutableRole(role);
    if (!PERMISSION_ATOMS.includes(atom as PermissionAtom)) {
      throw new BadRequestException(`Unknown permission atom: ${atom}`);
    }
    const existing = await this.prisma.rolePermission.findUnique({ where: { role_atom: { role, atom } } });
    if (!existing) {
      throw new NotFoundException(`Role "${role}" has no permission "${atom}"`);
    }
    await this.prisma.rolePermission.delete({ where: { role_atom: { role, atom } } });
    await this.auditService.record(companyId, actorId, {
      action: "ROLE_PERMISSION_REMOVED",
      resourceType: "Role",
      resourceId: role,
      before: { role, atom },
    });
    return { role, atom, removed: true };
  }

  // C7 — assign/change a member's role (tenant-scoped, anti-escalation, audited)
  async changeMemberRole(
    companyId: string,
    actorId: string,
    targetUserId: string,
    newRole: string,
  ) {
    // Tenant scope: the target must belong to the caller's company.
    const target = await this.prisma.companyMembership.findUnique({ where: { userId: targetUserId } });
    if (!target) {
      throw new NotFoundException("Target user has no company membership");
    }
    if (target.companyId !== companyId) {
      throw new ForbiddenException("Cannot change the role of a member of another company");
    }
    if (target.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException("Target membership is not active");
    }

    const { role, previousRole, changed } = await this.memberships.changeRole(
      companyId,
      actorId,
      targetUserId,
      newRole,
    );

    if (changed) {
      await this.auditService.record(companyId, actorId, {
        action: "MEMBER_ROLE_UPDATED",
        resourceType: "CompanyMembership",
        resourceId: targetUserId,
        before: { role: previousRole, companyId },
        after: { role, companyId },
      });
    }

    return { userId: targetUserId, role, previousRole };
  }

  // C8 — effective permissions for a user (role grants + custom grants + plan entitlements)
  async effectivePermissions(companyId: string, actorId: string, targetUserId: string) {
    const isSelf = targetUserId === actorId;
    const target = await this.prisma.companyMembership.findUnique({ where: { userId: targetUserId } });
    if (!target) {
      throw new NotFoundException("Target user has no company membership");
    }
    if (!isSelf && target.companyId !== companyId) {
      throw new ForbiddenException("Cannot inspect effective permissions of a member of another company");
    }

    // Phase 2: effective permissions come from the resolver (custom roles count).
    let rolePermissions: string[];
    let customPermissions = (target.customPermissions ?? []) as string[];
    const customPermissionDenials = ((target as any).customPermissionDenials ?? []) as string[];
    if (this.authz) {
      const access = await this.authz.load(targetUserId);
      rolePermissions = Array.from(access.permissions);
    } else {
      const grants = await this.prisma.rolePermission.findMany({
        where: { role: target.role },
        include: { permission: true },
      });
      rolePermissions = grants.map((g) => g.permission.atom);
    }

    const company = await this.prisma.company.findUnique({
      where: { id: target.companyId },
      include: {
        companyModules: true,
        subscription: { include: { plan: { include: { entitlements: true } } } },
      },
    });

    return {
      userId: targetUserId,
      companyId: target.companyId,
      role: target.role,
      status: target.status,
      permissions: this.authz
        ? rolePermissions
        : [...new Set([...rolePermissions, ...customPermissions])].filter(
            (atom) => !customPermissionDenials.includes(atom),
          ),
      rolePermissions,
      customPermissions,
      customPermissionDenials,
      modules: (company?.companyModules ?? []).map((m) => ({ key: m.moduleKey, isEnabled: m.isEnabled })),
      planEntitlements: company?.subscription?.plan?.entitlements.map((e) => ({
        moduleKey: e.moduleKey,
        isIncluded: e.isIncluded,
      })) ?? [],
    };
  }

  // C9 — validate that a company-scoped role/permission cannot reach another company
  async validateScope(
    companyId: string,
    actorId: string,
    targetUserId: string,
    permissionAtom?: string,
  ) {
    const target = await this.prisma.companyMembership.findUnique({ where: { userId: targetUserId } });
    if (!target) {
      throw new NotFoundException("Target user has no company membership");
    }

    const sameCompany = target.companyId === companyId;
    let hasPermission: boolean | undefined;
    if (permissionAtom) {
      if (this.authz) {
        const access = await this.authz.load(targetUserId);
        hasPermission = access.permissions.has(permissionAtom);
      } else {
        const grant = await this.prisma.rolePermission.findFirst({
          where: { role: target.role, atom: permissionAtom },
        });
        hasPermission = !!grant;
      }
    }

    const valid = sameCompany && (permissionAtom ? hasPermission : true);
    return {
      valid,
      scope: "company",
      actorCompanyId: companyId,
      targetCompanyId: target.companyId,
      targetUserId,
      targetRole: target.role,
      sameCompany,
      hasPermission,
      reason: valid
        ? undefined
        : !sameCompany
          ? "Target is outside the actor's company"
          : `Target lacks permission "${permissionAtom}"`,
    };
  }
}
