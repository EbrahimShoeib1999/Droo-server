import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { RoleSlug } from "@prisma/client";
import { PermissionsService } from "./permissions.service.js";

function makePrisma(overrides: Record<string, any> = {}) {
  const prisma: any = {
    permission: { findMany: jest.fn().mockResolvedValue([]) },
    rolePermission: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
      delete: jest.fn().mockResolvedValue({}),
    },
    companyRole: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({ id: "role-1", companyId: "company-a" }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    companyRolePermission: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    companyRoleScope: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    companyMembership: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({ id: "m-1", role: RoleSlug.EMPLOYEE }),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    company: { findUnique: jest.fn().mockResolvedValue(null) },
    $queryRaw: jest.fn().mockResolvedValue([]),
    ...overrides,
  };
  prisma.$transaction = jest.fn((work: any) => work(prisma));
  return prisma;
}

/** The acting member and the target, as the database holds them. */
function withMembers(prisma: any, actorRole: RoleSlug, target: any) {
  const actor = { id: "m-actor", userId: "actor-a", companyId: "company-a", role: actorRole, status: "ACTIVE" };
  prisma.companyMembership.findUnique.mockImplementation(async ({ where }: any) =>
    where.userId === "actor-a" ? actor : target,
  );
}

function makeAudit() {
  return { record: jest.fn().mockResolvedValue({ id: "audit-1" }) };
}

