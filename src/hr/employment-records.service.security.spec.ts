import { NotFoundException } from "@nestjs/common";
import { EmploymentRecordsService } from "./employment-records.service.js";

describe("EmploymentRecordsService scope enforcement", () => {
  const access: any = { userId: "actor", companyId: "company-a", scopes: {}, branchIds: [] };

  it("blocks contract creation for an employee outside the actor's scope before writing", async () => {
    const prisma: any = {
      employee: { findFirst: jest.fn().mockResolvedValue({ userId: "employee-b" }) },
      $transaction: jest.fn(),
    };
    const scopes: any = {
      assertInScope: jest.fn().mockRejectedValue(new NotFoundException("Record not found")),
    };
    const service = new EmploymentRecordsService(prisma, {} as any, scopes);

    await expect(
      service.createContract("company-a", "actor", "employee-id", {
        type: "PERMANENT" as any,
        startDate: "2026-01-01",
        salary: 1000,
      }, access),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(scopes.assertInScope).toHaveBeenCalledWith(access, "people.employees", "userId", "employee-b");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("checks the existing employee scope before ending a contract", async () => {
    const prisma: any = {
      employee: { findFirst: jest.fn().mockResolvedValue({ userId: "employee-b" }) },
      employmentContract: { findFirst: jest.fn() },
    };
    const scopes: any = {
      assertInScope: jest.fn().mockRejectedValue(new NotFoundException("Record not found")),
    };
    const service = new EmploymentRecordsService(prisma, {} as any, scopes);

    await expect(
      service.endContract("company-a", "actor", "employee-id", "contract-id", { reason: "End" }, access),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(scopes.assertInScope).toHaveBeenCalledWith(access, "people.employees", "userId", "employee-b");
    expect(prisma.employmentContract.findFirst).not.toHaveBeenCalled();
  });
});
