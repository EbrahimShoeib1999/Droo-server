import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Current attendance (e2e) — server-resolved employee + open session", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);
  const password = "CurAtt123!";

  let token: string;
  let otherToken: string;
  let companyId: string;
  let otherCompanyId: string;
  let planId: string;
  let employeeId: string;
  const createdUserIds: string[] = [];

  async function login(email: string): Promise<string> {
    const res = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
    if (res.status !== 200) throw new Error(`Login failed (${res.status}): ${JSON.stringify(res.body)}`);
    return res.body.data.accessToken;
  }

  async function provision(label: string) {
    const email = `cur-${label}-${suffix}@darrow.test`;
    const hash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({ data: { id: `cur-u-${label}-${suffix}`, email, passwordHash: hash, name: label } });
    createdUserIds.push(user.id);
    const company = await prisma.company.create({ data: { id: `cur-co-${label}-${suffix}`, name: `Cur ${label}`, defaultCurrency: "SAR", settings: {}, ownerId: user.id } });
    await prisma.companyMembership.create({ data: { userId: user.id, companyId: company.id, role: "ADMIN", status: "ACTIVE" } });
    const plan = await prisma.subscriptionPlan.create({ data: { code: `CUR_${label}_${suffix}`, name: `Cur ${label}`, priceMonthly: 10000, maxUsers: 50, maxBranches: 5, storageQuotaMb: 10240, trialDays: 14, isPublic: true, isActive: true } });
    if (label === "A") planId = plan.id;
    await prisma.moduleCatalog.upsert({ where: { key: "hr_core" }, update: { isActive: true }, create: { key: "hr_core", name: "HR", isActive: true } });
    await prisma.planEntitlement.create({ data: { planId: plan.id, moduleKey: "hr_core", isIncluded: true } });
    await prisma.companyModule.create({ data: { companyId: company.id, moduleKey: "hr_core", isEnabled: true } });
    await prisma.subscription.create({ data: { companyId: company.id, planId: plan.id, status: "ACTIVE", billingInterval: "MONTHLY", currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86400000) } });
    return { token: await login(email), companyId: company.id, userId: user.id, planId: plan.id };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);

    const a = await provision("A");
    token = a.token;
    companyId = a.companyId;

    // Employee tied to a dedicated user so self-resolution is exercised.
    const empEmail = `cur-emp-${suffix}@darrow.test`;
    const empHash = await bcrypt.hash(password, 10);
    const empUser = await prisma.user.create({ data: { id: `cur-eu-${suffix}`, email: empEmail, passwordHash: empHash, name: "Emp" } });
    createdUserIds.push(empUser.id);
    await prisma.companyMembership.create({ data: { userId: empUser.id, companyId, role: "EMPLOYEE", status: "ACTIVE" } });
    const emp = await prisma.employee.create({
      data: { userId: empUser.id, companyId, employeeNumber: `CUR-EMP-${suffix}`, jobTitle: "Dev", jobTitleAr: "م", joiningDate: new Date(), salary: 1000000, currency: "SAR", attendanceCheckMode: "FLEXIBLE" },
    });
    employeeId = emp.id;
    const empToken = await login(empEmail);
    // Store for later self-resolution assertion.
    (globalThis as Record<string, unknown>).__empToken = empToken;

    const b = await provision("B");
    otherToken = b.token;
    otherCompanyId = b.companyId;
  });

  afterAll(async () => {
    for (const cid of [companyId, otherCompanyId]) {
      if (!cid) continue;
      await prisma.attendance.deleteMany({ where: { companyId: cid } });
      await prisma.employee.deleteMany({ where: { companyId: cid } });
      await prisma.companyModule.deleteMany({ where: { companyId: cid } });
      await prisma.subscription.deleteMany({ where: { companyId: cid } });
    }
    if (planId) { await prisma.planEntitlement.deleteMany({ where: { planId } }); await prisma.subscriptionPlan.deleteMany({ where: { id: planId } }); }
    await prisma.companyMembership.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
    await app.close();
  });

  const get = (url: string, t: string) =>
    request(app.getHttpServer()).get(url).set("Authorization", `Bearer ${t}`);

  it("returns off_duty for an employee without an open session", async () => {
    const res = await get("/api/v1/hr/attendance/current", token);
    expect(res.status).toBe(200);
    // Admin (company owner) has no employee record → safe null employee.
    expect(res.body.data.employee).toBeNull();
    expect(res.body.data.state).toBe("off_duty");
    expect(res.body.data.serverTime).toBeTruthy();
  });

  it("resolves the authenticated employee and their config (no client ids)", async () => {
    const empToken = (globalThis as Record<string, unknown>).__empToken as string;
    const res = await get("/api/v1/hr/attendance/current", empToken);
    expect(res.status).toBe(200);
    expect(res.body.data.employee.id).toBe(employeeId);
    expect(res.body.data.employee.companyId).toBe(companyId);
    expect(res.body.data.config.attendanceCheckMode).toBe("FLEXIBLE");
    expect(res.body.data.state).toBe("off_duty");
    expect(res.body.data.openSession).toBeNull();
  });

  it("reports checked_in with the open session after a check-in", async () => {
    const empToken = (globalThis as Record<string, unknown>).__empToken as string;
    const checkIn = await request(app.getHttpServer())
      .post("/api/v1/hr/attendance/check-in")
      .set("Authorization", `Bearer ${empToken}`)
      .send({});
    expect(checkIn.status).toBe(201);

    const res = await get("/api/v1/hr/attendance/current", empToken);
    expect(res.status).toBe(200);
    expect(res.body.data.state).toBe("checked_in");
    expect(res.body.data.openSession.id).toBe(checkIn.body.data.id);
    expect(res.body.data.openSession.checkIn).toBeTruthy();
    expect(res.body.data.openSession.shiftStatus).toBeNull();
  });

  it("reports on_break when the open session is on a break", async () => {
    const empToken = (globalThis as Record<string, unknown>).__empToken as string;
    const current = await get("/api/v1/hr/attendance/current", empToken);
    const id = current.body.data.openSession.id;
    const brk = await request(app.getHttpServer())
      .post("/api/v1/hr/attendance/break")
      .set("Authorization", `Bearer ${empToken}`)
      .send({ attendanceId: id });
    expect(brk.status).toBe(200);

    const res = await get("/api/v1/hr/attendance/current", empToken);
    expect(res.body.data.state).toBe("on_break");
    expect(res.body.data.openSession.shiftStatus).toBe("on-break");
  });

  it("reports off_duty again after check-out", async () => {
    const empToken = (globalThis as Record<string, unknown>).__empToken as string;
    const out = await request(app.getHttpServer())
      .post("/api/v1/hr/attendance/check-out")
      .set("Authorization", `Bearer ${empToken}`)
      .send({});
    expect(out.status).toBe(200);

    const res = await get("/api/v1/hr/attendance/current", empToken);
    expect(res.body.data.state).toBe("off_duty");
    expect(res.body.data.openSession).toBeNull();
  });

  it("does not leak another company's employee to a foreign caller", async () => {
    const res = await get("/api/v1/hr/attendance/current", otherToken);
    expect(res.status).toBe(200);
    // Caller from company B resolves only their own (null) employee, never A's.
    expect(res.body.data.employee).toBeNull();
  });
});