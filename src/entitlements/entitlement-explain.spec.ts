import { EntitlementService } from "./entitlement.service.js";

/** Deterministic precedence + reasons for explainAccess. */
describe("EntitlementService.explainAccess", () => {
  function makePrisma(sub: any, override: any = null, companyModule: any = null) {
    return {
      subscription: { findUnique: jest.fn().mockResolvedValue(sub) },
      platformModuleOverride: { findUnique: jest.fn().mockResolvedValue(override) },
      companyModule: { findUnique: jest.fn().mockResolvedValue(companyModule) },
      moduleCatalog: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
  }

  const activeSub = (entitled: boolean) => ({
    status: "ACTIVE",
    currentPeriodEnd: new Date(Date.now() + 86400000),
    plan: { entitlements: entitled ? [{ moduleKey: "real_estate", isIncluded: true }] : [] },
  });

  it("NO_SUBSCRIPTION when company has no subscription", async () => {
    const svc = new EntitlementService(makePrisma(null));
    expect(await svc.explainAccess("c1", "crm")).toEqual({
      moduleKey: "crm",
      allowed: false,
      reason: "NO_SUBSCRIPTION",
    });
  });

  it("PLATFORM_DENY takes precedence over plan entitlement", async () => {
    const svc = new EntitlementService(
      makePrisma(activeSub(true), { overrideType: "DENY", startsAt: null, expiresAt: null }),
    );
    expect((await svc.explainAccess("c1", "real_estate")).reason).toBe("PLATFORM_DENY");
  });

  it("PLAN_NOT_INCLUDED when plan lacks the module (fail closed)", async () => {
    const svc = new EntitlementService(makePrisma(activeSub(false)));
    const r = await svc.explainAccess("c1", "real_estate");
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe("PLAN_NOT_INCLUDED");
  });

  it("COMPANY_DISABLED when tenant toggle is off", async () => {
    const svc = new EntitlementService(makePrisma(activeSub(true), null, { isEnabled: false }));
    expect((await svc.explainAccess("c1", "real_estate")).reason).toBe("COMPANY_DISABLED");
  });

  it("ALLOWED when plan entitled and enabled", async () => {
    const svc = new EntitlementService(makePrisma(activeSub(true)));
    expect(await svc.explainAccess("c1", "real_estate")).toEqual({
      moduleKey: "real_estate",
      allowed: true,
      reason: "ALLOWED",
    });
  });

  it("PLATFORM_GRANT allows a module the plan lacks (subject to toggle)", async () => {
    const svc = new EntitlementService(
      makePrisma(activeSub(false), { overrideType: "GRANT", startsAt: null, expiresAt: null }),
    );
    expect(await svc.explainAccess("c1", "agency")).toEqual({
      moduleKey: "agency",
      allowed: true,
      reason: "PLATFORM_GRANT",
    });
  });
});