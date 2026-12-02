import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Attendance geo + check-in/out (e2e) — server-side validation", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);
  const password = "GeoAtt123!";

  let token: string;
  let otherToken: string;
  let companyId: string;
  let otherCompanyId: string;
  let planId: string;

  let locInsideId: string;
  let locInactiveId: string;

  const createdUserIds: string[] = [];
  const empIds: Record<string, string> = {};

  async function login(email: string): Promise<string> {
    const res = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
    if (res.status !== 200) throw new Error(`Login failed (${res.status}): ${JSON.stringify(res.body)}`);
    return res.body.data.accessToken;
  }

  async function provision(label: string) {
    const email = `geo-${label}-${suffix}@darrow.test`;
    const hash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({ data: { id: `geo-u-${label}-${suffix}`, email, passwordHash: hash, name: label } });
    createdUserIds.push(user.id);
    const company = await prisma.company.create({ data: { id: `geo-co-${label}-${suffix}`, name: `Geo ${label}`, defaultCurrency: "SAR", settings: {}, ownerId: user.id } });
    await prisma.companyMembership.create({ data: { userId: user.id, companyId: company.id, role: "ADMIN", status: "ACTIVE" } });
    const plan = await prisma.subscriptionPlan.create({ data: { code: `GEO_${label}_${suffix}`, name: `Geo ${label}`, priceMonthly: 10000, maxUsers: 50, maxBranches: 5, storageQuotaMb: 10240, trialDays: 14, isPublic: true, isActive: true } });
    if (label === "A") planId = plan.id;
    await prisma.moduleCatalog.upsert({ where: { key: "hr_core" }, update: { isActive: true }, create: { key: "hr_core", name: "HR", isActive: true } });
    await prisma.planEntitlement.create({ data: { planId: plan.id, moduleKey: "hr_core", isIncluded: true } });
    await prisma.companyModule.create({ data: { companyId: company.id, moduleKey: "hr_core", isEnabled: true } });
    await prisma.subscription.create({ data: { companyId: company.id, planId: plan.id, status: "ACTIVE", billingInterval: "MONTHLY", currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86400000) } });
    return { token: await login(email), companyId: company.id, planId: plan.id };
  }

  async function makeEmployee(key: string, overrides: Record<string, unknown> = {}) {
    const email = `geo-emp-${key}-${suffix}@darrow.test`;
    const hash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({ data: { id: `geo-eu-${key}-${suffix}`, email, passwordHash: hash, name: key } });
    createdUserIds.push(user.id);
    const emp = await prisma.employee.create({
      data: {
        userId: user.id,
        companyId,
        employeeNumber: `GEO-EMP-${key}-${suffix}`,
        jobTitle: "Dev",
        jobTitleAr: "م",
        joiningDate: new Date(),
        salary: 1000000,
        currency: "SAR",
        ...overrides,
      },
    });
    empIds[key] = emp.id;
    return emp;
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

    const b = await provision("B");
    otherToken = b.token;
    otherCompanyId = b.companyId;

    const inside = await prisma.workLocation.create({ data: { companyId, name: `Inside ${suffix}`, lat: 24.7, lng: 46.6, radiusMeters: 200, isActive: true, geofenceEnabled: true } });
    locInsideId = inside.id;
    const inactive = await prisma.workLocation.create({ data: { companyId, name: `Inactive ${suffix}`, lat: 24.7, lng: 46.6, radiusMeters: 200, isActive: false, geofenceEnabled: true } });
    locInactiveId = inactive.id;
    // A second active location so the single-active-location fallback does not
    // auto-assign otherwise-unassigned employees.
    await prisma.workLocation.create({ data: { companyId, name: `Extra ${suffix}`, lat: 21.3, lng: 39.8, radiusMeters: 150, isActive: true, geofenceEnabled: true } });

    await makeEmployee("inside", { attendanceCheckMode: "GEOFENCE", requireGps: true, geofenceEnabled: true });
    await makeEmployee("outside", { attendanceCheckMode: "GEOFENCE", requireGps: true, geofenceEnabled: true });
    await makeEmployee("nogeo", { attendanceCheckMode: "GEOFENCE", requireGps: true, geofenceEnabled: true });
    await makeEmployee("badcoords", { attendanceCheckMode: "GEOFENCE", requireGps: true, geofenceEnabled: true });
    await makeEmployee("remote", { workType: "remote", attendanceCheckMode: "FLEXIBLE" });
    await makeEmployee("unassigned", { attendanceCheckMode: "GEOFENCE", requireGps: true, geofenceEnabled: true });
    await makeEmployee("inactive", { attendanceCheckMode: "GEOFENCE", requireGps: true, geofenceEnabled: true });
    await makeEmployee("flex", { attendanceCheckMode: "FLEXIBLE" });
    await makeEmployee("concurrent", { attendanceCheckMode: "FLEXIBLE" });

    for (const key of ["inside", "outside", "nogeo", "badcoords", "inactive"]) {
      await prisma.employeeWorkLocation.create({ data: { companyId, employeeId: empIds[key], workLocationId: key === "inactive" ? locInactiveId : locInsideId } });
    }
  });

  afterAll(async () => {
    for (const cid of [companyId, otherCompanyId]) {
      if (!cid) continue;
      await prisma.attendance.deleteMany({ where: { companyId: cid } });
      await prisma.employeeWorkLocation.deleteMany({ where: { companyId: cid } });
      await prisma.workLocation.deleteMany({ where: { companyId: cid } });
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

  const post = (url: string, t: string, body: unknown) =>
    request(app.getHttpServer()).post(url).set("Authorization", `Bearer ${t}`).send(body as object);

  it("allows check-in inside the permitted radius and persists the geo trail", async () => {
    const res = await post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.inside, lat: 24.7001, lng: 46.6001, accuracyMeters: 12 });
    expect(res.status).toBe(201);
    expect(res.body.data.checkInLocationId).toBe(locInsideId);
    expect(res.body.data.checkInDistanceMeters).toBeLessThanOrEqual(200);
    const checkInMs = new Date(res.body.data.checkIn).getTime();
    expect(Math.abs(Date.now() - checkInMs)).toBeLessThan(120000);
  });

  it("rejects check-in outside the permitted radius", async () => {
    const res = await post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.outside, lat: 25.0, lng: 47.0 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("outside");
    expect(res.body.errors.radiusMeters[0]).toBe("200");
  });

  it("rejects check-in with missing geo when GPS is required", async () => {
    const res = await post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.nogeo });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("permission_denied");
  });

  it("rejects check-in with invalid latitude/longitude", async () => {
    const res = await post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.badcoords, lat: 999, lng: 999 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("permission_denied");
  });

  it("allows a remote-authorized employee to check in without geo", async () => {
    const res = await post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.remote });
    expect(res.status).toBe(201);
    expect(res.body.data.checkInLocationId).toBeNull();
  });

  it("rejects check-in for an employee with no assigned location", async () => {
    const res = await post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.unassigned, lat: 24.7, lng: 46.6 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("not_assigned");
  });

  it("rejects check-in when the assigned location is inactive", async () => {
    const res = await post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.inactive, lat: 24.7, lng: 46.6 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("location_inactive");
  });

  it("does not reveal another company's employee (404)", async () => {
    const res = await post("/api/v1/hr/attendance/check-in", otherToken, { employeeId: empIds.flex, lat: 24.7, lng: 46.6 });
    expect(res.status).toBe(404);
  });

  it("performs a valid check-in then rejects a duplicate (open session)", async () => {
    const first = await post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.flex, lat: 24.7, lng: 46.6 });
    expect(first.status).toBe(201);
    const dup = await post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.flex, lat: 24.7, lng: 46.6 });
    expect(dup.status).toBe(400);
  });

  it("prevents concurrent double check-in (advisory lock)", async () => {
    const [r1, r2] = await Promise.all([
      post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.concurrent }),
      post("/api/v1/hr/attendance/check-in", token, { employeeId: empIds.concurrent }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 400]);
  });

  it("checks out an open session and computes totalHours server-side", async () => {
    const res = await post("/api/v1/hr/attendance/check-out", token, { employeeId: empIds.flex });
    expect(res.status).toBe(200);
    expect(res.body.data.checkOut).toBeTruthy();
    expect(typeof res.body.data.totalHours).toBe("number");
    expect(res.body.data.totalHours).toBeGreaterThanOrEqual(0);
    expect(res.body.data.shiftStatus).toBeNull();
  });

  it("rejects check-out without an open session", async () => {
    const res = await post("/api/v1/hr/attendance/check-out", token, { employeeId: empIds.flex });
    expect(res.status).toBe(400);
  });
});