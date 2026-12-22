import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import {
  CORE_MODULE_KEYS,
  OPTIONAL_ADDON_MODULE_KEYS,
  isCoreModule,
  planIncludesModule,
  resolveLimit,
  subscriptionBlockReason,
  summarizePlan,
} from "./entitlement-keys.js";
import { DEFAULT_SUBSCRIPTION_POLICY, graceDeadline, loadSubscriptionPolicy } from "./subscription-policy.js";
import type { SubscriptionPolicy } from "./subscription-policy.js";
import { LIMIT_KEYS, LIMIT_LABELS, FEATURES as FEATURE_REGISTRY, getFeature, moduleOfFeature } from "./feature-keys.js";
import { enableModuleRow } from "./module-activation.js";

/** Everything the access precedence needs, read once per company. */
interface AccessContext {
  sub: any;
  now: Date;
  company: { status: string | null; deletedAt: Date | null } | null;
  overrides: Map<string, any>;
  modules: Map<string, { isEnabled: boolean; limits: unknown }>;
  planEntitlements: Map<string, { isIncluded: boolean; features: string[]; limits: unknown }>;
  policy: SubscriptionPolicy;
  blockReason: string | null;
}

export type SubscriptionStatus =
  | "TRIALING"
  | "ACTIVE"
  | "PAST_DUE"
  | "GRACE_PERIOD"
  | "SUSPENDED"
  | "CANCELLED"
  | "EXPIRED";

export type BillingInterval = "MONTHLY" | "YEARLY";

export interface CreateSubscriptionInput {
  planId?: string;
  planCode?: string;
  status?: SubscriptionStatus;
  billingInterval?: BillingInterval;
  reason?: string;
  currentPeriodEnd?: string | Date;
}

export interface ChangeSubscriptionInput {
  planId?: string;
  planCode?: string;
  status?: SubscriptionStatus;
  billingInterval?: BillingInterval;
  reason?: string;
}

export interface ChangePlanInput {
  planId?: string;
  planCode?: string;
  billingInterval?: BillingInterval;
  reason?: string;
  direction?: "UPGRADE" | "DOWNGRADE";
  requirePublic?: boolean;
}

export interface RenewSubscriptionInput {
  billingInterval?: BillingInterval;
  periods?: number;
  reason?: string;
}

const STANDARD_RANK: Record<string, number> = { STARTER: 0, PRO: 1, ENTERPRISE: 2 };

/** Comparable rank for upgrade/downgrade validation (standard tiers first, then price). */
export function planRank(plan: { code: string; priceMonthly?: number | null; priceYearly?: number | null }): number {
  const tier = STANDARD_RANK[(plan.code ?? "").toUpperCase()];
  const monthly = plan.priceMonthly ?? 0;
  if (tier !== undefined) return tier * 1_000_000_000 + monthly;
  return monthly;
}

export function addBillingPeriods(from: Date, interval: BillingInterval, periods = 1): Date {
  const end = new Date(from);
  const n = Math.max(1, Math.min(12, Math.trunc(periods) || 1));
  if (interval === "YEARLY") end.setFullYear(end.getFullYear() + n);
  else end.setMonth(end.getMonth() + n);
  return end;
}

