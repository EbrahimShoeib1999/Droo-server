import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InvitableRole, InviteStatus, RoleSlug } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";

const INVITABLE_ROLES = new Set<RoleSlug>([
  RoleSlug.MANAGER,
  RoleSlug.GLOBAL_HR_MANAGER,
  RoleSlug.EMPLOYEE,
  RoleSlug.VIEWER,
]);

function toInvitableRole(role: RoleSlug): InvitableRole {
  if (
    role === RoleSlug.MANAGER ||
    role === RoleSlug.GLOBAL_HR_MANAGER ||
    role === RoleSlug.EMPLOYEE ||
    role === RoleSlug.VIEWER
  ) return role as unknown as InvitableRole;
  throw new BadRequestException("Invalid role");
}

export interface CreateInvitationDto {
  email: string;
  role: RoleSlug;
  portalAccess?: unknown;
  portalSubRoles?: unknown;
  employeeId?: string;
}

@Injectable()
export class CompanyInvitationsService {
  constructor(private readonly prisma: PrismaService) {}

  private async getCompany(companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company || company.deletedAt) throw new NotFoundException("Company not found");
    return company;
  }

  async listPending(companyId: string, actorCompanyId: string) {
    if (companyId !== actorCompanyId) throw new ForbiddenException("Cannot access another company");
    await this.getCompany(companyId);
    const now = new Date();
    const invites = await this.prisma.invitation.findMany({
      where: { companyId, status: InviteStatus.PENDING, expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
    });
    return invites.map((i) => this.mapInvite(i));
  }

  async create(
    companyId: string,
    actor: { id: string; companyId: string; name?: string },
    dto: CreateInvitationDto,
  ) {
    if (companyId !== actor.companyId) throw new ForbiddenException("Cannot access another company");
    const company = await this.getCompany(companyId);

    const email = String(dto.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) throw new BadRequestException("Invalid email");
    if (!INVITABLE_ROLES.has(dto.role)) throw new BadRequestException("Invalid role");

    const existingUser = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      include: { memberships: { where: { companyId, status: "ACTIVE" } } },
    });
    if (existingUser?.memberships?.length) {
      throw new BadRequestException("USER_EXISTS");
    }

    const existingInvite = await this.prisma.invitation.findFirst({
      where: { companyId, email, status: InviteStatus.PENDING, expiresAt: { gt: new Date() } },
    });
    if (existingInvite) throw new BadRequestException("INVITE_EXISTS");

    const token = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const invite = await this.prisma.invitation.create({
      data: {
        id: token,
        companyId,
        email,
        role: toInvitableRole(dto.role),
        status: InviteStatus.PENDING,
        companyName: company.name,
        invitedByUserId: actor.id,
        invitedByName: actor.name || actor.id,
        portalAccess: (dto.portalAccess ?? []) as any,
        portalSubRoles: (dto.portalSubRoles ?? {}) as any,
        expiresAt,
      },
    });

    return { invite: this.mapInvite(invite), inviteUrl: null as string | null, emailMode: "logged" as const };
  }

  async revoke(companyId: string, actorCompanyId: string, token: string) {
    if (companyId !== actorCompanyId) throw new ForbiddenException("Cannot access another company");
    const invite = await this.prisma.invitation.findUnique({ where: { id: token } });
    if (!invite || invite.companyId !== companyId) throw new NotFoundException("Invitation not found");
    if (invite.status !== InviteStatus.PENDING) return { removed: true };
    await this.prisma.invitation.update({ where: { id: token }, data: { status: InviteStatus.REVOKED } });
    return { removed: true };
  }

  async deleteAll(companyId: string, actorCompanyId: string) {
    if (companyId !== actorCompanyId) throw new ForbiddenException("Cannot access another company");
    const result = await this.prisma.invitation.deleteMany({
      where: { companyId, status: InviteStatus.PENDING },
    });
    return { count: result.count };
  }

  mapInvite(i: any) {
    return {
      id: i.id,
      token: i.id,
      email: String(i.email || "").toLowerCase(),
      role: i.role,
      companyId: i.companyId,
      companyName: i.companyName,
      invitedBy: i.invitedByUserId,
      invitedByName: i.invitedByName,
      status: String(i.status).toLowerCase(),
      createdAt: i.createdAt?.toISOString?.() ?? new Date().toISOString(),
      expiresAt: i.expiresAt?.toISOString?.() ?? new Date().toISOString(),
      acceptedAt: i.acceptedAt ? i.acceptedAt.toISOString() : null,
      acceptedBy: i.acceptedByUserId ?? null,
      employeeId: undefined,
      portalAccess: i.portalAccess ?? [],
      portalSubRoles: i.portalSubRoles ?? {},
    };
  }
}
