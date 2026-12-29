import "reflect-metadata";
import { PermissionsController } from "./permissions.controller.js";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator.js";

describe("PermissionsController custom RBAC endpoints", () => {
  const permissionsService: any = {
    createCustomRole: jest.fn(),
    updateCustomRole: jest.fn(),
    deleteCustomRole: jest.fn(),
    assignCustomRole: jest.fn(),
    updateMemberPermissions: jest.fn(),
  };
  const controller = new PermissionsController(permissionsService);
  const user = { id: "actor-a", companyId: "company-a" };

  beforeEach(() => jest.clearAllMocks());

  it("uses the authenticated tenant and actor for company role changes", async () => {
    const body = { nameAr: "مراجع", nameEn: "Auditor", permissions: ["tasks.view"] };
    await controller.createCustomRole(body as any, user);
    await controller.updateCustomRole("role-a", { description: "Updated" } as any, user);
    await controller.deleteCustomRole("role-a", user);

    expect(permissionsService.createCustomRole).toHaveBeenCalledWith("company-a", "actor-a", body);
    expect(permissionsService.updateCustomRole).toHaveBeenCalledWith(
      "company-a",
      "actor-a",
      "role-a",
      { description: "Updated" },
    );
    expect(permissionsService.deleteCustomRole).toHaveBeenCalledWith("company-a", "actor-a", "role-a");
  });

  it("routes custom role assignment and grants/denials through guarded role-management handlers", async () => {
    const assignMethod = PermissionsController.prototype.assignCustomRole;
    const updatePermissionsMethod = PermissionsController.prototype.updateMemberPermissions;
    expect(Reflect.getMetadata(PERMISSIONS_KEY, assignMethod)).toEqual(["users.manage_roles"]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, updatePermissionsMethod)).toEqual(["users.manage_roles"]);

    await controller.assignCustomRole("user-b", { customRoleId: "role-a" } as any, user);
    await controller.updateMemberPermissions(
      "user-b",
      { grants: ["tasks.view"], denials: ["finance.tax.manage"] } as any,
      user,
    );

    expect(permissionsService.assignCustomRole).toHaveBeenCalledWith(
      "company-a",
      "actor-a",
      "user-b",
      "role-a",
    );
    expect(permissionsService.updateMemberPermissions).toHaveBeenCalledWith(
      "company-a",
      "actor-a",
      "user-b",
      { grants: ["tasks.view"], denials: ["finance.tax.manage"] },
    );
  });
});
