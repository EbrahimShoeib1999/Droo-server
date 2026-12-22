import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { PermissionsService } from "../permissions/permissions.service.js";
import { EntitlementService } from "./entitlement.service.js";
import { MODULE_CATALOG_LABELS } from "./module-catalog.data.js";
import { summarizePlan } from "./entitlement-keys.js";
import { loadSubscriptionPolicy } from "./subscription-policy.js";
import type { RoleSlug } from "@prisma/client";

interface JwtUser {
  userId: string;
  email: string;
  role?: string;
  companyId?: string;
  isPlatformAdmin?: boolean;
}

/**
 * The tenant app's single source for what it may show: enabled modules with their
 * settings and expiry, the caller's permission atoms, and the plan limits.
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
  ) {}

  @Get("entitlements")
  @ApiOperation({ summary: "Enabled modules, settings, limits and permission atoms for the caller" })
  @ResponseMessage("OK")
  async getEntitlements(@CurrentUser() user: JwtUser) {
    const companyId = user.companyId ?? null;
    const role = (user.role ?? "EMPLOYEE") as RoleSlug;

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

    const [catalog, rows, subscription, grants, policy] = await Promise.all([
      this.prisma.moduleCatalog.findMany({
        where: { isActive: true },
        select: { key: true, name: true, nameAr: true, category: true },
        orderBy: { key: "asc" },
      }),
      this.prisma.companyModule.findMany({ where: { companyId } }),
      this.entitlements.getSubscription(companyId),
      this.permissions.rolePermissions(role).catch(() => ({ permissions: [] as string[] })),
      loadSubscriptionPolicy(this.prisma),
    ]);

    const byKey = new Map(rows.map((r) => [r.moduleKey, r]));
    // One pass for the whole catalog: asking per module made this endpoint load
    // the company's access context once per row, which is what turned a reload
    // into a fifteen-second wait.
    const accessByKey = new Map(
      (await this.entitlements.getEffectiveAccess(companyId)).map((a) => [a.moduleKey, a]),
    );
    const modules: Array<Record<string, unknown>> = [];
    for (const entry of catalog) {
      const access = accessByKey.get(entry.key) ?? {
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
        enabled: access.allowed,
        reason: access.reason,
        settings: row?.settings ?? {},
        limits: row?.limits ?? null,
        expiresAt: row?.expiresAt ?? null,
      });
    }

    const plan = subscription?.plan ?? null;
    const statusValidation = this.entitlements.validateSubscriptionRow(subscription, new Date(), policy);

    return {
      companyId,
      role,
      modules,
      // The finer grain under the modules, same resolver: a screen that shows a
      // feature-level paywall reads it here instead of guessing from the module.
      features: await this.entitlements.getFeatureAccess(companyId),
      permissions: grants.permissions,
      limits: plan ? summarizePlan(plan).limits : null,
      subscription: subscription
        ? {
            status: subscription.status,
            planCode: plan?.code ?? null,
            currentPeriodEnd: subscription.currentPeriodEnd ?? null,
            trialEndsAt: subscription.trialEndsAt ?? null,
            // The date access actually stops, which is what a renewal prompt
            // has to count down to.
            closesAt: statusValidation.closesAt,
            usable: statusValidation.isUsable,
            reason: statusValidation.reason,
          }
        : null,
    };
  }
}
