import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { MembershipStatus, Prisma, RoleSlug } from "@prisma/client";
import { PERMISSION_ATOMS } from "../permissions/manifest.js";
import { effectivePermissions } from "./effective-permissions.js";

/** Roles a company member can hold. PLATFORM_ADMIN is never one of them. */
export const COMPANY_ROLES: RoleSlug[] = [
  RoleSlug.SUPER_ADMIN,
  RoleSlug.ADMIN,
  RoleSlug.MANAGER,
  RoleSlug.GLOBAL_HR_MANAGER,
  RoleSlug.EMPLOYEE,
  RoleSlug.VIEWER,
];

const ADMIN_ROLES: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];

/** What `people.manage_employees` alone may hire. */
const BASIC_HIRE_ROLES: RoleSlug[] = [RoleSlug.EMPLOYEE, RoleSlug.VIEWER];

const ASSIGNABLE_BY: Partial<Record<RoleSlug, RoleSlug[]>> = {
  [RoleSlug.SUPER_ADMIN]: COMPANY_ROLES,
  [RoleSlug.ADMIN]: COMPANY_ROLES.filter((role) => role !== RoleSlug.SUPER_ADMIN),
  [RoleSlug.GLOBAL_HR_MANAGER]: [RoleSlug.EMPLOYEE, RoleSlug.VIEWER],
};

export interface PolicyMember {
  membershipId: string;
  userId: string;
  role: RoleSlug;
  status: MembershipStatus;
  isOwner: boolean;
  customPermissions: string[];
  customPermissionDenials: string[];
  customRoleId: string | null;
  customRole: { permissions: ReadonlyArray<{ atom: string }> } | null;
  portalAccess: unknown;
  portalSubRoles: unknown;
}

/** What is about to happen to a member. An empty change touches no admin rights. */
export interface MembershipChange {
  role?: RoleSlug;
  status?: MembershipStatus;
}

type Db = Prisma.TransactionClient;

/** One refusal for every broken ceiling, so it never hints at the target's role. */
function notAllowed(): ForbiddenException {
  return new ForbiddenException({
    message: "You are not allowed to make this change to this member",
    code: "ASSIGNMENT_NOT_ALLOWED",
  });
}

function ownerProtected(): ConflictException {
  return new ConflictException({
    message: "Transfer company ownership before changing the owner's membership",
    code: "OWNER_PROTECTED",
  });
}

function isAdminRole(role: RoleSlug): boolean {
  return ADMIN_ROLES.includes(role);
}

/**
 * The assignment ceiling: who may give which role or permission to whom. Every
 * path that creates or changes a membership goes through it, inside the same
 * transaction as the write. It keeps no state; the database client is passed in.
 */
@Injectable()
export class RoleAssignmentPolicy {
  parseCompanyRole(role: unknown): RoleSlug {
    if (!COMPANY_ROLES.includes(role as RoleSlug)) {
      throw new BadRequestException("Invalid role");
    }
    return role as RoleSlug;
  }

  /** The actor must be an active member of the company at the time of the write. */
  async loadActor(db: Db, companyId: string, actorId: string): Promise<PolicyMember> {
    const actor = await this.loadMember(db, companyId, actorId);
    if (!actor || actor.status !== MembershipStatus.ACTIVE) throw notAllowed();
    return actor;
  }

  /** Null when the user is not in this company; callers answer 404. */
  async loadMember(db: Db, companyId: string, userId: string): Promise<PolicyMember | null> {
    const row: any = await db.companyMembership.findUnique({ where: { userId } });
    if (!row || row.companyId !== companyId) return null;
    const company = await db.company.findUnique({
      where: { id: companyId },
      select: { ownerId: true },
    });
    const customRole = row.customRoleId
      ? await db.companyRole.findFirst({
          where: { id: row.customRoleId, companyId, deletedAt: null },
          select: { permissions: { select: { atom: true } } },
        })
      : null;
    return {
      membershipId: row.id,
      userId,
      role: row.role,
      status: row.status,
      isOwner: company?.ownerId === userId,
      customPermissions: row.customPermissions ?? [],
      customPermissionDenials: row.customPermissionDenials ?? [],
      customRoleId: row.customRoleId ?? null,
      customRole,
      portalAccess: row.portalAccess,
      portalSubRoles: row.portalSubRoles,
    };
  }

