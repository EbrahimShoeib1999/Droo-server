import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Inject,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Prisma, PrismaClient } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import * as bcrypt from "bcryptjs";
import { v4 as uuidv4 } from "uuid";
import { PrismaService } from "../common/prisma.service.js";
import { ProvisioningService } from "../entitlements/provisioning.service.js";
import { loadEnv } from "../config/env.js";
const env = loadEnv();

export interface JwtPayload {
  userId: string;
  email: string;
  role?: string;
  companyId?: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JwtService) private readonly jwtService: JwtService,
    @Inject(ProvisioningService) private readonly provisioning: ProvisioningService,
  ) {}

  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 12);
  }

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  async register(data: {
    email: string;
    password: string;
    name: string;
    nameAr?: string;
    companyName?: string;
    commercialRegister?: string;
  }) {
    const existing = await this.prisma.user.findUnique({ where: { email: data.email } });
    if (existing) {
      throw new ConflictException("Email already registered");
    }

    const passwordHash = await this.hashPassword(data.password);

    const user = await this.prisma.user.create({
      data: {
        id: uuidv4(),
        email: data.email,
        passwordHash,
        name: data.name,
        nameAr: data.nameAr ?? "",
        isPlatformAdmin: false,
        onboardingStatus: "pending",
      },
    });

    // If companyName is provided, create a company and make the user an admin member.
    // This is the only path that creates a membership during registration, so a
    // registered account has exactly zero or one membership — never more.
    if (data.companyName) {
      const slug = data.companyName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 16) || "company";
      await this.prisma.$transaction(async (tx) => {
        const company = await tx.company.create({
          data: {
            id: `${slug}-${user.id.slice(0, 8)}`,
            name: data.companyName!,
            defaultCurrency: "SAR",
            settings: {},
            ownerId: user.id,
          },
        });
        await tx.companyMembership.create({
          data: {
            userId: user.id,
            companyId: company.id,
            role: "ADMIN",
            joinedAt: new Date(),
            status: "ACTIVE",
          },
        });
        // Consistent, idempotent provisioning (same rules as CompaniesService.create).
        await this.provisioning.provisionCompany(tx as any, company.id);
      });
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      nameAr: user.nameAr,
    };
  }

  async login(data: { email: string; password: string }): Promise<TokenPair & { user: any }> {
    const user = await this.prisma.user.findUnique({ where: { email: data.email } });
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException("Invalid credentials");
    }

    const valid = await this.verifyPassword(data.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException("Invalid credentials");
    }

    return this.generateTokens(user);
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const user = await this.prisma.$transaction(async (tx) => {
      const stored = await tx.refreshToken.findUnique({
        where: { token: refreshToken },
        include: { user: true },
      });

      if (!stored || stored.expiresAt < new Date()) {
        throw new UnauthorizedException("Invalid or expired refresh token");
      }

      // Atomically consume (delete) the refresh token inside the transaction
      // to eliminate concurrent reuse race conditions.
      const deleted = await tx.refreshToken.deleteMany({ where: { id: stored.id } });
      if (deleted.count === 0) {
        throw new UnauthorizedException("Invalid or expired refresh token");
      }

      return stored.user;
    });

    return this.generateTokens(user);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.deleteMany({ where: { token: refreshToken } });
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (user && !user.deletedAt) {
      const rawToken = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(rawToken).digest("hex");
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

      await this.prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
        await tx.passwordResetToken.create({
          data: {
            tokenHash,
            userId: user.id,
            expiresAt,
          },
        });
      });
    }
    return { message: "If an account with that email exists, password reset instructions have been sent." };
  }

  async resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const passwordHash = await this.hashPassword(newPassword);

    await this.prisma.$transaction(async (tx) => {
      const record = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
      if (!record || record.usedAt || record.expiresAt < new Date()) {
        throw new BadRequestException("Invalid or expired password reset token");
      }

      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new BadRequestException("Invalid or expired password reset token");
      }

      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      });

      await tx.refreshToken.deleteMany({ where: { userId: record.userId } });
    });

    return { message: "Password has been reset successfully" };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.passwordHash || user.deletedAt) {
      throw new UnauthorizedException("Invalid user account");
    }

    const valid = await this.verifyPassword(currentPassword, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException("Current password is incorrect");
    }

    const newHash = await this.hashPassword(newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: newHash },
      });
      await tx.refreshToken.deleteMany({ where: { userId } });
    });

    return { message: "Password changed successfully" };
  }

  async getInvitation(token: string) {
    const invitation = await this.prisma.invitation.findUnique({
      where: { id: token },
    });

    if (!invitation) {
      throw new NotFoundException("Invalid invitation token");
    }

    if (invitation.status !== "PENDING") {
      throw new BadRequestException("Invitation already used or revoked");
    }

    if (invitation.expiresAt < new Date()) {
      throw new BadRequestException("Invitation has expired");
    }

    return {
      id: invitation.id,
      token: invitation.id,
      email: invitation.email,
      role: invitation.role,
      companyId: invitation.companyId,
      companyName: invitation.companyName,
      invitedBy: invitation.invitedByUserId,
      invitedByName: invitation.invitedByName,
      status: invitation.status.toLowerCase(),
      expiresAt: invitation.expiresAt.toISOString(),
      createdAt: invitation.createdAt.toISOString(),
    };
  }

  async acceptInvitation(data: {
    token: string;
    email: string;
    password: string;
    name: string;
    nameAr?: string;
  }) {
    const normalizedEmail = data.email.toLowerCase();

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const invitation = await tx.invitation.findUnique({
          where: { id: data.token },
          include: { company: true },
        });

        if (!invitation) {
          throw new BadRequestException("Invalid invitation token");
        }
        if (invitation.status !== "PENDING") {
          throw new BadRequestException("Invitation already used or revoked");
        }
        if (invitation.expiresAt < new Date()) {
          throw new BadRequestException("Invitation has expired");
        }
        if (invitation.email.toLowerCase() !== normalizedEmail) {
          throw new BadRequestException("Invitation email does not match");
        }

        // Check if user already exists
        let user = await tx.user.findUnique({ where: { email: normalizedEmail } });

        if (user) {
          // Existing user: they must not already have a company membership.
          // The unique userId constraint is the final database safety boundary.
          const existingMembership = await tx.companyMembership.findUnique({
            where: { userId: user.id },
          });
          if (existingMembership) {
            throw new ForbiddenException("Account already belongs to a company");
          }
        } else {
          const passwordHash = await this.hashPassword(data.password);
          user = await tx.user.create({
            data: {
              id: uuidv4(),
              email: normalizedEmail,
              passwordHash,
              name: data.name,
              nameAr: data.nameAr ?? "",
              isPlatformAdmin: false,
              onboardingStatus: "active",
            },
          });
        }

        // Create the one membership for this account in the invited company.
        await tx.companyMembership.create({
          data: {
            userId: user.id,
            companyId: invitation.companyId,
            role: invitation.role,
            invitedByUserId: invitation.invitedByUserId,
            joinedAt: new Date(),
            status: "ACTIVE",
          },
        });

        // Mark invitation as accepted only after membership creation succeeds.
        await tx.invitation.update({
          where: { id: data.token },
          data: { status: "ACCEPTED", acceptedByUserId: user.id, updatedAt: new Date() },
        });

        return user;
      });

      return this.generateTokens(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const target = error.meta?.target;
        const fields = Array.isArray(target) ? target : typeof target === "string" ? [target] : [];
        if (fields.includes("userId")) {
          throw new ForbiddenException("Account already belongs to a company");
        }
        throw new BadRequestException("Invitation could not be accepted");
      }
      throw error;
    }
  }

  async updateProfile(userId: string, data: { name?: string; nameAr?: string; avatar?: string; locale?: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException("User not found");
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.nameAr !== undefined && { nameAr: data.nameAr }),
        ...(data.avatar !== undefined && { avatar: data.avatar }),
        ...(data.locale !== undefined && { locale: data.locale }),
      },
    });

    return {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      nameAr: updated.nameAr,
      avatar: updated.avatar,
      locale: updated.locale,
    };
  }

  private async generateTokens(user: any): Promise<TokenPair & { user: any }> {
    if (user.deletedAt) {
      throw new ForbiddenException("Account is deactivated");
    }

    const isPlatformAdmin = user.isPlatformAdmin === true;
    // Platform Owners administer the control plane without an artificial tenant
    // membership. Tenant users still require one active company membership.
    const membership = isPlatformAdmin
      ? null
      : await this.prisma.companyMembership.findUnique({
          where: { userId: user.id },
          include: { company: true },
        });

    if (!isPlatformAdmin) {
      if (!membership) {
        throw new ForbiddenException("Account has no active company membership");
      }

      if (membership.status !== "ACTIVE") {
        throw new ForbiddenException(`Membership is ${membership.status}`);
      }

      if (!membership.company || membership.company.deletedAt) {
        throw new ForbiddenException("Company is inactive or deleted");
      }
    }

    const payload: JwtPayload = {
      userId: user.id,
      email: user.email,
      role: isPlatformAdmin ? "PLATFORM_ADMIN" : membership!.role,
      companyId: isPlatformAdmin ? undefined : membership!.companyId,
    };

    const accessToken = this.jwtService.sign(payload);
    const refreshTokenValue = uuidv4();

    const refreshTtl = env.JWT_REFRESH_TTL_SECONDS;
    await this.prisma.refreshToken.create({
      data: {
        token: refreshTokenValue,
        userId: user.id,
        expiresAt: new Date(Date.now() + refreshTtl * 1000),
      },
    });

    return {
      accessToken,
      refreshToken: refreshTokenValue,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        nameAr: user.nameAr,
        role: isPlatformAdmin ? "PLATFORM_ADMIN" : membership!.role,
        companyId: isPlatformAdmin ? undefined : membership!.companyId,
        companyName: isPlatformAdmin ? undefined : membership!.company.name,
        isPlatformAdmin,
      },
    };
  }
}
