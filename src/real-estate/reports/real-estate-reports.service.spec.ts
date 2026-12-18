import { Prisma } from "@prisma/client";
import { RealEstateReportsService } from "./real-estate-reports.service.js";
import { money, moneyTotal, pct, round2 } from "./money.js";
import { ageingBucket, monthsInRange, resolveRange } from "./periods.js";

const D = (value: string | number) => new Prisma.Decimal(value);

function makePrisma(overrides: Record<string, any> = {}) {
  const delegate = (name: string) =>
    Object.assign(
      {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      overrides[name] ?? {},
    );
  const prisma: any = {
    company: delegate("company"),
    remUnit: delegate("remUnit"),
    remProject: delegate("remProject"),
    remProperty: delegate("remProperty"),
    remBuilding: delegate("remBuilding"),
    remSaleContract: delegate("remSaleContract"),
    remPayment: delegate("remPayment"),
    remInstallment: delegate("remInstallment"),
    remSaleInstallment: delegate("remSaleInstallment"),
    remExpense: delegate("remExpense"),
    remMaintenanceRequest: delegate("remMaintenanceRequest"),
    remOwner: delegate("remOwner"),
    remUnitOwnership: delegate("remUnitOwnership"),
    remManagementAgreement: delegate("remManagementAgreement"),
  };
  prisma.company.findUnique.mockResolvedValue({ defaultCurrency: "SAR", timezone: "Africa/Cairo" });
  return prisma;
}

describe("money", () => {
  it("rounds half-up at two decimals, never by float", () => {
    expect(money("1.005")).toBe("1.01");
    expect(money(2.675)).toBe("2.68");
    expect(money(D("0.334"))).toBe("0.33");
    expect(money(1250)).toBe("1250.00");
    expect(money(null)).toBe("0.00");
  });

  it("totals the rounded lines, so the footer equals the rows above it", () => {
    const lines = ["0.335", "0.335", "0.335"];
    expect(lines.map((line) => money(line))).toEqual(["0.34", "0.34", "0.34"]);
    // naive rounding of the raw sum would say 1.01 and disagree with the rows
    expect(moneyTotal(lines)).toBe("1.02");
    expect(round2(D("1.005")).toFixed(2)).toBe("1.01");
  });

  it("reports a rate as null when the denominator is zero", () => {
    expect(pct("1", "3")).toBe(33.33);
    expect(pct("0", "0")).toBeNull();
  });
});

describe("periods", () => {
  it("enumerates every month in the range, including quiet ones", () => {
    expect(monthsInRange("2026-11-15", "2027-02-02")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });

  it("refuses an inverted range and a range wider than 36 months", () => {
    expect(() => resolveRange("2026-03-01", "2026-01-01")).toThrow(/after/);
    expect(() => resolveRange("2020-01-01", "2026-01-01")).toThrow(/maximum/);
  });

  it("defaults to the last 12 months", () => {
    const range = resolveRange(undefined, undefined, new Date("2026-12-18T00:00:00.000Z"));
    expect(range.from).toBe("2026-01-01");
    expect(range.to).toBe("2026-12-18");
    expect(range.months).toHaveLength(12);
  });

  it("ages a debt into 0-30 / 31-60 / 61-90 / 90+", () => {
    expect(ageingBucket(0)).toBe("d0_30");
    expect(ageingBucket(30)).toBe("d0_30");
    expect(ageingBucket(31)).toBe("d31_60");
    expect(ageingBucket(60)).toBe("d31_60");
    expect(ageingBucket(61)).toBe("d61_90");
    expect(ageingBucket(90)).toBe("d61_90");
    expect(ageingBucket(91)).toBe("d90plus");
  });
});

describe("RealEstateReportsService.occupancy", () => {
  function build() {
    const prisma = makePrisma({
      remUnit: {
        findMany: jest.fn().mockResolvedValue([
          { id: "u1", projectId: "p1", propertyId: null, buildingId: "b1", occupancyStatus: "occupied", maintenanceHold: false, building: { projectId: "p1", propertyId: null } },
          { id: "u2", projectId: "p1", propertyId: null, buildingId: "b1", occupancyStatus: "vacant", maintenanceHold: false, building: { projectId: "p1", propertyId: null } },
          // its own projectId is empty; the building carries the project
          { id: "u3", projectId: null, propertyId: null, buildingId: "b1", occupancyStatus: "occupied", maintenanceHold: false, building: { projectId: "p1", propertyId: null } },
          { id: "u4", projectId: "p2", propertyId: null, buildingId: "b2", occupancyStatus: "vacant", maintenanceHold: true, building: { projectId: "p2", propertyId: null } },
          { id: "u5", projectId: "p2", propertyId: null, buildingId: "b2", occupancyStatus: "reserved", maintenanceHold: false, building: { projectId: "p2", propertyId: null } },
          { id: "u6", projectId: null, propertyId: null, buildingId: null, occupancyStatus: "occupied", maintenanceHold: false, building: null },
        ]),
      },
      remProject: {
        findMany: jest.fn().mockResolvedValue([
          { id: "p1", nameEn: "Nile Tower", code: "PRJ-1" },
          { id: "p2", nameEn: "Palm Court", code: "PRJ-2" },
        ]),
      },
    });
    return { prisma, svc: new RealEstateReportsService(prisma) };
  }

  it("counts every unit exactly once and adds the groups up", async () => {
    const { svc } = build();
    const report = await svc.occupancy("c1", {});

    const nile = report.items.find((item) => item.projectId === "p1")!;
    expect(nile.projectName).toBe("Nile Tower");
    expect(nile.totalUnits).toBe(3);
    expect(nile.occupied).toBe(2);
    expect(nile.vacant).toBe(1);
    expect(nile.occupancyRate).toBe(66.67);

    const palm = report.items.find((item) => item.projectId === "p2")!;
    expect(palm.totalUnits).toBe(2);
    expect(palm.hold).toBe(2);
    expect(palm.occupancyRate).toBe(0);

    const unassigned = report.items.find((item) => item.key === "__unassigned__")!;
    expect(unassigned.totalUnits).toBe(1);

    expect(report.totals).toEqual({
      totalUnits: 6,
      occupied: 3,
      vacant: 1,
      hold: 2,
      other: 0,
      occupancyRate: 50,
    });
    expect(report.totals.totalUnits).toBe(
      report.items.reduce((sum, item) => sum + item.totalUnits, 0),
    );
  });

  it("groups by property when asked", async () => {
    const prisma = makePrisma({
      remUnit: {
        findMany: jest.fn().mockResolvedValue([
          { id: "u1", projectId: "p1", propertyId: null, buildingId: "b1", occupancyStatus: "occupied", maintenanceHold: false, building: { projectId: "p1", propertyId: "pr1" } },
          { id: "u2", projectId: null, propertyId: "pr1", buildingId: null, occupancyStatus: "vacant", maintenanceHold: false, building: null },
        ]),
      },
      remProperty: {
        findMany: jest.fn().mockResolvedValue([{ id: "pr1", nameEn: "Managed Block", code: "PRP-1" }]),
      },
    });
    const svc = new RealEstateReportsService(prisma);
    const report = await svc.occupancy("c1", { groupBy: "property" });
    expect(report.items).toHaveLength(1);
    expect(report.items[0].propertyName).toBe("Managed Block");
    expect(report.items[0].totalUnits).toBe(2);
    expect(report.groupBy).toBe("property");
  });
});

describe("RealEstateReportsService.sales", () => {
  function build() {
    const prisma = makePrisma({
      remSaleContract: {
        findMany: jest.fn().mockResolvedValue([
          { id: "s1", totalAmount: D("100000.00"), activatedAt: new Date("2026-01-10T09:00:00Z"), signedAt: null, createdAt: new Date("2026-01-02T09:00:00Z") },
          { id: "s2", totalAmount: D("25000.00"), activatedAt: null, signedAt: new Date("2026-02-01T09:00:00Z"), createdAt: new Date("2026-01-20T09:00:00Z") },
          { id: "s3", totalAmount: D("50000.00"), activatedAt: new Date("2026-03-05T09:00:00Z"), signedAt: null, createdAt: new Date("2026-03-01T09:00:00Z") },
        ]),
      },
      remPayment: {
        findMany: jest.fn().mockResolvedValue([
          { saleContractId: "s1", amount: D("40000.00"), paidAt: new Date("2026-01-20T10:00:00Z") },
          // paid before the range: counts against the contract, not in January's flow
          { saleContractId: "s1", amount: D("10000.00"), paidAt: new Date("2025-12-01T10:00:00Z") },
        ]),
      },
    });
    return { prisma, svc: new RealEstateReportsService(prisma) };
  }

  it("splits contracted, collected and outstanding per month", async () => {
    const { svc } = build();
    const report = await svc.sales("c1", { from: "2026-01-01", to: "2026-03-31" });

    expect(report.items.map((item) => item.period)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(report.items[0]).toMatchObject({
      contractsCount: 1,
      contractedValue: "100000.00",
      collectedValue: "40000.00",
      outstandingValue: "50000.00",
      currency: "SAR",
    });
    expect(report.items[1]).toMatchObject({
      contractsCount: 1,
      contractedValue: "25000.00",
      collectedValue: "0.00",
      outstandingValue: "25000.00",
    });
    expect(report.totals).toEqual({
      contractsCount: 3,
      contractedValue: "175000.00",
      collectedValue: "40000.00",
      outstandingValue: "125000.00",
    });
  });

  it("groups by quarter on request", async () => {
    const { svc } = build();
    const report = await svc.sales("c1", { from: "2026-01-01", to: "2026-03-31", groupBy: "quarter" });
    expect(report.items.map((item) => item.period)).toEqual(["2026-Q1"]);
    expect(report.items[0].contractsCount).toBe(3);
    expect(report.items[0].contractedValue).toBe("175000.00");
  });
});

describe("RealEstateReportsService.collection", () => {
  function build() {
    const prisma = makePrisma({
      remInstallment: {
        findMany: jest.fn().mockResolvedValue([
          { dueDate: new Date("2026-01-05T00:00:00Z"), amount: D("1000.00") },
          { dueDate: new Date("2026-02-05T00:00:00Z"), amount: D("1000.00") },
        ]),
      },
      remSaleInstallment: {
        findMany: jest.fn().mockResolvedValue([
          { dueDate: new Date("2026-01-15T00:00:00Z"), amount: D("2000.00") },
        ]),
      },
      remPayment: {
        findMany: jest.fn().mockResolvedValue([
          { amount: D("1000.00"), paidAt: new Date("2026-01-06T10:00:00Z"), leaseId: "l1", saleContractId: null },
          // 22:30 UTC on 31 January is already February in Cairo
          { amount: D("500.00"), paidAt: new Date("2026-01-31T22:30:00Z"), leaseId: "l1", saleContractId: null },
          { amount: D("2000.00"), paidAt: new Date("2026-02-10T10:00:00Z"), leaseId: null, saleContractId: "s1" },
        ]),
      },
    });
    return { svc: new RealEstateReportsService(prisma) };
  }

  it("puts an instant in the month of the company's wall clock", async () => {
    const { svc } = build();
    const report = await svc.collection("c1", { from: "2026-01-01", to: "2026-03-31" });

    const january = report.items.find((item) => item.period === "2026-01")!;
    expect(january.due).toBe("3000.00");
    expect(january.leaseDue).toBe("1000.00");
    expect(january.saleDue).toBe("2000.00");
    expect(january.collected).toBe("1000.00");
    expect(january.collectionRate).toBe(33.33);

    const february = report.items.find((item) => item.period === "2026-02")!;
    expect(february.due).toBe("1000.00");
    expect(february.collected).toBe("2500.00");
    expect(february.leaseCollected).toBe("500.00");
    expect(february.saleCollected).toBe("2000.00");

    const march = report.items.find((item) => item.period === "2026-03")!;
    expect(march.due).toBe("0.00");
    expect(march.collectionRate).toBeNull();

    expect(report.totals).toMatchObject({
      due: "4000.00",
      collected: "3500.00",
      collectionRate: 87.5,
      leaseDue: "2000.00",
      saleDue: "2000.00",
    });
  });
});

describe("RealEstateReportsService.arrears", () => {
  function build() {
    const unit = (projectId: string | null, propertyId: string | null = null) => ({
      code: "U-1",
      projectId,
      propertyId,
      building: null,
    });
    const prisma = makePrisma({
      remInstallment: {
        findMany: jest.fn().mockResolvedValue([
          { leaseId: "l1", dueDate: new Date("2026-06-20T00:00:00Z"), amount: D("1000.00"), paidAmount: D("0.00"), lease: { unit: unit("p1") } },
          { leaseId: "l1", dueDate: new Date("2026-05-25T00:00:00Z"), amount: D("2000.00"), paidAmount: D("500.00"), lease: { unit: unit("p1") } },
          { leaseId: "l2", dueDate: new Date("2026-04-01T00:00:00Z"), amount: D("3000.00"), paidAmount: D("0.00"), lease: { unit: unit("p1") } },
          { leaseId: "l3", dueDate: new Date("2026-01-01T00:00:00Z"), amount: D("4000.00"), paidAmount: D("0.00"), lease: { unit: unit("p2") } },
          // settled: must not appear anywhere
          { leaseId: "l1", dueDate: new Date("2026-06-01T00:00:00Z"), amount: D("500.00"), paidAmount: D("500.00"), lease: { unit: unit("p1") } },
        ]),
      },
      remProject: {
        findMany: jest.fn().mockResolvedValue([
          { id: "p1", nameEn: "Nile Tower", code: "PRJ-1" },
          { id: "p2", nameEn: "Palm Court", code: "PRJ-2" },
        ]),
      },
    });
    return { svc: new RealEstateReportsService(prisma) };
  }

  it("ages only what is still owed, per project", async () => {
    const { svc } = build();
    const report = await svc.arrears("c1", { asOf: "2026-06-30" });

    const nile = report.items.find((item) => item.projectId === "p1")!;
    expect(nile.contractsCount).toBe(2);
    expect(nile.dueAmount).toBe("6000.00");
    expect(nile.paidAmount).toBe("500.00");
    expect(nile.overdueAmount).toBe("5500.00");
    expect(nile.buckets).toEqual({
      d0_30: "1000.00",
      d31_60: "1500.00",
      d61_90: "3000.00",
      d90plus: "0.00",
    });
    expect(nile.oldestDueDate).toBe("2026-04-01");

    const palm = report.items.find((item) => item.projectId === "p2")!;
    expect(palm.overdueAmount).toBe("4000.00");
    expect(palm.buckets.d90plus).toBe("4000.00");

    expect(report.totals).toMatchObject({
      contractsCount: 3,
      dueAmount: "10000.00",
      paidAmount: "500.00",
      overdueAmount: "9500.00",
      buckets: { d0_30: "1000.00", d31_60: "1500.00", d61_90: "3000.00", d90plus: "4000.00" },
    });
    // the buckets must add up to the overdue total
    expect(moneyTotal(Object.values(report.totals.buckets))).toBe(report.totals.overdueAmount);
  });
});

describe("RealEstateReportsService.projectProfitability", () => {
  function build() {
    const prisma = makePrisma({
      remProject: {
        findMany: jest.fn().mockResolvedValue([
          { id: "p1", code: "PRJ-1", nameEn: "Nile Tower", currency: "SAR" },
          { id: "p2", code: "PRJ-2", nameEn: "Palm Court", currency: "SAR" },
        ]),
      },
      remUnit: {
        findMany: jest.fn().mockResolvedValue([
          { id: "u1", projectId: "p1", propertyId: "pr1", building: null },
          { id: "u2", projectId: "p1", propertyId: "pr1", building: null },
          { id: "u3", projectId: "p2", propertyId: null, building: null },
        ]),
      },
      remPayment: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            { amount: D("5000.00"), paidAt: new Date("2026-02-01T10:00:00Z"), lease: { unitId: "u1" } },
            { amount: D("700.00"), paidAt: new Date("2026-02-01T10:00:00Z"), lease: { unitId: "u9" } },
            { amount: D("1000.00"), paidAt: new Date("2026-02-02T10:00:00Z"), lease: { unitId: "u3" } },
          ])
          .mockResolvedValueOnce([
            { amount: D("20000.00"), paidAt: new Date("2026-02-03T10:00:00Z"), saleContract: { unitId: "u2" } },
          ]),
      },
      remExpense: {
        findMany: jest.fn().mockResolvedValue([
          { amount: D("1000.00"), unitId: "u1", propertyId: "pr1" },
          { amount: D("500.00"), unitId: null, propertyId: "pr1" },
          { amount: D("300.00"), unitId: null, propertyId: "pr9" },
        ]),
      },
      remMaintenanceRequest: {
        findMany: jest.fn().mockResolvedValue([
          { costAmount: D("200.00"), completedAt: new Date("2026-02-04T10:00:00Z"), unitId: "u1" },
        ]),
      },
    });
    return { svc: new RealEstateReportsService(prisma) };
  }

  it("reports collected revenue against approved expenses and maintenance", async () => {
    const { svc } = build();
    const report = await svc.projectProfitability("c1", { from: "2026-02-01", to: "2026-02-28" });

    const nile = report.items.find((item) => item.projectId === "p1")!;
    expect(nile).toMatchObject({
      code: "PRJ-1",
      revenue: "25000.00",
      rentCollected: "5000.00",
      salesCollected: "20000.00",
      expenses: "1700.00",
      operatingExpenses: "1500.00",
      maintenanceExpenses: "200.00",
      net: "23300.00",
      margin: 93.2,
    });

    const palm = report.items.find((item) => item.projectId === "p2")!;
    expect(palm.revenue).toBe("1000.00");
    expect(palm.expenses).toBe("0.00");
    expect(palm.margin).toBe(100);

    expect(report.totals).toMatchObject({
      revenue: "26000.00",
      expenses: "1700.00",
      net: "24300.00",
      margin: 93.46,
    });
    // money that belongs to no project is reported, never folded into the rows
    expect(report.unattributed).toEqual({ revenue: "700.00", expenses: "300.00" });
  });
});

