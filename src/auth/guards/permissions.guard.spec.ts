import "reflect-metadata";
import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PermissionsGuard } from "./permissions.guard";
import { PERMISSIONS_KEY } from "../decorators/require-permission.decorator";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator";
import { PLATFORM_ONLY_KEY } from "../decorators/platform-only.decorator";
import { ALLOW_NO_MEMBERSHIP_KEY } from "../decorators/allow-no-membership.decorator";

/**
 * Gate A / F-01 & WP-SaaS-03 / Execution 7:
 * PermissionsGuard Hardening and RBAC Enforcement.
 *
 * Verifies:
 * - Public routes bypass authentication & membership checks (@Public).
 * - Platform-only routes require isPlatformAdmin (@PlatformOnly).
 * - AllowNoMembership routes require auth but skip membership check (@AllowNoMembership).
 * - Handlers without @RequirePermission still require active company membership and resolve tenant context (WP-SaaS-02A fix).
 * - Platform Admins are evaluated through their own active company membership (no ambient bypass).
 * - Missing atoms result in ForbiddenException.
 * - Inactive memberships, soft-deleted companies, and deactivated accounts are denied.
 */
describe("PermissionsGuard — Hardened Tenant Resolution & RBAC", () => {
  const companyA = "company-aaa-111";

  const makeMembership = (role: string, overrides: Record<string, unknown> = {}) => ({
    userId: "user-1",
    companyId: companyA,
    role,
    status: "ACTIVE",
    company: { id: companyA, deletedAt: null },
    ...overrides,
  });

  // A tenant whose subscription is live: the guard refuses every route when it is
  // not, so a mock without it made all nine of these tests throw instead of run.
  const liveSubscription = {
    status: "ACTIVE",
    currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    trialEndsAt: null,
  };

  const makePrisma = (
    membership: unknown,
    roleAtoms: string[],
    subscription: unknown = liveSubscription,
  ) =>
    ({
      companyMembership: {
        findUnique: jest.fn().mockResolvedValue(membership),
      },
      subscription: {
        findUnique: jest.fn().mockResolvedValue(subscription),
      },
      rolePermission: {
        findMany: jest
          .fn()
          .mockResolvedValue(roleAtoms.map((atom) => ({ permission: { atom } }))),
      },
    }) as any;

  const makeContext = (
    user: unknown,
    options?: {
      atoms?: string[];
      isPublic?: boolean;
      isPlatformOnly?: boolean;
      allowNoMembership?: boolean;
    },
  ) => {
    const handler = () => undefined;
    if (options?.atoms) {
      Reflect.defineMetadata(PERMISSIONS_KEY, options.atoms, handler);
    }
    if (options?.isPublic) {
      Reflect.defineMetadata(IS_PUBLIC_KEY, true, handler);
    }
    if (options?.isPlatformOnly) {
      Reflect.defineMetadata(PLATFORM_ONLY_KEY, true, handler);
    }
    if (options?.allowNoMembership) {
      Reflect.defineMetadata(ALLOW_NO_MEMBERSHIP_KEY, true, handler);
    }
    const request: Record<string, unknown> = { user };
    return {
      request,
      ctx: {
        switchToHttp: () => ({ getRequest: () => request }),
        getHandler: () => handler,
        getClass: () => class TestController {},
      } as any,
    };
  };

  it("denies when there is no authenticated user", async () => {
    const guard = new PermissionsGuard(new Reflector(), makePrisma(null, []));
    const { ctx } = makeContext(undefined, { atoms: ["crm.delete"] });

    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    await expect(guard.canActivate(ctx)).rejects.toThrow("Authentication required");
  });

  it("ALLOWS public routes without authentication (@Public)", async () => {
    const prisma = makePrisma(null, []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(undefined, { isPublic: true });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(prisma.companyMembership.findUnique).not.toHaveBeenCalled();
  });

  it("ALLOWS platform-only routes for platform admin (@PlatformOnly)", async () => {
    const prisma = makePrisma(null, []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: true },
      { isPlatformOnly: true },
    );

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(prisma.companyMembership.findUnique).not.toHaveBeenCalled();
  });

  it("DENIES platform-only routes for non-platform admin (@PlatformOnly)", async () => {
    const prisma = makePrisma(null, []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      { isPlatformOnly: true },
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Platform admin access required");
  });

  it("ALLOWS onboarding routes without membership (@AllowNoMembership)", async () => {
    const prisma = makePrisma(null, []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-new", isPlatformAdmin: false },
      { allowNoMembership: true },
    );

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(prisma.companyMembership.findUnique).not.toHaveBeenCalled();
  });

  it("DENIES users with no company membership even when no atoms are required (WP-SaaS-02A fix)", async () => {
    const prisma = makePrisma(null, []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext({ userId: "user-1", isPlatformAdmin: false });

    await expect(guard.canActivate(ctx)).rejects.toThrow("Account has no company membership");
    expect(prisma.companyMembership.findUnique).toHaveBeenCalled();
  });

  it("ALLOWS users with active company membership when no atoms are required and attaches context", async () => {
    const prisma = makePrisma(makeMembership("employee"), ["company.view"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { request, ctx } = makeContext({ userId: "user-1", isPlatformAdmin: false });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.companyId).toBe(companyA);
    expect(request.role).toBe("employee");
  });

  it("DENIES a Platform Admin whose membership role lacks the required atom (F-01 fix)", async () => {
    const prisma = makePrisma(makeMembership("employee"), ["crm.view"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: true },
      { atoms: ["crm.delete"] },
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Missing permissions: crm.delete");
  });

  it("ALLOWS a Platform Admin whose own membership role grants the required atom", async () => {
    const prisma = makePrisma(makeMembership("admin"), ["crm.delete", "crm.view"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { request, ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: true },
      { atoms: ["crm.delete"] },
    );

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.companyId).toBe(companyA);
    expect(request.role).toBe("admin");
  });

  it("DENIES a Platform Admin with no company membership on atom-guarded routes", async () => {
    const prisma = makePrisma(null, []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: true },
      { atoms: ["crm.delete"] },
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Account has no company membership");
  });

  it("DENIES a Platform Admin on a handler with no permission metadata if they have no tenant membership", async () => {
    const prisma = makePrisma(null, []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext({ userId: "admin-user", isPlatformAdmin: true });

    await expect(guard.canActivate(ctx)).rejects.toThrow("Account has no company membership");
    expect(prisma.companyMembership.findUnique).toHaveBeenCalled();
  });

  it("ALLOWS a Platform Admin on a handler with no permission metadata when they have active tenant membership", async () => {
    const prisma = makePrisma(makeMembership("admin"), []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { request, ctx } = makeContext({ userId: "admin-user", isPlatformAdmin: true });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.companyId).toBe(companyA);
    expect(request.role).toBe("admin");
  });

  it("DENIES a Platform Admin attempting a tenant-scoped operation with an unverified/mismatched company context", async () => {
    const prisma = makePrisma(makeMembership("admin"), ["crm.view"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    // Platform admin JWT payload claims companyB, but their active DB membership is companyA
    const { ctx } = makeContext({
      userId: "admin-user",
      isPlatformAdmin: true,
      companyId: "unverified-company-b",
    });

    await expect(guard.canActivate(ctx)).rejects.toThrow("Tenant context mismatch or unverified");
  });

  it("DENIES a regular user attempting a tenant-scoped operation with a mismatched company context", async () => {
    const prisma = makePrisma(makeMembership("employee"), ["company.view"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext({
      userId: "user-1",
      isPlatformAdmin: false,
      companyId: "unverified-company-b",
    });

    await expect(guard.canActivate(ctx)).rejects.toThrow("Tenant context mismatch or unverified");
  });

  it("allows a regular user whose role grants the required atom", async () => {
    const prisma = makePrisma(makeMembership("manager"), ["crm.delete"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { request, ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      { atoms: ["crm.delete"] },
    );

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.companyId).toBe(companyA);
    expect(request.role).toBe("manager");
  });

  it("denies a regular user whose role lacks the required atom", async () => {
    const prisma = makePrisma(makeMembership("employee"), ["crm.view"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      { atoms: ["crm.delete"] },
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Missing permissions: crm.delete");
  });

  it("denies when membership is not ACTIVE", async () => {
    const prisma = makePrisma(makeMembership("admin", { status: "SUSPENDED" }), ["crm.delete"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      { atoms: ["crm.delete"] },
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Membership is SUSPENDED");
  });

  it("denies when membership is REMOVED", async () => {
    const prisma = makePrisma(makeMembership("admin", { status: "REMOVED" }), ["crm.delete"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      { atoms: ["crm.delete"] },
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Membership is REMOVED");
  });

  it("denies when the company is soft-deleted", async () => {
    const prisma = makePrisma(
      makeMembership("admin", { company: { id: companyA, deletedAt: new Date() } }),
      ["crm.delete"],
    );
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      { atoms: ["crm.delete"] },
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Company is inactive or deleted");
  });

  it("denies when the account is deactivated", async () => {
    const prisma = makePrisma(makeMembership("admin"), ["crm.delete"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false, deletedAt: new Date() },
      { atoms: ["crm.delete"] },
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Account is deactivated");
  });

  it("enforces portalAccess: denies a portals.* atom excluded by the membership portal list", async () => {
    const prisma = makePrisma(
      makeMembership("manager", { portalAccess: ["portals.crm"] }),
      ["portals.crm", "portals.billing", "crm.view"],
    );
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      { atoms: ["portals.billing"] },
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Missing permissions: portals.billing");
  });

  it("enforces portalAccess: allows a listed portal atom and strips excluded portals.* atoms", async () => {
    const prisma = makePrisma(
      makeMembership("manager", { portalAccess: ["portals.crm"] }),
      ["portals.crm", "portals.billing", "crm.view"],
    );
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const user: Record<string, unknown> = { userId: "user-1", isPlatformAdmin: false };
    const { ctx } = makeContext(user, { atoms: ["portals.crm"] });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(user.permissions).toContain("portals.crm");
    expect(user.permissions).toContain("crm.view");
    expect(user.permissions).not.toContain("portals.billing");
  });

  it.each([
    [["crm"], ["portals.crm"]],
    [["portals.crm"], ["portals.crm"]],
    [[], ["portals.crm", "portals.billing"]],
    [null, ["portals.crm", "portals.billing"]],
    [true, ["portals.crm", "portals.billing"]],
    [[42], []],
  ])("reads portalAccess %j as opening %j", async (portalAccess, open) => {
    const prisma = makePrisma(makeMembership("manager", { portalAccess }), [
      "portals.crm",
      "portals.billing",
      "crm.view",
    ]);
    const user: any = { userId: "user-1" };
    const { ctx } = makeContext(user);
    await expect(new PermissionsGuard(new Reflector(), prisma).canActivate(ctx)).resolves.toBe(true);
    expect(user.permissions).toEqual([...open, "crm.view"]);
  });

  it("treats null portalAccess as legacy unrestricted (no portal restriction)", async () => {
    const prisma = makePrisma(
      makeMembership("manager", { portalAccess: null }),
      ["portals.billing"],
    );
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      { atoms: ["portals.billing"] },
    );

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });
});
