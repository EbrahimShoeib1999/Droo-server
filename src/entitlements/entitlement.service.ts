import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";

export type SubscriptionStatus =
  | "TRIALING"
  | "ACTIVE"
  | "PAST_DUE"
  | "GRACE_PERIOD"
  | "SUSPENDED"
  | "CANCELLED"
  | "EXPIRED";

@Injectable()
export class EntitlementService {
  constructor(private readonly prisma: PrismaService) {}

  async getSubscription(companyId: string) {
    return this.prisma.subscription.findUnique({ where: { companyId }, include: { plan: { include: { entitlements: true } } } });
  }

  async hasModuleAccess(companyId: string, moduleKey: string): Promise<boolean> {
    const sub = await this.getSubscription(companyId);
    if (!sub) return false;
    const now = new Date();
    const status = sub.status as SubscriptionStatus;

    // Platform override first
    const override = await this.prisma.platformModuleOverride.findUnique({ where: { companyId_moduleKey: { companyId, moduleKey } } });
    if (override) {
      const active = (!override.startsAt || override.startsAt <= now) && (!override.expiresAt || override.expiresAt > now);
      if (active) {
        if (override.overrideType === "DENY") return false;
        if (override.overrideType === "GRANT") {
          const cm = await this.prisma.companyModule.findUnique({ where: { companyId_moduleKey: { companyId, moduleKey } } });
          if (cm && !cm.isEnabled) return false;
          // lifecycle still applies
          if (status === "SUSPENDED" || status === "EXPIRED") return false;
          if (status === "CANCELLED" && sub.currentPeriodEnd <= now) return false;
          return true;
        }
      }
    }

    // lifecycle gating
    if (status === "SUSPENDED" || status === "EXPIRED") return false;
    if (status === "CANCELLED" && sub.currentPeriodEnd <= now) return false;

    // plan entitlement
    const entitled = sub.plan.entitlements.some((e: any) => e.moduleKey === moduleKey && e.isIncluded);
    if (!entitled) return false;

    // company module toggle
    const cm = await this.prisma.companyModule.findUnique({ where: { companyId_moduleKey: { companyId, moduleKey } } });
    if (cm && !cm.isEnabled) return false;

    return true;
  }

  async getMyEntitlements(companyId: string) {
    const sub = await this.getSubscription(companyId);
    if (!sub) return { plan: null, subscriptionStatus: null, modules: {}, quotas: {} };
    const modules: Record<string, boolean> = {};
    for (const e of sub.plan.entitlements) {
      const cm = await this.prisma.companyModule.findUnique({ where: { companyId_moduleKey: { companyId, moduleKey: e.moduleKey } } });
      const override = await this.prisma.platformModuleOverride.findUnique({ where: { companyId_moduleKey: { companyId, moduleKey: e.moduleKey } } });
      let allowed = e.isIncluded;
      if (override && (!override.expiresAt || override.expiresAt > new Date()) && override.startsAt <= new Date()) {
        if (override.overrideType === "DENY") allowed = false;
        if (override.overrideType === "GRANT") allowed = true;
      }
      if (cm && !cm.isEnabled) allowed = false;
      modules[e.moduleKey] = allowed;
    }
    return {
      plan: sub.plan.code,
      subscriptionStatus: sub.status,
      modules,
      quotas: { maxUsers: sub.plan.maxUsers, maxBranches: sub.plan.maxBranches, storageQuotaMb: sub.plan.storageQuotaMb },
    };
  }
}
