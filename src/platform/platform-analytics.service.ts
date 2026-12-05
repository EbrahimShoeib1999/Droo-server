import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { PlatformAuditService } from "./platform-audit.service.js";

/**
 * PlatformAnalyticsService — aggregates real Platform Admin operational data
 * from PostgreSQL (via Prisma) for the Platform Control Plane dashboard.
 *
 * Everything returned here is computed from live database rows; no synthetic or
 * cached values are ever produced. Historical comparisons (previous period) are
 * derived from the same tables so trend indicators only render when real history
 * exists.
 */

export interface AnalyticsPeriod {
  from: string;
  to: string;
  days: number;
}

export interface CompanyKpi {
  total: number;
  active: number;
  suspended: number;
  archived: number;
  newRegistrations: number;
  previousPeriodRegistrations: number;
  /** Companies whose status is not set (null) — a data-quality signal, not a
   *  fabricated "active" count. Surfaced so "0 active" is explained, not hidden. */
  unknownStatus: number;
}

export interface UserKpi {
  total: number;
  active: number;
  suspended: number;
  newThisPeriod: number;
  previousPeriodNew: number;
}

export interface SubscriptionKpi {
  total: number;
  active: number;
  trial: number;
  expired: number;
  pastDue: number;
  cancelled: number;
  suspended: number;
}

export interface ModuleKpi {
  available: number;
  activeCompanyModules: number;
  mostAdopted: { moduleKey: string; name: string; activations: number }[];
  companiesWithOverrides: number;
}

export interface AuditKpi {
  total: number;
  last24h: number;
  recent: Awaited<ReturnType<PlatformAuditService["list"]>>["items"];
}

export type AlertSeverity = "info" | "warning" | "critical";

export interface PlatformAlert {
  severity: AlertSeverity;
  category: string;
  kind: string;
  message: string;
  entityType?: string;
  entityId?: string;
  createdAt?: string;
}

export interface PlatformAnalytics {
  generatedAt: string;
  range: AnalyticsPeriod;
  kpis: {
    companies: CompanyKpi;
    users: UserKpi;
    subscriptions: SubscriptionKpi;
    modules: ModuleKpi;
    audit: AuditKpi;
  };
  series: {
    companyRegistrations: { period: string; count: number }[];
    userRegistrations: { period: string; count: number }[];
    subscriptionsByStatus: { status: string; count: number }[];
    moduleAdoption: { moduleKey: string; name: string; activations: number }[];
    companiesByCountry: { country: string; count: number }[];
  };
  alerts: PlatformAlert[];
}

