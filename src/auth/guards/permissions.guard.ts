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
import { PERMISSION_ANY_KEY } from "../../authorization/require-any-permission.decorator.js";
import { PrismaService } from "../../common/prisma.service.js";
import { loadEnv } from "../../config/env.js";
import { effectivePermissions } from "../../authorization/effective-permissions.js";
import { legacyPermissions } from "../../authorization/effective-permissions.js";
import { AuthorizationService, AccessContext } from "../../authorization/authorization.service.js";
import { subscriptionBlockReason } from "../../entitlements/entitlement-keys.js";
import { blockedAccessMessage, isAllowedWhenBlocked } from "../../entitlements/subscription-access.js";

let resolverMode: "shadow" | "enforce" | null = null;
function mode(): "shadow" | "enforce" {
  if (resolverMode) return resolverMode;
  try {
    resolverMode = loadEnv().RBAC_RESOLVER;
  } catch {
    resolverMode = "shadow";
  }
  return resolverMode;
}

/** Logged shadow differences, once per (member, route, permission) — no personal data. */
const shadowLogged = new Set<string>();
function shadowLog(
  userId: string,
  route: string,
  permission: string,
  oldAllowed: boolean,
  newAllowed: boolean,
): void {
  const key = `${userId}|${route}|${permission}`;
  if (shadowLogged.has(key)) return;
  shadowLogged.add(key);
  console.log(
    `[rbac-shadow] route=${route} permission=${permission} oldAllowed=${oldAllowed} newAllowed=${newAllowed}`,
  );
}

/**
 * Resolves the tenant company for a request from the authenticated user's
 * unique CompanyMembership. Never trusts client-supplied companyId.
 *
 * Hardened in WP-SaaS-03 (Execution 7): eliminates early-return vulnerability
 * when @RequirePermission metadata is missing, always authenticates and
 * resolves tenant context unless exempted by @Public(), checks @PlatformOnly()
 * for platform-level endpoints, supports @AllowNoMembership() for onboarding,
 * and attaches companyId, role and permissions to request and request.user.
 *
 * Phase 2: when `AuthorizationService` is available, the guard resolves one
 * access context per request (`request.access`) and sets `user.permissions` /
 * `user.role` from it. `RBAC_RESOLVER=shadow` (default) keeps the old rule as
 * the decision and runs the new resolver, logging any difference once per
 * route and permission. `RBAC_RESOLVER=enforce` makes the new resolver decide.
 * Members with a custom role are always decided by the new resolver.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly reflector: Reflector;

  constructor(
    @Optional() reflector?: Reflector,
    @Inject(PrismaService) private readonly prisma?: PrismaService,
    @Optional()
    @Inject(AuthorizationService)
    private readonly authz?: AuthorizationService,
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
    if (isPublic) return true;

    // 2. Authentication check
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

    // 4. Check for @AllowNoMembership() decorator
    const allowNoMembership = this.getMetadata<boolean>(ALLOW_NO_MEMBERSHIP_KEY, context);
    if (allowNoMembership) return true;

    // 5. Tenant context resolution
    const userId = user.userId || user.id;
    if (!userId) {
      throw new ForbiddenException("Authentication required");
    }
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
    if (user.companyId && user.companyId !== membership.companyId) {
      throw new ForbiddenException("Tenant context mismatch or unverified");
    }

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

    // Attach resolved tenant context (authoritative: comes only from membership)
    request.companyId = membership.companyId;
    request.role = membership.role;
    user.companyId = membership.companyId;
    user.role = membership.role;

    // Required permissions (all, or any for @RequireAnyPermission)
    const requiredPermissions = this.getMetadata<string[]>(PERMISSIONS_KEY, context) || [];
    const requiredAny = this.getMetadata<string[]>(PERMISSION_ANY_KEY, context) || [];

    const decideOld = (held: string[]) => {
      const set = new Set(held);
      let missing = requiredPermissions.filter((p) => !set.has(p));
      let allowed = missing.length === 0;
      if (requiredAny.length && allowed) {
        allowed = requiredAny.some((p) => set.has(p));
        if (!allowed) missing = requiredAny;
      }
      return { allowed, missing };
    };

    // Phase 2: resolve access through the new resolver when it is wired.
    if (this.authz) {
      const access = await this.authz.load(userId);
      request.access = access;
      user.permissions = Array.from(access.permissions);
      const isCustom = access.role.kind === "custom";
      const useNew = mode() === "enforce" || isCustom;

      // Legacy rule for shadow comparison (role grants from the table).
      const rolePermissions = await prisma.rolePermission.findMany({
        where: { role: membership.role },
        include: { permission: true },
      });
      const oldPermissions = legacyPermissions(
        rolePermissions.map((rp) => rp.permission.atom),
        membership.customPermissions ?? [],
        membership.portalAccess,
      );

      const newHeld = access.permissions;
      let newMissing = requiredPermissions.filter((p) => !newHeld.has(p));
      let newAllowed = newMissing.length === 0;
      if (requiredAny.length && newAllowed) {
        newAllowed = requiredAny.some((p) => newHeld.has(p));
        if (!newAllowed) newMissing = requiredAny;
      }

      const oldResult = decideOld(oldPermissions);

      let allowed: boolean;
      let missing: string[];
      if (useNew) {
        allowed = newAllowed;
        missing = newMissing;
      } else {
        // shadow: the old rule decides; log any difference once per route/permission
        allowed = oldResult.allowed;
        missing = oldResult.missing;
        const route = String(request.originalUrl || request.url || "/");
        for (const permission of requiredPermissions) {
          const oldAllows = oldResult.allowed;
          const newAllows = newAllowed;
          if (oldAllows !== newAllows) shadowLog(userId, route, permission, oldAllows, newAllows);
        }
      }

      if (!allowed) {
        throw new ForbiddenException({
          message: `Missing permissions: ${missing.join(", ")}`,
          code: "INSUFFICIENT_PERMISSION",
          missing,
        });
      }
      return true;
    }

    // Fallback: the historical rule decides (no AuthorizationService wired).
    const rolePermissions = await prisma.rolePermission.findMany({
      where: { role: membership.role },
      include: { permission: true },
    });
    const userPermissions = legacyPermissions(
      rolePermissions.map((rp) => rp.permission.atom),
      membership.customPermissions ?? [],
      membership.portalAccess,
    );
    user.permissions = userPermissions;
    const result = decideOld(userPermissions);
    if (!result.allowed) {
      throw new ForbiddenException({
        message: `Missing permissions: ${result.missing.join(", ")}`,
        code: "INSUFFICIENT_PERMISSION",
        missing: result.missing,
      });
    }
    return true;
  }
}
