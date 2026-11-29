import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Request,
} from "@nestjs/common";
import { IsString, IsOptional, IsEnum, IsBoolean, IsInt, Min, IsUrl, IsDateString } from "class-validator";
import { RoleSlug } from "@prisma/client";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { PlatformAdminGuard } from "./platform-admin.guard";
import { PlatformOnly } from "../auth/decorators/platform-only.decorator";
import { PrismaService } from "../common/prisma.service";
import { PlatformAuditService } from "./platform-audit.service";
import { PlatformAnalyticsService } from "./platform-analytics.service";
import { EntitlementService } from "../entitlements/entitlement.service";
import { ReconciliationService } from "../reconciliation/reconciliation.service";
import { PlatformOpsService } from "./platform-ops.service";
import { PlatformJobsService } from "./platform-jobs.service";
import { PlatformPermissionGuard } from "./platform-permission.guard";
import { RequirePlatformPermission } from "./platform-permission.decorator";
import { PLATFORM_ROLES, ROLE_PERMISSIONS, PLATFORM_PERMISSIONS } from "./platform-permissions";
import { randomBytes } from "crypto";

// ---------------------------------------------------------------------------
// DTOs
// ---------------------------------------------------------------------------

export class ChangeCompanyStatusDto {
  @IsString()
  @IsEnum(["ACTIVE", "SUSPENDED", "ARCHIVED", "PROVISIONING", "PENDING_SETUP"])
  status!: "ACTIVE" | "SUSPENDED" | "ARCHIVED" | "PROVISIONING" | "PENDING_SETUP";
}

export class CreatePlanDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceMonthly?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceYearly?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxUsers?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxBranches?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  storageQuotaMb?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  trialDays?: number;

  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString({ each: true })
  moduleKeys?: string[];
}

export class UpdatePlanDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceMonthly?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceYearly?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxUsers?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxBranches?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  storageQuotaMb?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  trialDays?: number;

  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ChangeSubscriptionDto {
  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsEnum(["TRIALING", "ACTIVE", "PAST_DUE", "GRACE_PERIOD", "SUSPENDED", "CANCELLED", "EXPIRED"])
  status?: "TRIALING" | "ACTIVE" | "PAST_DUE" | "GRACE_PERIOD" | "SUSPENDED" | "CANCELLED" | "EXPIRED";

  @IsOptional()
  @IsEnum(["MONTHLY", "YEARLY"])
  billingInterval?: "MONTHLY" | "YEARLY";

  @IsOptional()
  @IsString()
  reason?: string;
}

export class UpsertModuleDto {
  @IsString()
  key!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  icon?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ToggleCompanyModuleDto {
  @IsBoolean()
  isEnabled!: boolean;
}

export class PlatformOverrideDto {
  @IsString()
  companyId!: string;

  @IsString()
  moduleKey!: string;

  @IsEnum(["GRANT", "DENY"])
  overrideType!: "GRANT" | "DENY";

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}

export class ChangeUserStatusDto {
  @IsEnum(["ACTIVE", "SUSPENDED", "REMOVED"])
  status!: "ACTIVE" | "SUSPENDED" | "REMOVED";
}

export class ChangeUserRoleDto {
  @IsEnum(RoleSlug)
  role!: RoleSlug;
}

export class StartImpersonationDto {
  @IsString()
  companyId!: string;

  @IsOptional()
  @IsString()
  targetUserId?: string;

  @IsString()
  reason!: string;
}

export class ChangeStaffRoleDto {
  @IsString()
  role!: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function actorOf(req: any): { actorId: string; actorEmail: string; ip: string; ua: string } {
  const user = req.user ?? {};
  return {
    actorId: user.id ?? user.userId ?? "system",
    actorEmail: user.email ?? "",
    ip: req.ip ?? req.headers["x-forwarded-for"] ?? null,
    ua: req.headers["user-agent"] ?? null,
  };
}

async function audit(
  prisma: PrismaService,
  auditService: PlatformAuditService,
  actor: { actorId: string; actorEmail: string; ip: string; ua: string },
  action: string,
  category: string,
  targetEntity: string,
  targetId: string | null,
  targetTenant: string | null,
  details?: Record<string, unknown>,
) {
  await auditService.record({
    actorId: actor.actorId,
    actorEmail: actor.actorEmail,
    action,
    category,
    targetEntity,
    targetId,
    targetTenant,
    correlationId: undefined,
    ipAddress: actor.ip,
    userAgent: actor.ua,
    details,
  });
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

@UseGuards(JwtAuthGuard, PlatformAdminGuard, PermissionsGuard, PlatformPermissionGuard)
@Controller("platform")
export class PlatformController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
    private readonly analytics: PlatformAnalyticsService,
    private readonly entitlements: EntitlementService,
    private readonly reconciliation: ReconciliationService,
    private readonly ops: PlatformOpsService,
    private readonly jobs: PlatformJobsService,
  ) {}

  // =========================================================================
  // Analytics / Operational Intelligence
  // =========================================================================

  @PlatformOnly()
  @Get("analytics")
  async getAnalytics(@Query("from") from?: string, @Query("to") to?: string) {
    return this.analytics.getOverview(
      from ? new Date(from) : undefined,
      to ? new Date(to) : undefined,
    );
  }

