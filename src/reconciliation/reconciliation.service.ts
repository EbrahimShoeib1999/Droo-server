import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";

@Injectable()
export class ReconciliationService {
  constructor(private readonly prisma: PrismaService) {}

  async snapshot(companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    const members = await this.prisma.companyMembership.findMany({ where: { companyId } });
    const sub = await this.prisma.subscription.findUnique({ where: { companyId } });
    const mods = await this.prisma.companyModule.findMany({ where: { companyId } });
    return { companyId, company, members, subscription: sub, companyModules: mods, capturedAt: new Date().toISOString() };
  }

  async dryRun(companyId: string) {
    const snap = await this.snapshot(companyId);
    const diff: any[] = [];
    if (!snap.subscription) {
      diff.push({ tenantId: companyId, current: "no subscription", proposed: "LEGACY_GRANDFATHERED (compatibility)", reason: "missing subscription", risk: "HIGH", action: "assign grandfathered", requiresOwnerApproval: true });
    }
    const catalog = await this.prisma.moduleCatalog.findMany({ where: { isActive: true } });
    for (const m of catalog) {
      const cm = snap.companyModules.find((x: any) => x.moduleKey === m.key);
      if (!cm) {
        diff.push({ tenantId: companyId, current: `module ${m.key} absent`, proposed: "CompanyModule disabled (no access grant)", reason: "missing CompanyModule", risk: "MEDIUM", action: "create disabled record", requiresOwnerApproval: false });
      }
    }
    return { mode: "DRY_RUN", companyId, diff };
  }

  async apply(companyId: string, dryRun = true) {
    if (dryRun) return this.dryRun(companyId);
    return this.prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.findUnique({ where: { companyId } });
      if (!sub) {
        const plan = (await tx.subscriptionPlan.findFirst({ where: { code: "LEGACY_GRANDFATHERED", isActive: true } })) || (await tx.subscriptionPlan.findFirst({ where: { isActive: true } }));
        if (plan) {
          const now = new Date();
          await tx.subscription.create({ data: { companyId, planId: plan.id, status: "ACTIVE", currentPeriodStart: now, currentPeriodEnd: new Date(now.getTime() + 365 * 86400000) } });
        }
      }
      const catalog = await tx.moduleCatalog.findMany({ where: { isActive: true } });
      for (const m of catalog) {
        const exists = await tx.companyModule.findUnique({ where: { companyId_moduleKey: { companyId, moduleKey: m.key } } });
        if (!exists) {
          await tx.companyModule.create({ data: { companyId, moduleKey: m.key, isEnabled: false } });
        }
      }
      return { mode: "APPLY", companyId, status: "completed" };
    });
  }
}
