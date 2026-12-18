import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app-setup.js";
import { PrismaService } from "../src/common/prisma.service.js";
import { assertSafeToWrite } from "../src/common/db-safety.js";
import { RealEstateReportsModule } from "../src/real-estate/reports/real-estate-reports.module.js";
import { provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

/**
 * The reports against a real Postgres and a real HTTP stack: real filters,
 * real Decimal columns, real guards and envelope. Every expected number below
 * is worked out by hand from the fixtures in `seed()`.
 *
 * Fixtures (company currency SAR, company timezone Asia/Riyadh = UTC+3):
 *   projects  PJ1 Nile Tower, PJ2 Palm Court
 *   property  PR1 Managed Block (management path), PR2 Nile Land (PJ1's land)
 *   buildings BD1(PJ1) BD2(PJ2) BD3(PR1)
 *   units     UN1 occupied, UN2 vacant (both BD1/PJ1/PR2)
 *             UN3 occupied+maintenanceHold, UN4 vacant (BD2/PJ2)
 *             UN5 occupied, UN6 vacant (BD3/PR1, no project)
 */
const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

const MONTHS = ["2026-04", "2026-05", "2026-06"];
const RANGE = { from: "2026-04-01", to: "2026-06-30" };

describeSafe("Real estate reports (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  let B: Tenant;
  const suffix = Date.now().toString(36);
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, RealEstateReportsModule],
    }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);
    await assertSafeToWrite(async () => {
      const rows = await prisma.$queryRawUnsafe("SELECT current_database() AS db");
      return (rows as any)[0].db;
    });

    A = await provisionTenant(app, prisma, "rpta", suffix, "real_estate");
    B = await provisionTenant(app, prisma, "rptb", suffix, "real_estate");
    // B loses the add-on: the module guard must keep it out of the reports.
    await prisma.planEntitlement.deleteMany({ where: { planId: B.planId, moduleKey: "real_estate" } });
    await prisma.companyModule.deleteMany({ where: { companyId: B.companyId, moduleKey: "real_estate" } });

    // ADMIN needs the atom the report controller requires.
    await prisma.permission.upsert({
      where: { atom: "real_estate.view" },
      update: {},
      create: { atom: "real_estate.view" },
    });
    await prisma.rolePermission.upsert({
      where: { role_atom: { role: "ADMIN", atom: "real_estate.view" } },
      update: {},
      create: { role: "ADMIN", atom: "real_estate.view" },
    });

    await seed();
  }, 120000);

  afterAll(async () => {
    if (prisma && A) await wipe();
    if (prisma && A) await cleanupTenant(prisma, A);
    if (prisma && B) await cleanupTenant(prisma, B);
    if (app) await app.close();
  });

  // supertest 7 exposes .set only once a method is chosen, so the bearer goes on
  // after .get().
  const get = (token: string, path: string) =>
    request(app.getHttpServer()).get(path).set("Authorization", `Bearer ${token}`);
  const cid = () => A.companyId;

  async function seed() {
    const companyId = cid();
    const id = (name: string) => {
      ids[name] = `${name}-${suffix}`;
      return ids[name];
    };

    await prisma.remProperty.createMany({
      data: [
        { id: id("PR1"), companyId, code: `PR1-${suffix}`, nameEn: "Managed Block", propertyType: "residential" },
        { id: id("PR2"), companyId, code: `PR2-${suffix}`, nameEn: "Nile Land", propertyType: "residential" },
      ],
    });
    await prisma.remProject.createMany({
      data: [
        { id: id("PJ1"), companyId, code: `PJ1-${suffix}`, nameEn: "Nile Tower", status: "active" },
        { id: id("PJ2"), companyId, code: `PJ2-${suffix}`, nameEn: "Palm Court", status: "active" },
      ],
    });
    await prisma.remBuilding.createMany({
      data: [
        { id: id("BD1"), companyId, code: `BD1-${suffix}`, nameEn: "Tower A", projectId: ids.PJ1 },
        { id: id("BD2"), companyId, code: `BD2-${suffix}`, nameEn: "Palm A", projectId: ids.PJ2 },
        { id: id("BD3"), companyId, code: `BD3-${suffix}`, nameEn: "Managed A", propertyId: ids.PR1 },
      ],
    });
    await prisma.remUnit.createMany({
      data: [
        { id: id("UN1"), companyId, code: `UN1-${suffix}`, name: "101", buildingId: ids.BD1, projectId: ids.PJ1, propertyId: ids.PR2, occupancyStatus: "occupied" },
        { id: id("UN2"), companyId, code: `UN2-${suffix}`, name: "102", buildingId: ids.BD1, projectId: ids.PJ1, propertyId: ids.PR2, occupancyStatus: "vacant" },
        { id: id("UN3"), companyId, code: `UN3-${suffix}`, name: "201", buildingId: ids.BD2, projectId: ids.PJ2, occupancyStatus: "hold", maintenanceHold: true },
        { id: id("UN4"), companyId, code: `UN4-${suffix}`, name: "202", buildingId: ids.BD2, projectId: ids.PJ2, occupancyStatus: "vacant" },
        { id: id("UN5"), companyId, code: `UN5-${suffix}`, name: "301", buildingId: ids.BD3, propertyId: ids.PR1, occupancyStatus: "occupied" },
        { id: id("UN6"), companyId, code: `UN6-${suffix}`, name: "302", buildingId: ids.BD3, propertyId: ids.PR1, occupancyStatus: "vacant" },
      ],
    });

    await prisma.remLease.create({
      data: {
        id: id("LS1"), companyId, unitId: ids.UN1, propertyId: ids.PR2, code: `L1-${suffix}`,
        tenantName: "Tenant One", status: "active", currency: "SAR",
        startDate: new Date("2026-01-01T00:00:00Z"), endDate: new Date("2026-12-31T00:00:00Z"),
        annualRent: "12000.00",
        installments: {
          create: [
            { id: id("IN1"), companyId, sequenceNo: 1, dueDate: new Date("2026-04-01T00:00:00Z"), amount: "1000.00", paidAmount: "0.00", status: "pending" },
            { id: id("IN2"), companyId, sequenceNo: 2, dueDate: new Date("2026-05-25T00:00:00Z"), amount: "2000.00", paidAmount: "500.00", status: "partial" },
            { id: id("IN3"), companyId, sequenceNo: 3, dueDate: new Date("2026-06-20T00:00:00Z"), amount: "1000.00", paidAmount: "0.00", status: "pending" },
            { id: id("IN4"), companyId, sequenceNo: 4, dueDate: new Date("2026-06-01T00:00:00Z"), amount: "500.00", paidAmount: "500.00", status: "paid" },
            // void: the installment was cancelled, so it must never fall due again
            { id: id("IN6"), companyId, sequenceNo: 5, dueDate: new Date("2026-06-15T00:00:00Z"), amount: "700.00", paidAmount: "0.00", status: "void" },
          ],
        },
      },
    });
    await prisma.remLease.create({
      data: {
        id: id("LS2"), companyId, unitId: ids.UN5, propertyId: ids.PR1, code: `L2-${suffix}`,
        tenantName: "Tenant Two", status: "active", currency: "SAR",
        startDate: new Date("2026-01-01T00:00:00Z"), endDate: new Date("2026-12-31T00:00:00Z"),
        annualRent: "6000.00",
        installments: {
          create: [
            { id: id("IN5"), companyId, sequenceNo: 1, dueDate: new Date("2026-06-05T00:00:00Z"), amount: "500.00", paidAmount: "0.00", status: "pending" },
          ],
        },
      },
    });

    await prisma.remSaleContract.create({
      data: {
        id: id("SC1"), companyId, unitId: ids.UN2, code: `SC-${suffix}`, buyerName: "Buyer One",
        status: "active", currency: "SAR", totalAmount: "100000.00", downPayment: "10000.00",
        signedAt: new Date("2026-05-01T00:00:00Z"), activatedAt: new Date("2026-05-10T00:00:00Z"),
        installments: {
          create: [
            { id: id("SI1"), companyId, sequenceNo: 1, dueDate: new Date("2026-05-15T00:00:00Z"), amount: "3000.00", paidAmount: "3000.00", status: "paid" },
            { id: id("SI2"), companyId, sequenceNo: 2, dueDate: new Date("2026-06-15T00:00:00Z"), amount: "3000.00", paidAmount: "0.00", status: "pending" },
          ],
        },
      },
    });

    await prisma.remPayment.createMany({
      data: [
        { id: id("PM1"), companyId, leaseId: ids.LS1, code: `PM1-${suffix}`, amount: "500.00", paidAt: new Date("2026-05-26T10:00:00Z") },
        { id: id("PM2"), companyId, leaseId: ids.LS1, code: `PM2-${suffix}`, amount: "500.00", paidAt: new Date("2026-06-01T10:00:00Z") },
        { id: id("PM3"), companyId, leaseId: ids.LS2, code: `PM3-${suffix}`, amount: "500.00", paidAt: new Date("2026-06-06T10:00:00Z") },
        { id: id("PM4"), companyId, saleContractId: ids.SC1, code: `PM4-${suffix}`, amount: "10000.00", paidAt: new Date("2026-05-10T10:00:00Z") },
        { id: id("PM5"), companyId, saleContractId: ids.SC1, code: `PM5-${suffix}`, amount: "3000.00", paidAt: new Date("2026-05-16T10:00:00Z") },
        // 22:30 UTC on 30 April is already 1 May in Riyadh: it must land in May.
        { id: id("PM6"), companyId, leaseId: ids.LS1, code: `PM6-${suffix}`, amount: "100.00", paidAt: new Date("2026-04-30T22:30:00Z") },
      ],
    });

    await prisma.remExpense.createMany({
      data: [
        { id: id("EX1"), companyId, propertyId: ids.PR2, unitId: ids.UN1, description: "Repair", amount: "1000.00", expenseDate: new Date("2026-05-01T00:00:00Z"), status: "approved" },
        { id: id("EX2"), companyId, propertyId: ids.PR2, description: "Land upkeep", amount: "500.00", expenseDate: new Date("2026-05-02T00:00:00Z"), status: "approved" },
        { id: id("EX3"), companyId, propertyId: ids.PR1, description: "Managed block upkeep", amount: "400.00", expenseDate: new Date("2026-05-03T00:00:00Z"), status: "approved" },
        // pending: must never reach a report
        { id: id("EX4"), companyId, propertyId: ids.PR2, unitId: ids.UN1, description: "Unapproved", amount: "900.00", expenseDate: new Date("2026-05-04T00:00:00Z"), status: "pending" },
      ],
    });

    await prisma.remMaintenanceRequest.create({
      data: {
        id: id("MR1"), companyId, unitId: ids.UN1, propertyId: ids.PR2, code: `MR-${suffix}`,
        title: "Leak", status: "completed", costAmount: "200.00",
        completedAt: new Date("2026-05-20T10:00:00Z"),
      },
    });

    await prisma.remOwner.create({
      data: { id: id("OW1"), companyId, code: `OW-${suffix}`, nameEn: "Owner One" },
    });
    await prisma.remUnitOwnership.createMany({
      data: [
        { id: id("UO1"), companyId, unitId: ids.UN5, ownerId: ids.OW1, sharePercent: "50.00" },
        { id: id("UO2"), companyId, unitId: ids.UN6, ownerId: ids.OW1, sharePercent: "100.00" },
      ],
    });
    await prisma.remManagementAgreement.createMany({
      data: [
        { id: id("MA1"), companyId, ownerId: ids.OW1, propertyId: ids.PR1, scope: "property", feePercent: "10.00", feeFixed: "0.00", startsAt: new Date("2026-01-01T00:00:00Z"), status: "active" },
        { id: id("MA2"), companyId, ownerId: ids.OW1, unitId: ids.UN6, scope: "unit", feePercent: "0.00", feeFixed: "50.00", startsAt: new Date("2026-01-01T00:00:00Z"), status: "active" },
      ],
    });
  }

  async function wipe() {
    const companyId = cid();
    await prisma.remPayment.deleteMany({ where: { companyId } });
    await prisma.remSaleInstallment.deleteMany({ where: { companyId } });
    await prisma.remInstallmentPlan.deleteMany({ where: { companyId } });
    await prisma.remSaleContract.deleteMany({ where: { companyId } });
    await prisma.remInstallment.deleteMany({ where: { companyId } });
    await prisma.remDeposit.deleteMany({ where: { companyId } });
    await prisma.remLease.deleteMany({ where: { companyId } });
    await prisma.remMaintenanceRequest.deleteMany({ where: { companyId } });
    await prisma.remExpense.deleteMany({ where: { companyId } });
    await prisma.remServiceCharge.deleteMany({ where: { companyId } });
    await prisma.remMeterReading.deleteMany({ where: { companyId } });
    await prisma.remMeter.deleteMany({ where: { companyId } });
    await prisma.remUnitOwnership.deleteMany({ where: { companyId } });
    await prisma.remOwnerStatement.deleteMany({ where: { companyId } });
    await prisma.remManagementAgreement.deleteMany({ where: { companyId } });
    await prisma.remOwner.deleteMany({ where: { companyId } });
    await prisma.remInspection.deleteMany({ where: { companyId } });
    await prisma.remUnit.deleteMany({ where: { companyId } });
    await prisma.remFloor.deleteMany({ where: { companyId } });
    await prisma.remBuilding.deleteMany({ where: { companyId } });
    await prisma.remProject.deleteMany({ where: { companyId } });
    await prisma.remProperty.deleteMany({ where: { companyId } });
  }

  it("keeps a tenant without the module out of every report", async () => {
    const res = await get(B.token, `/api/v1/real-estate/reports/occupancy`);
    expect(res.status).toBe(403);
  });

  it("occupancy: counts each unit once, grouped by project", async () => {
    const res = await get(A.token, `/api/v1/real-estate/reports/occupancy`);
    expect(res.status).toBe(200);
    const report = res.body.data;

    const nile = report.items.find((item: any) => item.projectId === ids.PJ1);
    expect(nile).toMatchObject({ projectName: "Nile Tower", totalUnits: 2, occupied: 1, vacant: 1, occupancyRate: 50 });

    const palm = report.items.find((item: any) => item.projectId === ids.PJ2);
    expect(palm).toMatchObject({ totalUnits: 2, occupied: 0, vacant: 1, hold: 1, occupancyRate: 0 });

    const unassigned = report.items.find((item: any) => item.key === "__unassigned__");
    expect(unassigned).toMatchObject({ totalUnits: 2, occupied: 1, vacant: 1 });

    expect(report.totals).toMatchObject({ totalUnits: 6, occupied: 2, vacant: 3, hold: 1, occupancyRate: 33.33 });
  });

  it("occupancy: groups by property on request", async () => {
    const res = await get(A.token, `/api/v1/real-estate/reports/occupancy?groupBy=property`);
    expect(res.status).toBe(200);
    const report = res.body.data;
    const managed = report.items.find((item: any) => item.propertyId === ids.PR1);
    expect(managed).toMatchObject({ propertyName: "Managed Block", totalUnits: 2, occupied: 1, vacant: 1 });
    const land = report.items.find((item: any) => item.propertyId === ids.PR2);
    expect(land).toMatchObject({ totalUnits: 2, occupied: 1, vacant: 1 });
  });

  it("sales: contracted, collected and outstanding per month", async () => {
    const res = await get(A.token, 
      `/api/v1/real-estate/reports/sales?from=${RANGE.from}&to=${RANGE.to}`,
    );
    expect(res.status).toBe(200);
    const report = res.body.data;
    expect(report.items.map((item: any) => item.period)).toEqual(MONTHS);

    const may = report.items.find((item: any) => item.period === "2026-05");
    expect(may).toMatchObject({
      contractsCount: 1,
      contractedValue: "100000.00",
      collectedValue: "13000.00",
      outstandingValue: "87000.00",
    });
    expect(report.items.find((item: any) => item.period === "2026-04").contractsCount).toBe(0);
    expect(report.totals).toMatchObject({
      contractsCount: 1,
      contractedValue: "100000.00",
      collectedValue: "13000.00",
      outstandingValue: "87000.00",
    });
  });

  it("collection: due against collected, on the company's clock", async () => {
    const res = await get(A.token, 
      `/api/v1/real-estate/reports/collection?from=${RANGE.from}&to=${RANGE.to}`,
    );
    expect(res.status).toBe(200);
    const report = res.body.data;

    const april = report.items.find((item: any) => item.period === "2026-04");
    expect(april).toMatchObject({ due: "1000.00", collected: "0.00", collectionRate: 0, leaseDue: "1000.00", saleDue: "0.00" });

    // PM6 was paid at 22:30 UTC on 30 April: May in Riyadh, so April stays at 0.
    const may = report.items.find((item: any) => item.period === "2026-05");
    expect(may).toMatchObject({ due: "5000.00", collected: "13600.00", leaseCollected: "600.00", saleCollected: "13000.00" });

    const june = report.items.find((item: any) => item.period === "2026-06");
    expect(june).toMatchObject({ due: "5000.00", collected: "1000.00", collectionRate: 20, leaseDue: "2000.00", saleDue: "3000.00" });

    expect(report.totals).toMatchObject({
      due: "11000.00",
      collected: "14600.00",
      collectionRate: 132.73,
      leaseDue: "5000.00",
      saleDue: "6000.00",
      leaseCollected: "1600.00",
      saleCollected: "13000.00",
    });
  });

  it("arrears: ages only what is still owed", async () => {
    const res = await get(A.token, `/api/v1/real-estate/reports/arrears?asOf=2026-06-30`);
    expect(res.status).toBe(200);
    const report = res.body.data;
    expect(report.asOf).toBe("2026-06-30");

    const nile = report.items.find((item: any) => item.projectId === ids.PJ1);
    expect(nile).toMatchObject({
      contractsCount: 1,
      dueAmount: "4000.00",
      paidAmount: "500.00",
      overdueAmount: "3500.00",
      oldestDueDate: "2026-04-01",
      buckets: { d0_30: "1000.00", d31_60: "1500.00", d61_90: "1000.00", d90plus: "0.00" },
    });

    expect(report.totals).toMatchObject({
      contractsCount: 2,
      dueAmount: "4500.00",
      paidAmount: "500.00",
      overdueAmount: "4000.00",
      buckets: { d0_30: "1500.00", d31_60: "1500.00", d61_90: "1000.00", d90plus: "0.00" },
    });
  });

  it("profitability: collected revenue against approved spend", async () => {
    const res = await get(A.token, 
      `/api/v1/real-estate/reports/project-profitability?from=${RANGE.from}&to=${RANGE.to}`,
    );
    expect(res.status).toBe(200);
    const report = res.body.data;

    const nile = report.items.find((item: any) => item.projectId === ids.PJ1);
    expect(nile).toMatchObject({
      code: `PJ1-${suffix}`,
      revenue: "14100.00",
      rentCollected: "1100.00",
      salesCollected: "13000.00",
      expenses: "1700.00",
      operatingExpenses: "1500.00",
      maintenanceExpenses: "200.00",
      net: "12400.00",
      margin: 87.94,
    });

    const palm = report.items.find((item: any) => item.projectId === ids.PJ2);
    expect(palm).toMatchObject({ revenue: "0.00", expenses: "0.00", net: "0.00", margin: null });

    expect(report.totals).toMatchObject({ revenue: "14100.00", expenses: "1700.00", net: "12400.00", margin: 87.94 });
    // the unapproved expense is nowhere; the managed block's money belongs to no project
    expect(report.unattributed).toEqual({ revenue: "500.00", expenses: "400.00" });
  });

  it("owner statement: share of collection, expenses and fees", async () => {
    const res = await get(A.token, 
      `/api/v1/real-estate/reports/owner-statement/${ids.OW1}?from=${RANGE.from}&to=${RANGE.to}`,
    );
    expect(res.status).toBe(200);
    const report = res.body.data;

    const unitLines = report.lines.filter((line: any) => line.type === "unit");
    const u5 = unitLines.find((line: any) => line.unitId === ids.UN5);
    expect(u5).toMatchObject({ sharePercent: 50, grossCollected: "500.00", ownerShare: "250.00", expenses: "0.00", managementFees: "50.00", net: "200.00" });

    const u6 = unitLines.find((line: any) => line.unitId === ids.UN6);
    expect(u6).toMatchObject({ sharePercent: 100, grossCollected: "0.00", ownerShare: "0.00", managementFees: "0.00", net: "0.00" });

    const propertyLine = report.lines.find((line: any) => line.type === "property_expense");
    expect(propertyLine).toMatchObject({ propertyId: ids.PR1, expenses: "400.00", net: "-400.00" });

    const fixedFee = report.lines.find((line: any) => line.type === "management_fee");
    expect(fixedFee).toMatchObject({ managementFees: "50.00", net: "-50.00" });

    expect(report.totals).toEqual({
      grossCollected: "500.00",
      ownerShare: "250.00",
      expenses: "400.00",
      managementFees: "100.00",
      netPayout: "-250.00",
    });
  });

  it("404s an owner that does not exist in this company", async () => {
    const res = await get(A.token, 
      `/api/v1/real-estate/reports/owner-statement/not-an-owner?from=${RANGE.from}&to=${RANGE.to}`,
    );
    expect(res.status).toBe(404);
  });

  it("rejects a malformed range and an unknown group", async () => {
    const bad = await get(A.token, `/api/v1/real-estate/reports/sales?from=2026-03-01&to=2026-01-01`);
    expect(bad.status).toBe(400);
    const badGroup = await get(A.token, `/api/v1/real-estate/reports/occupancy?groupBy=owner`);
    expect(badGroup.status).toBe(400);
  });
});