  // =========================================================================
  // Companies / Tenants
  // =========================================================================

  @PlatformOnly()
  @Get("companies")
  async listCompanies(@Request() req: any, @Query("page") page = "1", @Query("limit") limit = "20", @Query("search") search?: string) {
    const actor = actorOf(req);
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where: any = search ? { name: { contains: search, mode: "insensitive" } } : {};
    const [items, total] = await Promise.all([
      this.prisma.company.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        orderBy: { createdAt: "desc" },
        include: {
          _count: { select: { memberships: true, branches: true } },
          subscription: { include: { plan: true } },
        },
      }),
      this.prisma.company.count({ where }),
    ]);
    await audit(this.prisma, this.audit, actor, "COMPANY_LIST", "PLATFORM_ADMIN", "Company", null, null, { count: items.length, search });
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @Get("users")
  async listUsers(
    @Query("page") page = "1",
    @Query("limit") limit = "20",
    @Query("search") search?: string,
    @Query("role") role?: string,
    @Query("status") status?: string,
    @Query("companyId") companyId?: string,
  ) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

    // Build the membership filter (role / status / company) incrementally.
    const membershipSome: Record<string, unknown> = {};
    if (role) membershipSome.role = role as any;
    if (status) membershipSome.status = status.toUpperCase();
    if (companyId) membershipSome.companyId = companyId;

