import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { PrismaService } from "../common/prisma.service.js";

/**
 * The pricing screen reads /pricing: a plan with a name, an amount, an interval
 * and its feature list. SubscriptionPlan is the table that holds plans, so this
 * projects it into that shape and writes back to it.
 */
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("platform_core")
@Controller("pricing")
export class PricingController {
  constructor(private readonly prisma: PrismaService) {}

  private present(plan: any) {
    return {
      id: plan.id,
      name: plan.name,
      amount: plan.priceMonthly,
      currency: plan.currency,
      interval: "monthly",
      features: [
        `${plan.maxUsers} مستخدم`,
        `${plan.maxBranches} فرع`,
        `${Math.round(plan.storageQuotaMb / 1024)} جيجابايت`,
      ],
      isActive: plan.isActive,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    };
  }

  @Get()
  @RequirePermission("platform.companies.view")
  @ResponseMessage("Pricing plans listed")
  async list() {
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { priceMonthly: "asc" },
    });
    return plans.map((p) => this.present(p));
  }

  @Post()
  @RequirePermission("platform.companies.manage")
  @ResponseMessage("Pricing plan created")
  async create(@Body() body: any, @CurrentUser() user: any) {
    const code = String(body?.name ?? "plan")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06FF]+/g, "-")
      .slice(0, 40);
    const plan = await this.prisma.subscriptionPlan.create({
      data: {
        code: `${code || "plan"}-${Date.now().toString(36)}`,
        name: String(body?.name ?? "خطة جديدة"),
        nameAr: String(body?.name ?? "خطة جديدة"),
        currency: String(body?.currency ?? "EGP"),
        priceMonthly: Number(body?.amount ?? 0),
        priceYearly: Number(body?.amount ?? 0) * 10,
        isActive: body?.isActive !== false,
      },
    });
    return this.present(plan);
  }
}
