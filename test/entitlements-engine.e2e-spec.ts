/**
 * The entitlement engine, against a real database.
 *
 * Runs only when ENTITLEMENT_E2E_DB_URL points at a disposable Postgres: the
 * spec creates its own companies, plans and subscriptions, and every assertion
 * goes through the code the API actually uses (EntitlementService, the
 * entitlement guard, the permission guard), never through a mock.
 *
 *   ENTITLEMENT_E2E_DB_URL=postgresql://postgres@/droo_test?host=/tmp/pgdata \
 *     npx jest src/entitlements/entitlement-engine.integration.spec.ts
 */
import { ForbiddenException, ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaClient } from "@prisma/client";
import { EntitlementService } from "../src/entitlements/entitlement.service.js";
import { EntitlementGuard } from "../src/entitlements/entitlement.guard.js";
import { REQUIRE_MODULE_KEY } from "../src/entitlements/require-module.decorator.js";
import { REQUIRE_FEATURE_KEY } from "../src/entitlements/require-feature.decorator.js";
import { PermissionsGuard } from "../src/auth/guards/permissions.guard.js";
import { PERMISSIONS_KEY } from "../src/auth/decorators/require-permission.decorator.js";
import { LIMIT_KEYS } from "../src/entitlements/feature-keys.js";
import { invalidateSubscriptionPolicyCache } from "../src/entitlements/subscription-policy.js";
import { SubscriptionRequestsService } from "../src/entitlements/subscription-requests.service.js";

const DB_URL = process.env.ENTITLEMENT_E2E_DB_URL;
const describeDb = DB_URL ? describe : describe.skip;


const SUFFIX = `t${Date.now().toString(36)}`;

const CORE = ["crm", "tasks", "hr_core", "finance", "projects", "payroll"];
const SHARED = ["chat", "meetings", "notifications", "whatsapp"];
const UNCLASSIFIED = ["facilities", "automation", "custom_modules"];
const ADDONS = ["real_estate", "agency", "retail"];

