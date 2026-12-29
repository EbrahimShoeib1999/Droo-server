import { effectivePermissions } from "./effective-permissions.js";

describe("effective permission denials", () => {
  it("denies take precedence over system and individual grants", () => {
    const permissions = effectivePermissions({
      role: "ADMIN",
      customRole: null,
      customPermissions: ["tasks.view"],
      customPermissionDenials: ["company.manage", "tasks.view"],
      portalAccess: null,
      portalSubRoles: null,
    });

    expect(permissions.has("company.manage")).toBe(false);
    expect(permissions.has("tasks.view")).toBe(false);
    expect(permissions.has("people.view")).toBe(true);
  });

  it("denies take precedence over custom-role grants and ignore unknown atoms", () => {
    const permissions = effectivePermissions({
      role: "EMPLOYEE",
      customRole: { permissions: [{ atom: "tasks.view" }, { atom: "tasks.create" }] },
      customPermissions: ["tasks.create"],
      customPermissionDenials: ["tasks.view", "not.a.permission"],
      portalAccess: null,
      portalSubRoles: null,
    });

    expect(permissions.has("tasks.view")).toBe(false);
    expect(permissions.has("tasks.create")).toBe(true);
    expect(permissions.has("not.a.permission")).toBe(false);
  });
});
