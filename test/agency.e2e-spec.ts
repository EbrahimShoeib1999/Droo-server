import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Agency (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  let B: Tenant;
  const suffix = Date.now().toString(36);
  let campaignId: string;

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    A = await provisionTenant(app, prisma, "A", suffix, "agency");
    B = await provisionTenant(app, prisma, "B", suffix, "agency");
    await prisma.planEntitlement.deleteMany({ where: { planId: B.planId, moduleKey: "agency" } });
    await prisma.companyModule.deleteMany({ where: { companyId: B.companyId, moduleKey: "agency" } });
  });
  afterAll(async () => {
    await cleanupTenant(prisma, A);
    await cleanupTenant(prisma, B);
    await app.close();
  });
  const auth = (t: string) => request(app.getHttpServer()).set("Authorization", `Bearer ${t}`);

  it("enforces the agency entitlement", async () => {
    const a = await auth(A.token).post("/api/v1/agency/campaigns").send({ name: "Launch", clientId: A.userId, budgetAmount: 1000, currency: "SAR" });
    expect(a.status).toBe(201);
    campaignId = a.body.data.id;
    const b = await auth(B.token).post("/api/v1/agency/campaigns").send({ name: "X", clientId: B.userId });
    expect(b.status).toBe(403);
  });

  it("runs status transitions, budget revision, expense, deliverable", async () => {
    const t = await auth(A.token).post(`/api/v1/agency/campaigns/${campaignId}/transition`).send({ to: "active" });
    expect([200, 201]).toContain(t.status);
    const br = await auth(A.token).post(`/api/v1/agency/campaigns/${campaignId}/budget-revisions`).send({ newBudgetAmount: 2000, reason: "scope" });
    expect(br.status).toBe(201);
    const ex = await auth(A.token).post(`/api/v1/agency/campaigns/${campaignId}/expenses`).send({ description: "ads", amount: 100 });
    expect(ex.status).toBe(201);
    const dl = await auth(A.token).post(`/api/v1/agency/campaigns/${campaignId}/deliverables`).send({ title: "Post" });
    expect(dl.status).toBe(201);
  });

  it("isolates campaigns across tenants", async () => {
    const res = await auth(B.token).get(`/api/v1/agency/campaigns/${campaignId}`);
    expect(res.status).toBe(403);
  });
});