/** A numeric limit out of a JSON column, or undefined when the key is not there. */
function pickLimit(json: unknown, key: string): number | undefined {
  if (!json || typeof json !== "object") return undefined;
  const value = (json as Record<string, unknown>)[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

@Injectable()
export class EntitlementService {
  /**
   * A very short-lived copy of the access context.
   *
   * Every guarded request asks the same four questions (subscription + plan,
   * company, overrides, tenant toggles). Ten seconds of reuse turns a screen
   * that fires fifteen requests into four queries instead of sixty, and every
   * write path in this service drops the copy, so a module switched off is off
   * on the next request rather than ten seconds later. Under test the cache is
   * off: a spec that writes a row and then asks is entitled to the truth.
   */
  private readonly accessCache = new Map<string, { context: AccessContext; at: number }>();
  private readonly accessCacheTtlMs: number =
    process.env.NODE_ENV === "test" ? 0 : Number(process.env.ENTITLEMENT_ACCESS_CACHE_MS ?? 10_000);

  constructor(private readonly prisma: PrismaService) {}

  /** Drop the cached context for one company, or for every company. */
  invalidateAccessCache(companyId?: string): void {
    if (!companyId) this.accessCache.clear();
    else this.accessCache.delete(companyId);
  }

  async getSubscription(companyId: string) {
    return this.prisma.subscription.findUnique({
      where: { companyId },
      include: { plan: { include: { entitlements: true } } },
    });
  }

  /** Deterministic lifecycle validation for a subscription row (null-safe). */
  validateSubscriptionRow(sub: any, now: Date = new Date(), policy: SubscriptionPolicy = DEFAULT_SUBSCRIPTION_POLICY) {
    if (!sub) {
      return {
        subscriptionId: null,
        planId: null,
        planCode: null,
        status: null,
        isUsable: false,
        canAccessModules: false,
        isExpired: false,
        isSuspended: false,
        isCancelled: false,
        isTrialing: false,
        periodEndPassed: false,
        closesAt: null,
        policyEnforcesPeriodEnd: policy.enforcePeriodEnd,
        graceDays: policy.graceDays,
        currentPeriodStart: null,
        currentPeriodEnd: null,
        trialEndsAt: null,
        graceEndsAt: null,
        reason: "NO_SUBSCRIPTION",
      };
    }
    const blockReason = subscriptionBlockReason(sub.status, sub.currentPeriodEnd, now, sub.trialEndsAt, {
      policy,
      graceEndsAt: sub.graceEndsAt ?? null,
    });
    const periodEndPassed = !!sub.currentPeriodEnd && sub.currentPeriodEnd <= now;
    return {
      subscriptionId: sub.id,
      planId: sub.planId,
      planCode: sub.plan?.code ?? null,
      status: sub.status,
      isUsable: blockReason === null,
      canAccessModules: blockReason === null,
      isExpired:
        sub.status === "EXPIRED" ||
        blockReason === "SUBSCRIPTION_PERIOD_ENDED" ||
        (sub.status === "CANCELLED" && periodEndPassed) ||
        (sub.status === "TRIALING" && !!sub.trialEndsAt && sub.trialEndsAt <= now),
      isSuspended: sub.status === "SUSPENDED",
      isCancelled: sub.status === "CANCELLED",
      isTrialing: sub.status === "TRIALING",
      periodEndPassed,
      // The date the door closes: what a person needs in order to act before it does.
      closesAt:
        sub.status === "TRIALING"
          ? (sub.trialEndsAt ?? sub.currentPeriodEnd ?? null)
          : graceDeadline(sub.currentPeriodEnd ?? null, sub.graceEndsAt ?? null, policy.graceDays),
      policyEnforcesPeriodEnd: policy.enforcePeriodEnd,
      graceDays: policy.graceDays,
      currentPeriodStart: sub.currentPeriodStart ?? null,
      currentPeriodEnd: sub.currentPeriodEnd ?? null,
      trialEndsAt: sub.trialEndsAt ?? null,
      graceEndsAt: sub.graceEndsAt ?? null,
      reason: blockReason ?? "OK",
    };
  }

  async validateSubscription(companyId: string) {
    const [sub, policy] = await Promise.all([
      this.getSubscription(companyId),
      loadSubscriptionPolicy(this.prisma),
    ]);
    return { companyId, ...this.validateSubscriptionRow(sub, new Date(), policy) };
  }

  async hasModuleAccess(companyId: string, moduleKey: string): Promise<boolean> {
    return (await this.explainAccess(companyId, moduleKey)).allowed;
  }

  /**
   * Effective entitlements calculated from plan + optional add-ons.
   * D2: core modules are included on every plan by calculation, even when a
   * PlanEntitlement/CompanyModule row is missing; an optional add-on is only
   * allowed via an included plan entitlement or an active platform GRANT
   * (and never while the tenant toggle disables it or a DENY is active).
   * Expired/suspended subscriptions block every module.
   */
  async getMyEntitlements(companyId: string) {
    const sub: any = await this.getSubscription(companyId);
    if (!sub) {
      return {
        plan: null,
        planId: null,
        subscriptionId: null,
        subscriptionStatus: null,
        modules: {} as Record<string, boolean>,
        quotas: {} as Record<string, unknown>,
        limits: {
          maxUsers: resolveLimit(null),
          maxBranches: resolveLimit(null),
          storageQuotaMb: resolveLimit(null),
        },
        coreModules: [...CORE_MODULE_KEYS],
        optionalAddons: Object.fromEntries(
          OPTIONAL_ADDON_MODULE_KEYS.map((k) => [k, false]),
        ) as Record<string, boolean>,
        statusValidation: this.validateSubscriptionRow(null),
      };
    }

    const keys = new Set<string>([...CORE_MODULE_KEYS, ...OPTIONAL_ADDON_MODULE_KEYS]);
    for (const e of sub.plan?.entitlements ?? []) keys.add(e.moduleKey);
    // Discover catalog modules when available (guarded for partial mocks).
    try {
      const catalog: any =
        typeof (this.prisma as any).moduleCatalog?.findMany === "function"
          ? await this.prisma.moduleCatalog.findMany({
              where: { isActive: true },
              select: { key: true },
            })
          : [];
      if (Array.isArray(catalog)) for (const m of catalog) keys.add(m.key);
    } catch {
      // Catalog discovery is additive only; core/plan/add-on keys above suffice.
    }

    // One context for the whole answer. This used to ask the database three
    // times per module - override, company, tenant toggle - which is 45 round
    // trips for a fifteen-module tenant and took 15.5s on production. The
    // precedence itself is unchanged; only the reads are batched.
    const context = await this.loadAccessContext(sub.companyId, sub);
    const modules: Record<string, boolean> = {};
    for (const moduleKey of keys) {
      modules[moduleKey] = context
        ? this.explainWithContext(context, moduleKey).allowed
        : false;
    }

    return {
      plan: sub.plan?.code ?? null,
      planId: sub.planId ?? null,
      subscriptionId: sub.id,
      subscriptionStatus: sub.status,
      modules,
      quotas: {
        maxUsers: sub.plan?.maxUsers,
        maxBranches: sub.plan?.maxBranches,
        storageQuotaMb: sub.plan?.storageQuotaMb,
      },
      limits: {
        maxUsers: resolveLimit(sub.plan?.maxUsers ?? null),
        maxBranches: resolveLimit(sub.plan?.maxBranches ?? null),
        storageQuotaMb: resolveLimit(sub.plan?.storageQuotaMb ?? null),
      },
      capabilities: sub.plan ? summarizePlan(sub.plan).capabilities : undefined,
      coreModules: [...CORE_MODULE_KEYS],
      optionalAddons: Object.fromEntries(
        OPTIONAL_ADDON_MODULE_KEYS.map((k) => [k, modules[k] ?? false]),
      ) as Record<string, boolean>,
      // The finer grain, so a client can render a feature-level paywall without
      // guessing: same context, no extra reads.
      features: context
        ? Object.fromEntries(
            FEATURE_REGISTRY.map((f) => [f.key, this.explainFeatureWithContext(context, f.key).allowed]),
          )
        : {},
      statusValidation: this.validateSubscriptionRow(
        sub,
        new Date(),
        context?.policy ?? DEFAULT_SUBSCRIPTION_POLICY,
      ),
    };
  }

  /**
   * Everything the precedence rules need, read once: the subscription, the
   * company's status, every platform override and every tenant toggle for this
   * company. A caller that explains several modules reuses it.
   */
  private async loadAccessContext(companyId: string, sub?: any): Promise<AccessContext | null> {
    if (!sub) {
      const cached = this.accessCache.get(companyId);
      if (cached && this.accessCacheTtlMs > 0 && Date.now() - cached.at < this.accessCacheTtlMs) {
        return cached.context;
      }
    }

    const subscription = sub ?? (await this.getSubscription(companyId));
    if (!subscription) return null;
    const now = new Date();
    const [company, overrides, companyModules, policy] = await Promise.all([
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { status: true, deletedAt: true },
      }),
      this.prisma.platformModuleOverride.findMany({ where: { companyId } }),
      this.prisma.companyModule.findMany({
        where: { companyId },
        select: { moduleKey: true, isEnabled: true, limits: true },
      }),
      loadSubscriptionPolicy(this.prisma),
    ]);
    const planEntitlements = new Map<string, { isIncluded: boolean; features: string[]; limits: unknown }>(
      ((subscription.plan?.entitlements ?? []) as any[]).map((e: any) => [
        e.moduleKey,
        { isIncluded: !!e.isIncluded, features: Array.isArray(e.features) ? e.features : [], limits: e.limits ?? null },
      ]),
    );
    const context: AccessContext = {
      sub: subscription,
      now,
      company,
      overrides: new Map(overrides.map((o: any) => [o.moduleKey, o])),
      modules: new Map(companyModules.map((m: any) => [m.moduleKey, m])),
      planEntitlements,
      policy,
      blockReason: subscriptionBlockReason(
        subscription.status,
        subscription.currentPeriodEnd,
        now,
        subscription.trialEndsAt,
        { policy, graceEndsAt: subscription.graceEndsAt ?? null },
      ),
    };
    if (!sub && this.accessCacheTtlMs > 0) {
      this.accessCache.set(companyId, { context, at: Date.now() });
    }
    return context;
  }

  /** The precedence rules, applied to an already-loaded context. */
  private explainWithContext(
    context: AccessContext,
    moduleKey: string,
  ): { moduleKey: string; allowed: boolean; reason: string } {
    const { sub, now } = context;
    const override = context.overrides.get(moduleKey);
    const activeOverride =
      override &&
      (!override.startsAt || override.startsAt <= now) &&
      (!override.expiresAt || override.expiresAt > now);

    if (activeOverride && override.overrideType === "DENY") {
      return { moduleKey, allowed: false, reason: "PLATFORM_DENY" };
    }

    if (context.blockReason) return { moduleKey, allowed: false, reason: context.blockReason };

    // Suspending or archiving a company is a platform decision about the tenant
    // itself, so it has to be enforced here - the one path every module guard
    // asks. It used to be checked only when activating a module, so a suspended
    // company kept full read and write access to every screen.
    if (context.company?.deletedAt) return { moduleKey, allowed: false, reason: "COMPANY_DELETED" };
    if (context.company?.status === "SUSPENDED" || context.company?.status === "ARCHIVED") {
      return { moduleKey, allowed: false, reason: `COMPANY_${context.company.status}` };
    }

    const cm = context.modules.get(moduleKey);
    const companyDisabled = !!cm && !cm.isEnabled;
    const entitled = planIncludesModule(sub.plan?.entitlements ?? [], moduleKey);

    // D2/D6: core modules are available on every plan and cannot be turned
    // off by the tenant toggle (the toggle endpoints also reject core).
    if (isCoreModule(moduleKey)) {
      return {
        moduleKey,
        allowed: true,
        reason: entitled && sub.plan?.entitlements?.some((e: any) => e.moduleKey === moduleKey && e.isIncluded)
          ? "ALLOWED"
          : "CORE_ON_ALL_PLANS",
      };
    }

    if (activeOverride && override.overrideType === "GRANT") {
      if (companyDisabled) return { moduleKey, allowed: false, reason: "COMPANY_DISABLED" };
      return { moduleKey, allowed: true, reason: "PLATFORM_GRANT" };
    }

    if (!entitled) return { moduleKey, allowed: false, reason: "PLAN_NOT_INCLUDED" };
    if (companyDisabled) return { moduleKey, allowed: false, reason: "COMPANY_DISABLED" };
    return { moduleKey, allowed: true, reason: "ALLOWED" };
  }

  /**
   * Deterministic access explanation. Precedence:
   * 1. Platform DENY override            -> denied
   * 2. Subscription lifecycle            -> denied when suspended/expired
   * 3. Core module (all plans)           -> allowed (CORE_ON_ALL_PLANS when no row)
   * 4. Platform GRANT override (active)  -> allowed (subject to CompanyModule toggle)
   * 5. Plan entitlement                  -> denied when plan lacks module
   * 6. CompanyModule toggle (isEnabled)  -> denied when disabled (non-core only)
   * 7. Otherwise allowed
   */
  async explainAccess(
    companyId: string,
    moduleKey: string,
  ): Promise<{ moduleKey: string; allowed: boolean; reason: string }> {
    const context = await this.loadAccessContext(companyId);
    if (!context) return { moduleKey, allowed: false, reason: "NO_SUBSCRIPTION" };
    return this.explainWithContext(context, moduleKey);
  }

  /** Alias used by guards/controllers for backend module-access validation. */
  async validateModuleAccess(companyId: string, moduleKey: string) {
    return this.explainAccess(companyId, moduleKey);
  }

  /** Effective access for every active catalog module plus all core modules. */
  async getEffectiveAccess(companyId: string): Promise<
    Array<{ moduleKey: string; allowed: boolean; reason: string }>
  > {
    const catalog = await this.prisma.moduleCatalog.findMany({
      where: { isActive: true },
      select: { key: true },
      orderBy: { key: "asc" },
    });
    const keys = new Set<string>(catalog.map((m) => m.key));
    for (const k of CORE_MODULE_KEYS) keys.add(k);
    const context = await this.loadAccessContext(companyId);
    if (!context) {
      return [...keys].sort().map((moduleKey) => ({ moduleKey, allowed: false, reason: "NO_SUBSCRIPTION" }));
    }
    return [...keys]
      .sort()
      .map((moduleKey) => this.explainWithContext(context, moduleKey));
  }

  /**
   * Takes a plan seat inside the caller's transaction.
   *
   * The count and the insert have to be one unit: two acceptances that both
   * read "11 of 12" and then insert produce 13 members. The company row is
   * locked first, so a second caller waits for the first to commit and then
   * counts the seat that was just taken.
   *
   * One function for every path that creates a membership: invitations,
   * acceptance, hiring, the members screen and the platform console. A seat
   * check copied into five places is a seat check missing from the sixth.
   */
  async assertSeatAvailable(client: any, companyId: string) {
    await client.$executeRawUnsafe(`SELECT id FROM "Company" WHERE id = $1 FOR UPDATE`, companyId);
    const subscription = await client.subscription.findUnique({
      where: { companyId },
      include: { plan: true },
    });
    const limit = resolveLimit(subscription?.plan?.maxUsers ?? null);
    if (limit.kind !== "LIMITED") return;
    const used = await client.companyMembership.count({ where: { companyId } });
    if (used < (limit.value as number)) return;
    throw new ForbiddenException({
      message: `وصلت لحد المستخدمين في خطة ${subscription?.plan?.code ?? "الحالية"} (${limit.value}). ارفع الخطة عشان تضيف`,
      code: "PLAN_USER_LIMIT_REACHED",
      limit: limit.value,
      usage: used,
      plan: subscription?.plan?.code ?? null,
    });
  }

  // -------------------------------------------------------------------------
  // Features: the finer grain inside a module
  // -------------------------------------------------------------------------

  /**
   * A feature passes only when its module passes, then only when the plan does
   * not restrict the module to a named feature list.
   */
  private explainFeatureWithContext(
    context: AccessContext,
    featureKey: string,
  ): { featureKey: string; moduleKey: string | null; allowed: boolean; reason: string } {
    const feature = getFeature(featureKey);
    if (!feature) {
      return { featureKey, moduleKey: null, allowed: false, reason: "UNKNOWN_FEATURE" };
    }
    const moduleAccess = this.explainWithContext(context, feature.moduleKey);
    if (!moduleAccess.allowed) {
      return { featureKey, moduleKey: feature.moduleKey, allowed: false, reason: moduleAccess.reason };
    }
    // A platform GRANT is a decision about the whole module, features included.
    if (moduleAccess.reason === "PLATFORM_GRANT") {
      return { featureKey, moduleKey: feature.moduleKey, allowed: true, reason: "PLATFORM_GRANT" };
    }
    const declared = context.planEntitlements.get(feature.moduleKey)?.features ?? [];
    if (declared.length === 0) {
      return { featureKey, moduleKey: feature.moduleKey, allowed: true, reason: "MODULE_INCLUDED_WHOLE" };
    }
    return declared.includes(featureKey)
      ? { featureKey, moduleKey: feature.moduleKey, allowed: true, reason: "ALLOWED" }
      : { featureKey, moduleKey: feature.moduleKey, allowed: false, reason: "FEATURE_NOT_INCLUDED" };
  }

  async explainFeature(
    companyId: string,
    featureKey: string,
  ): Promise<{ featureKey: string; moduleKey: string | null; allowed: boolean; reason: string }> {
    const context = await this.loadAccessContext(companyId);
    if (!context) return { featureKey, moduleKey: moduleOfFeature(featureKey), allowed: false, reason: "NO_SUBSCRIPTION" };
    return this.explainFeatureWithContext(context, featureKey);
  }

  /** Every feature the backend enforces, with this company's answer for each. */
  async getFeatureAccess(companyId: string): Promise<
    Array<{ featureKey: string; moduleKey: string; allowed: boolean; reason: string }>
  > {
    const context = await this.loadAccessContext(companyId);
    if (!context) {
      return FEATURE_REGISTRY.map((f) => ({
        featureKey: f.key,
        moduleKey: f.moduleKey,
        allowed: false,
        reason: "NO_SUBSCRIPTION",
      }));
    }
    return FEATURE_REGISTRY.map((f) => {
      const explained = this.explainFeatureWithContext(context, f.key);
      return { featureKey: f.key, moduleKey: f.moduleKey, allowed: explained.allowed, reason: explained.reason };
    });
  }

  // -------------------------------------------------------------------------
  // Usage limits
  // -------------------------------------------------------------------------

  /**
   * Where a limit's number comes from, in precedence order: the tenant's own
   * module row (the platform sets these), then the plan's per-module limits,
   * then the plan's own columns. Missing everywhere is UNSET, never unlimited.
   */
  async resolveLimitFor(
    companyId: string,
    key: string,
  ): Promise<{ key: string; kind: "UNSET" | "UNLIMITED" | "LIMITED"; value: number | null; source: string }> {
    const context = await this.loadAccessContext(companyId);
    if (!context) return { key, ...resolveLimit(null), source: "NO_SUBSCRIPTION" };

    const moduleKey = LIMIT_LABELS[key]?.moduleKey ?? null;
    const fromTenant = pickLimit(context.modules.get(moduleKey ?? "")?.limits, key);
    if (fromTenant !== undefined) return { key, ...resolveLimit(fromTenant), source: "COMPANY_MODULE" };

    const fromPlanRow = pickLimit(context.planEntitlements.get(moduleKey ?? "")?.limits, key);
    if (fromPlanRow !== undefined) return { key, ...resolveLimit(fromPlanRow), source: "PLAN_ENTITLEMENT" };

    const plan = context.sub.plan ?? {};
    const column =
      key === LIMIT_KEYS.users
        ? plan.maxUsers
        : key === LIMIT_KEYS.branches
          ? plan.maxBranches
          : key === LIMIT_KEYS.storageMb
            ? plan.storageQuotaMb
            : undefined;
    if (column !== undefined && column !== null) return { key, ...resolveLimit(column), source: "PLAN" };

    return { key, ...resolveLimit(null), source: "UNSET" };
  }

  /**
   * Throws PLAN_LIMIT_EXCEEDED when taking one more would pass the limit.
   * `nextUsage` is what the count becomes if this write lands, so a caller
   * inside a transaction passes its own in-transaction count.
   */
  async assertLimit(
    companyId: string,
    key: string,
    nextUsage: number,
    message?: string,
  ): Promise<{ key: string; kind: string; value: number | null; source: string }> {
    const limit = await this.resolveLimitFor(companyId, key);
    if (limit.kind !== "LIMITED" || limit.value === null) return limit;
    if (nextUsage <= limit.value) return limit;
    const label = LIMIT_LABELS[key]?.name ?? key;
    throw new ForbiddenException({
      message:
        message ??
        `وصلت لحد ${label} في الخطة الحالية (${limit.value}). ارفع الخطة عشان تزوّد`,
      code: "PLAN_LIMIT_EXCEEDED",
      limitKey: key,
      limit: limit.value,
      usage: nextUsage,
      limitSource: limit.source,
    });
  }

  /**
   * Who would be closed if the period-end policy were switched on right now.
   * Read-only on purpose: the platform looks before it turns the switch.
   */
  async periodEndDryRun(limit = 200): Promise<{
    policy: SubscriptionPolicy;
    checked: number;
    wouldBlock: number;
    companies: Array<Record<string, unknown>>;
  }> {
    const policy = await loadSubscriptionPolicy(this.prisma);
    const now = new Date();
    const where = { status: { in: ["ACTIVE", "PAST_DUE", "GRACE_PERIOD"] as any } };
    const [total, rows] = await Promise.all([
      this.prisma.subscription.count({ where }),
      this.prisma.subscription.findMany({
        where,
        include: { plan: { select: { code: true } }, company: { select: { id: true, name: true, status: true } } },
        orderBy: { currentPeriodEnd: "asc" },
        take: Math.max(1, Math.min(1000, limit)),
      }),
    ]);

    const companies = (rows as any[]).map((sub) => {
      const deadline = graceDeadline(sub.currentPeriodEnd ?? null, sub.graceEndsAt ?? null, policy.graceDays);
      const reason = subscriptionBlockReason(sub.status, sub.currentPeriodEnd, now, sub.trialEndsAt, {
        policy: { enforcePeriodEnd: true, graceDays: policy.graceDays },
        graceEndsAt: sub.graceEndsAt ?? null,
      });
      return {
        companyId: sub.companyId,
        companyName: sub.company?.name ?? null,
        companyStatus: sub.company?.status ?? null,
        planCode: sub.plan?.code ?? null,
        subscriptionStatus: sub.status,
        currentPeriodEnd: sub.currentPeriodEnd,
        graceEndsAt: sub.graceEndsAt,
        closesAt: deadline,
        daysPastDeadline: deadline ? Math.floor((now.getTime() - deadline.getTime()) / 86_400_000) : null,
        wouldBlock: reason === "SUBSCRIPTION_PERIOD_ENDED",
        reason: reason ?? "OK",
      };
    });

    return {
      policy,
      checked: total,
      wouldBlock: companies.filter((c) => c.wouldBlock).length,
      companies,
    };
  }

  /** Current usage vs plan limits (UNSET = not configured, fail-closed display). */
  async getUsageLimits(companyId: string) {
    const [sub, policy, users, branches, storageGroups, customModules] = await Promise.all([
      this.getSubscription(companyId),
      loadSubscriptionPolicy(this.prisma),
      this.prisma.companyMembership.count({ where: { companyId } }),
      this.prisma.branch.count({ where: { companyId, deletedAt: null } }),
      this.prisma.storageReservation.groupBy({
        by: ["companyId"],
        where: { companyId, status: "COMMITTED" },
        _sum: { sizeBytes: true },
      }),
      this.prisma.customModuleDefinition.count({ where: { companyId } }),
    ]);
    const plan: any = (sub as any)?.plan ?? null;
    const storageBytes = Number(storageGroups?.[0]?._sum?.sizeBytes ?? 0);
    const storageMbUsed = storageBytes / (1024 * 1024);

    const [usersLimit, branchesLimit, storageLimit, customModulesLimit] = await Promise.all([
      this.resolveLimitFor(companyId, LIMIT_KEYS.users),
      this.resolveLimitFor(companyId, LIMIT_KEYS.branches),
      this.resolveLimitFor(companyId, LIMIT_KEYS.storageMb),
      this.resolveLimitFor(companyId, LIMIT_KEYS.customModules),
    ]);

    const check = (
      key: string,
      resolved: { kind: string; value: number | null; source: string },
      usage: number,
    ) => ({
      key,
      limit: { kind: resolved.kind, value: resolved.value },
      limitSource: resolved.source,
      usage,
      withinLimit:
        resolved.kind === "UNLIMITED"
          ? true
          : resolved.kind === "LIMITED"
            ? usage <= (resolved.value as number)
            : null,
      overLimit: resolved.kind === "LIMITED" ? usage > (resolved.value as number) : false,
    });

    const checks = [
      check(LIMIT_KEYS.users, usersLimit, users),
      check(LIMIT_KEYS.branches, branchesLimit, branches),
      check(LIMIT_KEYS.storageMb, storageLimit, Math.round(storageMbUsed * 100) / 100),
      check(LIMIT_KEYS.customModules, customModulesLimit, customModules),
    ];

    return {
      companyId,
      plan: plan?.code ?? null,
      subscriptionStatus: (sub as any)?.status ?? null,
      limits: {
        maxUsers: { kind: usersLimit.kind, value: usersLimit.value },
        maxBranches: { kind: branchesLimit.kind, value: branchesLimit.value },
        storageQuotaMb: { kind: storageLimit.kind, value: storageLimit.value },
        maxCustomModules: { kind: customModulesLimit.kind, value: customModulesLimit.value },
      },
      quotas: plan
        ? { maxUsers: plan.maxUsers, maxBranches: plan.maxBranches, storageQuotaMb: plan.storageQuotaMb }
        : {},
      usage: { users, branches, storageBytes, storageQuotaMb: storageMbUsed, customModules },
      checks,
      withinLimits: checks.every((c) => c.withinLimit !== false),
      overLimit: checks.some((c) => c.overLimit),
      statusValidation: this.validateSubscriptionRow(sub, new Date(), policy),
    };
  }

  /**
   * Recalculate CompanyModule state after a plan change: guarantees core
   * CompanyModule rows (enabled) for catalogued core modules, leaves every
   * other tenant toggle and all company data untouched, then returns the
   * freshly calculated entitlements. Never deletes rows.
   */
  async recalculateEntitlements(companyId: string, actorUserId?: string) {
    this.invalidateAccessCache(companyId);
    const sub: any = await this.getSubscription(companyId);
    if (!sub) {
      return {
        companyId,
        recalculated: false,
        reason: "NO_SUBSCRIPTION" as const,
        coreModules: [...CORE_MODULE_KEYS],
        entitlements: await this.getMyEntitlements(companyId),
      };
    }
    try {
      let coreKeys: string[] = [...CORE_MODULE_KEYS];
      try {
        const catalog: any =
          typeof (this.prisma as any).moduleCatalog?.findMany === "function"
            ? await this.prisma.moduleCatalog.findMany({
                where: { key: { in: [...CORE_MODULE_KEYS] } },
                select: { key: true },
              })
            : null;
        if (Array.isArray(catalog)) {
          const present = new Set(catalog.map((m: any) => m.key));
          coreKeys = coreKeys.filter((k) => present.has(k));
        }
      } catch {
        coreKeys = [...CORE_MODULE_KEYS];
      }
      for (const moduleKey of coreKeys) {
        await this.prisma.companyModule.upsert({
          where: { companyId_moduleKey: { companyId, moduleKey } },
          create: { companyId, moduleKey, isEnabled: true, updatedByUserId: actorUserId ?? null },
          update: { isEnabled: true, updatedByUserId: actorUserId ?? null },
        });
      }
    } catch {
      // Calculation still grants core modules; row backfill is best-effort here
      // so a catalog gap can never fail an already-committed plan change.
    }
    return {
      companyId,
      recalculated: true,
      reason: "RECALCULATED" as const,
      coreModules: [...CORE_MODULE_KEYS],
      entitlements: await this.getMyEntitlements(companyId),
    };
  }

  // -------------------------------------------------------------------------
  // Optional module activation (CompanyModule toggle; data is never deleted)
  // -------------------------------------------------------------------------

  async activateModule(companyId: string, moduleKey: string, actorUserId?: string) {
    this.invalidateAccessCache(companyId);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException("Company not found");
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: moduleKey } });
    if (!module) throw new NotFoundException("Module not found in catalog");

    const sub: any = await this.getSubscription(companyId);
    if (!sub) throw new BadRequestException("Company has no subscription; cannot activate modules");
    const now = new Date();
    if (sub.status === "SUSPENDED" || sub.status === "EXPIRED") {
      throw new ForbiddenException(`Cannot activate modules: company subscription is ${sub.status}`);
    }
    if (sub.status === "CANCELLED" && sub.currentPeriodEnd <= now) {
      throw new ForbiddenException("Cannot activate modules: company subscription has expired");
    }

    const override = await this.prisma.platformModuleOverride.findUnique({
      where: { companyId_moduleKey: { companyId, moduleKey } },
    });
    const activeOverride =
      override &&
      (!override.startsAt || override.startsAt <= now) &&
      (!override.expiresAt || override.expiresAt > now);
    if (activeOverride && override.overrideType === "DENY") {
      // A DENY is the platform's own decision about this tenant (an unpaid
      // module, a stop for abuse). The tenant used to be able to erase it from
      // its own settings screen, which made every platform denial advisory.
      // Only the platform route clears it, and that route audits the change.
      throw new ForbiddenException({
        message: "الموديول ده موقوف من إدارة المنصة. كلّم الدعم",
        code: "MODULE_DISABLED",
        moduleKey,
        reason: "PLATFORM_DENY",
      });
    }

    const entitled =
      isCoreModule(moduleKey) ||
      planIncludesModule(sub.plan?.entitlements ?? [], moduleKey) ||
      !!(activeOverride && override.overrideType === "GRANT");
    if (!entitled) {
      // Operators working with partial mocks/data may lack plan entitlements
      // on the included relation; core modules already passed above.
      throw new ForbiddenException(
        `Module "${module.name}" is not included in the company's plan entitlement`,
      );
    }

    if (company.status === "SUSPENDED" || company.status === "ARCHIVED") {
      throw new ForbiddenException(`Cannot activate modules: company is ${company.status}`);
    }

    return enableModuleRow(this.prisma, {
      companyId,
      moduleKey,
      actorUserId: actorUserId ?? null,
      currency: (company as { currency?: string }).currency ?? null,
    });
  }

  async deactivateModule(companyId: string, moduleKey: string, actorUserId?: string) {
    this.invalidateAccessCache(companyId);
    // D6: core modules are always available; deactivating one is invalid.
    if (isCoreModule(moduleKey)) {
      throw new BadRequestException(
        `Core module "${moduleKey}" cannot be deactivated; core modules are included on all plans`,
      );
    }
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException("Company not found");
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: moduleKey } });
    if (!module) throw new NotFoundException("Module not found in catalog");
    if (module.isActive === false) {
      throw new BadRequestException("Module is not active in the global catalog");
    }
    const cm = await this.prisma.companyModule.findUnique({
      where: { companyId_moduleKey: { companyId, moduleKey } },
    });
    if (!cm) throw new NotFoundException("Company module configuration not found");
    // Safe deactivation: toggle off only. Company data for the module is
    // preserved untouched; re-activation restores access with data intact.
    // A platform DENY does not block disabling — access is already denied.
    return this.prisma.companyModule.update({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      data: { isEnabled: false, updatedByUserId: actorUserId ?? null },
    });
  }

  // -------------------------------------------------------------------------
  // Subscription lifecycle (shared by platform + tenant controllers)
  // -------------------------------------------------------------------------

  private async resolvePlan(planId?: string, planCode?: string, requirePublic = false, allowDefault = false) {
    const baseWhere: any = { isActive: true };
    if (requirePublic) baseWhere.isPublic = true;
    if (planId) {
      const plan = await this.prisma.subscriptionPlan.findFirst({ where: { ...baseWhere, id: planId } });
      if (requirePublic && !plan) {
        const inactive = await this.prisma.subscriptionPlan.findUnique({ where: { id: planId } }).catch(() => null);
        if (inactive && !inactive.isActive) return null;
      }
      return plan;
    }
    if (planCode) {
      const upper = planCode.toUpperCase();
      return this.prisma.subscriptionPlan.findFirst({
        where: { ...baseWhere, OR: [{ code: planCode }, { code: upper }] },
      });
    }
    if (!allowDefault) return null;
    const starter = await this.prisma.subscriptionPlan.findFirst({
      where: { ...baseWhere, code: "STARTER" },
    });
    if (starter) return starter;
    return this.prisma.subscriptionPlan.findFirst({
      where: baseWhere,
      orderBy: { priceMonthly: "asc" },
    });
  }

  private async subscriptionOrThrow(companyId: string) {
    const sub: any = await this.getSubscription(companyId);
    if (!sub) throw new NotFoundException("Subscription not found for company");
    return sub;
  }

  private statusTransitionData(status: SubscriptionStatus, now: Date): Record<string, unknown> {
    switch (status) {
      case "SUSPENDED":
        return { suspendedAt: now };
      case "CANCELLED":
        return { cancelledAt: now, suspendedAt: null };
      case "ACTIVE":
      case "TRIALING":
        return { suspendedAt: null, cancelledAt: null };
      case "GRACE_PERIOD":
        return { suspendedAt: null, cancelledAt: null };
      default:
        return {};
    }
  }

  async createSubscription(companyId: string, input: CreateSubscriptionInput, actorUserId?: string) {
    this.invalidateAccessCache(companyId);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company || (company as any).deletedAt) throw new NotFoundException("Company not found");

    const existing: any = await this.prisma.subscription.findUnique({ where: { companyId } });
    if (existing) {
      const terminal = existing.status === "EXPIRED" || existing.status === "CANCELLED";
      if (!terminal) {
        throw new ConflictException("Company already has a subscription; use change-plan or renew instead");
      }
      // A terminal subscription is reactivated in place (unique companyId):
      // no duplicate row is ever created and history is preserved.
      const plan = await this.resolvePlan(input.planId, input.planCode, false, true);
      if (!plan) throw new BadRequestException("No active plan available for subscription");
      const interval = input.billingInterval ?? existing.billingInterval ?? "MONTHLY";
      const now = new Date();
      const updated = await this.prisma.$transaction(async (tx) => {
        const sub = await tx.subscription.update({
          where: { companyId },
          data: {
            planId: plan.id,
            status: "ACTIVE",
            billingInterval: interval,
            currentPeriodStart: now,
            currentPeriodEnd: addBillingPeriods(now, interval, 1),
            suspendedAt: null,
            cancelledAt: null,
            graceEndsAt: null,
          },
          include: { plan: true },
        });
        await tx.subscriptionHistory.create({
          data: {
            subscriptionId: sub.id,
            companyId,
            oldPlanId: existing.planId,
            newPlanId: plan.id,
            oldStatus: existing.status,
            newStatus: "ACTIVE",
            reason: input.reason ?? "Subscription reactivated",
            actorUserId: actorUserId ?? null,
          },
        });
        return sub;
      });
      await this.recalculateEntitlements(companyId, actorUserId).catch(() => undefined);
      return { ...updated, reactivated: true };
    }

    const plan: any = await this.resolvePlan(input.planId, input.planCode, false, true);
    if (!plan) throw new BadRequestException("No active plan available for subscription");
    const status: SubscriptionStatus = input.status ?? "ACTIVE";
    const interval: BillingInterval = input.billingInterval ?? "MONTHLY";
    const now = new Date();
    const isTrial = status === "TRIALING";
    const periodEnd = input.currentPeriodEnd
      ? new Date(input.currentPeriodEnd as any)
      : isTrial
        ? new Date(now.getTime() + (plan.trialDays || 14) * 86400000)
        : addBillingPeriods(now, interval, 1);

    const created = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.create({
        data: {
          companyId,
          planId: plan.id,
          status,
          billingInterval: interval,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          ...(isTrial && { trialStartedAt: now, trialEndsAt: periodEnd }),
        },
        include: { plan: true },
      });
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: sub.id,
          companyId,
          oldPlanId: null,
          newPlanId: plan.id,
          oldStatus: null,
          newStatus: status,
          reason: input.reason ?? "Subscription created",
          actorUserId: actorUserId ?? null,
        },
      });
      return sub;
    });
    await this.recalculateEntitlements(companyId, actorUserId).catch(() => undefined);
    return created;
  }

  async changeSubscription(companyId: string, input: ChangeSubscriptionInput, actorUserId?: string) {
    this.invalidateAccessCache(companyId);
    const subscription: any = await this.subscriptionOrThrow(companyId);
    const oldPlanId = subscription.planId;
    const oldStatus = subscription.status as SubscriptionStatus;

    let newPlanId = subscription.planId;
    if ((input.planId || input.planCode) && (input.planId !== subscription.planId || input.planCode)) {
      const target: any = await this.resolvePlan(input.planId, input.planCode);
      if (!target || !target.isActive) {
        throw new BadRequestException("Target plan not found or not active");
      }
      newPlanId = target.id;
    }

    const newStatus: SubscriptionStatus = input.status ?? oldStatus;
    const billingInterval = input.billingInterval ?? subscription.billingInterval;
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.update({
        where: { companyId },
        data: {
          planId: newPlanId,
          status: newStatus,
          billingInterval,
          ...this.statusTransitionData(newStatus, now),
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
            reason: input.reason ?? "",
            actorUserId: actorUserId ?? null,
          },
        });
      }
      return sub;
    });

    if (newPlanId !== oldPlanId) {
      await this.recalculateEntitlements(companyId, actorUserId).catch(() => undefined);
    }
    return updated;
  }

  async changePlan(companyId: string, input: ChangePlanInput, actorUserId?: string) {
    if (!input.planId && !input.planCode) {
      throw new BadRequestException("planId or planCode is required");
    }
    const subscription: any = await this.subscriptionOrThrow(companyId);
    const target: any = await this.resolvePlan(input.planId, input.planCode, !!input.requirePublic);
    if (!target || !target.isActive) {
      throw new BadRequestException("Target plan not found or not active");
    }
    if (target.id === subscription.planId) {
      throw new BadRequestException("Company is already on this plan");
    }
    if (input.requirePublic && !target.isPublic) {
      throw new BadRequestException("Target plan is not publicly available");
    }
    if (input.direction) {
      const currentRank = planRank(subscription.plan);
      const targetRank = planRank(target);
      if (input.direction === "UPGRADE" && !(targetRank > currentRank)) {
        throw new BadRequestException("Upgrade target plan must rank above the current plan");
      }
      if (input.direction === "DOWNGRADE" && !(targetRank < currentRank)) {
        throw new BadRequestException("Downgrade target plan must rank below the current plan");
      }
    }
    return this.changeSubscription(
      companyId,
      {
        planId: target.id,
        billingInterval: input.billingInterval,
        reason: input.reason ?? (input.direction ? `${input.direction.toLowerCase()} plan change` : "Plan changed"),
      },
      actorUserId,
    );
  }

  async renewSubscription(companyId: string, input: RenewSubscriptionInput, actorUserId?: string) {
    this.invalidateAccessCache(companyId);
    const subscription: any = await this.subscriptionOrThrow(companyId);
    const interval: BillingInterval = input.billingInterval ?? subscription.billingInterval ?? "MONTHLY";
    const periods = Math.max(1, Math.min(12, Math.trunc(input.periods ?? 1) || 1));
    const now = new Date();
    const wasUsable =
      subscription.currentPeriodEnd > now &&
      !["SUSPENDED", "EXPIRED"].includes(subscription.status);
    const oldStatus = subscription.status as SubscriptionStatus;

    const updated = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.update({
        where: { companyId },
        data: {
          status: "ACTIVE",
          billingInterval: interval,
          currentPeriodStart: wasUsable ? subscription.currentPeriodStart : now,
          currentPeriodEnd: addBillingPeriods(
            wasUsable ? subscription.currentPeriodEnd : now,
            interval,
            periods,
          ),
          suspendedAt: null,
          cancelledAt: null,
          graceEndsAt: null,
        },
        include: { plan: true },
      });
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: sub.id,
          companyId,
          oldPlanId: subscription.planId,
          newPlanId: subscription.planId,
          oldStatus,
          newStatus: "ACTIVE",
          reason: input.reason ?? "Subscription renewed",
          actorUserId: actorUserId ?? null,
        },
      });
      return sub;
    });
    await this.recalculateEntitlements(companyId, actorUserId).catch(() => undefined);
    return updated;
  }

  async setSubscriptionStatus(
    companyId: string,
    newStatus: SubscriptionStatus,
    input: { reason?: string } = {},
    actorUserId?: string,
  ) {
    this.invalidateAccessCache(companyId);
    const subscription: any = await this.subscriptionOrThrow(companyId);
    const oldStatus = subscription.status as SubscriptionStatus;
    if (oldStatus === newStatus) return subscription;

    const now = new Date();
    const reactivating =
      newStatus === "ACTIVE" &&
      (oldStatus === "SUSPENDED" || oldStatus === "EXPIRED" || oldStatus === "CANCELLED") &&
      (!subscription.currentPeriodEnd || subscription.currentPeriodEnd <= now);

    const updated = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.update({
        where: { companyId },
        data: {
          status: newStatus,
          ...this.statusTransitionData(newStatus, now),
          ...(reactivating && {
            currentPeriodStart: now,
            currentPeriodEnd: addBillingPeriods(
              now,
              (subscription.billingInterval ?? "MONTHLY") as BillingInterval,
              1,
            ),
          }),
        },
        include: { plan: true },
      });
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: sub.id,
          companyId,
          oldPlanId: subscription.planId,
          newPlanId: subscription.planId,
          oldStatus,
          newStatus,
          reason: input.reason ?? `Subscription status changed to ${newStatus}`,
          actorUserId: actorUserId ?? null,
        },
      });
      return sub;
    });
    if (newStatus === "ACTIVE") {
      await this.recalculateEntitlements(companyId, actorUserId).catch(() => undefined);
    }
    return updated;
  }
}
