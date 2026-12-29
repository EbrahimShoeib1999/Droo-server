import { BadRequestException } from "@nestjs/common";
import { EmployeesService } from "./employees.service.js";

describe("EmployeesService tenant reference validation", () => {
  function makeInviteService() {
    const employeeFindFirst = jest.fn().mockResolvedValue(null);
    const prisma: any = {
      company: {
        findUnique: jest.fn().mockResolvedValue({ id: "company-a", code: "A" }),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: "existing-user",
          memberships: null,
        }),
      },
      employee: {
        findFirst: employeeFindFirst,
        findMany: jest.fn(),
        create: jest.fn(),
      },
      department: { findFirst: jest.fn().mockResolvedValue(null) },
      workLocation: { findFirst: jest.fn().mockResolvedValue(null) },
      branch: {
        findUnique: jest.fn().mockResolvedValue({
          id: "foreign-branch",
          companyId: "company-b",
          deletedAt: null,
        }),
      },
      $transaction: jest.fn(),
    };
    const policy = {
      parseCompanyRole: jest.fn().mockReturnValue("EMPLOYEE"),
      assertCanHire: jest.fn().mockResolvedValue(undefined),
    };
    const entitlements = { assertSeatAvailable: jest.fn() };
    const service = new EmployeesService(
      prisma,
      { record: jest.fn() } as any,
      entitlements as any,
      policy as any,
    );
    return { service, prisma };
  }

  it.each([
    ["manager", { managerId: "foreign-manager" }],
    ["department", { departmentId: "foreign-department" }],
    ["branch", { branchId: "foreign-branch" }],
    ["work location", { workLocationId: "foreign-work-location" }],
  ])(
    "rejects a foreign-company %s before attaching an existing account",
    async (_reference, input) => {
      const { service, prisma } = makeInviteService();

      await expect(
        service.invite("company-a", "admin-user", {
          email: "existing@example.test",
          jobTitle: "Engineer",
          ...input,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.employee.create).not.toHaveBeenCalled();
    },
  );

  it("omits a legacy foreign-company manager from employee list and detail responses", async () => {
    const foreignManager = {
      id: "manager-b",
      companyId: "company-b",
      salary: 100000,
      phone: "555-0100",
    };
    const employee = {
      id: "employee-a",
      companyId: "company-a",
      deletedAt: null,
      manager: foreignManager,
    };
    const prisma: any = {
      employee: {
        findMany: jest.fn().mockResolvedValue([employee]),
        findFirst: jest.fn().mockResolvedValue(employee),
      },
    };
    const service = new EmployeesService(prisma, {} as any, {} as any);

    const list = await service.findAll("company-a");
    const detail = await service.findOne("employee-a", "company-a");

    expect(list[0].manager).toBeNull();
    expect(detail.manager).toBeNull();
    expect(JSON.stringify({ list, detail })).not.toContain("100000");
    expect(JSON.stringify({ list, detail })).not.toContain("555-0100");
  });
});
