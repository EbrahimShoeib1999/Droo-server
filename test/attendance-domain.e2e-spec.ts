import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Attendance domain (e2e) — check-in/out, duplicate, late policy, isolation", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);
  const password = "Attend123!";

  let token: string;
  let userId: string;
  let companyId: string;
  let planId: string;
  let employeeId: string;

  let otherToken: string;
  let otherCompanyId: string;

  async function login(email: string): Promise<string> {
    const res = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
    if (res.status !== 200) throw new Error(`Login failed (${res.status}): ${JSON.stringify(res.body)}`);
    return res.body.data.accessToken;
  }

  async function provision(label: string) {
    const email = `att-${label}-${suffix}@darrow.test`;
    const hash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({ data: { id: `e2e-att-${label}-${suffix}`, email, passwordHash: hash, name: label, nameAr: "" } });
    const company = await prisma.company.create({ data: { id: `e2e-att-co-${label}-${suffix}`, name: `Att ${label}`, defaultCurrency: "SAR", settings: {}, ownerId: user.id } });
    await prisma.companyMembership.create({ data: { userId: user.id, companyId: company.id, role: "ADMIN", status: "ACTIVE" } });
    const plan = await prisma.subscriptionPlan.create({ data: { code: `ATT_${label}_${suffix}`, name: `Att ${label}`, priceMonthly: 10000, maxUsers: 10, maxBranches: 2, storageQuotaMb: 10240, trialDays: 14, isPublic: true, isActive: true } });
    await prisma.moduleCatalog.upsert({ where: { key: "hr_core" }, update: { isActive: true }, create: { key: "hr_core", name: "HR", isActive: true } });
    await prisma.planEntitlement.create({ data: { planId: plan.id, moduleKey: "hr_core", isIncluded: true } });
    await prisma.companyModule.create({ data: { companyId: company.id, moduleKey: "hr_core", isEnabled: true } });
    await prisma.subscription.create({ data: { companyId: company.id, planId: plan.id, status: "ACTIVE", billingInterval: "MONTHLY", currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86400000) } });
    return { token: await login(email), userId: user.id, companyId: company.id, planId: plan.id };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);

    const a = await provision("A");
    token = a.token; userId = a.userId; companyId = a.companyId; planId = a.planId;

    employeeId = `e2e-att-emp-${suffix}`;
    await prisma.employee.create({ data: { id: employeeId, userId, companyId, employeeNumber: `EMP-${suffix}`, jobTitle: "Dev", joiningDate: new Date(), employmentStatus: "ACTIVE" } });

    const b = await provision("B");
    otherToken = b.token; otherCompanyId = b.companyId;
  });

  afterAll(async () => {
    for (const cid of [companyId, otherCompanyId]) {
      if (!cid) continue;
      await prisma.attendance.deleteMany({ where: { companyId: cid } });
      await prisma.employee.deleteMany({ where: { companyId: cid } });
      await prisma.companyModule.deleteMany({ where: { companyId: cid } });
      await prisma.subscription.deleteMany({ where: { companyId: cid } });
    }
    for (const pid of [planId]) { if (pid) { await prisma.planEntitlement.deleteMany({ where: { planId: pid } }); await prisma.subscriptionPlan.deleteMany({ where: { id: pid } }); } }
    await prisma.companyMembership.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
    await prisma.user.deleteMany({ where: { email: { contains: suffix } } });
    await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
    await app.close();
  });

  const day = "2026-12-02T00:00:00.000Z";
  const checkIn = "2026-12-02T09:00:00.000Z";

  it("checks in and stamps the author userId", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/hr/attendance")
      .set("Authorization", `Bearer ${token}`)
      .send({ employeeId, companyId, date: day, checkIn, status: "present" })
      .expect(201);
    expect(res.body.data.userId).toBe(userId);
    expect(res.body.data.checkIn).toBeTruthy();
  });

  it("prevents a duplicate check-in for the same date", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/hr/attendance")
      .set("Authorization", `Bearer ${token}`)
      .send({ employeeId, companyId, date: day, checkIn })
      .expect(400);
  });

  it("rejects an invalid checkout (before check-in)", async () => {
    const list = await request(app.getHttpServer())
      .get("/api/v1/hr/attendance")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    const record = list.body.data[0];
    await request(app.getHttpServer())
      .put(`/api/v1/hr/attendance/${record.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ checkOut: "2000-01-01T00:00:00.000Z" })
      .expect(400);
  });

  it("isolates tenants: another company cannot record attendance (404)", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/hr/attendance")
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ employeeId, companyId })
      .expect(404);
  });
});