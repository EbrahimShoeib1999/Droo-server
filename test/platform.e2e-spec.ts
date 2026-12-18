import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import bcrypt from "bcryptjs";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env.js";

/**
 * Platform Control Plane e2e — exercises the real auth chain, granular RBAC,
 * DTO validation, persistence, audit logging, self-protection and job APIs.
 * All records are uniquely named, test-only, and removed in afterAll.
 * Never runs against NODE_ENV=production.
 */
const isProduction = process.env.NODE_ENV === "production";
const describeSafe = isProduction ? describe.skip : describe;

describeSafe("Platform APIs (e2e) — auth, RBAC, persistence, audit, jobs", () => {
  let app;
  let prisma;
  const suffix = Date.now().toString(36);

  const superEmail = `platform-e2e-super-${suffix}@darrow.test`;
  const auditorEmail = `platform-e2e-auditor-${suffix}@darrow.test`;
  const tenantEmail = `platform-e2e-tenant-${suffix}@darrow.test`;
  const companyName = `Platform E2E ${suffix}`;
  const password = "PlatformE2E123!";

  let superAdminId;
  let superToken;
  let auditorToken;
  let tenantToken;
  let tenantUserId;
  let tenantCompanyId = null;
  let planId = null;
  const planCode = `e2e-plan-${suffix}`;

  async function login(email) {
    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password });
    if (response.status !== 200) {
      throw new Error(`Login failed (${response.status}): ${JSON.stringify(response.body)}`);
    }
    return response.body.data.accessToken;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);

    const passwordHash = await bcrypt.hash(password, 10);
    const superAdmin = await prisma.user.create({
      data: {
        id: `e2e-super-${suffix}`,
        email: superEmail,
        passwordHash,
        name: "E2E Super Admin",
        isPlatformAdmin: true,
        platformRole: "SUPER_ADMIN",
      },
    });
    superAdminId = superAdmin.id;

    await prisma.user.create({
      data: {
        id: `e2e-auditor-${suffix}`,
        email: auditorEmail,
        passwordHash,
        name: "E2E Auditor",
        isPlatformAdmin: true,
        platformRole: "AUDITOR",
      },
    });

    // Platform staff have no tenant membership by design; both log in successfully.
    superToken = await login(superEmail);
    auditorToken = await login(auditorEmail);

    // A normal tenant user needs a company membership to log in.
    const registered = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({ email: tenantEmail, password, name: "E2E Tenant User", companyName })
      .expect(201);
    tenantUserId = registered.body.data.id;
    const membership = await prisma.companyMembership.findUnique({ where: { userId: tenantUserId } });
    tenantCompanyId = membership?.companyId ?? null;
    tenantToken = await login(tenantEmail);
  });

  afterAll(async () => {
    if (planId) {
      await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    }
    // Remove only the uniquely-created test records; no bulk cleanup.
    await prisma.refreshToken.deleteMany({ where: { user: { email: { in: [superEmail, auditorEmail, tenantEmail] } } } });
    if (tenantCompanyId) {
      await prisma.companyModule.deleteMany({ where: { companyId: tenantCompanyId } });
      await prisma.subscription.deleteMany({ where: { companyId: tenantCompanyId } });
      await prisma.companyMembership.deleteMany({ where: { companyId: tenantCompanyId } });
      await prisma.company.deleteMany({ where: { id: tenantCompanyId } });
    }
    await prisma.companyMembership.deleteMany({ where: { userId: tenantUserId } });
    await prisma.user.deleteMany({ where: { email: { in: [superEmail, auditorEmail, tenantEmail] } } });
    await app?.close();
  });

  it("registers exactly one PrismaService across the full application", () => {
    expect(app.get(PrismaService, { each: true })).toEqual([prisma]);
  });

  it("rejects unauthenticated platform reads with 401", async () => {
    await request(app.getHttpServer()).get("/api/v1/platform/companies").expect(401);
  });

  it("rejects a normal tenant user with 403 (no platform-admin flag)", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/platform/companies")
      .set("Authorization", `Bearer ${tenantToken}`)
      .expect(403);
  });

  it("allows an AUDITOR to read audit logs", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/platform/audit?limit=5")
      .set("Authorization", `Bearer ${auditorToken}`)
      .expect(200);
    expect(response.body.data).toEqual(
      expect.objectContaining({ items: expect.any(Array), total: expect.any(Number), page: 1, limit: 5 }),
    );
  });

  it("denies an AUDITOR a plans.write operation with 403", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/platform/plans")
      .set("Authorization", `Bearer ${auditorToken}`)
      .send({ code: planCode, name: "Should not be created" })
      .expect(403);
    expect(await prisma.subscriptionPlan.findUnique({ where: { code: planCode } })).toBeNull();
  });

  it("validates DTOs with 400 and a client-safe error envelope", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/v1/platform/plans")
      .set("Authorization", `Bearer ${superToken}`)
      .send({})
      .expect(400);
    expect(response.body.statusCode).toBe(400);
    expect(typeof response.body.message).toBe("string");
  });

  it("creates a plan, persists it in PostgreSQL, writes an audit event, then removes the test plan", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/v1/platform/plans")
      .set("Authorization", `Bearer ${superToken}`)
      .send({ code: planCode, name: "E2E Plan", priceMonthly: 100 })
      .expect(201);
    const createdPlanId = created.body.data.id;
    planId = createdPlanId;

    const persisted = await prisma.subscriptionPlan.findUnique({ where: { id: createdPlanId } });
    expect(persisted?.code).toBe(planCode);
    expect(persisted?.priceMonthly).toBe(100);

    const audit = await request(app.getHttpServer())
      .get("/api/v1/platform/audit?limit=50")
      .set("Authorization", `Bearer ${superToken}`)
      .expect(200);
    expect(audit.body.data.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: "PLAN_CREATED", targetId: createdPlanId })]),
    );

    const list = await request(app.getHttpServer())
      .get("/api/v1/platform/plans")
      .set("Authorization", `Bearer ${superToken}`)
      .expect(200);
    expect(list.body.data).toEqual(expect.arrayContaining([expect.objectContaining({ id: createdPlanId })]));

    await request(app.getHttpServer())
      .delete(`/api/v1/platform/plans/${createdPlanId}`)
      .set("Authorization", `Bearer ${superToken}`)
      .expect(200);
    expect(await prisma.subscriptionPlan.findUnique({ where: { id: createdPlanId } })).toBeNull();
    planId = null;
  });

  it("blocks self-protection violations on user and staff endpoints", async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/platform/users/${superAdminId}/status`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({ status: "SUSPENDED" })
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/platform/staff/${superAdminId}/role`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({ role: "AUDITOR" })
      .expect(403);
  });

  it("documents real jobs and handles an unknown job without executing data changes", async () => {
    const jobs = await request(app.getHttpServer())
      .get("/api/v1/platform/jobs")
      .set("Authorization", `Bearer ${superToken}`)
      .expect(200);
    const keys = jobs.body.data.jobs.map((job) => job.key);
    expect(keys).toEqual(expect.arrayContaining(["trial_expiration", "stale_session_cleanup"]));

    const runs = await request(app.getHttpServer())
      .get("/api/v1/platform/jobs/runs?jobKey=trial_expiration&limit=5")
      .set("Authorization", `Bearer ${superToken}`)
      .expect(200);
    expect(Array.isArray(runs.body.data.items)).toBe(true);

    await request(app.getHttpServer())
      .post("/api/v1/platform/jobs/not-a-real-job/run")
      .set("Authorization", `Bearer ${superToken}`)
      .expect(404);
  });

  it("supports pagination query parameters on list endpoints", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/platform/companies?page=1&limit=1")
      .set("Authorization", `Bearer ${superToken}`)
      .expect(200);
    expect(response.body.data.page).toBe(1);
    expect(response.body.data.limit).toBe(1);
    expect(response.body.data.items.length).toBeLessThanOrEqual(1);
  });
});