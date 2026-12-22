import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  Inject,
  Optional,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PERMISSIONS_KEY } from "../decorators/require-permission.decorator.js";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator.js";
import { PLATFORM_ONLY_KEY } from "../decorators/platform-only.decorator.js";
import { ALLOW_NO_MEMBERSHIP_KEY } from "../decorators/allow-no-membership.decorator.js";
import { PrismaService } from "../../common/prisma.service.js";
import { subscriptionBlockReason } from "../../entitlements/entitlement-keys.js";
import { blockedAccessMessage, isAllowedWhenBlocked } from "../../entitlements/subscription-access.js";

/**
 * Resolves the tenant company for a request from the authenticated user's
 * unique CompanyMembership. Never trusts client-supplied companyId.
 *
 * The @unique constraint on CompanyMembership.userId guarantees at most one
 * membership row per user, so findUnique({ where: { userId } }) is
 * deterministic and safe.
 *
 * Hardened in WP-SaaS-03 (Execution 7):
 * - Eliminates early-return vulnerability when @RequirePermission metadata is missing.
 * - Always authenticates and resolves tenant context unless exempted by @Public().
 * - Checks @PlatformOnly() for platform-level endpoints.
 * - Supports @AllowNoMembership() for onboarding endpoints.
 * - Attaches companyId, role, and permissions to request and request.user.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly reflector: Reflector;

  constructor(
    @Optional() reflector?: Reflector,
    @Inject(PrismaService) private readonly prisma?: PrismaService,
  ) {
    this.reflector = reflector || new Reflector();
  }

  private getMetadata<T>(key: string, context: ExecutionContext): T | undefined {
    const handler = typeof context.getHandler === "function" ? context.getHandler() : undefined;
    const targetClass = typeof context.getClass === "function" ? context.getClass() : undefined;
    const targets = [handler, targetClass].filter((t): t is any => Boolean(t));
    if (targets.length === 0) return undefined;
    return this.reflector.getAllAndOverride<T>(key, targets);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 1. Check for @Public() decorator
    const isPublic = this.getMetadata<boolean>(IS_PUBLIC_KEY, context);
    if (isPublic) {
      return true;
    }

    // 2. Authentication check: request.user must be present
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException("Authentication required");
    }

    // 3. Check for @PlatformOnly() decorator
    const isPlatformOnly = this.getMetadata<boolean>(PLATFORM_ONLY_KEY, context);
    if (isPlatformOnly) {
      if (!user.isPlatformAdmin) {
        throw new ForbiddenException("Platform admin access required");
      }
      return true;
    }

    // 4. Check for @AllowNoMembership() decorator (e.g. company creation/onboarding)
    const allowNoMembership = this.getMetadata<boolean>(ALLOW_NO_MEMBERSHIP_KEY, context);
    if (allowNoMembership) {
      return true;
    }

    // 5. Tenant context resolution: resolve company membership deterministically
    const userId = user.userId || user.id;
    if (!userId) {
      throw new ForbiddenException("Authentication required");
    }

    // The client is injected; a guard never opens a second connection pool.
    const prisma = this.prisma;
    if (!prisma) {
      throw new ForbiddenException("Database is not available");
    }
    const membership = await prisma.companyMembership.findUnique({
      where: { userId },
      include: { company: true },
    });

    if (!membership) {
      throw new ForbiddenException("Account has no company membership");
    }

    if (membership.status !== "ACTIVE") {
      throw new ForbiddenException(`Membership is ${membership.status}`);
    }

    if (!membership.company || membership.company.deletedAt) {
      throw new ForbiddenException("Company is inactive or deleted");
    }

    if (user.deletedAt) {
      throw new ForbiddenException("Account is deactivated");
    }

    // WP-SaaS-03: Verify that any client/payload companyId matches authoritative active membership.
    // Reject unverified or mismatched tenant context for all users (regular and platform admin).
    if (user.companyId && user.companyId !== membership.companyId) {
      throw new ForbiddenException("Tenant context mismatch or unverified");
    }

    // A blocked subscription or a suspended company closes the tenant's data.
    // This lives here because every tenant route already passes through this
    // guard, so nothing is reachable just because it forgot its own guard. What
    // stays open is declared once, with a reason, in subscription-access.ts.
    const subscription = await prisma.subscription.findUnique({
      where: { companyId: membership.companyId },
      select: { status: true, currentPeriodEnd: true, trialEndsAt: true },
    });
    const companyStatus = (membership.company as any)?.status ?? null;
    const blockReason =
      (companyStatus === "SUSPENDED" || companyStatus === "ARCHIVED"
        ? `COMPANY_${companyStatus}`
        : null) ??
      subscriptionBlockReason(
        subscription?.status,
        subscription?.currentPeriodEnd,
        new Date(),
        subscription?.trialEndsAt,
      );
    if (blockReason) {
      const path = String(request.originalUrl || request.url || "/");
      if (!isAllowedWhenBlocked(path)) {
        const blocked = blockedAccessMessage(blockReason, {
          trialEndsAt: subscription?.trialEndsAt ?? null,
          companyStatus,
        });
        throw new ForbiddenException({
          message: blocked.message,
          code: blocked.code,
          reason: blockReason,
        });
      }
    }

    // Authoritatively attach resolved company context and role to request and request.user
    request.companyId = membership.companyId;
    request.role = membership.role;
    user.companyId = membership.companyId;
    user.role = membership.role;

    // 6. Get all permissions for the user's membership role
    const rolePermissions = await prisma.rolePermission.findMany({
      where: { role: membership.role },
      include: { permission: true },
    });

    let userPermissions = rolePermissions.map((rp) => rp.permission.atom);

    // grants attached to the membership itself (set when a hire asks for
    // permissions beyond the role) count as the user's permissions too
    const custom = Array.isArray((membership as any).customPermissions)
      ? ((membership as any).customPermissions as string[])
      : [];
    if (custom.length > 0) {
      userPermissions = [...new Set([...userPermissions, ...custom])];
    }

    const portalAccess: unknown = membership.portalAccess;
    if (Array.isArray(portalAccess)) {
      const allowedPortals = new Set(portalAccess.filter((p): p is string => typeof p === "string"));
      userPermissions = userPermissions.filter((p) => !p.startsWith("portals.") || allowedPortals.has(p));
    }

    user.permissions = userPermissions;

    // 7. Check required permission atoms
    const requiredPermissions =
      this.getMetadata<string[]>(PERMISSIONS_KEY, context) || [];

    if (requiredPermissions.length === 0) {
      return true;
    }

    const missing = requiredPermissions.filter((p) => !userPermissions.includes(p));
    if (missing.length > 0) {
      // One code for "your role does not carry this", separate from "the plan
      // does not carry this": a client that shows a paywall for one and a
      // permission message for the other needs to tell them apart.
      throw new ForbiddenException({
        message: `Missing permissions: ${missing.join(", ")}`,
        code: "INSUFFICIENT_PERMISSION",
        missing,
      });
    }

    return true;
  }
}
