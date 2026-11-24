import "reflect-metadata";
import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PermissionsGuard } from "./permissions.guard";
import { PERMISSIONS_KEY } from "../decorators/require-permission.decorator";

/**
 * Gate A / F-01 — Platform-admin ambient bypass removal.
 *
 * Verifies:
 * - Platform Admin WITHOUT the required tenant permission atom is DENIED.
 * - Platform Admin WITH the required atom (via own active membership) is ALLOWED.
 * - Regular user authorization behavior is unchanged.
 * - Authentication/tenant-context resolution behavior remains intact.
 *
 * Unit-level (mocked Prisma). Runtime/e2e execution status is recorded in the
 * canonical audit report (Jest ESM/CJS infrastructure blocker, Gate D1).
 */
describe("PermissionsGuard — Gate A / F-01 (no ambient platform-admin bypass)", () => {
  const companyA = "company-aaa-111";

  const makeMembership = (role: string, overrides: Record<string, unknown> = {}) => ({
    userId: "user-1",
    companyId: companyA,
    role,
    status: "ACTIVE",
    company: { id: companyA, deletedAt: null },
    ...overrides,
  });

  const makePrisma = (membership: unknown, roleAtoms: string[]) =>
    ({
      companyMembership: {
        findUnique: jest.fn().mockResolvedValue(membership),
      },
      rolePermission: {
        findMany: jest
          .fn()
          .mockResolvedValue(roleAtoms.map((atom) => ({ permission: { atom } }))),
      },
    }) as any;

  const makeContext = (user: unknown, atoms?: string[]) => {
    const handler = () => undefined;
    if (atoms) {
      Reflect.defineMetadata(PERMISSIONS_KEY, atoms, handler);
    }
    const request: Record<string, unknown> = { user };
    return {
      request,
      ctx: {
        switchToHttp: () => ({ getRequest: () => request }),
        getHandler: () => handler,
      } as any,
    };
  };

  it("allows any authenticated user when no permission atoms are required (unchanged)", async () => {
    const prisma = makePrisma(null, []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext({ userId: "user-1", isPlatformAdmin: false });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(prisma.companyMembership.findUnique).not.toHaveBeenCalled();
  });

  it("denies when there is no authenticated user (unchanged)", async () => {
    const guard = new PermissionsGuard(new Reflector(), makePrisma(null, []));
    const { ctx } = makeContext(undefined, ["crm.delete"]);

    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
  });

  it("DENIES a Platform Admin whose membership role lacks the required atom (F-01 fix)", async () => {
    const prisma = makePrisma(makeMembership("employee"), ["crm.view"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: true },
      ["crm.delete"]
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Missing permissions: crm.delete");
  });

  it("ALLOWS a Platform Admin whose own membership role grants the required atom", async () => {
    const prisma = makePrisma(makeMembership("admin"), ["crm.delete", "crm.view"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { request, ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: true },
      ["crm.delete"]
    );

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    // Tenant context is resolved from the admin's OWN membership, not bypassed
    expect(request.companyId).toBe(companyA);
    expect(request.role).toBe("admin");
  });

  it("DENIES a Platform Admin with no company membership on atom-guarded routes", async () => {
    const prisma = makePrisma(null, []);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: true },
      ["crm.delete"]
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Account has no company membership");
  });

  it("allows a regular user whose role grants the required atom (unchanged)", async () => {
    const prisma = makePrisma(makeMembership("manager"), ["crm.delete"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { request, ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      ["crm.delete"]
    );

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.companyId).toBe(companyA);
    expect(request.role).toBe("manager");
  });

  it("denies a regular user whose role lacks the required atom (unchanged)", async () => {
    const prisma = makePrisma(makeMembership("employee"), ["crm.view"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false },
      ["crm.delete"]
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Missing permissions: crm.delete");
  });

  it("denies when membership is not ACTIVE (unchanged)", async () => {
    const prisma = makePrisma(makeMembership("admin", { status: "SUSPENDED" }), ["crm.delete"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext({ userId: "user-1", isPlatformAdmin: false }, ["crm.delete"]);

    await expect(guard.canActivate(ctx)).rejects.toThrow("Membership is SUSPENDED");
  });

  it("denies when the company is soft-deleted (unchanged)", async () => {
    const prisma = makePrisma(
      makeMembership("admin", { company: { id: companyA, deletedAt: new Date() } }),
      ["crm.delete"]
    );
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext({ userId: "user-1", isPlatformAdmin: false }, ["crm.delete"]);

    await expect(guard.canActivate(ctx)).rejects.toThrow("Company is inactive or deleted");
  });

  it("denies when the account is deactivated (unchanged)", async () => {
    const prisma = makePrisma(makeMembership("admin"), ["crm.delete"]);
    const guard = new PermissionsGuard(new Reflector(), prisma);
    const { ctx } = makeContext(
      { userId: "user-1", isPlatformAdmin: false, deletedAt: new Date() },
      ["crm.delete"]
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow("Account is deactivated");
  });
});
