import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { RoleSlug, MembershipStatus } from "@prisma/client";

const ASSIGNABLE_ROLES: RoleSlug[] = [
  RoleSlug.SUPER_ADMIN,
  RoleSlug.ADMIN,
  RoleSlug.MANAGER,
  RoleSlug.GLOBAL_HR_MANAGER,
  RoleSlug.EMPLOYEE,
  RoleSlug.VIEWER,
];
const VALID_STATUSES: MembershipStatus[] = [MembershipStatus.ACTIVE, MembershipStatus.SUSPENDED, MembershipStatus.REMOVED];

const USER_SELECT = {
  id: true,
  email: true,
  name: true,
  nameAr: true,
  avatar: true,
  createdAt: true,
} as const;

function mapMember(m: any) {
  return {
    id: m.user.id,
    email: m.user.email,
    name: m.user.name,
    nameAr: m.user.nameAr ?? "",
    avatarUrl: m.user.avatar ?? "",
    role: m.role,
    status: m.status,
    createdAt: m.user.createdAt ? m.user.createdAt.toISOString() : null,
  };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  /** List active members of the caller's company with their role + status. */
  async listCompanyUsers(companyId: string) {
    const members = await this.prisma.companyMembership.findMany({
      where: { companyId, status: MembershipStatus.ACTIVE, user: { deletedAt: null } },
      include: { user: { select: USER_SELECT } },
      orderBy: { createdAt: "asc" },
    });
    return members.map(mapMember);
  }

  async getCompanyUser(companyId: string, userId: string) {
    const member = await this.prisma.companyMembership.findFirst({
      where: { companyId, userId, status: MembershipStatus.ACTIVE, user: { deletedAt: null } },
      include: { user: { select: USER_SELECT } },
    });
    if (!member) throw new NotFoundException("User not found in this company");
    return mapMember(member);
  }

  async updateRole(companyId: string, actorId: string, userId: string, role: string) {
    if (!ASSIGNABLE_ROLES.includes(role as RoleSlug)) {
      throw new BadRequestException(`Invalid role: ${role}`);
    }
    const member = await this.prisma.companyMembership.findFirst({
      where: { companyId, userId, status: MembershipStatus.ACTIVE },
    });
    if (!member) throw new NotFoundException("User not found in this company");

    const updated = await this.prisma.companyMembership.update({
      where: { id: member.id },
      data: { role: role as RoleSlug },
    });

    await this.auditService.record(companyId, actorId, {
      action: "USER_ROLE_UPDATED",
      resourceType: "User",
      resourceId: userId,
      before: { role: member.role },
      after: { role: updated.role },
    });
    return { id: userId, role: updated.role };
  }

  async updateStatus(companyId: string, actorId: string, userId: string, status: string) {
    if (!VALID_STATUSES.includes(status as MembershipStatus)) {
      throw new BadRequestException(`Invalid status: ${status}`);
    }
    const member = await this.prisma.companyMembership.findFirst({
      where: { companyId, userId, status: MembershipStatus.ACTIVE },
    });
    if (!member) throw new NotFoundException("User not found in this company");

    const updated = await this.prisma.companyMembership.update({
      where: { id: member.id },
      data: { status: status as MembershipStatus },
    });

    await this.auditService.record(companyId, actorId, {
      action: "USER_STATUS_UPDATED",
      resourceType: "User",
      resourceId: userId,
      before: { status: member.status },
      after: { status: updated.status },
    });
    return { id: userId, status: updated.status };
  }

  async remove(companyId: string, actorId: string, userId: string) {
    if (userId === actorId) {
      throw new BadRequestException("You cannot remove yourself");
    }
    const member = await this.prisma.companyMembership.findFirst({
      where: { companyId, userId, status: { not: MembershipStatus.REMOVED } },
    });
    if (!member) throw new NotFoundException("User not found in this company");

    await this.prisma.$transaction([
      this.prisma.companyMembership.delete({ where: { id: member.id } }),
      this.prisma.user.update({
        where: { id: userId },
        data: { deletedAt: new Date() },
      }),
    ]);

    await this.auditService.record(companyId, actorId, {
      action: "USER_REMOVED",
      resourceType: "User",
      resourceId: userId,
    });
    return { removed: true };
  }
}