describe("RealEstateReportsService.ownerStatement", () => {
  function build(owner: any) {
    const prisma = makePrisma({
      remOwner: { findFirst: jest.fn().mockResolvedValue(owner) },
      remUnitOwnership: {
        findMany: jest.fn().mockResolvedValue([
          { unitId: "u1", sharePercent: D("50.00"), unit: { id: "u1", code: "U-1", propertyId: "pr1", building: null } },
          { unitId: "u2", sharePercent: D("100.00"), unit: { id: "u2", code: "U-2", propertyId: "pr1", building: null } },
        ]),
      },
      remManagementAgreement: {
        findMany: jest.fn().mockResolvedValue([
          { scope: "property", propertyId: "pr1", unitId: null, feePercent: D("10.00"), feeFixed: D("0.00") },
          { scope: "unit", propertyId: null, unitId: "u2", feePercent: D("0.00"), feeFixed: D("50.00") },
        ]),
      },
      remPayment: {
        findMany: jest.fn().mockResolvedValue([
          { amount: D("1000.00"), paidAt: new Date("2026-02-01T10:00:00Z"), lease: { unitId: "u1" } },
          { amount: D("2000.00"), paidAt: new Date("2026-02-02T10:00:00Z"), lease: { unitId: "u2" } },
        ]),
      },
      remExpense: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ amount: D("200.00"), unitId: "u1" }])
          .mockResolvedValueOnce([{ amount: D("400.00"), propertyId: "pr1" }]),
      },
      remProperty: {
        findMany: jest.fn().mockResolvedValue([{ id: "pr1", nameEn: "Managed Block", code: "PRP-1" }]),
      },
      remUnit: {
        findMany: jest.fn().mockResolvedValue([
          { id: "u1", code: "U-1" },
          { id: "u2", code: "U-2" },
        ]),
      },
    });
    return { svc: new RealEstateReportsService(prisma) };
  }

  const owner = { id: "o1", code: "OWN-1", nameEn: "Salem", nameAr: null };

  it("splits collection, expenses and fees by the owner's share", async () => {
    const { svc } = build(owner);
    const report = await svc.ownerStatement("c1", "o1", { from: "2026-02-01", to: "2026-02-28" });

    const unitLines = report.lines.filter((line) => line.type === "unit");
    const u1 = unitLines.find((line) => line.unitId === "u1")!;
    expect(u1).toMatchObject({
      sharePercent: 50,
      grossCollected: "1000.00",
      ownerShare: "500.00",
      expenses: "100.00",
      managementFees: "100.00",
      net: "300.00",
    });

    const u2 = unitLines.find((line) => line.unitId === "u2")!;
    expect(u2).toMatchObject({
      sharePercent: 100,
      grossCollected: "2000.00",
      ownerShare: "2000.00",
      expenses: "0.00",
      managementFees: "200.00",
      net: "1800.00",
    });

    const propertyLine = report.lines.find((line) => line.type === "property_expense")!;
    expect(propertyLine.expenses).toBe("400.00");
    expect(propertyLine.sharePercent).toBe(100);

    const fixedFee = report.lines.find((line) => line.type === "management_fee")!;
    expect(fixedFee.managementFees).toBe("50.00");

    expect(report.totals).toEqual({
      grossCollected: "3000.00",
      ownerShare: "2500.00",
      expenses: "500.00",
      managementFees: "350.00",
      netPayout: "1650.00",
    });
    expect(report.currency).toBe("SAR");
  });

  it("404s an owner from another company", async () => {
    const { svc } = build(null);
    await expect(
      svc.ownerStatement("c1", "o-missing", { from: "2026-02-01", to: "2026-02-28" }),
    ).rejects.toThrow(/Owner not found/);
  });
});