    const where: any = { deletedAt: null };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ];
    }
    if (Object.keys(membershipSome).length > 0) {
      where.memberships = { some: membershipSome };
    }

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        select: {
          id: true,
          email: true,
          name: true,
          nameAr: true,
          avatar: true,
          isPlatformAdmin: true,
          createdAt: true,
          memberships: {
            select: {
              role: true,
              status: true,
              company: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.user.count({ where }),
    ]);

    const items = rows.map((user) => {
      const membership = user.memberships[0];
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        nameAr: user.nameAr,
        avatar: user.avatar,
        role: membership?.role ?? (user.isPlatformAdmin ? "PLATFORM_ADMIN" : "VIEWER"),
        companyId: membership?.company.id ?? "",
        companyName: membership?.company.name ?? "",
        isPlatformAdmin: user.isPlatformAdmin,
        status: membership?.status === "ACTIVE" || !membership ? "active" : "suspended",
        createdAt: user.createdAt,
      };
    });

    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @Get("companies/:id")
  async getCompany(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({
      where: { id },
      include: {
        branches: true,
        memberships: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, isPlatformAdmin: true } } } },
        subscription: { include: { plan: { include: { entitlements: true } } } },
        companyModules: true,
        platformOverrides: true,
      },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    await audit(this.prisma, this.audit, actor, "COMPANY_VIEW", "TENANT_LIFECYCLE", "Company", id, company.id, {});
    return company;
  }

  @PlatformOnly()
  @RequirePlatformPermission("companies.write")
  @Patch("companies/:id/status")
  async changeCompanyStatus(@Request() req: any, @Param("id") id: string, @Body() body: ChangeCompanyStatusDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const updated = await this.prisma.company.update({
      where: { id },
      data: { status: body.status },
      include: { subscription: { include: { plan: true } } },
    });

    await audit(this.prisma, this.audit, actor, "COMPANY_STATUS_CHANGED", "TENANT_LIFECYCLE", "Company", id, company.id, {
      previousStatus: company.status,
      newStatus: body.status,
    });
    return updated;
  }

  @PlatformOnly()
  @Get("companies/:id/entitlements")
  async getCompanyEntitlements(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    const ents = await this.entitlements.getMyEntitlements(id);
    await audit(this.prisma, this.audit, actor, "ENTITLEMENT_INSPECT", "ENTITLEMENT", "Company", id, id, {});
    return { companyId: id, companyStatus: company.status, ...ents };
  }

  @PlatformOnly()
  @Post("reconciliation/:companyId")
  async reconcileCompany(@Request() req: any, @Param("companyId") companyId: string, @Query("apply") apply = "false") {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const doApply = apply === "true";
    const result = doApply
      ? await this.reconciliation.apply(companyId, false)
      : await this.reconciliation.dryRun(companyId);

    await audit(this.prisma, this.audit, actor, `RECONCILIATION_${doApply ? "APPLY" : "DRY_RUN"}`, "ENTITLEMENT", "Company", companyId, companyId, {
      mode: doApply ? "APPLY" : "DRY_RUN",
      result,
    });
    return result;
  }

  // =========================================================================
  // Plans
  // =========================================================================

  @PlatformOnly()
  @Get("plans")
  async listPlans() {
    return this.prisma.subscriptionPlan.findMany({
      include: { entitlements: true, _count: { select: { subscriptions: true } } },
      orderBy: { createdAt: "desc" },
    });
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.write")
  @Post("plans")
  async createPlan(@Request() req: any, @Body() body: CreatePlanDto) {
    const actor = actorOf(req);

    const existing = await this.prisma.subscriptionPlan.findUnique({ where: { code: body.code } });
    if (existing) {
      throw new BadRequestException(`Plan with code "${body.code}" already exists`);
    }

    const plan = await this.prisma.subscriptionPlan.create({
      data: {
        code: body.code,
        name: body.name,
        nameAr: body.nameAr ?? "",
        description: body.description ?? "",
        currency: body.currency ?? "SAR",
        priceMonthly: body.priceMonthly ?? 0,
        priceYearly: body.priceYearly ?? 0,
        maxUsers: body.maxUsers ?? 10,
        maxBranches: body.maxBranches ?? 2,
        storageQuotaMb: body.storageQuotaMb ?? 10240,
        trialDays: body.trialDays ?? 14,
        isPublic: body.isPublic ?? true,
        isActive: body.isActive ?? true,
        entitlements: body.moduleKeys?.length
          ? {
              create: body.moduleKeys.map((mk) => ({ moduleKey: mk, isIncluded: true })),
            }
          : undefined,
      },
      include: { entitlements: true },
    });

    await audit(this.prisma, this.audit, actor, "PLAN_CREATED", "SUBSCRIPTION", "SubscriptionPlan", plan.id, null, {
      code: plan.code,
      name: plan.name,
      moduleKeys: body.moduleKeys,
    });
    return plan;
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.write")
  @Put("plans/:id")
  async updatePlan(@Request() req: any, @Param("id") id: string, @Body() body: UpdatePlanDto) {
    const actor = actorOf(req);
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!plan) {
      throw new NotFoundException("Plan not found");
    }

    const updated = await this.prisma.subscriptionPlan.update({
      where: { id },
      data: {
        ...(body.name !== undefined && { name: body.name }),
        ...(body.nameAr !== undefined && { nameAr: body.nameAr }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.currency !== undefined && { currency: body.currency }),
        ...(body.priceMonthly !== undefined && { priceMonthly: body.priceMonthly }),
        ...(body.priceYearly !== undefined && { priceYearly: body.priceYearly }),
        ...(body.maxUsers !== undefined && { maxUsers: body.maxUsers }),
        ...(body.maxBranches !== undefined && { maxBranches: body.maxBranches }),
        ...(body.storageQuotaMb !== undefined && { storageQuotaMb: body.storageQuotaMb }),
        ...(body.trialDays !== undefined && { trialDays: body.trialDays }),
        ...(body.isPublic !== undefined && { isPublic: body.isPublic }),
        ...(body.isActive !== undefined && { isActive: body.isActive }),
      },
      include: { entitlements: true },
    });

    await audit(this.prisma, this.audit, actor, "PLAN_UPDATED", "SUBSCRIPTION", "SubscriptionPlan", id, null, {
      previousCode: plan.code,
      changes: body,
    });
    return updated;
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.write")
  @Delete("plans/:id")
  async deletePlan(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id },
      include: { subscriptions: true, entitlements: true },
    });
    if (!plan) {
      throw new NotFoundException("Plan not found");
    }
    if (plan.subscriptions && plan.subscriptions.length > 0) {
      throw new BadRequestException("Cannot delete a plan that has active subscriptions");
    }

    await this.prisma.subscriptionPlan.delete({ where: { id } });
    await audit(this.prisma, this.audit, actor, "PLAN_DELETED", "SUBSCRIPTION", "SubscriptionPlan", id, null, { code: plan.code });
    return { removed: true, code: plan.code };
  }

  @PlatformOnly()
  @Post("plans/:planId/entitlements/:moduleKey")
  async addPlanEntitlement(@Request() req: any, @Param("planId") planId: string, @Param("moduleKey") moduleKey: string) {
    const actor = actorOf(req);
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan) {
      throw new NotFoundException("Plan not found");
    }
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: moduleKey } });
    if (!module) {
      throw new NotFoundException("Module not found in catalog");
    }

    const entitlement = await this.prisma.planEntitlement.upsert({
      where: { planId_moduleKey: { planId, moduleKey } },
      create: { planId, moduleKey, isIncluded: true },
      update: { isIncluded: true },
    });
    await audit(this.prisma, this.audit, actor, "PLAN_ENTITLEMENT_ADDED", "ENTITLEMENT", "PlanEntitlement", entitlement.id, null, {
      planId,
      moduleKey,
    });
    return entitlement;
  }

  @PlatformOnly()
  @Delete("plans/:planId/entitlements/:moduleKey")
  async removePlanEntitlement(@Request() req: any, @Param("planId") planId: string, @Param("moduleKey") moduleKey: string) {
    const actor = actorOf(req);
    const entitlement = await this.prisma.planEntitlement.findUnique({
      where: { planId_moduleKey: { planId, moduleKey } },
    });
    if (!entitlement) {
      throw new NotFoundException("Plan entitlement not found");
    }
    await this.prisma.planEntitlement.delete({ where: { planId_moduleKey: { planId, moduleKey } } });
    await audit(this.prisma, this.audit, actor, "PLAN_ENTITLEMENT_REMOVED", "ENTITLEMENT", "PlanEntitlement", entitlement.id, null, {
      planId,
      moduleKey,
    });
    return { removed: true };
  }

  // =========================================================================
  // Subscriptions
  // =========================================================================

  @PlatformOnly()
  @Get("subscriptions")
  async listSubscriptions(@Query("page") page = "1", @Query("limit") limit = "20") {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const [items, total] = await Promise.all([
      this.prisma.subscription.findMany({
        skip: (p - 1) * l,
        take: l,
        include: { plan: true, company: true },
        orderBy: { updatedAt: "desc" },
      }),
      this.prisma.subscription.count(),
    ]);
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @Put("subscriptions/:companyId")
  async changeSubscription(@Request() req: any, @Param("companyId") companyId: string, @Body() body: ChangeSubscriptionDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const subscription = await this.prisma.subscription.findUnique({
      where: { companyId },
      include: { plan: { include: { entitlements: true } } },
    });
    if (!subscription) {
      throw new NotFoundException("Subscription not found for company");
    }

    const oldPlanId = subscription.planId;
    const oldStatus = subscription.status;

    // Validate plan exists and is active if changing plan
    let newPlanId = subscription.planId;
    if (body.planId && body.planId !== subscription.planId) {
      const newPlan = await this.prisma.subscriptionPlan.findUnique({ where: { id: body.planId } });
      if (!newPlan || !newPlan.isActive) {
        throw new BadRequestException("Target plan not found or not active");
      }
      newPlanId = newPlan.id;
    }

    const newStatus = body.status ?? subscription.status;
    const billingInterval = body.billingInterval ?? subscription.billingInterval;

    const updated = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.update({
        where: { companyId },
        data: {
          planId: newPlanId,
          status: newStatus,
          billingInterval,
          ...(body.status === "SUSPENDED" && { suspendedAt: new Date() }),
          ...(body.status === "ACTIVE" && { suspendedAt: null }),
        },
        include: { plan: true },
      });

      if (newPlanId !== oldPlanId || newStatus !== oldStatus) {
        await tx.subscriptionHistory.create({
          data: {
            subscriptionId: sub.id,
            companyId,
            oldPlanId,
            newPlanId,
            oldStatus,
            newStatus,
            reason: body.reason ?? "",
            actorUserId: actor.actorId,
          },
        });
      }
      return sub;
    });

    await audit(this.prisma, this.audit, actor, "SUBSCRIPTION_CHANGED", "SUBSCRIPTION", "Subscription", updated.id, companyId, {
      previousPlanId: oldPlanId,
      newPlanId,
      previousStatus: oldStatus,
      newStatus,
      reason: body.reason,
    });
    return updated;
  }

  // =========================================================================
  // Module Catalog
  // =========================================================================

  @PlatformOnly()
  @Get("modules")
  async listModules(@Query("isActive") isActive?: string) {
    const where = isActive !== undefined ? { isActive: isActive === "true" } : {};
    return this.prisma.moduleCatalog.findMany({
      where,
      include: { planEntitlements: true, companyModules: { take: 5 } },
      orderBy: { key: "asc" },
    });
  }

  @PlatformOnly()
  @Post("modules")
  async createModule(@Request() req: any, @Body() body: UpsertModuleDto) {
    const actor = actorOf(req);
    const existing = await this.prisma.moduleCatalog.findUnique({ where: { key: body.key } });
    if (existing) {
      throw new BadRequestException(`Module with key "${body.key}" already exists`);
    }

    const module = await this.prisma.moduleCatalog.create({
      data: {
        key: body.key,
        name: body.name,
        nameAr: body.nameAr ?? "",
        description: body.description ?? "",
        category: body.category ?? "CORE",
        isActive: body.isActive ?? true,
      },
    });
    await audit(this.prisma, this.audit, actor, "MODULE_CATALOG_CREATED", "ENTITLEMENT", "ModuleCatalog", module.id, null, {
      key: module.key,
      name: module.name,
    });
    return module;
  }

  @PlatformOnly()
  @Put("modules/:id")
  async updateModule(@Request() req: any, @Param("id") id: string, @Body() body: Partial<UpsertModuleDto>) {
    const actor = actorOf(req);
    const module = await this.prisma.moduleCatalog.findUnique({ where: { id } });
    if (!module) {
      throw new NotFoundException("Module not found");
    }

    const updated = await this.prisma.moduleCatalog.update({
      where: { id },
      data: {
        ...(body.key !== undefined && { key: body.key }),
        ...(body.name !== undefined && { name: body.name }),
        ...(body.nameAr !== undefined && { nameAr: body.nameAr }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.category !== undefined && { category: body.category }),
        ...(body.isActive !== undefined && { isActive: body.isActive }),
      },
    });
    await audit(this.prisma, this.audit, actor, "MODULE_CATALOG_UPDATED", "ENTITLEMENT", "ModuleCatalog", id, null, {
      key: module.key,
      changes: body,
    });
    return updated;
  }

  @PlatformOnly()
  @Delete("modules/:id")
  async deleteModule(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const module = await this.prisma.moduleCatalog.findUnique({
      where: { id },
      include: { companyModules: true, planEntitlements: true, platformOverrides: true },
    });
    if (!module) {
      throw new NotFoundException("Module not found");
    }
    if (module.companyModules && module.companyModules.length > 0) {
      throw new BadRequestException("Cannot delete a module that is configured for one or more companies");
    }
    if (module.planEntitlements && module.planEntitlements.length > 0) {
      throw new BadRequestException("Cannot delete a module that is referenced by plan entitlements");
    }

    await this.prisma.moduleCatalog.delete({ where: { id } });
    await audit(this.prisma, this.audit, actor, "MODULE_CATALOG_DELETED", "ENTITLEMENT", "ModuleCatalog", id, null, { key: module.key });
    return { removed: true, key: module.key };
  }

  // =========================================================================
  // Company Module Activation
  // =========================================================================

  @PlatformOnly()
  @Get("company-modules/:companyId")
  async listCompanyModules(@Param("companyId") companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    return this.prisma.companyModule.findMany({
      where: { companyId },
      include: { module: true },
      orderBy: { moduleKey: "asc" },
    });
  }

  @PlatformOnly()
  @Post("company-modules/:companyId/:moduleKey/enable")
  async enableCompanyModule(@Request() req: any, @Param("companyId") companyId: string, @Param("moduleKey") moduleKey: string, @Body() body?: ToggleCompanyModuleDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: moduleKey } });
    if (!module) {
      throw new NotFoundException("Module not found in catalog");
    }

    // Subscription lifecycle gating — a suspended/expired company cannot activate modules.
    const sub = await this.prisma.subscription.findUnique({ where: { companyId }, include: { plan: true } });
    if (!sub) {
      throw new BadRequestException("Company has no subscription; cannot activate modules");
    }
    if (sub.status === "SUSPENDED" || sub.status === "EXPIRED") {
      throw new ForbiddenException(`Cannot activate modules: company subscription is ${sub.status}`);
    }
    if (sub.status === "CANCELLED" && sub.currentPeriodEnd <= new Date()) {
      throw new ForbiddenException("Cannot activate modules: company subscription has expired");
    }

    // Plan entitlement check
    const planEnts = (sub.plan as any)?.entitlements ?? [];
    const entitled = planEnts.some((e: any) => e.moduleKey === moduleKey && e.isIncluded);
    if (!entitled) {
      // Check for a platform GRANT override
      const override = await this.prisma.platformModuleOverride.findUnique({
        where: { companyId_moduleKey: { companyId, moduleKey } },
      });
      const activeOverride = override && (!override.startsAt || override.startsAt <= new Date()) && (!override.expiresAt || override.expiresAt > new Date());
      if (!activeOverride || override.overrideType !== "GRANT") {
        throw new ForbiddenException(`Module "${module.name}" is not included in the company's plan entitlement`);
      }
    }

    // Company status gating
    if (company.status === "SUSPENDED" || company.status === "ARCHIVED") {
      throw new ForbiddenException(`Cannot activate modules: company is ${company.status}`);
    }

    const cm = await this.prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      create: { companyId, moduleKey, isEnabled: true, updatedByUserId: actor.actorId },
      update: { isEnabled: true, updatedByUserId: actor.actorId },
    });

    await audit(this.prisma, this.audit, actor, "MODULE_ENABLED", "TENANT_LIFECYCLE", "CompanyModule", cm.id, companyId, {
      moduleKey,
      companyId,
      actor: actor.actorId,
    });
    return cm;
  }

  @PlatformOnly()
  @Post("company-modules/:companyId/:moduleKey/disable")
  async disableCompanyModule(@Request() req: any, @Param("companyId") companyId: string, @Param("moduleKey") moduleKey: string, @Body() body?: ToggleCompanyModuleDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: moduleKey } });
    if (!module) {
      throw new NotFoundException("Module not found in catalog");
    }
    if (module.isActive === false) {
      throw new BadRequestException("Module is not active in the global catalog");
    }

    // Platform DENY overrides take precedence — cannot enable while denied, but can disable.
    const override = await this.prisma.platformModuleOverride.findUnique({
      where: { companyId_moduleKey: { companyId, moduleKey } },
    });
    const activeOverride = override && (!override.startsAt || override.startsAt <= new Date()) && (!override.expiresAt || override.expiresAt > new Date());
    if (activeOverride && override.overrideType === "DENY") {
      throw new ForbiddenException(`Module "${module.name}" is platform-denied for this company`);
    }

    const cm = await this.prisma.companyModule.findUnique({
      where: { companyId_moduleKey: { companyId, moduleKey } },
    });
    if (!cm) {
      throw new NotFoundException("Company module configuration not found");
    }

    const updated = await this.prisma.companyModule.update({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      data: { isEnabled: false, updatedByUserId: actor.actorId },
    });

    await audit(this.prisma, this.audit, actor, "MODULE_DISABLED", "TENANT_LIFECYCLE", "CompanyModule", updated.id, companyId, {
      moduleKey,
      companyId,
      actor: actor.actorId,
    });
    return updated;
  }

  // =========================================================================
  // Platform Module Overrides
  // =========================================================================

  @PlatformOnly()
  @Get("overrides")
  async listOverrides(@Query("page") page = "1", @Query("limit") limit = "20") {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const [items, total] = await Promise.all([
      this.prisma.platformModuleOverride.findMany({
        skip: (p - 1) * l,
        take: l,
        include: { company: true, module: true },
        orderBy: { updatedAt: "desc" },
      }),
      this.prisma.platformModuleOverride.count(),
    ]);
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @RequirePlatformPermission("overrides.write")
  @Post("overrides")
  async createOverride(@Request() req: any, @Body() body: PlatformOverrideDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: body.companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: body.moduleKey } });
    if (!module) {
      throw new NotFoundException("Module not found in catalog");
    }

    const override = await this.prisma.platformModuleOverride.upsert({
      where: { companyId_moduleKey: { companyId: body.companyId, moduleKey: body.moduleKey } },
      create: {
        companyId: body.companyId,
        moduleKey: body.moduleKey,
        overrideType: body.overrideType,
        reason: body.reason ?? "",
        actorUserId: actor.actorId,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      },
      update: {
        overrideType: body.overrideType,
        reason: body.reason ?? "",
        actorUserId: actor.actorId,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        updatedAt: new Date(),
      },
    });
    await audit(this.prisma, this.audit, actor, "OVERRIDE_CREATE", "ENTITLEMENT", "PlatformModuleOverride", override.id, body.companyId, {
      moduleKey: body.moduleKey,
      overrideType: body.overrideType,
      reason: body.reason,
    });
    return override;
  }

  @PlatformOnly()
  @Get("audit")
  async listAudit(@Query("page") page = "1", @Query("limit") limit = "20") {
    return this.audit.list(parseInt(page, 10) || 1, parseInt(limit, 10) || 20);
  }

  // =========================================================================
  // Global User Directory — privileged mutations (NestJS + Prisma only)
  // =========================================================================

  @PlatformOnly()
  @RequirePlatformPermission("users.write")
  @Patch("users/:userId/status")
  async changeUserStatus(
    @Request() req: any,
    @Param("userId") userId: string,
    @Body() body: ChangeUserStatusDto,
  ) {
    const actor = actorOf(req);
    if (userId === actor.actorId) {
      throw new ForbiddenException("Platform administrators cannot modify their own tenant identity here");
    }

    const membership = await this.prisma.companyMembership.findUnique({
      where: { userId },
    });
    if (!membership) {
      throw new NotFoundException("User membership not found");
    }

    const previousStatus = membership.status;
    const updated = await this.prisma.companyMembership.update({
      where: { userId },
      data: { status: body.status },
    });

    await audit(
      this.prisma,
      this.audit,
      actor,
      "USER_STATUS_CHANGED",
      "SECURITY",
      "User",
      userId,
      membership.companyId,
      { previousStatus, newStatus: body.status, membershipId: updated.id },
    );

    return updated;
  }

  @PlatformOnly()
  @RequirePlatformPermission("users.write")
  @Patch("users/:userId/role")
  async changeUserRole(
    @Request() req: any,
    @Param("userId") userId: string,
    @Body() body: ChangeUserRoleDto,
  ) {
    const actor = actorOf(req);
    if (userId === actor.actorId) {
      throw new ForbiddenException("Platform administrators cannot modify their own tenant identity here");
    }

    const membership = await this.prisma.companyMembership.findUnique({
      where: { userId },
    });
    if (!membership) {
      throw new NotFoundException("User membership not found");
    }

    const previousRole = membership.role;
    const updated = await this.prisma.companyMembership.update({
      where: { userId },
      data: { role: body.role as any },
    });

    await audit(
      this.prisma,
      this.audit,
      actor,
      "USER_ROLE_CHANGED",
      "SECURITY",
      "User",
      userId,
      membership.companyId,
      { previousRole, newRole: body.role, membershipId: updated.id },
    );

    return updated;
  }

  // =========================================================================
  // Platform Staff (users with isPlatformAdmin = true) — NestJS + Prisma only
  // =========================================================================

  @PlatformOnly()
  @Get("staff")
  async listStaff(
    @Query("page") page = "1",
    @Query("limit") limit = "20",
    @Query("search") search?: string,
  ) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where: any = { isPlatformAdmin: true, deletedAt: null };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        select: { id: true, name: true, nameAr: true, email: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items: rows, total, page: p, limit: l };
  }

  // =========================================================================
  // Platform Sessions (RefreshToken rows for platform staff)
  // =========================================================================

  @PlatformOnly()
  @Get("sessions")
  async listSessions(@Query("page") page = "1", @Query("limit") limit = "20") {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const now = new Date();
    const [rows, total] = await Promise.all([
      this.prisma.refreshToken.findMany({
        where: { user: { isPlatformAdmin: true } },
        skip: (p - 1) * l,
        take: l,
        select: { id: true, userId: true, expiresAt: true, createdAt: true, user: { select: { email: true, name: true } } },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.refreshToken.count({ where: { user: { isPlatformAdmin: true } } }),
    ]);
    const items = rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user.name,
      userEmail: r.user.email,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      status: r.expiresAt > now ? "ACTIVE" : "EXPIRED",
    }));
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @RequirePlatformPermission("sessions.revoke")
  @Delete("sessions/:id")
  async revokeSession(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const session = await this.prisma.refreshToken.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
    if (!session) throw new NotFoundException("Session not found");
    await this.prisma.refreshToken.delete({ where: { id } });
    await audit(this.prisma, this.audit, actor, "SESSION_REVOKED", "SECURITY", "RefreshToken", id, null, {
      userEmail: session.user.email,
    });
    return { revoked: true };
  }

  // =========================================================================
  // Impersonation / Support Access (controlled, audited, mandatory expiry)
  // =========================================================================

  @PlatformOnly()
  @Get("impersonation")
  async listImpersonation(@Query("page") page = "1", @Query("limit") limit = "20") {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const [rows, total] = await Promise.all([
      this.prisma.impersonationSession.findMany({
        skip: (p - 1) * l,
        take: l,
        include: { targetCompany: { select: { name: true } } },
        orderBy: { startedAt: "desc" },
      }),
      this.prisma.impersonationSession.count(),
    ]);
    const items = rows.map((r) => ({
      id: r.id,
      companyId: r.targetCompanyId,
      companyName: r.targetCompany.name,
      targetUserId: r.targetUserId,
      reason: r.reason,
      startedAt: r.startedAt,
      expiresAt: r.expiresAt,
      revokedAt: r.revokedAt,
      status: r.revokedAt ? "REVOKED" : r.expiresAt > new Date() ? "ACTIVE" : "EXPIRED",
    }));
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @RequirePlatformPermission("impersonation.start")
  @Post("impersonation")
  async startImpersonation(@Request() req: any, @Body() body: StartImpersonationDto) {
    const actor = actorOf(req);
    if (!body.reason || body.reason.trim().length < 3) {
      throw new BadRequestException("A reason (min 3 chars) is required to start impersonation");
    }
    const company = await this.prisma.company.findUnique({ where: { id: body.companyId } });
    if (!company) throw new NotFoundException("Company not found");

    const tokenHash = randomBytes(32).toString("hex");
    const session = await this.prisma.impersonationSession.create({
      data: {
        platformAdminId: actor.actorId,
        targetCompanyId: body.companyId,
        targetUserId: body.targetUserId ?? null,
        reason: body.reason.trim(),
        sessionTokenHash: tokenHash,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        ipAddress: actor.ip,
        userAgent: actor.ua,
      },
    });
    await audit(this.prisma, this.audit, actor, "IMPERSONATION_STARTED", "SECURITY", "ImpersonationSession", session.id, body.companyId, {
      companyName: company.name,
      reason: body.reason,
    });
    return { id: session.id, expiresAt: session.expiresAt, companyName: company.name };
  }

  @PlatformOnly()
  @Post("impersonation/:id/stop")
  async stopImpersonation(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const session = await this.prisma.impersonationSession.findUnique({ where: { id } });
    if (!session) throw new NotFoundException("Impersonation session not found");
    if (session.revokedAt) return { stopped: true, alreadyRevoked: true };
    await this.prisma.impersonationSession.update({
      where: { id },
      data: { revokedAt: new Date(), revocationReason: "Stopped by platform admin" },
    });
    await audit(this.prisma, this.audit, actor, "IMPERSONATION_ENDED", "SECURITY", "ImpersonationSession", id, session.targetCompanyId, {});
    return { stopped: true };
  }

  // =========================================================================
  // Onboarding / Usage / Health / Invoices (read-only operational views)
  // =========================================================================

  @PlatformOnly()
  @Get("onboarding")
  async getOnboarding(@Query("limit") limit = "100") {
    return this.ops.getOnboarding(Math.min(200, Math.max(1, parseInt(limit, 10) || 100)));
  }

  @PlatformOnly()
  @Get("usage")
  async getUsage(@Query("limit") limit = "100") {
    return this.ops.getUsage(Math.min(200, Math.max(1, parseInt(limit, 10) || 100)));
  }

  @PlatformOnly()
  @Get("health")
  async getHealth() {
    return this.ops.getHealth();
  }

  @PlatformOnly()
  @Get("invoices")
  async listInvoices(@Query("page") page = "1", @Query("limit") limit = "20", @Query("status") status?: string) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where: any = { deletedAt: null };
    if (status) where.status = status as any;
    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        include: { company: { select: { name: true } } },
        orderBy: { issueDate: "desc" },
      }),
      this.prisma.invoice.count({ where }),
    ]);
    const items = rows.map((r) => ({
      id: r.id,
      invoiceNumber: r.invoiceNumber,
      companyId: r.companyId,
      companyName: r.company?.name ?? "",
      status: r.status,
      currency: r.currency,
      grandTotal: r.grandTotal,
      amountPaid: r.amountPaid,
      issueDate: r.issueDate,
      dueDate: r.dueDate,
    }));
    return { items, total, page: p, limit: l };
  }

  // =========================================================================
  // Staff role / status management (staff.manage) + Trials + Notifications
  // =========================================================================

  @PlatformOnly()
  @RequirePlatformPermission("staff.manage")
  @Patch("staff/:id/role")
  async changeStaffRole(@Request() req: any, @Param("id") id: string, @Body() body: ChangeStaffRoleDto) {
    const actor = actorOf(req);
    if (id === actor.actorId) {
      throw new ForbiddenException("Platform administrators cannot change their own role");
    }
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || !target.isPlatformAdmin) throw new NotFoundException("Platform staff not found");
    const updated = await this.prisma.user.update({
      where: { id },
      data: { platformRole: body.role },
      select: { id: true, email: true, platformRole: true },
    });
    await audit(this.prisma, this.audit, actor, "STAFF_ROLE_CHANGED", "SECURITY", "User", id, null, {
      previousRole: target.platformRole,
      newRole: body.role,
    });
    return updated;
  }

  @PlatformOnly()
  @RequirePlatformPermission("staff.manage")
  @Patch("staff/:id/status")
  async changeStaffStatus(@Request() req: any, @Param("id") id: string, @Body() body: { isActive: boolean }) {
    const actor = actorOf(req);
    if (id === actor.actorId) {
      throw new ForbiddenException("Platform administrators cannot deactivate their own account");
    }
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || !target.isPlatformAdmin) throw new NotFoundException("Platform staff not found");
    await this.prisma.user.update({ where: { id }, data: { isPlatformAdmin: body.isActive } });
    await audit(this.prisma, this.audit, actor, body.isActive ? "STAFF_ACTIVATED" : "STAFF_DEACTIVATED", "SECURITY", "User", id, null, {});
    return { id, isActive: body.isActive };
  }

  @PlatformOnly()
  @Get("roles")
  async listRoles() {
    return {
      roles: PLATFORM_ROLES.map((role) => ({ role, permissions: ROLE_PERMISSIONS[role] })),
      permissions: PLATFORM_PERMISSIONS,
    };
  }

  @PlatformOnly()
  @Get("jobs")
  async listJobs() {
    return { jobs: await this.jobs.listStatuses() };
  }

  @PlatformOnly()
  @Get("jobs/runs")
  async listJobRuns(@Query("jobKey") jobKey?: string, @Query("limit") limit = "50") {
    return { items: await this.jobs.listRuns(jobKey, parseInt(limit, 10) || 50) };
  }

  @PlatformOnly()
  @RequirePlatformPermission("operations.manage")
  @Post("jobs/:key/run")
  async runJob(@Request() req: any, @Param("key") key: string) {
    const actor = actorOf(req);
    const result = await this.jobs.runNow(key, actor.actorId);
    if (!result) throw new NotFoundException("Job not found");
    await audit(this.prisma, this.audit, actor, "JOB_RUN", "OPERATIONS", "PlatformJob", key, null, { processed: result.processed });
    return { key, ...result };
  }

  @PlatformOnly()
  @RequirePlatformPermission("operations.manage")
  @Post("jobs/:key/enable")
  async enableJob(@Request() req: any, @Param("key") key: string, @Body() body: { enabled: boolean }) {
    const actor = actorOf(req);
    const ok = this.jobs.setEnabled(key, body.enabled);
    if (!ok) throw new NotFoundException("Job not found");
    await audit(this.prisma, this.audit, actor, body.enabled ? "JOB_ENABLED" : "JOB_DISABLED", "OPERATIONS", "PlatformJob", key, null, {});
    return { key, enabled: body.enabled };
  }

  @PlatformOnly()
  @Get("trials")
  async listTrials(@Query("page") page = "1", @Query("limit") limit = "20", @Query("status") status?: string) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const now = new Date();
    const where: any = {};
    if (status === "ACTIVE") where.status = "ACTIVE";
    else if (status === "EXPIRED") where.status = "EXPIRED";
    else if (status === "CONVERTED") where.status = "CONVERTED";
    else if (status === "EXPIRING") {
      where.status = "ACTIVE";
      where.expiresAt = { gte: now, lte: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) };
    }
    const [rows, total] = await Promise.all([
      this.prisma.trialClaim.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        include: { company: { select: { name: true } } },
        orderBy: { claimedAt: "desc" },
      }),
      this.prisma.trialClaim.count({ where }),
    ]);
    const items = rows.map((t) => {
      const ms = t.expiresAt.getTime() - now.getTime();
      return {
        id: t.id,
        companyId: t.companyId,
        companyName: t.company.name,
        status: t.status,
        claimedAt: t.claimedAt,
        expiresAt: t.expiresAt,
        daysRemaining: Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000))),
      };
    });
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @Get("notifications")
  async listNotifications(@Query("page") page = "1", @Query("limit") limit = "20", @Query("unread") unread?: string) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where: any = unread === "true" ? { read: false } : {};
    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.platformNotification.findMany({ where, skip: (p - 1) * l, take: l, orderBy: { createdAt: "desc" } }),
      this.prisma.platformNotification.count({ where }),
      this.prisma.platformNotification.count({ where: { read: false } }),
    ]);
    return { items: rows, total, unread: unreadCount, page: p, limit: l };
  }

  @PlatformOnly()
  @Post("notifications/:id/read")
  async markNotificationRead(@Param("id") id: string) {
    await this.prisma.platformNotification.update({ where: { id }, data: { read: true } });
    return { id, read: true };
  }

  @PlatformOnly()
  @Post("notifications/read-all")
  async markAllNotificationsRead() {
    await this.prisma.platformNotification.updateMany({ where: { read: false }, data: { read: true } });
    return { ok: true };
  }
}
