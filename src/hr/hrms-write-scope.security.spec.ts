import { NotFoundException } from "@nestjs/common";
import { ScheduleAssignmentsService } from "./schedule.service.js";
import { ShiftsService } from "./shifts.service.js";
import { WorkLocationsService } from "./work-locations.service.js";

describe("HRMS employee-targeted write scopes", () => {
  const access: any = { userId: "actor", companyId: "company-a", scopes: {}, branchIds: [] };
  const deniedScopes = {
    assertInScope: jest.fn().mockRejectedValue(new NotFoundException("Record not found")),
    assertLocationInScope: jest.fn(),
    level: jest.fn().mockReturnValue("OWN"),
  };

  beforeEach(() => jest.clearAllMocks());

  it("blocks assigning an employee to a work location before writing", async () => {
    const prisma: any = {
      workLocation: { findFirst: jest.fn().mockResolvedValue({ id: "location" }) },
      employee: { findFirst: jest.fn().mockResolvedValue({ id: "employee", userId: "employee-b" }) },
      employeeWorkLocation: { upsert: jest.fn() },
    };
    const service = new WorkLocationsService(prisma, { record: jest.fn() } as any, deniedScopes as any);

    await expect(service.assignEmployee("company-a", "actor", "location", "employee", access))
      .rejects.toBeInstanceOf(NotFoundException);

    expect(deniedScopes.assertInScope).toHaveBeenCalledWith(access, "people.employees", "userId", "employee-b");
    expect(prisma.employeeWorkLocation.upsert).not.toHaveBeenCalled();
  });

  it("blocks assigning a shift to an employee outside schedule scope before writes", async () => {
    const prisma: any = {
      employee: { findFirst: jest.fn().mockResolvedValue({ id: "employee", userId: "employee-b" }) },
      shift: { findFirst: jest.fn().mockResolvedValue({ id: "shift" }) },
      employeeShiftAssignment: { updateMany: jest.fn(), create: jest.fn() },
    };
    const service = new ShiftsService(prisma, { record: jest.fn() } as any, deniedScopes as any);

    await expect(service.assign("company-a", { employeeId: "employee", shiftId: "shift" }, "actor", access))
      .rejects.toBeInstanceOf(NotFoundException);

    expect(deniedScopes.assertInScope).toHaveBeenCalledWith(access, "people.schedules", "userId", "employee-b");
    expect(prisma.employeeShiftAssignment.updateMany).not.toHaveBeenCalled();
    expect(prisma.employeeShiftAssignment.create).not.toHaveBeenCalled();
  });

  it("blocks creating a schedule assignment for an employee outside scope", async () => {
    const prisma: any = {
      employee: { findFirst: jest.fn().mockResolvedValue({ userId: "employee-b" }) },
      scheduleAssignment: { create: jest.fn() },
    };
    const service = new ScheduleAssignmentsService(prisma, { record: jest.fn() } as any, deniedScopes as any);

    await expect(service.create("company-a", "actor", {
      scope: "employee", employeeId: "employee", templateId: "template", effectiveFrom: "2026-01-01",
    }, access)).rejects.toBeInstanceOf(NotFoundException);

    expect(deniedScopes.assertInScope).toHaveBeenCalledWith(access, "people.schedules", "userId", "employee-b");
    expect(prisma.scheduleAssignment.create).not.toHaveBeenCalled();
  });
});
