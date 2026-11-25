import { Controller, Get, Post, Body, UseGuards, Param, Query } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PlatformAdminGuard } from "./platform-admin.guard";
import { PrismaService } from "../common/prisma.service";
import { PlatformAuditService } from "./platform-audit.service";

@Controller("platform")
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class PlatformController {
  constructor(private readonly prisma: PrismaService, private readonly audit: PlatformAuditService) {}

  @Post("company-modules/:companyId/:moduleKey/enable")
  async enableModule(@Param("companyId") companyId: string, @Param("moduleKey") moduleKey: string, @Query("actorId") actorId?: string) {
    const cm = await this.prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      update: { isEnabled: true },
      create: { companyId, moduleKey, isEnabled: true },
    });
    await this.audit.record(actorId || "platform", "MODULE_ENABLE", moduleKey, companyId, "enable");
    return cm;
  }

  @Post("company-modules/:companyId/:moduleKey/disable")
  async disableModule(@Param("companyId") companyId: string, @Param("moduleKey") moduleKey: string, @Query("actorId") actorId?: string) {
    const cm = await this.prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      update: { isEnabled: false },
      create: { companyId, moduleKey, isEnabled: false },
    });
    await this.audit.record(actorId || "platform", "MODULE_DISABLE", moduleKey, companyId, "disable");
    return cm;
  }

  @Post("overrides")
  async createOverride(@Body() body: any) {
    const o = await this.prisma.platformModuleOverride.create({ data: { companyId: body.companyId, moduleKey: body.moduleKey, overrideType: body.overrideType, reason: body.reason || "", actorUserId: body.actorId } });
    await this.audit.record(body.actorId || "platform", "OVERRIDE_CREATE", body.moduleKey, body.companyId, body.reason);
    return o;
  }

  @Get("companies")
  async listCompanies(@Query("page") page = "1", @Query("limit") limit = "20", @Query("search") search?: string) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where = search ? { name: { contains: search, mode: "insensitive" as any } } : {};
    const [items, total] = await Promise.all([
      this.prisma.company.findMany({ where, skip: (p - 1) * l, take: l, orderBy: { createdAt: "desc" } }),
      this.prisma.company.count({ where }),
    ]);
    return { items, total, page: p, limit: l };
  }

  @Get("companies/:id")
  async getCompany(@Param("id") id: string) {
    return this.prisma.company.findUnique({ where: { id }, include: { branches: true, memberships: true, subscription: { include: { plan: true } }, companyModules: true } });
  }

  @Get("audit")
  async listAudit(@Query("page") page = "1", @Query("limit") limit = "20") {
    return this.audit.list(parseInt(page, 10) || 1, parseInt(limit, 10) || 20);
  }

  @Get("subscriptions")
  async listSubscriptions(@Query("page") page = "1", @Query("limit") limit = "20") {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const [items, total] = await Promise.all([
      this.prisma.subscription.findMany({ skip: (p - 1) * l, take: l, include: { plan: true, company: true } }),
      this.prisma.subscription.count(),
    ]);
    return { items, total, page: p, limit: l };
  }

  @Get("plans")
  async listPlans() {
    return this.prisma.subscriptionPlan.findMany({ include: { entitlements: true } });
  }

  @Get("modules")
  async listModules() {
    return this.prisma.moduleCatalog.findMany({ include: { planEntitlements: true } });
  }

  @Get("company-modules/:companyId")
  async listCompanyModules(@Param("companyId") companyId: string) {
    return this.prisma.companyModule.findMany({ where: { companyId } });
  }
}