  /** The same permissions PermissionsGuard would compute for this member. */
  async permissionsOf(_db: Db, member: PolicyMember): Promise<Set<string>> {
    return this.permissionsFor(member);
  }

  private canAssign(actor: PolicyMember, role: RoleSlug): boolean {
    const allowed = actor.isOwner ? COMPANY_ROLES : (ASSIGNABLE_BY[actor.role] ?? []);
    if (!allowed.includes(role)) return false;
    const targetPermissions = effectivePermissions({
      role,
      customRole: null,
      customPermissions: [],
      portalAccess: null,
      portalSubRoles: null,
    });
    if ([...targetPermissions].some((atom) => actor.customPermissionDenials.includes(atom))) return false;
    if (actor.customRoleId) {
      const held = this.permissionsFor(actor);
      if ([...targetPermissions].some((atom) => !held.has(atom))) return false;
    }
    return true;
  }

  private permissionsFor(member: PolicyMember): Set<string> {
    if (member.customRoleId && !member.customRole) return new Set();
    return effectivePermissions({
      role: member.role,
      customRole: member.customRole,
      customPermissions: member.customPermissions,
      customPermissionDenials: member.customPermissionDenials,
      portalAccess: member.portalAccess,
      portalSubRoles: member.portalSubRoles,
    });
  }

  /** `target` is null when the membership does not exist yet (hire, invitation). */
  assertCanAssignRole(actor: PolicyMember, target: PolicyMember | null, newRole: string): void {
    const role = this.parseCompanyRole(newRole);
    if (target && target.userId === actor.userId) throw notAllowed();
    if (!this.canAssign(actor, role)) throw notAllowed();
    if (!target) return;
    if (!this.canAssign(actor, target.role)) throw notAllowed();
    this.assertOwnerKept(target, { role });
  }

  /** Status, removal, portals and individual permissions. */
  assertCanManageMember(actor: PolicyMember, target: PolicyMember): void {
    if (target.userId === actor.userId) throw notAllowed();
    if (!this.canAssign(actor, target.role)) throw notAllowed();
    if (target.isOwner) throw ownerProtected();
  }

  /** Every key must exist in the manifest and be held by the actor. */
  assertCanGrant(actorPermissions: ReadonlySet<string>, permissions: readonly string[]): void {
    const unknown = permissions.filter((key) => !(PERMISSION_ATOMS as readonly string[]).includes(key));
    if (unknown.length > 0) {
      throw new BadRequestException({
        message: `Unknown permission(s): ${unknown.join(", ")}`,
        code: "PERMISSION_NOT_ASSIGNABLE",
      });
    }
    if (permissions.some((key) => !actorPermissions.has(key))) throw notAllowed();
  }

  /** The owner may be promoted, never demoted, suspended or removed. */
  assertOwnerKept(target: PolicyMember, change: MembershipChange): void {
    if (!target.isOwner) return;
    const demoted =
      change.role !== undefined &&
      COMPANY_ROLES.indexOf(change.role) > COMPANY_ROLES.indexOf(target.role);
    const deactivated = change.status !== undefined && change.status !== MembershipStatus.ACTIVE;
    if (demoted || deactivated) throw ownerProtected();
  }

  /**
   * Hiring. `people.manage_employees` alone creates employees and viewers with
   * nothing extra. A higher role needs `users.manage_roles` and the ceiling.
   * Extra permissions also need `company.manage`, the permission that guards
   * PATCH /users/:id/custom-permissions, so hiring is not a way around it.
   */
  async assertCanHire(
    db: Db,
    companyId: string,
    actorId: string,
    role: RoleSlug,
    permissions: readonly string[],
  ): Promise<void> {
    if (BASIC_HIRE_ROLES.includes(role) && permissions.length === 0) return;
    const actor = await this.loadActor(db, companyId, actorId);
    const held = await this.permissionsOf(db, actor);
    if (!held.has("users.manage_roles")) throw notAllowed();
    this.assertCanAssignRole(actor, null, role);
    if (permissions.length === 0) return;
    if (!held.has("company.manage")) throw notAllowed();
    this.assertCanGrant(held, permissions);
  }

