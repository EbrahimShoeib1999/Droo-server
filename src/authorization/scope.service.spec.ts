import { ScopeService } from "./scope.service.js";

const access: any = {
  userId: "user-a",
  companyId: "company-a",
  membershipId: "membership-a",
  branchIds: ["branch-a"],
};

describe("ScopeService", () => {
  it("limits COUNTRY scope to same-country employees in the company", async () => {
    const prisma: any = {
      user: { findUnique: jest.fn().mockResolvedValue({ country: "SA" }) },
      employee: {
        findFirst: jest.fn().mockResolvedValue({ country: "SA" }),
        findMany: jest.fn().mockResolvedValue([{ userId: "user-b" }, { userId: "user-a" }]),
      },
    };
    const service = new ScopeService(prisma);

    await expect(service.visibleUserIds(access, "COUNTRY")).resolves.toEqual(["user-a", "user-b"]);
    expect(prisma.employee.findMany).toHaveBeenCalledWith({
      where: { companyId: "company-a", deletedAt: null, country: "SA" },
      select: { userId: true },
    });
  });

  it("keeps department and branch scopes constrained to the acting employee's group", async () => {
    const prisma: any = {
      user: { findUnique: jest.fn() },
      employee: {
        findFirst: jest.fn().mockResolvedValue({
          id: "employee-a",
          managerId: "manager-a",
          departmentId: "department-a",
          branchId: "branch-a",
        }),
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ userId: "user-b" }])
          .mockResolvedValueOnce([{ userId: "user-c" }]),
      },
      companyMembership: { findUnique: jest.fn().mockResolvedValue({ branchId: "branch-a" }) },
    };
    const service = new ScopeService(prisma);

    await expect(service.visibleUserIds(access, "DEPARTMENT")).resolves.toEqual(["user-a", "user-b"]);
    await expect(service.visibleUserIds(access, "BRANCH")).resolves.toEqual(["user-a", "user-c"]);
  });
});
