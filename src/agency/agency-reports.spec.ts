import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AgencyReportsService } from "./agency-reports.service.js";
import { AgencyReportsController } from "./agency-reports.controller.js";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator.js";

const decimal = (value: string | number) => new Prisma.Decimal(value);

function makePrisma() {
  return {
    invoice: { findMany: jest.fn() },
    taskTimeLog: { findMany: jest.fn(), groupBy: jest.fn() },
    mktTimeEntry: { findMany: jest.fn(), groupBy: jest.fn() },
    mktExpense: { findMany: jest.fn() },
    mktCampaign: { findMany: jest.fn() },
    employee: { findMany: jest.fn() },
    project: { findMany: jest.fn() },
    customer: { findMany: jest.fn() },
    departmentTask: { groupBy: jest.fn() },
    companyMembership: { findMany: jest.fn() },
    // Every amount is printed in the tenant's own currency, so the service reads
    // the company row before it formats anything.
    company: { findUnique: jest.fn() },
  } as any;
}

describe("AgencyReportsService — profitability and load", () => {
  beforeEach(() => jest.clearAllMocks());

  it("takes revenue from invoices and cost from time and campaign spend", async () => {
    const prisma = makePrisma();
    prisma.invoice.findMany.mockResolvedValue([
      { customerId: "client-1", grandTotal: 100000, amountPaid: 40000, currency: "SAR" },
    ]);
    prisma.taskTimeLog.findMany.mockResolvedValue([
      { projectId: "prj-1", userId: "u1", hours: 2, minutes: 0 },
    ]);
    prisma.mktTimeEntry.findMany.mockResolvedValue([]);
    prisma.mktExpense.findMany.mockResolvedValue([{ campaignId: "cmp-1", amount: decimal("100.00") }]);
    prisma.mktCampaign.findMany.mockResolvedValue([
      { id: "cmp-1", clientId: "client-1", name: "Launch" },
    ]);
    // 4800 a month is 20 an hour at the payroll day rate (4800 / 30 / 8)
    prisma.employee.findMany.mockResolvedValue([{ userId: "u1", salary: 4800 }]);
    prisma.project.findMany.mockResolvedValue([
      { id: "prj-1", name: "Launch", contactId: "client-1", contractId: null },
    ]);
    prisma.customer.findMany.mockResolvedValue([
      { id: "client-1", accountName: "Acme", legalName: null, firstName: null, lastName: null },
    ]);
    const service = new AgencyReportsService(prisma);

    const report = await service.profitability("company-a", { groupBy: "client" });

    expect(prisma.invoice.findMany.mock.calls[0][0].where).toMatchObject({
      companyId: "company-a",
      deletedAt: null,
    });
    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({
      name: "Acme",
      revenue: "1000.00",
      collected: "400.00",
      costTime: "40.00",
      costExpenses: "100.00",
      cost: "140.00",
      margin: "860.00",
      marginPercent: "86.00",
      hours: "2.00",
    });
    expect(report.totals).toMatchObject({ revenue: "1000.00", margin: "860.00" });
  });

  it("prices a project from billable time and leaves campaign spend at client level", async () => {
    const prisma = makePrisma();
    prisma.invoice.findMany.mockResolvedValue([]);
    prisma.taskTimeLog.findMany.mockResolvedValue([
      { projectId: "prj-1", userId: "u1", hours: 1, minutes: 0 },
    ]);
    prisma.mktTimeEntry.findMany.mockResolvedValue([
      { projectId: "prj-1", userId: "u1", minutes: 90, billable: true, hourlyRate: decimal("100.00") },
    ]);
    prisma.mktExpense.findMany.mockResolvedValue([{ campaignId: "cmp-1", amount: decimal("500.00") }]);
    prisma.mktCampaign.findMany.mockResolvedValue([
      { id: "cmp-1", clientId: "client-1", name: "Launch" },
    ]);
    prisma.employee.findMany.mockResolvedValue([{ userId: "u1", salary: 4800 }]);
    prisma.project.findMany.mockResolvedValue([
      { id: "prj-1", name: "Launch", contactId: "client-1", contractId: null },
    ]);
    prisma.customer.findMany.mockResolvedValue([]);
    const service = new AgencyReportsService(prisma);

    const report = await service.profitability("company-a", { groupBy: "project" });

    expect(report.revenueBasis).toBe("billable_time");
    expect(report.items[0]).toMatchObject({
      name: "Launch",
      revenue: "150.00",
      costTime: "50.00",
      costExpenses: "0.00",
      margin: "100.00",
      hours: "2.50",
    });
  });

  it("refuses a grouping it does not support", async () => {
    const prisma = makePrisma();
    const service = new AgencyReportsService(prisma);

    await expect(
      service.profitability("company-a", { groupBy: "office" as any }),
    ).rejects.toThrow(BadRequestException);
  });

  it("refuses a window that ends before it starts", async () => {
    const prisma = makePrisma();
    const service = new AgencyReportsService(prisma);

    await expect(
      service.profitability("company-a", { from: "2026-03-01", to: "2026-02-01" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("says out loud which assumptions produced the margin", async () => {
    const prisma = makePrisma();
    prisma.invoice.findMany.mockResolvedValue([]);
    prisma.taskTimeLog.findMany.mockResolvedValue([]);
    prisma.mktTimeEntry.findMany.mockResolvedValue([]);
    prisma.mktExpense.findMany.mockResolvedValue([]);
    prisma.mktCampaign.findMany.mockResolvedValue([]);
    prisma.employee.findMany.mockResolvedValue([]);
    prisma.project.findMany.mockResolvedValue([]);
    prisma.customer.findMany.mockResolvedValue([]);
    const service = new AgencyReportsService(prisma);

    const report = await service.profitability("company-a", {});

    expect(report.assumptions.hourlyCost).toBe("salary / 30 / 8");
    expect(report.items).toEqual([]);
  });

  it("measures each person's week against a four-week window", async () => {
    const prisma = makePrisma();
    prisma.companyMembership.findMany.mockResolvedValue([
      { userId: "u1", user: { id: "u1", name: "Sara", email: "sara@droo.test" } },
      { userId: "u2", user: { id: "u2", name: "Omar", email: "omar@droo.test" } },
    ]);
    prisma.departmentTask.groupBy
      .mockResolvedValueOnce([{ assigneeId: "u1", _count: { _all: 5 } }])
      .mockResolvedValueOnce([{ assigneeId: "u1", _count: { _all: 2 } }]);
    prisma.taskTimeLog.groupBy.mockResolvedValue([
      { userId: "u1", _sum: { hours: 80, minutes: 0 } },
    ]);
    prisma.mktTimeEntry.groupBy.mockResolvedValue([{ userId: "u2", _sum: { minutes: 12000 } }]);
    const service = new AgencyReportsService(prisma);

    const load = await service.teamLoad("company-a", {
      from: "2026-02-01",
      to: "2026-03-01",
      capacityHoursPerWeek: 40,
    });

    expect(load.weeks).toBe("4.00");
    expect(load.items[0]).toMatchObject({
      userId: "u2",
      loggedHours: "200.00",
      capacityHours: "160.00",
      utilizationPercent: "125.00",
      overCapacity: true,
    });
    expect(load.items[1]).toMatchObject({
      userId: "u1",
      name: "Sara",
      openTasks: 5,
      overdueTasks: 2,
      loggedHours: "80.00",
      utilizationPercent: "50.00",
      overCapacity: false,
    });
    expect(load.totals).toMatchObject({ people: 2, openTasks: 5, overdueTasks: 2 });
  });

  it("refuses a capacity of zero", async () => {
    const prisma = makePrisma();
    const service = new AgencyReportsService(prisma);

    await expect(
      service.teamLoad("company-a", { capacityHoursPerWeek: 0 }),
    ).rejects.toThrow(BadRequestException);
  });
});

describe("AgencyReportsController — permission atoms", () => {
  const atoms = (handler: keyof AgencyReportsController) =>
    Reflect.getMetadata(PERMISSIONS_KEY, AgencyReportsController.prototype[handler] as any);

  it("reads both reports with marketing.view", () => {
    expect(atoms("profitability")).toEqual(["marketing.view"]);
    expect(atoms("teamLoad")).toEqual(["marketing.view"]);
  });
});