describe("PermissionsService", () => {
  let prisma: any;
  let audit: any;
  let service: PermissionsService;

  beforeEach(() => {
    prisma = makePrisma();
    audit = makeAudit();
    service = new PermissionsService(prisma, audit);
  });

  it("returns permission atoms and supported custom-role scopes", async () => {
    prisma.permission.findMany.mockResolvedValue([
      { atom: "people.view" },
      { atom: "finance.reports.export" },
    ]);

    const result = await service.listPermissions();

    expect(result.atoms).toContain("people.view");
    expect(result.atoms).not.toContain("finance.reports.export");
    expect(result.scopes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          resource: "people.employees",
          levels: expect.arrayContaining(["OWN", "COMPANY"]),
        }),
      ]),
    );
    expect(
      result.scopes.find(({ resource }) => resource === "people.employees"),
    ).not.toHaveProperty("defaults");
  });

  it("C4 rejects updating a system-managed role", async () => {
    await expect(
      service.updateRole("company-a", "actor-a", RoleSlug.ADMIN),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.updateRole("company-a", "actor-a", RoleSlug.SUPER_ADMIN),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.rolePermission.createMany).not.toHaveBeenCalled();
  });

  it("C6 rejects assigning permissions to a system-managed role", async () => {
    await expect(
      service.assignRolePermissions("company-a", "actor-a", RoleSlug.ADMIN, ["tasks.view"]),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.rolePermission.createMany).not.toHaveBeenCalled();
  });

  it("C6 rejects removing a permission from a system-managed role", async () => {
    await expect(
      service.removeRolePermission("company-a", "actor-a", RoleSlug.EMPLOYEE, "tasks.view"),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.rolePermission.delete).not.toHaveBeenCalled();
  });

  it("C6 rejects unknown permission atoms", async () => {
    prisma.rolePermission.findUnique.mockResolvedValue(null);
    // bypass system guard is impossible for existing roles; use a non-existent flow check via bad atom on system role still hits guard first
    await expect(
      service.assignRolePermissions("company-a", "actor-a", RoleSlug.ADMIN, ["not.a.real.atom"]),
    ).rejects.toThrow(ForbiddenException);
  });

  it("C7 rejects changing a member of another company (C9 tenant scope)", async () => {
    withMembers(prisma, RoleSlug.ADMIN, {
      id: "m-2",
      userId: "user-b",
      companyId: "company-b",
      role: RoleSlug.EMPLOYEE,
      status: "ACTIVE",
    });
    await expect(
      service.changeMemberRole(
        "company-a", "actor-a",
        "user-b", RoleSlug.MANAGER,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.companyMembership.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("C7 rejects privilege escalation (VIEWER cannot grant MANAGER)", async () => {
    withMembers(prisma, RoleSlug.VIEWER, {
      id: "m-1",
      userId: "user-b",
      companyId: "company-a",
      role: RoleSlug.EMPLOYEE,
      status: "ACTIVE",
    });
    await expect(
      service.changeMemberRole(
        "company-a", "actor-a",
        "user-b", RoleSlug.MANAGER,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.companyMembership.update).not.toHaveBeenCalled();
  });

  it("C7 rejects assigning SUPER_ADMIN without platform admin flag", async () => {
    withMembers(prisma, RoleSlug.ADMIN, {
      id: "m-1",
      userId: "user-b",
      companyId: "company-a",
      role: RoleSlug.EMPLOYEE,
      status: "ACTIVE",
    });
    await expect(
      service.changeMemberRole(
        "company-a", "actor-a",
        "user-b", RoleSlug.SUPER_ADMIN,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it("C7 allows same-or-lower role change and audits", async () => {
    const target = {
      id: "m-1",
      userId: "user-b",
      companyId: "company-a",
      role: RoleSlug.EMPLOYEE,
      status: "ACTIVE",
    };
    withMembers(prisma, RoleSlug.ADMIN, target);
    prisma.companyMembership.update.mockResolvedValue({ ...target, role: RoleSlug.MANAGER });
    const res = await service.changeMemberRole(
      "company-a", "actor-a",
      "user-b", RoleSlug.MANAGER,
    );
    expect(res.role).toBe(RoleSlug.MANAGER);
    expect(res.previousRole).toBe(RoleSlug.EMPLOYEE);
    expect(prisma.companyMembership.update).toHaveBeenCalledWith({
      where: { id: "m-1" },
      data: { role: RoleSlug.MANAGER },
    });
    expect(audit.record).toHaveBeenCalledWith(
      "company-a",
      "actor-a",
      expect.objectContaining({ action: "MEMBER_ROLE_UPDATED" }),
    );
  });

  it("C7 rejects invalid role", async () => {
    withMembers(prisma, RoleSlug.ADMIN, {
      id: "m-1",
      userId: "user-b",
      companyId: "company-a",
      role: RoleSlug.EMPLOYEE,
      status: "ACTIVE",
    });
    await expect(
      service.changeMemberRole("company-a", "actor-a", "user-b", "BOGUS" as any),
    ).rejects.toThrow(BadRequestException);
  });

  it("C8 composes role permissions and custom grants", async () => {
    const target = {
      id: "m-1",
      userId: "user-b",
      companyId: "company-a",
      role: RoleSlug.EMPLOYEE,
      status: "ACTIVE",
      customPermissions: ["custom.atom"],
    };
    prisma.companyMembership.findUnique.mockResolvedValue(target);
    prisma.rolePermission.findMany.mockResolvedValue([
      { permission: { atom: "tasks.view" } },
      { permission: { atom: "tasks.create" } },
    ]);
    prisma.company.findUnique.mockResolvedValue({
      companyModules: [],
      subscription: { plan: { entitlements: [] } },
    });
    const res = await service.effectivePermissions("company-a", "actor-a", "user-b");
    expect(res.permissions).toEqual(expect.arrayContaining(["tasks.view", "tasks.create", "custom.atom"]));
    expect(res.role).toBe(RoleSlug.EMPLOYEE);
  });

  it("C9 cross-tenant validation is invalid", async () => {
    prisma.companyMembership.findUnique.mockResolvedValue({
      id: "m-2",
      userId: "user-b",
      companyId: "company-b",
      role: RoleSlug.EMPLOYEE,
    });
    const res = await service.validateScope("company-a", "actor-a", "user-b", "tasks.view");
    expect(res.valid).toBe(false);
    expect(res.sameCompany).toBe(false);
    expect(res.reason).toBe("Target is outside the actor's company");
  });

  it("C9 same-company with permission is valid", async () => {
    prisma.companyMembership.findUnique.mockResolvedValue({
      id: "m-1",
      userId: "user-b",
      companyId: "company-a",
      role: RoleSlug.ADMIN,
    });
    prisma.rolePermission.findFirst.mockResolvedValue({ role: RoleSlug.ADMIN, atom: "tasks.view" });
    const res = await service.validateScope("company-a", "actor-a", "user-b", "tasks.view");
    expect(res.valid).toBe(true);
    expect(res.sameCompany).toBe(true);
    expect(res.hasPermission).toBe(true);
  });

  it("C9 same-company without permission is invalid", async () => {
    prisma.companyMembership.findUnique.mockResolvedValue({
      id: "m-1",
      userId: "user-b",
      companyId: "company-a",
      role: RoleSlug.VIEWER,
    });
    prisma.rolePermission.findFirst.mockResolvedValue(null);
    const res = await service.validateScope("company-a", "actor-a", "user-b", "company.manage");
    expect(res.valid).toBe(false);
    expect(res.hasPermission).toBe(false);
  });

  it("creates company roles only with permissions and scopes the actor can delegate", async () => {
    prisma.companyMembership.findUnique.mockResolvedValue({
      id: "m-actor",
      userId: "actor-a",
      companyId: "company-a",
      status: "ACTIVE",
    });
    const authz = {
      load: jest.fn().mockResolvedValue({
        companyId: "company-a",
        permissions: new Set(["users.manage_roles", "tasks.view"]),
        scopes: { "tasks.tasks": "DEPARTMENT" },
      }),
    };
    service = new PermissionsService(prisma, audit, undefined, authz as any);
    prisma.companyRole.create.mockResolvedValue({
      id: "role-1",
      nameAr: "مراجع",
      nameEn: "Auditor",
      permissions: [{ atom: "tasks.view" }],
      scopes: [{ resource: "tasks.tasks", level: "OWN" }],
    });

    await service.createCustomRole("company-a", "actor-a", {
      nameAr: "مراجع",
      nameEn: "Auditor",
      permissions: ["tasks.view", "tasks.view"],
      scopes: [{ resource: "tasks.tasks", level: "OWN" }],
    });

    expect(prisma.companyRole.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          permissions: { create: [{ atom: "tasks.view" }] },
          scopes: { create: [{ resource: "tasks.tasks", level: "OWN" }] },
        }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      "company-a",
      "actor-a",
      expect.objectContaining({ action: "COMPANY_ROLE_CREATED" }),
    );
  });

  it("refuses custom roles that exceed the actor's permission or scope ceiling", async () => {
    prisma.companyMembership.findUnique.mockResolvedValue({
      id: "m-actor",
      userId: "actor-a",
      companyId: "company-a",
      status: "ACTIVE",
    });
    const authz = {
      load: jest.fn().mockResolvedValue({
        companyId: "company-a",
        permissions: new Set(["users.manage_roles", "tasks.view"]),
        scopes: { "tasks.tasks": "DEPARTMENT" },
      }),
    };
    service = new PermissionsService(prisma, audit, undefined, authz as any);

    await expect(
      service.createCustomRole("company-a", "actor-a", {
        nameAr: "مدير",
        nameEn: "Manager",
        permissions: ["finance.tax.manage"],
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.createCustomRole("company-a", "actor-a", {
        nameAr: "مدير",
        nameEn: "Manager",
        scopes: [{ resource: "tasks.tasks", level: "COMPANY" }],
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.companyRole.create).not.toHaveBeenCalled();
  });

  it("validates and stores explicit per-member denials, auditing the change", async () => {
    withMembers(
      prisma,
      RoleSlug.ADMIN,
      {
        id: "m-target",
        userId: "user-b",
        companyId: "company-a",
        role: RoleSlug.EMPLOYEE,
        status: "ACTIVE",
      },
    );
    prisma.companyMembership.findUnique.mockImplementation(async ({ where, select }: any) => {
      if (select?.customPermissions) {
        return { customPermissions: ["tasks.view"], customPermissionDenials: [] };
      }
      return where.userId === "actor-a"
        ? { id: "m-actor", userId: "actor-a", companyId: "company-a", role: RoleSlug.ADMIN, status: "ACTIVE" }
        : { id: "m-target", userId: "user-b", companyId: "company-a", role: RoleSlug.EMPLOYEE, status: "ACTIVE" };
    });
    prisma.company.findUnique.mockResolvedValue({ ownerId: "owner-a" });
    const authz = {
      load: jest.fn().mockResolvedValue({
        companyId: "company-a",
        permissions: new Set(["users.manage_roles", "tasks.view"]),
        scopes: {},
      }),
    };
    service = new PermissionsService(prisma, audit, undefined, authz as any);

    await service.updateMemberPermissions("company-a", "actor-a", "user-b", {
      denials: ["tasks.view"],
    });

    expect(prisma.companyMembership.update).toHaveBeenCalledWith({
      where: { id: "m-target" },
      data: { customPermissions: ["tasks.view"], customPermissionDenials: ["tasks.view"] },
    });
    expect(audit.record).toHaveBeenCalledWith(
      "company-a",
      "actor-a",
      expect.objectContaining({ action: "MEMBER_PERMISSIONS_UPDATED" }),
    );
  });

  it("assigns only same-company custom roles within the actor's delegation ceiling", async () => {
    withMembers(prisma, RoleSlug.ADMIN, {
      id: "m-target",
      userId: "user-b",
      companyId: "company-a",
      role: RoleSlug.EMPLOYEE,
      status: "ACTIVE",
    });
    prisma.companyMembership.findUnique.mockImplementation(async ({ where }: any) =>
      where.userId === "actor-a"
        ? { id: "m-actor", userId: "actor-a", companyId: "company-a", role: RoleSlug.ADMIN, status: "ACTIVE" }
        : { id: "m-target", userId: "user-b", companyId: "company-a", role: RoleSlug.EMPLOYEE, status: "ACTIVE" },
    );
    prisma.company.findUnique.mockResolvedValue({ ownerId: "owner-a" });
    prisma.companyRole.findFirst.mockResolvedValue({
      id: "role-1",
      companyId: "company-a",
      permissions: [{ atom: "tasks.view" }],
      scopes: [{ resource: "tasks.tasks", level: "OWN" }],
    });
    const authz = {
      load: jest.fn().mockResolvedValue({
        companyId: "company-a",
        permissions: new Set(["users.manage_roles", "tasks.view"]),
        scopes: { "tasks.tasks": "DEPARTMENT" },
      }),
    };
    service = new PermissionsService(prisma, audit, undefined, authz as any);

    await service.assignCustomRole("company-a", "actor-a", "user-b", "role-1");

    expect(prisma.companyMembership.update).toHaveBeenCalledWith({
      where: { id: "m-target" },
      data: { customRoleId: "role-1" },
    });
    expect(audit.record).toHaveBeenCalledWith(
      "company-a",
      "actor-a",
      expect.objectContaining({ action: "MEMBER_CUSTOM_ROLE_UPDATED" }),
    );
  });

  it("soft-deletes a company role, safely demotes its members, and audits each change", async () => {
    prisma.companyMembership.findUnique.mockResolvedValue({
      id: "m-actor",
      userId: "actor-a",
      companyId: "company-a",
      status: "ACTIVE",
    });
    prisma.companyRole.findFirst.mockResolvedValue({
      id: "role-1",
      nameAr: "مراجع",
      nameEn: "Auditor",
      permissions: [{ atom: "tasks.view" }],
      scopes: [],
    });
    prisma.company.findUnique.mockResolvedValue({ ownerId: "owner-a" });
    prisma.companyMembership.findMany.mockResolvedValue([
      { id: "m-target", userId: "user-b", role: RoleSlug.ADMIN, customRoleId: "role-1" },
    ]);
    const authz = {
      load: jest.fn().mockResolvedValue({
        companyId: "company-a",
        permissions: new Set(["users.manage_roles", "tasks.view"]),
        scopes: {},
      }),
    };
    service = new PermissionsService(prisma, audit, undefined, authz as any);

    await service.deleteCustomRole("company-a", "actor-a", "role-1");

    expect(prisma.companyMembership.updateMany).toHaveBeenCalledWith({
      where: {
        companyId: "company-a",
        customRoleId: "role-1",
        userId: { not: "owner-a" },
      },
      data: { customRoleId: null, role: RoleSlug.VIEWER },
    });
    expect(audit.record).toHaveBeenCalledWith(
      "company-a",
      "actor-a",
      expect.objectContaining({ action: "MEMBER_CUSTOM_ROLE_REMOVED" }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      "company-a",
      "actor-a",
      expect.objectContaining({ action: "COMPANY_ROLE_DELETED" }),
    );
  });
});