  /** Hiring someone whose membership is suspended or removed switches it back on. */
  async assertCanReactivateByHire(
    db: Db,
    companyId: string,
    actorId: string,
    target: PolicyMember,
  ): Promise<void> {
    const actor = await this.loadActor(db, companyId, actorId);
    const held = await this.permissionsOf(db, actor);
    const basic = BASIC_HIRE_ROLES.includes(target.role) && !target.isOwner;
    if (!basic) {
      if (!held.has("users.manage_roles")) throw notAllowed();
      this.assertCanManageMember(actor, target);
    }
    // The old individual grants come back to life with the membership.
    const revived = target.customPermissions.filter((key) => (PERMISSION_ATOMS as readonly string[]).includes(key));
    if (revived.some((key) => !held.has(key))) throw notAllowed();
  }

  /**
   * An invitation is a promise made by its sender. It is honoured only while the
   * sender is still allowed to make it; resending it makes the new sender vouch.
   *
   * A sender who holds a company role here is held to that role's ceiling. Platform
   * staff and invitations without a sender have no company role to measure, and are
   * honoured. A former member is neither: their invitations stop working.
   */
  async assertInvitationStillValid(
    db: Db,
    invitation: { companyId: string; invitedByUserId: string | null; role: string },
  ): Promise<void> {
    this.parseCompanyRole(invitation.role);
    const inviterId = invitation.invitedByUserId?.trim();
    if (!inviterId) return;
    const member = await this.loadMember(db, invitation.companyId, inviterId);
    if (member?.status === MembershipStatus.ACTIVE && COMPANY_ROLES.includes(member.role)) {
      this.assertCanAssignRole(member, null, invitation.role);
      return;
    }
    const inviter = await db.user.findUnique({
      where: { id: inviterId },
      select: { isPlatformAdmin: true, deletedAt: true },
    });
    // Accounts are only ever soft-deleted, so an id without a row never was a person.
    if (inviter && (!inviter.isPlatformAdmin || inviter.deletedAt)) throw notAllowed();
  }

  /**
   * Locks the company's active admins, plus the given members, until the
   * transaction ends. Two changes to the same company's admins therefore run one
   * after the other, and whatever is read next is what the first one left behind.
   */
  async lockMembers(db: Db, companyId: string, userIds: string[]): Promise<Array<{ userId: string }>> {
    const ids = userIds.length > 0 ? userIds : [""];
    const rows = await db.$queryRaw<Array<{ userId: string; role: RoleSlug; status: MembershipStatus }>>`
      SELECT "userId", "role"::text AS "role", "status"::text AS "status"
      FROM "CompanyMembership"
      WHERE "companyId" = ${companyId}
        AND (("status" = 'ACTIVE' AND "role" IN ('ADMIN', 'SUPER_ADMIN')) OR "userId" IN (${Prisma.join(ids)}))
      ORDER BY "id"
      FOR UPDATE`;
    return rows.filter((row) => row.status === MembershipStatus.ACTIVE && isAdminRole(row.role));
  }

  /** Refuses a change that would leave the company without an active admin. */
  async withLastAdminGuard(
    tx: Db,
    companyId: string,
    target: { userId: string },
    change: MembershipChange,
  ): Promise<void> {
    const losesAdmin =
      (change.role !== undefined && !isAdminRole(change.role)) ||
      (change.status !== undefined && change.status !== MembershipStatus.ACTIVE);
    if (!losesAdmin) return;
    const admins = await this.lockMembers(tx, companyId, [target.userId]);
    const targetIsAdmin = admins.some((admin) => admin.userId === target.userId);
    if (targetIsAdmin && admins.length === 1) {
      throw new ConflictException({
        message: "A company must keep at least one active administrator",
        code: "LAST_ADMIN",
      });
    }
  }
}