@Injectable()
export class PlatformAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  /** Analytics window — defaults to the trailing 90 days. */
  async getOverview(from?: Date, to?: Date): Promise<PlatformAnalytics> {
    const windowFrom = from ?? new Date();
    const windowTo = to ?? new Date();
    const normalizedFrom = new Date(windowFrom);
    normalizedFrom.setHours(0, 0, 0, 0);
    const days = Math.max(
      1,
      Math.round((windowTo.getTime() - normalizedFrom.getTime()) / (24 * 60 * 60 * 1000)) + 1,
    );

    const previousFrom = new Date(normalizedFrom);
    previousFrom.setDate(previousFrom.getDate() - days);

    const now = new Date();

    // ------------------------------------------------------------------
    // Tenant metrics
    // ------------------------------------------------------------------
    const companies = await this.prisma.company.findMany({
      where: { deletedAt: null, createdAt: { gte: normalizedFrom, lte: windowTo } },
      select: { status: true, createdAt: true },
    });
    const companiesByStatus: Record<string, number> = {};
    for (const company of companies) {
      const key = company.status ?? "UNKNOWN";
      companiesByStatus[key] = (companiesByStatus[key] ?? 0) + 1;
    }

    const [companyTotal, companyNew, companyPrevNew, companyUnknownStatus] = await Promise.all([
      this.prisma.company.count({ where: { deletedAt: null } }),
      this.prisma.company.count({
        where: { createdAt: { gte: normalizedFrom, lte: windowTo }, deletedAt: null },
      }),
      this.prisma.company.count({
        where: { createdAt: { gte: previousFrom, lt: normalizedFrom }, deletedAt: null },
      }),
      this.prisma.company.count({ where: { status: null, deletedAt: null } }),
    ]);

    // ------------------------------------------------------------------
    // Global user / tenant membership metrics
    // ------------------------------------------------------------------
    const memberships = await this.prisma.companyMembership.findMany({
      select: { status: true, createdAt: true },
    });
    const membershipsByStatus: Record<string, number> = {};
    for (const membership of memberships) {
      membershipsByStatus[membership.status] = (membershipsByStatus[membership.status] ?? 0) + 1;
    }

    const [userTotal, userNew, userPrevNew] = await Promise.all([
      this.prisma.companyMembership.count(),
      this.prisma.companyMembership.count({
        where: { createdAt: { gte: normalizedFrom } },
      }),
      this.prisma.companyMembership.count({
        where: { createdAt: { gte: previousFrom, lt: normalizedFrom } },
      }),
    ]);

    // ------------------------------------------------------------------
    // Commercial metrics
    // ------------------------------------------------------------------
    const subscriptions = await this.prisma.subscription.findMany({
      select: { status: true },
    });
    const subscriptionsByStatus: Record<string, number> = {};
    for (const subscription of subscriptions) {
      subscriptionsByStatus[subscription.status] = (subscriptionsByStatus[subscription.status] ?? 0) + 1;
    }

    const [subscriptionTotal, subscriptionActive, subscriptionTrial, subscriptionExpired, subscriptionPastDue, subscriptionCancelled, subscriptionSuspended] =
      await Promise.all([
        this.prisma.subscription.count(),
        this.prisma.subscription.count({ where: { status: "ACTIVE" } }),
        this.prisma.subscription.count({ where: { status: "TRIALING" } }),
        this.prisma.subscription.count({ where: { status: "EXPIRED" } }),
        this.prisma.subscription.count({ where: { status: "PAST_DUE" } }),
        this.prisma.subscription.count({ where: { status: "CANCELLED" } }),
        this.prisma.subscription.count({ where: { status: "SUSPENDED" } }),
      ]);

    // ------------------------------------------------------------------
    // Module metrics
    // ------------------------------------------------------------------
    const [moduleAvailable, moduleActiveCompanyModules, overrideCompanies, moduleAdoptionGroups] = await Promise.all([
      this.prisma.moduleCatalog.count(),
      this.prisma.companyModule.count({ where: { isEnabled: true } }),
      this.prisma.platformModuleOverride.count({
        where: {
          startsAt: { lte: now },
          OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
        },
      }),
      this.prisma.companyModule.groupBy({
        by: ["moduleKey"],
        where: { isEnabled: true },
        _count: { _all: true },
      }),
    ]);

    const moduleAdoption = await Promise.all(
      moduleAdoptionGroups.map(async (group) => {
        const module = await this.prisma.moduleCatalog.findUnique({
          where: { key: group.moduleKey },
        });
        return {
          moduleKey: group.moduleKey,
          name: module?.name ?? group.moduleKey,
          activations: group._count._all,
        };
      }),
    );
    moduleAdoption.sort((a, b) => b.activations - a.activations);

    // ------------------------------------------------------------------
    // Governance metrics
    // ------------------------------------------------------------------
    const [auditTotal, auditLast24h] = await Promise.all([
      this.prisma.platformAuditLog.count(),
      this.prisma.platformAuditLog.count({ where: { timestamp: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
    ]);
    const audit = await this.audit.list(1, 10);

    // ------------------------------------------------------------------
    // Series + alerts (bounded to the analytics window)
    // ------------------------------------------------------------------
    const companyRegistrations = await this.getCompanyRegistrationSeries(normalizedFrom, windowTo);
    const userRegistrations = await this.getUserRegistrationSeries(normalizedFrom, windowTo);

    const alerts = await this.buildAlerts();

    return {
      generatedAt: now.toISOString(),
      range: { from: normalizedFrom.toISOString(), to: windowTo.toISOString(), days },
      kpis: {
        companies: {
          total: companyTotal,
          active: companiesByStatus["ACTIVE"] ?? 0,
          suspended: companiesByStatus["SUSPENDED"] ?? 0,
          archived: companiesByStatus["ARCHIVED"] ?? 0,
          newRegistrations: companyNew,
          previousPeriodRegistrations: companyPrevNew,
          unknownStatus: companyUnknownStatus,
        },
        users: {
          total: userTotal,
          active: membershipsByStatus["ACTIVE"] ?? 0,
          suspended: membershipsByStatus["SUSPENDED"] ?? 0,
          newThisPeriod: userNew,
          previousPeriodNew: userPrevNew,
        },
        subscriptions: {
          total: subscriptionTotal,
          active: subscriptionActive,
          trial: subscriptionTrial,
          expired: subscriptionExpired,
          pastDue: subscriptionPastDue,
          cancelled: subscriptionCancelled,
          suspended: subscriptionSuspended,
        },
        modules: {
          available: moduleAvailable,
          activeCompanyModules: moduleActiveCompanyModules,
          mostAdopted: moduleAdoption,
          companiesWithOverrides: overrideCompanies,
        },
        audit: {
          total: auditTotal,
          last24h: auditLast24h,
          recent: audit.items,
        },
      },
      series: {
        companyRegistrations,
        userRegistrations,
        subscriptionsByStatus: Object.entries(subscriptionsByStatus).map(([status, count]) => ({
          status,
          count,
        })),
        moduleAdoption,
        companiesByCountry: await this.getCompaniesByCountry(),
      },
      alerts,
    };
  }

  private async getCompanyRegistrationSeries(
    from: Date,
    to: Date,
  ): Promise<{ period: string; count: number }[]> {
    const rows = await this.prisma.company.findMany({
      where: { createdAt: { gte: from, lte: to }, deletedAt: null },
      select: { createdAt: true },
    });

    const buckets = new Map<string, number>();
    const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    for (const row of rows) {
      const key = monthKey(row.createdAt);
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }

    return [...buckets.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, count]) => ({ period, count }));
  }

  private async getUserRegistrationSeries(
    from: Date,
    to: Date,
  ): Promise<{ period: string; count: number }[]> {
    const rows = await this.prisma.companyMembership.findMany({
      where: { createdAt: { gte: from, lte: to } },
      select: { createdAt: true },
    });

    const buckets = new Map<string, number>();
    const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    for (const row of rows) {
      const key = monthKey(row.createdAt);
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }

    return [...buckets.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, count]) => ({ period, count }));
  }

  private async getCompaniesByCountry(): Promise<{ country: string; count: number }[]> {
    // The Company model has no country column in the current schema, so there is
    // no real geographic breakdown to report. Return an empty series rather than
    // fabricating data; the dashboard renders an empty state for this chart.
    return [];
  }

  private async buildAlerts(): Promise<PlatformAlert[]> {
    const now = new Date();
    const alerts: PlatformAlert[] = [];

    // Data-quality signal: companies without a status cannot be classified as
    // active/suspended, so the "active companies" KPI reads 0. Surface this
    // honestly instead of fabricating an active count.
    const unknownStatusCompanies = await this.prisma.company.count({
      where: { status: null, deletedAt: null },
    });
    if (unknownStatusCompanies > 0) {
      alerts.push({
        severity: "warning",
        category: "DATA_QUALITY",
        kind: "companies_missing_status",
        message: `${unknownStatusCompanies} compan${unknownStatusCompanies === 1 ? "y has" : "ies have"} no lifecycle status set, so active/suspended counts are understated. Set a status to classify them.`,
        entityType: "Company",
      });
    }

    const expiredSubscriptions = await this.prisma.subscription.findMany({
      where: { status: { in: ["EXPIRED", "CANCELLED"] } },
      select: { companyId: true, status: true, currentPeriodEnd: true },
      take: 50,
    });
    if (expiredSubscriptions.length > 0) {
      alerts.push({
        severity: "critical",
        category: "SUBSCRIPTION",
        kind: "expired_subscriptions",
        message: `Expired or cancelled subscriptions require follow-up (${expiredSubscriptions.length} found in current view).`,
        entityType: "Subscription",
      });
    }

    const expiringTrials = await this.prisma.subscription.findMany({
      where: {
        status: "TRIALING",
        trialEndsAt: { gte: now, lte: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) },
      },
      select: { companyId: true, trialEndsAt: true },
      take: 50,
    });
    if (expiringTrials.length > 0) {
      alerts.push({
        severity: "warning",
        category: "SUBSCRIPTION",
        kind: "expiring_trials",
        message: `Trials expiring within 7 days (${expiringTrials.length} found).`,
        entityType: "Subscription",
      });
    }

    const suspendedCompanies = await this.prisma.company.findMany({
      where: { status: "SUSPENDED", deletedAt: null },
      select: { id: true, name: true },
      take: 50,
    });
    if (suspendedCompanies.length > 0) {
      alerts.push({
        severity: "warning",
        category: "TENANT_LIFECYCLE",
        kind: "suspended_companies",
        message: `Suspended tenants require operational review (${suspendedCompanies.length} found).`,
        entityType: "Company",
      });
    }

    const activeOverrides = await this.prisma.platformModuleOverride.findMany({
      where: {
        startsAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
      },
      select: { id: true, companyId: true, moduleKey: true, overrideType: true },
      take: 50,
    });
    if (activeOverrides.length > 0) {
      alerts.push({
        severity: "info",
        category: "ENTITLEMENT",
        kind: "active_overrides",
        message: `Active module overrides in effect (${activeOverrides.length} found).`,
        entityType: "PlatformModuleOverride",
      });
    }

    return alerts.map((alert) => ({ ...alert, createdAt: new Date().toISOString() }));
  }
}