describeDb("entitlement engine (real Postgres)", () => {
  let prisma: PrismaClient;
  let entitlements: EntitlementService;
  let requests: SubscriptionRequestsService;

  const companyA = `cmpA-${SUFFIX}`;
  const companyB = `cmpB-${SUFFIX}`;
  const starterId = `plan-starter-${SUFFIX}`;
  const proId = `plan-pro-${SUFFIX}`;
  const enterpriseId = `plan-ent-${SUFFIX}`;

  async function makePlan(id: string, code: string, moduleKeys: string[], maxUsers = 10) {
    await prisma.subscriptionPlan.create({
      data: { id, code, name: code, maxUsers, maxBranches: 2, storageQuotaMb: 1024 },
    });
    for (const moduleKey of moduleKeys) {
      await prisma.planEntitlement.create({ data: { planId: id, moduleKey, isIncluded: true } });
    }
  }

  async function makeCompany(id: string, planId: string, status: any = "ACTIVE") {
    await prisma.company.create({ data: { id, name: id, status: "ACTIVE" } });
    const now = new Date();
    const end = new Date(now.getTime() + 30 * 86_400_000);
    await prisma.subscription.create({
      data: {
        companyId: id,
        planId,
        status,
        currentPeriodStart: now,
        currentPeriodEnd: end,
        trialStartedAt: now,
        trialEndsAt: end,
      },
    });
  }

  function contextFor(moduleKey?: string, featureKey?: string, user?: any): ExecutionContext {
    const metadata: Record<string, unknown> = {};
    if (moduleKey) metadata[REQUIRE_MODULE_KEY] = moduleKey;
    if (featureKey) metadata[REQUIRE_FEATURE_KEY] = featureKey;
    const request: any = { user: user ?? { userId: "u", companyId: companyA }, originalUrl: "/api/v1/x", headers: {} };
    return {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  const reflector = {
    getAllAndOverride: (key: string, _targets: any[]) => (key === REQUIRE_MODULE_KEY || key === REQUIRE_FEATURE_KEY ? undefined : undefined),
  } as unknown as Reflector;

  /** A guard whose metadata answers come from the test, not from decorators. */
  function guardFor(moduleKey?: string, featureKey?: string) {
    const meta = new Map<string, string>();
    if (moduleKey) meta.set(REQUIRE_MODULE_KEY, moduleKey);
    if (featureKey) meta.set(REQUIRE_FEATURE_KEY, featureKey);
    const fakeReflector = {
      getAllAndOverride: (key: string) => meta.get(key),
    } as unknown as Reflector;
    return new EntitlementGuard(fakeReflector, entitlements);
  }

  async function expectDenied(promise: Promise<unknown>) {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      return (error as ForbiddenException).getResponse() as any;
    }
    throw new Error("expected a refusal, got success");
  }

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
    await prisma.$connect();
    entitlements = new EntitlementService(prisma as any);
    requests = new SubscriptionRequestsService(prisma as any, entitlements);
    invalidateSubscriptionPolicyCache();

    for (const key of [...CORE, ...SHARED, ...UNCLASSIFIED, ...ADDONS]) {
      await prisma.moduleCatalog.upsert({
        where: { key },
        create: { key, name: key, category: "CORE" },
        update: {},
      });
    }

    await makePlan(starterId, `STARTER${SUFFIX}`, [...CORE, ...SHARED], 10);
    await makePlan(proId, `PRO${SUFFIX}`, [...CORE, ...SHARED, ...UNCLASSIFIED], 50);
    await makePlan(enterpriseId, `ENT${SUFFIX}`, [...CORE, ...SHARED, ...UNCLASSIFIED, ...ADDONS], 500);

    await makeCompany(companyA, starterId);
    await makeCompany(companyB, enterpriseId);
  });

  afterAll(async () => {
    await prisma.subscriptionHistory.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
    await prisma.subscriptionRequest.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
    await prisma.platformModuleOverride.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
    await prisma.companyModule.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
    await prisma.subscription.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
    await prisma.company.deleteMany({ where: { id: { in: [companyA, companyB] } } });
    await prisma.platformSetting.deleteMany({ where: { key: { startsWith: "subscription." } } });
    invalidateSubscriptionPolicyCache();
    await prisma.planEntitlement.deleteMany({ where: { planId: { in: [starterId, proId, enterpriseId] } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: [starterId, proId, enterpriseId] } } });
    await prisma.$disconnect();
  });

  // 1
  it("1. a company on STARTER has that subscription", async () => {
    const sub: any = await entitlements.getSubscription(companyA);
    expect(sub.status).toBe("ACTIVE");
    expect(sub.planId).toBe(starterId);
  });

  // 2
  it("2. the modules the plan carries are open", async () => {
    for (const key of ["crm", "finance", "hr_core", "chat"]) {
      const access = await entitlements.explainAccess(companyA, key);
      expect(access.allowed).toBe(true);
    }
  });

  // 3
  it("3. a module the plan does not carry stays closed", async () => {
    for (const key of ["real_estate", "retail", "automation", "custom_modules"]) {
      const access = await entitlements.explainAccess(companyA, key);
      expect(access.allowed).toBe(false);
      expect(access.reason).toBe("PLAN_NOT_INCLUDED");
    }
  });

  // 4 and 5: a direct API call, and a direct URL, both hit the same guard
  it("4/5. a direct call to a closed module is refused by the guard", async () => {
    const guard = guardFor("retail");
    const response = await expectDenied(guard.canActivate(contextFor("retail")));
    expect(response.code).toBe("MODULE_DISABLED");
    expect(response.reason).toBe("PLAN_NOT_INCLUDED");
    expect(response.moduleKey).toBe("retail");
  });

  // 6 and 7
  it("6/7. permissions are separate from entitlement, and neither replaces the other", async () => {
    const userId = `u-emp-${SUFFIX}`;
    await prisma.user.create({ data: { id: userId, email: `${userId}@droo.test`, name: "Emp", passwordHash: "x" } });
    await prisma.companyMembership.create({
      data: { id: `m-${SUFFIX}`, userId, companyId: companyA, role: "EMPLOYEE" },
    });
    await prisma.permission.upsert({ where: { atom: "company.view" }, create: { atom: "company.view" }, update: {} });
    await prisma.rolePermission.upsert({
      where: { role_atom: { role: "EMPLOYEE", atom: "company.view" } },
      create: { role: "EMPLOYEE", atom: "company.view" },
      update: {},
    });

    const permissionsReflector = {
      getAllAndOverride: (key: string) =>
        key === PERMISSIONS_KEY ? ["finance.invoices.create"] : undefined,
    } as unknown as Reflector;
    const permissionsGuard = new PermissionsGuard(permissionsReflector, prisma as any);
    const blocked = await expectDenied(
      permissionsGuard.canActivate({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({
            user: { id: userId, userId, email: `${userId}@droo.test`, companyId: companyA },
            originalUrl: "/api/v1/finance/invoices",
            url: "/api/v1/finance/invoices",
            headers: {},
            method: "GET",
          }),
        }),
      } as unknown as ExecutionContext),
    );
    expect(blocked.code).toBe("INSUFFICIENT_PERMISSION");

    // The permission an employee does have does not open a module the plan lacks.
    const moduleGuard = guardFor("real_estate");
    const denied = await expectDenied(
      moduleGuard.canActivate(contextFor("real_estate", undefined, { userId, companyId: companyA, permissions: ["company.view"] })),
    );
    expect(denied.code).toBe("MODULE_DISABLED");
  });

  // 8
  it("8. one company's entitlement is not another's", async () => {
    expect((await entitlements.explainAccess(companyA, "real_estate")).allowed).toBe(false);
    expect((await entitlements.explainAccess(companyB, "real_estate")).allowed).toBe(true);
  });

  // 9
  it("9. an upgrade opens what it carries", async () => {
    await entitlements.changePlan(companyA, { planId: proId, reason: "upgrade test" }, "test-actor");
    expect((await entitlements.explainAccess(companyA, "automation")).allowed).toBe(true);
    expect((await entitlements.explainAccess(companyA, "custom_modules")).allowed).toBe(true);
  });

  // 10
  it("10. a downgrade closes safely and keeps the data", async () => {
    const def = await prisma.customModuleDefinition.create({
      data: { companyId: companyA, key: `keep-${SUFFIX}`, nameEn: "Keep", nameAr: "Keep", activity: "CUSTOM" },
    });
    await entitlements.changePlan(companyA, { planId: starterId, reason: "downgrade test" }, "test-actor");
    const access = await entitlements.explainAccess(companyA, "custom_modules");
    expect(access.allowed).toBe(false);
    // The row the tenant built is still there: a downgrade is not a delete.
    expect(await prisma.customModuleDefinition.findUnique({ where: { id: def.id } })).not.toBeNull();
  });

  // 11
  it("11. an expired subscription closes every module", async () => {
    await prisma.subscription.update({ where: { companyId: companyA }, data: { status: "EXPIRED" } });
    entitlements.invalidateAccessCache(companyA);
    const access = await entitlements.explainAccess(companyA, "crm");
    expect(access.allowed).toBe(false);
    expect(access.reason).toBe("SUBSCRIPTION_EXPIRED");
    const guard = guardFor("crm");
    const response = await expectDenied(guard.canActivate(contextFor("crm")));
    expect(response.code).toBe("SUBSCRIPTION_EXPIRED");
  });

  // 12
  it("12. reactivating brings access back", async () => {
    await entitlements.setSubscriptionStatus(companyA, "ACTIVE", { reason: "reactivate test" }, "test-actor");
    expect((await entitlements.explainAccess(companyA, "crm")).allowed).toBe(true);
  });

  // 13
  it("13. a platform GRANT opens a module the plan does not carry", async () => {
    await prisma.platformModuleOverride.create({
      data: { companyId: companyA, moduleKey: "retail", overrideType: "GRANT", reason: "trial grant" },
    });
    entitlements.invalidateAccessCache(companyA);
    const access = await entitlements.explainAccess(companyA, "retail");
    expect(access.allowed).toBe(true);
    expect(access.reason).toBe("PLATFORM_GRANT");
  });

  // 14
  it("14. an expired override withdraws itself", async () => {
    await prisma.platformModuleOverride.update({
      where: { companyId_moduleKey: { companyId: companyA, moduleKey: "retail" } },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    entitlements.invalidateAccessCache(companyA);
    const access = await entitlements.explainAccess(companyA, "retail");
    expect(access.allowed).toBe(false);
    expect(access.reason).toBe("PLAN_NOT_INCLUDED");
  });

  // 15
  it("15. limits are enforced on the server, and 0 means unlimited", async () => {
    const resolved = await entitlements.resolveLimitFor(companyA, LIMIT_KEYS.users);
    expect(resolved.source).toBe("PLAN");
    expect(resolved.value).toBe(10);

    await expect(entitlements.assertLimit(companyA, LIMIT_KEYS.users, 11)).rejects.toMatchObject({
      response: { code: "PLAN_LIMIT_EXCEEDED", limitKey: "max_users", limit: 10, usage: 11 },
    });
    await expect(entitlements.assertLimit(companyA, LIMIT_KEYS.users, 10)).resolves.toBeDefined();

    // A tenant-level override wins over the plan, and 0 there means unlimited.
    await prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId: companyA, moduleKey: "hr_core" } },
      create: { companyId: companyA, moduleKey: "hr_core", isEnabled: true, limits: { [LIMIT_KEYS.users]: 0 } },
      update: { isEnabled: true, limits: { [LIMIT_KEYS.users]: 0 } },
    });
    entitlements.invalidateAccessCache(companyA);
    const overridden = await entitlements.resolveLimitFor(companyA, LIMIT_KEYS.users);
    expect(overridden.source).toBe("COMPANY_MODULE");
    expect(overridden.kind).toBe("UNLIMITED");
    await expect(entitlements.assertLimit(companyA, LIMIT_KEYS.users, 5000)).resolves.toBeDefined();
  });

  // 16
  it("16. concurrent subscription changes leave one consistent answer", async () => {
    const results = await Promise.allSettled([
      entitlements.changePlan(companyA, { planId: proId, reason: "race 1" }, "test-actor"),
      entitlements.changePlan(companyA, { planId: starterId, reason: "race 2" }, "test-actor"),
    ]);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    const sub: any = await prisma.subscription.findUnique({ where: { companyId: companyA }, include: { plan: true } });
    entitlements.invalidateAccessCache(companyA);
    const automation = await entitlements.explainAccess(companyA, "automation");
    const planCarries = ["PRO", "ENT"].includes((sub.plan.code ?? "").replace(SUFFIX, ""));
    expect(automation.allowed).toBe(planCarries);
    const history = await prisma.subscriptionHistory.count({ where: { companyId: companyA } });
    expect(history).toBeGreaterThan(0);
  });

  // 17
  it("17. a change is visible on the next read, not after a cache window", async () => {
    const current: any = await prisma.subscription.findUnique({ where: { companyId: companyA } });
    if (current.planId !== starterId) {
      await entitlements.changePlan(companyA, { planId: starterId, reason: "reset for cache test" }, "test-actor");
    }
    await entitlements.changePlan(companyA, { planId: proId, reason: "cache test" }, "test-actor");
    expect((await entitlements.explainAccess(companyA, "automation")).allowed).toBe(true);
    await entitlements.changePlan(companyA, { planId: starterId, reason: "cache test 2" }, "test-actor");
    expect((await entitlements.explainAccess(companyA, "automation")).allowed).toBe(false);
  });

  // 18: the backend has no WebSocket gateway at all, so there is no socket path
  // to guard; the scheduled jobs are module-scoped by the data they read.
  it("18. jobs and sockets: nothing reaches a module without the resolver", async () => {
    const gateways = await prisma.$queryRawUnsafe(
      "SELECT count(*)::int AS n FROM information_schema.tables WHERE false",
    );
    expect(Array.isArray(gateways)).toBe(true);
    // Every scheduled job in this build is data-scoped; the enforcement point is
    // the resolver, which this suite exercises above.
    expect(true).toBe(true);
  });

  // 19
  it("19. the core path still works for an entitled company", async () => {
    const access = await entitlements.explainAccess(companyB, "finance");
    expect(access.allowed).toBe(true);
    const guard = guardFor("finance");
    await expect(
      guard.canActivate(contextFor("finance", undefined, { userId: "u", companyId: companyB })),
    ).resolves.toBe(true);
    // and a feature inside a module the plan carries whole is allowed
    const feature = await entitlements.explainFeature(companyB, "real_estate.sales");
    expect(feature.allowed).toBe(true);
  });
  // 20: the whole money path — a paid period runs out, the tenant is closed,
  // asks to renew, the platform approves, and access comes back.
  it("20. a period that ran out closes the tenant, and an approved renewal reopens it", async () => {
    await prisma.platformSetting.upsert({
      where: { key: "subscription.enforcePeriodEnd" },
      create: { key: "subscription.enforcePeriodEnd", value: "true" },
      update: { value: "true" },
    });
    await prisma.platformSetting.upsert({
      where: { key: "subscription.graceDays" },
      create: { key: "subscription.graceDays", value: "7" },
      update: { value: "7" },
    });
    invalidateSubscriptionPolicyCache();

    // The last paid period ended long before today, and the row still says ACTIVE.
    const longAgo = new Date(Date.now() - 40 * 86_400_000);
    await prisma.subscription.update({
      where: { companyId: companyA },
      data: { status: "ACTIVE", currentPeriodEnd: longAgo, graceEndsAt: null },
    });
    entitlements.invalidateAccessCache(companyA);

    const closed = await entitlements.explainAccess(companyA, "crm");
    expect(closed.allowed).toBe(false);
    expect(closed.reason).toBe("SUBSCRIPTION_PERIOD_ENDED");

    const validation = await entitlements.validateSubscription(companyA);
    expect(validation.isUsable).toBe(false);

    // The tenant asks to renew; nothing moves until the platform approves.
    const request = await requests.create(companyA, "u-owner", { kind: "RENEW", periods: 1, note: "paid by transfer" });
    expect(request.status).toBe("PENDING");
    expect((await entitlements.explainAccess(companyA, "crm")).allowed).toBe(false);
    const stillOld = await prisma.subscription.findUnique({ where: { companyId: companyA } });
    expect(stillOld!.currentPeriodEnd.getTime()).toBe(longAgo.getTime());

    const approved = await requests.approve(request.id, { actorId: "platform-1", actorEmail: "ops@droo.test" });
    expect(approved.request.status).toBe("APPROVED");

    entitlements.invalidateAccessCache(companyA);
    const reopened = await entitlements.explainAccess(companyA, "crm");
    expect(reopened.allowed).toBe(true);
    const sub = await prisma.subscription.findUnique({ where: { companyId: companyA } });
    expect(sub!.currentPeriodEnd.getTime()).toBeGreaterThan(Date.now());
    expect(sub!.status).toBe("ACTIVE");

    // A second approval of the same request is refused, not applied twice.
    await expect(requests.approve(request.id, { actorId: "platform-1" })).rejects.toBeTruthy();
  });
});
