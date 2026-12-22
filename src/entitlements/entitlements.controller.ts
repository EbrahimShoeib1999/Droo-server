import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, NotFoundException, Param, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from "@nestjs/swagger";
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementService, planRank } from "./entitlement.service.js";
import { SubscriptionRequestsService } from "./subscription-requests.service.js";
import {
  CORE_MODULE_KEYS,
  OPTIONAL_ADDON_MODULE_KEYS,
  isCoreModule,
  isOptionalAddon,
  summarizePlan,
} from "./entitlement-keys.js";

export class TenantChangePlanDto {
  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsString()
  planCode?: string;

  @IsOptional()
  @IsEnum(["MONTHLY", "YEARLY"])
  billingInterval?: "MONTHLY" | "YEARLY";

  @IsOptional()
  @IsString()
  reason?: string;
}

export class TenantRenewSubscriptionDto {
  @IsOptional()
  @IsEnum(["MONTHLY", "YEARLY"])
  billingInterval?: "MONTHLY" | "YEARLY";

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  periods?: number;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class TenantSubscriptionRequestDto {
  @IsEnum(["RENEW", "UPGRADE", "DOWNGRADE", "ADD_MODULE"])
  kind!: "RENEW" | "UPGRADE" | "DOWNGRADE" | "ADD_MODULE";

  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsString()
  planCode?: string;

  @IsOptional()
  @IsString()
  moduleKey?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  periods?: number;

  @IsOptional()
  @IsString()
  note?: string;
}

export class TenantSubscriptionReasonDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

/**
 * Tenant self-service for plans, subscription and entitlements.
 * Tenant scope is ALWAYS the authenticated membership's companyId
 * (@CurrentUser user, resolved by PermissionsGuard) — never a client
 * supplied companyId, so cross-tenant access is impossible by construction.
 */
@ApiTags("Entitlements")
@ApiBearerAuth("bearer")
@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class EntitlementsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly requests: SubscriptionRequestsService,
  ) {}

  private normalizePlan(plan: any) {
    const { limits, capabilities } = summarizePlan(plan);
    return { ...plan, limits, capabilities };
  }

  // -------------------------------------------------------------------------
  // Plans (available = active + public)
  // -------------------------------------------------------------------------

  @Get("plans")
  @RequirePermission("pricing.view")
  @ResponseMessage("Available plans listed")
  @ApiOperation({ summary: "List available plans (active, public) with limits and capabilities" })
  async listAvailablePlans() {
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { isActive: true, isPublic: true },
      include: { entitlements: true },
      orderBy: [{ priceMonthly: "asc" }, { createdAt: "asc" }],
    });
    return plans.map((p) => this.normalizePlan(p));
  }

  @Get("plans/:id")
  @RequirePermission("pricing.view")
  @ResponseMessage("Plan retrieved")
  @ApiOperation({ summary: "Get an available plan by id or code, with limits and capabilities" })
  @ApiParam({ name: "id", description: "Plan id or plan code (e.g. STARTER)", type: String })
  async getAvailablePlan(@Param("id") id: string) {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: {
        isActive: true,
        isPublic: true,
        OR: [{ id }, { code: id }, { code: id.toUpperCase() }],
      },
      include: { entitlements: true },
    });
    if (!plan) throw new NotFoundException("Plan not found");
    return this.normalizePlan(plan);
  }

  @Post("plans/:id/validate-change")
  @RequirePermission("pricing.view")
  @ResponseMessage("Plan change validated")
  @ApiOperation({ summary: "Validate changing the current subscription to a target plan (no persistence)" })
  @ApiParam({ name: "id", description: "Target plan id or code", type: String })
  async validatePlanChange(@CurrentUser() user: any, @Param("id") id: string, @Body() _body?: TenantSubscriptionReasonDto) {
    const companyId = user.companyId;
    const target = await this.prisma.subscriptionPlan.findFirst({
      where: {
        isActive: true,
        isPublic: true,
        OR: [{ id }, { code: id }, { code: id.toUpperCase() }],
      },
      include: { entitlements: true },
    });
    if (!target) throw new NotFoundException("Target plan not found or not available");

    const sub: any = await this.entitlements.getSubscription(companyId);
    const errors: string[] = [];
    const warnings: string[] = [];
    let direction: string | null = null;

    if (!sub) {
      errors.push("Company has no subscription to change; create one via platform or registration");
    } else {
      if (target.id === sub.planId) errors.push("Company is already on this plan");
      const delta = planRank(target) - planRank(sub.plan);
      direction = delta > 0 ? "UPGRADE" : delta < 0 ? "DOWNGRADE" : "SAME";
      const usage = await this.entitlements.getUsageLimits(companyId);
      if (target.maxUsers > 0 && usage.usage.users > target.maxUsers) {
        warnings.push(`Target maxUsers (${target.maxUsers}) is below current users (${usage.usage.users})`);
      }
      if (target.maxBranches > 0 && usage.usage.branches > target.maxBranches) {
        warnings.push(`Target maxBranches (${target.maxBranches}) is below current branches (${usage.usage.branches})`);
      }
      if (target.storageQuotaMb > 0 && usage.usage.storageQuotaMb > target.storageQuotaMb) {
        warnings.push(`Target storageQuotaMb (${target.storageQuotaMb}) is below current usage (${usage.usage.storageQuotaMb.toFixed(2)} MB)`);
      }
    }

    const { limits, capabilities } = summarizePlan(target);
    return {
      valid: errors.length === 0,
      errors,
      warnings,
      direction,
      currentPlanCode: sub?.plan?.code ?? null,
      targetPlan: this.normalizePlan(target),
      targetLimits: limits,
      targetCapabilities: capabilities,
      coreModulesGuaranteed: [...CORE_MODULE_KEYS],
    };
  }

  // -------------------------------------------------------------------------
  // Current subscription + history + status validation
  // -------------------------------------------------------------------------

  @Get("subscription")
  @RequirePermission("company.view")
  @ResponseMessage("Current subscription retrieved")
  @ApiOperation({ summary: "Retrieve the current company subscription with entitlement validation" })
  async getCurrentSubscription(@CurrentUser() user: any) {
    const companyId = user.companyId;
    const sub: any = await this.entitlements.getSubscription(companyId);
    const entitlements = await this.entitlements.getMyEntitlements(companyId);
    return {
      companyId,
      subscription: sub,
      plan: sub?.plan ? this.normalizePlan(sub.plan) : null,
      statusValidation: entitlements.statusValidation,
      entitlements,
    };
  }

  @Get("subscription/history")
  @RequirePermission("company.view")
  @ResponseMessage("Subscription history retrieved")
  @ApiOperation({ summary: "Subscription history for the current company (historical records preserved)" })
  async getSubscriptionHistory(@CurrentUser() user: any) {
    return this.prisma.subscriptionHistory.findMany({
      where: { companyId: user.companyId },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
  }

  @Get("subscription/validate")
  @RequirePermission("company.view")
  @ResponseMessage("Subscription status validated")
  @ApiOperation({ summary: "Validate current subscription status and module availability" })
  async validateCurrentSubscription(@CurrentUser() user: any) {
    const [validation, entitlements] = await Promise.all([
      this.entitlements.validateSubscription(user.companyId),
      this.entitlements.getMyEntitlements(user.companyId),
    ]);
    return { ...validation, modules: entitlements.modules, quotas: entitlements.quotas, limits: entitlements.limits };
  }

  // -------------------------------------------------------------------------
  // Subscription lifecycle (tenant-initiated, pricing.manage)
  // -------------------------------------------------------------------------

  @Post("subscription/change-plan")
  @RequirePermission("pricing.manage")
  @ResponseMessage("Subscription plan changed")
  @ApiOperation({ summary: "Change plan (any direction) for the current company" })
  async changePlan(@CurrentUser() user: any, @Body() body: TenantChangePlanDto) {
    // A plan decides what the tenant pays and what it is entitled to, so a
    // tenant admin cannot move itself onto another plan: that is a platform
    // decision, made from the platform's own endpoint.
    throw new ForbiddenException(
      "\u062a\u063a\u064a\u064a\u0631 \u0627\u0644\u062e\u0637\u0629 \u0628\u064a\u062a\u0645 \u0645\u0646 \u0625\u062f\u0627\u0631\u0629 \u0627\u0644\u0645\u0646\u0635\u0629. \u0644\u0648 \u0645\u062d\u062a\u0627\u062c \u062a\u0631\u0642\u064a\u0629\u060c \u0627\u0628\u0639\u062a \u0637\u0644\u0628 \u0645\u0646 \u0635\u0641\u062d\u0629 \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643.",
    );
  }

  @Post("subscription/upgrade")
  @RequirePermission("pricing.manage")
  @ResponseMessage("Subscription upgraded")
  @ApiOperation({ summary: "Upgrade to a higher-ranked plan" })
  async upgrade(@CurrentUser() user: any, @Body() body: TenantChangePlanDto) {
    throw new ForbiddenException(
      "\u0627\u0644\u062a\u0631\u0642\u064a\u0629 \u0628\u062a\u062a\u0645 \u0645\u0646 \u0625\u062f\u0627\u0631\u0629 \u0627\u0644\u0645\u0646\u0635\u0629. \u0644\u0648 \u0645\u062d\u062a\u0627\u062c \u062a\u0631\u0642\u064a\u0629\u060c \u0627\u0628\u0639\u062a \u0637\u0644\u0628 \u0645\u0646 \u0635\u0641\u062d\u0629 \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643.",
    );
  }

  @Post("subscription/downgrade")
  @RequirePermission("pricing.manage")
  @ResponseMessage("Subscription downgrade requested")
  @ApiOperation({
    summary: "Ask the platform to move the company down a plan (a request, not a self-service change)",
    description:
      "A downgrade decides what the tenant pays and what it keeps, so it goes through the platform " +
      "like an upgrade does. The request is recorded and the endpoint answers 403 " +
      "SUBSCRIPTION_CHANGE_REQUIRES_PLATFORM.",
  })
  async downgrade(@CurrentUser() user: any, @Body() body: TenantChangePlanDto) {
    const request = await this.requests.create(user.companyId, user.userId || user.id, {
      kind: "DOWNGRADE",
      planId: body?.planId,
      planCode: body?.planCode,
      note: body?.reason,
    });
    throw new ForbiddenException({
      message: "طلب التخفيض اتسجل. تغيير الخطة بيتم بموافقة إدارة المنصة",
      code: "SUBSCRIPTION_CHANGE_REQUIRES_PLATFORM",
      requestId: request.id,
      status: request.status,
      nextStep: "POST /api/v1/subscription/requests",
    });
  }

  @Post("subscription/renew")
  @RequirePermission("pricing.manage")
  @ResponseMessage("Subscription renewal requested")
  @ApiOperation({
    summary: "Ask the platform to renew the current period (a request, not a self-service extension)",
    description:
      "Renewing moves the paid period end, which is a platform decision taken against a payment. " +
      "This endpoint records the request and answers 403 SUBSCRIPTION_CHANGE_REQUIRES_PLATFORM; " +
      "the platform approves it from POST /platform/subscription-requests/:id/approve.",
  })
  async renew(@CurrentUser() user: any, @Body() body: TenantRenewSubscriptionDto) {
    const request = await this.requests.create(user.companyId, user.userId || user.id, {
      kind: "RENEW",
      periods: body?.periods,
      note: body?.reason,
    });
    throw new ForbiddenException({
      message: "طلب التجديد اتسجل. التجديد بيتم بموافقة إدارة المنصة",
      code: "SUBSCRIPTION_CHANGE_REQUIRES_PLATFORM",
      requestId: request.id,
      status: request.status,
      nextStep: "POST /api/v1/subscription/requests",
    });
  }

  // -------------------------------------------------------------------------
  // Entitlements (calculated from plan + add-ons)
  // -------------------------------------------------------------------------

  @Get("entitlements")
  @RequirePermission("company.view")
  @ResponseMessage("Company entitlements retrieved")
  @ApiOperation({ summary: "Retrieve calculated company entitlements (core on all plans + entitled add-ons)" })
  async getEntitlements(@CurrentUser() user: any) {
    return this.entitlements.getMyEntitlements(user.companyId);
  }

  @Get("entitlements/usage")
  @RequirePermission("company.view")
  @ResponseMessage("Entitlement usage retrieved")
  @ApiOperation({ summary: "Current usage vs plan limits (users, branches, storage)" })
  async getEntitlementUsage(@CurrentUser() user: any) {
    return this.entitlements.getUsageLimits(user.companyId);
  }

  @Get("entitlements/effective-access")
  @RequirePermission("company.view")
  @ResponseMessage("Effective module access retrieved")
  @ApiOperation({ summary: "Per-module backend access explanation for the current company" })
  async getEffectiveAccess(@CurrentUser() user: any) {
    return this.entitlements.getEffectiveAccess(user.companyId);
  }

  // -------------------------------------------------------------------------
  // Requests the platform decides (renewal, plan change, an extra module)
  // -------------------------------------------------------------------------

  @Post("subscription/requests")
  @RequirePermission("pricing.manage")
  @ResponseMessage("Subscription request created")
  @ApiOperation({
    summary: "Ask the platform for a renewal, a plan change or an extra module",
    description:
      "The only tenant-side path to a change of plan, period or add-on. One open request per " +
      "thing asked for; approving it runs the same lifecycle code the platform console uses.",
  })
  async createRequest(@CurrentUser() user: any, @Body() body: TenantSubscriptionRequestDto) {
    return this.requests.create(user.companyId, user.userId || user.id, body);
  }

  @Get("subscription/requests")
  @RequirePermission("company.view")
  @ResponseMessage("Subscription requests listed")
  @ApiOperation({ summary: "This company's subscription requests, newest first" })
  async listRequests(@CurrentUser() user: any) {
    return this.requests.listForCompany(user.companyId);
  }

  @Post("subscription/requests/:id/cancel")
  @RequirePermission("pricing.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Subscription request cancelled")
  @ApiOperation({ summary: "Cancel one of this company's pending requests" })
  async cancelRequest(@CurrentUser() user: any, @Param("id") id: string) {
    return this.requests.cancel(id, user.companyId, user.userId || user.id);
  }

  @Get("entitlements/features")
  @RequirePermission("company.view")
  @ResponseMessage("Feature access retrieved")
  @ApiOperation({
    summary: "Per-feature backend access explanation for the current company",
    description: "The finer grain under the modules: which features inside them this company may use, and why.",
  })
  async getFeatureAccess(@CurrentUser() user: any) {
    return this.entitlements.getFeatureAccess(user.companyId);
  }

  // -------------------------------------------------------------------------
  // Optional module activation (tenant toggle; core is not toggleable)
  // -------------------------------------------------------------------------

  @Get("company-modules")
  @RequirePermission("company.view")
  @ResponseMessage("Company modules listed")
  @ApiOperation({ summary: "List CompanyModule toggles for the current company" })
  async listCompanyModules(@CurrentUser() user: any) {
    return this.prisma.companyModule.findMany({
      where: { companyId: user.companyId },
      include: { module: true },
      orderBy: { moduleKey: "asc" },
    });
  }

  private assertTenantToggleable(moduleKey: string, action: "activate" | "deactivate") {
    if (isCoreModule(moduleKey)) {
      throw new BadRequestException(
        `Core module "${moduleKey}" cannot be ${action === "activate" ? "toggled" : "deactivated"}; core modules are always available on all plans`,
      );
    }
    if (!isOptionalAddon(moduleKey)) {
      throw new BadRequestException(
        `Module "${moduleKey}" is not an optional add-on (allowed: ${OPTIONAL_ADDON_MODULE_KEYS.join(", ")})`,
      );
    }
  }

  @Post("company-modules/:moduleKey/enable")
  @RequirePermission("company.manage")
  @ResponseMessage("Optional module activated")
  @ApiOperation({ summary: "Activate an optional add-on module (real_estate, agency) when entitled" })
  @ApiParam({ name: "moduleKey", description: "Optional add-on module key", type: String })
  async enableModule(@CurrentUser() user: any, @Param("moduleKey") moduleKey: string) {
    this.assertTenantToggleable(moduleKey, "activate");
    return this.entitlements.activateModule(user.companyId, moduleKey, user.userId || user.id);
  }

  @Post("company-modules/:moduleKey/activate")
  @RequirePermission("company.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Optional module activated")
  @ApiOperation({ summary: "Alias of enable: activate an optional add-on module" })
  @ApiParam({ name: "moduleKey", description: "Optional add-on module key", type: String })
  async activateModule(@CurrentUser() user: any, @Param("moduleKey") moduleKey: string) {
    return this.enableModule(user, moduleKey);
  }

  @Post("company-modules/:moduleKey/disable")
  @RequirePermission("company.manage")
  @ResponseMessage("Optional module deactivated")
  @ApiOperation({ summary: "Deactivate an optional add-on module safely (company data is preserved)" })
  @ApiParam({ name: "moduleKey", description: "Optional add-on module key", type: String })
  async disableModule(@CurrentUser() user: any, @Param("moduleKey") moduleKey: string) {
    this.assertTenantToggleable(moduleKey, "deactivate");
    const updated: any = await this.entitlements.deactivateModule(
      user.companyId,
      moduleKey,
      user.userId || user.id,
    );
    return { ...updated, dataPreserved: true };
  }

  @Post("company-modules/:moduleKey/deactivate")
  @RequirePermission("company.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Optional module deactivated")
  @ApiOperation({ summary: "Alias of disable: deactivate an optional add-on module safely" })
  @ApiParam({ name: "moduleKey", description: "Optional add-on module key", type: String })
  async deactivateModule(@CurrentUser() user: any, @Param("moduleKey") moduleKey: string) {
    return this.disableModule(user, moduleKey);
  }
}
