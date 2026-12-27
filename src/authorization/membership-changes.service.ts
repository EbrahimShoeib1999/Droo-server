import { Injectable, NotFoundException, Optional } from "@nestjs/common";
import { CompanyMembership, MembershipStatus, Prisma, RoleSlug } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { MembershipChange, PolicyMember, RoleAssignmentPolicy } from "./role-assignment.policy.js";

type Tx = Prisma.TransactionClient;

/**
 * Runs a change to an existing membership: lock, re-read, check, write, in one
 * transaction. The routes keep their own response shapes and audit actions.
 */
@Injectable()
export class MembershipChangesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly policy: RoleAssignmentPolicy = new RoleAssignmentPolicy(),
  ) {}

  private async loadPair(tx: Tx, companyId: string, actorId: string, targetUserId: string) {
    await this.policy.lockMembers(tx, companyId, [actorId, targetUserId]);
    const actor = await this.policy.loadActor(tx, companyId, actorId);
    const target = await this.policy.loadMember(tx, companyId, targetUserId);
    if (!target) throw new NotFoundException("User not found in this company");
    return { actor, target };
  }

  /** The one implementation of "change a member's role", behind all three routes. */
  async changeRole(
    companyId: string,
    actorId: string,
    targetUserId: string,
    newRole: string,
  ): Promise<{ role: RoleSlug; previousRole: RoleSlug; changed: boolean }> {
    const role = this.policy.parseCompanyRole(newRole);
    return this.prisma.$transaction(async (tx) => {
      const { actor, target } = await this.loadPair(tx, companyId, actorId, targetUserId);
      if (target.status === MembershipStatus.REMOVED) {
        throw new NotFoundException("User not found in this company");
      }
      this.policy.assertCanAssignRole(actor, target, role);
      await this.policy.withLastAdminGuard(tx, companyId, target, { role });
      if (target.role === role) return { role, previousRole: role, changed: false };
      await tx.companyMembership.update({ where: { id: target.membershipId }, data: { role } });
      return { role, previousRole: target.role, changed: true };
    });
  }

  /** Status, removal, portals and individual permissions. */
  async manage<T>(
    companyId: string,
    actorId: string,
    targetUserId: string,
    options: { change?: MembershipChange; includeRemoved?: boolean },
    write: (tx: Tx, target: PolicyMember, actor: PolicyMember) => Promise<T>,
  ): Promise<{ result: T; before: PolicyMember }> {
    return this.prisma.$transaction(async (tx) => {
      const { actor, target } = await this.loadPair(tx, companyId, actorId, targetUserId);
      if (target.status === MembershipStatus.REMOVED && !options.includeRemoved) {
        throw new NotFoundException("User not found in this company");
      }
      this.policy.assertCanManageMember(actor, target);
      await this.policy.withLastAdminGuard(tx, companyId, target, options.change ?? {});
      return { result: await write(tx, target, actor), before: target };
    });
  }

  /**
   * Platform staff act from outside the company, so the ceiling does not apply
   * to them. The company's own invariants still do.
   */
  async changeByPlatform(
    membership: { id: string; userId: string; companyId: string },
    change: MembershipChange,
  ): Promise<CompanyMembership> {
    if (change.role !== undefined) this.policy.parseCompanyRole(change.role);
    return this.prisma.$transaction(async (tx) => {
      await this.policy.lockMembers(tx, membership.companyId, [membership.userId]);
      const target = await this.policy.loadMember(tx, membership.companyId, membership.userId);
      if (!target) throw new NotFoundException("User membership not found");
      this.policy.assertOwnerKept(target, change);
      await this.policy.withLastAdminGuard(tx, membership.companyId, target, change);
      return tx.companyMembership.update({ where: { id: target.membershipId }, data: change });
    });
  }
}
