import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";

/**
 * PlatformOpsService — real operational aggregations for the Platform Control
 * Plane (onboarding completion, usage/quotas, system health). Every value is
 * computed from live PostgreSQL rows via Prisma; nothing is fabricated.
 */

export interface OnboardingCheck {
  key: string;
  ok: boolean;
}

export interface CompanyOnboarding {
  companyId: string;
  companyName: string;
  status: string | null;
  checks: OnboardingCheck[];
  completed: number;
  total: number;
  percent: number;
  state: "NOT_STARTED" | "IN_PROGRESS" | "READY" | "COMPLETED" | "BLOCKED";
}

export interface CompanyUsage {
  companyId: string;
  companyName: string;
  planName: string | null;
  users: number;
  maxUsers: number | null;
  branches: number;
  maxBranches: number | null;
  modulesEnabled: number;
  storageBytes: number;
  storageQuotaBytes: number | null;
  overQuota: boolean;
}

export interface PlatformHealth {
  generatedAt: string;
  db: "healthy" | "critical";
  authConfigured: boolean;
  counts: {
    companies: number;
    users: number;
    subscriptions: number;
    modules: number;
    auditEvents: number;
  };
}

@Injectable()
export class PlatformOpsService {
  constructor(private readonly prisma: PrismaService) {}

  async getOnboarding(limit = 100): Promise<CompanyOnboarding[]> {
    const companies = await this.prisma.company.findMany({
      where: { deletedAt: null },
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        branches: { select: { id: true } },
        memberships: { select: { id: true } },
        subscription: { select: { id: true } },
        companyModules: { select: { id: true } },
      },
    });

    return companies.map((c) => {
      const checks: OnboardingCheck[] = [
        { key: "profile", ok: Boolean(c.name && c.code) },
        { key: "subscription", ok: Boolean(c.subscription) },
        { key: "branches", ok: (c.branches?.length ?? 0) > 0 },
        { key: "users", ok: (c.memberships?.length ?? 0) > 0 },
        { key: "modules", ok: (c.companyModules?.length ?? 0) > 0 },
      ];
      const completed = checks.filter((ch) => ch.ok).length;
      const total = checks.length;
      const percent = Math.round((completed / total) * 100);
      let state: CompanyOnboarding["state"];
      if (c.status === "SUSPENDED" || c.status === "ARCHIVED") state = "BLOCKED";
      else if (completed === total) state = "COMPLETED";
      else if (completed === 0) state = "NOT_STARTED";
      else if (percent >= 80) state = "READY";
      else state = "IN_PROGRESS";
      return {
        // `id` and `progress` are what the onboarding screen's type declares
        id: c.id,
        progress: percent,
        startedAt: (c as any).onboardingStartedAt ?? c.createdAt,
        completedAt: (c as any).onboardingCompletedAt ?? null,
        companyId: c.id,
        companyName: c.name,
        status: c.status,
        checks,
        completed,
        total,
        percent,
        state,
      };
    });
  }

  async getUsage(limit = 100): Promise<CompanyUsage[]> {
    const companies = await this.prisma.company.findMany({
      where: { deletedAt: null },
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { memberships: true, branches: true } },
        subscription: { select: { plan: { select: { name: true, maxUsers: true, maxBranches: true, storageQuotaMb: true } } } },
        companyModules: { where: { isEnabled: true }, select: { id: true } },
      },
    });

    // Storage: sum COMMITTED reservations per company (BigInt → Number, safe for
    // realistic dev sizes).
    const storageGroups = await this.prisma.storageReservation.groupBy({
      by: ["companyId"],
      where: { status: "COMMITTED" },
      _sum: { sizeBytes: true },
    });
    const storageByCompany = new Map<string, number>();
    for (const g of storageGroups) {
      storageByCompany.set(g.companyId, Number(g._sum.sizeBytes ?? 0));
    }

    return companies.map((c) => {
      const plan = c.subscription?.plan;
      const maxUsers = plan?.maxUsers ?? null;
      const maxBranches = plan?.maxBranches ?? null;
      const storageQuotaBytes = plan?.storageQuotaMb != null ? plan.storageQuotaMb * 1024 * 1024 : null;
      const storageBytes = storageByCompany.get(c.id) ?? 0;
      const users = c._count.memberships;
      const branches = c._count.branches;
      const overQuota =
        (maxUsers != null && users > maxUsers) ||
        (maxBranches != null && branches > maxBranches) ||
        (storageQuotaBytes != null && storageBytes > storageQuotaBytes);
      return {
        companyId: c.id,
        companyName: c.name,
        planName: plan?.name ?? null,
        users,
        maxUsers,
        branches,
        maxBranches,
        modulesEnabled: c.companyModules.length,
        storageBytes,
        storageQuotaBytes,
        overQuota,
        // names the usage screen's type declares; same numbers, no new source.
        // period is the month this snapshot describes; apiCalls has no meter.
        activeUsers: users,
        storageUsed: storageBytes,
        period: new Date().toISOString().slice(0, 7),
      };
    });
  }

  async getHealth(): Promise<PlatformHealth> {
    let db: PlatformHealth["db"] = "healthy";
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      db = "critical";
    }
    const [companies, users, subscriptions, modules, auditEvents] = await Promise.all([
      this.prisma.company.count({ where: { deletedAt: null } }),
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.subscription.count(),
      this.prisma.moduleCatalog.count(),
      this.prisma.platformAuditLog.count(),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      db,
      authConfigured: Boolean(process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET),
      counts: { companies, users, subscriptions, modules, auditEvents },
    };
  }
}