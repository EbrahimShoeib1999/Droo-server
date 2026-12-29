import { createHash } from "node:crypto";
import { Injectable, ForbiddenException } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { manifestChecksum } from "../permissions/manifest.js";
import { effectivePermissions } from "./effective-permissions.js";
import { SCOPE_CATALOG, ScopeLevel } from "./scope-catalog.js";

export interface AccessContext {
  userId: string;
  companyId: string;
  membershipId: string;
  isOwner: boolean;
  role: { kind: "system" | "custom"; slug: string; customRoleId: string | null };
  permissions: ReadonlySet<string>;
  scopes: Readonly<Record<string, ScopeLevel>>;
  branchIds: readonly string[];
  version: string;
}

@Injectable()
export class AuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  /** One query: membership, company, custom role with permissions and scopes, branch access. */
  async load(userId: string): Promise<AccessContext> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const row: any = await this.prisma.companyMembership.findUnique({
      where: { userId },
      include: {
        company: { select: { id: true, ownerId: true } },
        customRole: {
          include: {
            permissions: { select: { atom: true } },
            scopes: { select: { resource: true, level: true } },
          },
        },
        branchAccess: { select: { branchId: true } },
      },
    });

    if (!row) {
      throw new ForbiddenException({
        message: "Account has no company membership",
        code: "INSUFFICIENT_PERMISSION",
      });
    }

    const company = row.company;
    const isOwner = Boolean(company && company.ownerId === row.userId);
    const customRole = row.customRole;
    const hasCustomRole = Boolean(row.customRoleId);
    const validCustomRole = Boolean(customRole && !customRole.deletedAt);
    const roleKind = hasCustomRole ? "custom" : "system";

    const permissions =
      hasCustomRole && !validCustomRole
        ? new Set<string>()
        : effectivePermissions({
            role: row.role,
            customRole: validCustomRole ? customRole : null,
            customPermissions: row.customPermissions ?? [],
            customPermissionDenials: row.customPermissionDenials ?? [],
            portalAccess: row.portalAccess,
            portalSubRoles: row.portalSubRoles,
          });

    const scopes: Record<string, ScopeLevel> = {};
    if (validCustomRole) {
      const explicit = new Map(
        (customRole.scopes as { resource: string; level: string }[]).map((s) => [
          s.resource,
          s.level as ScopeLevel,
        ]),
      );
      for (const resource of Object.keys(SCOPE_CATALOG)) {
        scopes[resource] = explicit.get(resource) ?? "OWN";
      }
    } else if (hasCustomRole) {
      for (const resource of Object.keys(SCOPE_CATALOG)) scopes[resource] = "OWN";
    } else {
      const roleLookup = (row.role as string).toLowerCase();
      for (const [resource, entry] of Object.entries(SCOPE_CATALOG)) {
        scopes[resource] =
          (entry.defaults as Record<string, ScopeLevel>)[roleLookup] ?? "COMPANY";
      }
    }

    const branchIds = (row.branchAccess ?? []).map((b: any) => b.branchId);
    const material = [
      row.updatedAt?.toString() ?? "",
      customRole?.version?.toString() ?? "",
      branchIds.join(","),
      manifestChecksum(),
    ].join("|");
    const version = createHash("sha256").update(material).digest("hex").slice(0, 16);

    return {
      userId: row.userId,
      companyId: row.companyId,
      membershipId: row.id,
      isOwner,
      role: { kind: roleKind, slug: row.role, customRoleId: row.customRoleId ?? null },
      permissions,
      scopes,
      branchIds,
      version,
    };
  }
}
