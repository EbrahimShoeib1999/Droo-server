import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Projects (e2e) — lifecycle, members, milestones, derived progress", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);

  const password = "Proj123!";
  let token: string;
  let userId: string;
  let companyId: string;
  let planId: string;
  let projectId: string;

  // Second tenant for isolation checks.
  let token2: string;
  let userId2: string;
  let companyId2: string;
  let planId2: string;

  // Viewer (has membership + projects module, but lacks projects.view).
  let viewerToken: string;
  let viewerUserId: string;

  async function login(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password });
    if (res.status !== 200) {
      throw new Error(`Login failed (${res.status}): ${JSON.stringify(res.body)}`);
    }
    return res.body.data.accessToken;
  }

  async function provision(label: string, role: "ADMIN" | "VIEWER" = "ADMIN") {
    const email = `proj-${label}-${suffix}@darrow.test`;
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { id: `e2e-proj-${label}-${suffix}`, email, passwordHash, name: `${label} User`, nameAr: "" },
    });
    const company = await prisma.company.create({
      data: {
        id: `e2e-proj-co-${label}-${suffix}`,
        name: `Proj Co ${label}`,
        defaultCurrency: "SAR",
        settings: {},
        ownerId: user.id,
      },
    });
    await prisma.companyMembership.create({
      data: { userId: user.id, companyId: company.id, role, joinedAt: new Date(), status: "ACTIVE" },
    });
    const plan = await prisma.subscriptionPlan.create({
      data: {
        code: `PROJ_${label}_${suffix}`,
        name: `Proj Plan ${label}`,
        priceMonthly: 10000,
        maxUsers: 10,
        maxBranches: 2,
        storageQuotaMb: 10240,
        trialDays: 14,
        isPublic: true,
        isActive: true,
      },
    });
    await prisma.moduleCatalog.upsert({
      where: { key: "projects" },
      update: { name: "Projects", isActive: true },
      create: { key: "projects", name: "Projects", isActive: true },
    });
    await prisma.planEntitlement.create({
      data: { planId: plan.id, moduleKey: "projects", isIncluded: true },
    });
    await prisma.companyModule.create({
      data: { companyId: company.id, moduleKey: "projects", isEnabled: true },
    });
    await prisma.subscription.create({
      data: {
        companyId: company.id,
        planId: plan.id,
        status: "ACTIVE",
        billingInterval: "MONTHLY",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      },
    });
    return { token: await login(email), userId: user.id, companyId: company.id, planId: plan.id };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);

    const a = await provision("A");
    token = a.token;
    userId = a.userId;
    companyId = a.companyId;
    planId = a.planId;

    const b = await provision("B");
    token2 = b.token;
    userId2 = b.userId;
    companyId2 = b.companyId;
    planId2 = b.planId;

    const v = await provision("VIEWER", "VIEWER");
    viewerToken = v.token;
    viewerUserId = v.userId;
  });

  afterAll(async () => {
    for (const cid of [companyId, companyId2]) {
      if (!cid) continue;
      await prisma.projectAttachment.deleteMany({ where: { companyId: cid } });
      await prisma.milestone.deleteMany({ where: { companyId: cid } });
      await prisma.projectMember.deleteMany({ where: { companyId: cid } });
      await prisma.project.deleteMany({ where: { companyId: cid } });
      await prisma.companyModule.deleteMany({ where: { companyId: cid } });
      await prisma.subscription.deleteMany({ where: { companyId: cid } });
    }
    for (const pid of [planId, planId2]) {
      if (!pid) continue;
      await prisma.planEntitlement.deleteMany({ where: { planId: pid } });
      await prisma.subscriptionPlan.deleteMany({ where: { id: pid } });
    }
    for (const uid of [userId, userId2, viewerUserId]) {
      if (!uid) continue;
      await prisma.companyMembership.deleteMany({ where: { userId: uid } });
      await prisma.user.deleteMany({ where: { id: uid } });
    }
    for (const cid of [companyId, companyId2]) {
      if (cid) await prisma.company.deleteMany({ where: { id: cid } });
    }
    await app.close();
  });

  it("creates a project and assigns the creator as owner member", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Apollo", description: "Core project", priority: "high" })
      .expect(201);
    projectId = res.body.data.id;
    expect(res.body.data.ownerId).toBe(userId);
    expect(res.body.data.membersCount).toBe(1);

    const members = await request(app.getHttpServer())
      .get(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(members.body.data.some((m: any) => m.userId === userId && m.role === "owner")).toBe(true);
  });

  it("lists and retrieves the project (tenant-scoped)", async () => {
    const list = await request(app.getHttpServer())
      .get("/api/v1/projects")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(list.body.data.records.some((p: any) => p.id === projectId)).toBe(true);

    const one = await request(app.getHttpServer())
      .get(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(one.body.data.name).toBe("Apollo");
  });

  it("updates the project and keeps progress server-derived", async () => {
    const res = await request(app.getHttpServer())
      .put(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "active", progress: 50 })
      .expect(200);
    expect(res.body.data.status).toBe("active");
    // Client-supplied progress (50) must be ignored; derived progress is 0 here
    // (no tasks/milestones yet), proving progress is never client-authoritative.
    expect(res.body.data.progress).toBe(0);
  });

  it("manages milestones and derives progress from completion", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/projects/${projectId}/milestones`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Design sign-off" })
      .expect(201);
    const milestoneId = created.body.data.id;

    await request(app.getHttpServer())
      .put(`/api/v1/projects/${projectId}/milestones/${milestoneId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "completed" })
      .expect(200);

    const stats = await request(app.getHttpServer())
      .get(`/api/v1/projects/${projectId}/stats`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(stats.body.data.totalMilestones).toBe(1);
    expect(stats.body.data.completedMilestones).toBe(1);
    expect(stats.body.data.progress).toBe(100);
  });

  it("rejects adding a member from another company", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", `Bearer ${token}`)
      .send({ userId: userId2, role: "member" })
      .expect(400);
  });

  it("isolates tenants: a second company cannot read the first project", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${token2}`)
      .expect(404);
  });

  it("enforces RBAC: a viewer without projects.view is forbidden", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/projects")
      .set("Authorization", `Bearer ${viewerToken}`)
      .expect(403);
  });

  it("soft-deletes the project", async () => {
    await request(app.getHttpServer())
      .delete(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(404);
  });
});