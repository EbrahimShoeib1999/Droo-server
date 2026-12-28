import { Controller, Get, UseGuards, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { PermissionsService } from "../permissions/permissions.service.js";
import { EntitlementService } from "./entitlement.service.js";
import { MODULE_CATALOG_LABELS } from "./module-catalog.data.js";
import { summarizePlan } from "./entitlement-keys.js";
import { loadSubscriptionPolicy } from "./subscription-policy.js";
import { AuthorizationService } from "../authorization/authorization.service.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import type { RoleSlug } from "@prisma/client";
import type { Response } from "express";

interface JwtUser {
  userId: string;
  email: string;
  role?: string;
  companyId?: string;
  isPlatformAdmin?: boolean;
}

const ROLE_DISPLAY: Record<string, { nameAr: string; nameEn: string }> = {
  super_admin: { nameAr: "مدير النظام", nameEn: "System Administrator" },
  admin: { nameAr: "مشرف الشركة", nameEn: "Company Administrator" },
  manager: { nameAr: "المدير", nameEn: "Manager" },
  global_hr_manager: { nameAr: "مدير الموارد البشرية", nameEn: "Global HR Manager" },
  employee: { nameAr: "موظف", nameEn: "Employee" },
  viewer: { nameAr: "مشاهد", nameEn: "Viewer" },
};

/**
 * The tenant app's single source for what it may show: enabled modules with their
 * settings and expiry, the caller's effective permission atoms, and the plan limits.
 *
 * Everything the sidebar, the routes and the role screens need comes from here, so
 * a module switched off in the platform console disappears from a live session
 * without a re-login.
 */
@ApiTags("me")
@ApiBearerAuth()
@Controller("me")
@UseGuards(JwtAuthGuard)
export class MeEntitlementsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly permissions: PermissionsService,
    private readonly authz: AuthorizationService,
  ) {}

  @Get("entitlements")
  @ApiOperation({ summary: "Enabled modules, settings, limits and permission atoms for the caller" })
  @ResponseMessage("OK")
  async getEntitlements(@Res({ passthrough: true }) res: Response, @CurrentUser() user: JwtUser) {
    const companyId = user.companyId ?? null;

    if (!companyId) {
      // A platform owner has no tenant: no modules, no tenant limits.
      return {
        companyId: null,
        role: user.role ?? null,
        modules: [],
        permissions: [],
        limits: null,
        subscription: null,
      };
    }

    const access = await this.authz.load(user.userId);

    // Attach the version so the browser can detect access changes (X-Authz-Version).
    res.setHeader("X-Authz-Version", access.version);

    const [catalog, rows, subscription, policy] = await Promise.all([
      this.prisma.moduleCatalog.findMany({
        where: { isActive: true },
        select: { key: true, name: true, nameAr: true, category: true },
        orderBy: { key: "asc" },
      }),
      this.prisma.companyModule.findMany({ where: { companyId } }),
      this.entitlements.getSubscription(companyId),
      loadSubscriptionPolicy(this.prisma),
    ]);

    const byKey = new Map(rows.map((r) => [r.moduleKey, r]));
    const accessByKey = new Map(
      (await this.entitlements.getEffectiveAccess(companyId)).map((a) => [a.moduleKey, a]),
    );
    const modules: Array<Record<string, unknown>> = [];
    for (const entry of catalog) {
      const moduleAccess = accessByKey.get(entry.key) ?? {
        moduleKey: entry.key,
        allowed: false,
        reason: "NO_SUBSCRIPTION",
      };
      const row = byKey.get(entry.key);
      const label = MODULE_CATALOG_LABELS[entry.key];
      modules.push({
        key: entry.key,
        name: entry.name || label?.name || entry.key,
        nameAr: entry.nameAr || label?.nameAr || entry.key,
        description: label?.description ?? "",
        category: entry.category,
        enabled: moduleAccess.allowed,
        reason: moduleAccess.reason,
        settings: row?.settings ?? {},
        limits: row?.limits ?? null,
        expiresAt: row?.expiresAt ?? null,
      });
    }

    const plan = subscription?.plan ?? null;
    const statusValidation = this.entitlements.validateSubscriptionRow(subscription, new Date(), policy);

    // Effective permissions (role + individual grants + sub-roles + portal limits).
    const grants = await this.permissions.rolePermissions(access.role.slug as RoleSlug).catch(
      () => ({ permissions: [] as string[] }),
    );

    const display = ROLE_DISPLAY[access.role.slug] ?? { nameAr: access.role.slug, nameEn: access.role.slug };

    return {
      companyId,
      role: user.role ?? null,
      modules,
      permissions: Array.from(access.permissions),
      features: await this.entitlements.getFeatureAccess(companyId),
      limits: plan ? summarizePlan(plan).limits : null,
      subscription: subscription
        ? {
            status: subscription.status,
            planCode: plan?.code ?? null,
            currentPeriodEnd: subscription.currentPeriodEnd ?? null,
            trialEndsAt: subscription.trialEndsAt ?? null,
            closesAt: statusValidation.closesAt,
            usable: statusValidation.isUsable,
            reason: statusValidation.reason,
          }
        : null,
      authorization: {
        schemaVersion: 1,
        version: access.version,
        role: {
          kind: access.role.kind,
          id: access.role.customRoleId ?? null,
          slug: access.role.slug,
          nameAr: display.nameAr,
          nameEn: display.nameEn,
        },
        isOwner: access.isOwner,
        scopes: Object.fromEntries(Object.entries(access.scopes)),
        branchIds: access.branchIds,
        portals: Array.from(
          new Set(
            [...access.permissions].filter((a) => a.startsWith("portals.")).map((a) => a.slice("portals.".length)),
          ),
        ),
        assignableSystemRoles: [],
      },
    };
  }
}
