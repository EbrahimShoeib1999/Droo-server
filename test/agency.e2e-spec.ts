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
  // supertest 7 no longer carries headers on the root agent: apply them per request.
  const server = () => app.getHttpServer();
  const auth = (t: string) => ({
    get: (path: string) => request(server()).get(path).set("Authorization", `Bearer ${t}`),
    post: (path: string) => request(server()).post(path).set("Authorization", `Bearer ${t}`),
    patch: (path: string) => request(server()).patch(path).set("Authorization", `Bearer ${t}`),
    delete: (path: string) => request(server()).delete(path).set("Authorization", `Bearer ${t}`),
  });

  it("enforces the agency entitlement", async () => {
    // a campaign belongs to a CRM customer, not to a user id
    const customer = await auth(A.token).post("/api/v1/crm/customers").send({ entityType: "COMPANY", legalName: `Client ${suffix}`, fullName: `Client ${suffix}` });
    const clientId = customer.body?.data?.id;
    expect(clientId).toBeTruthy();
    const a = await auth(A.token).post("/api/v1/agency/campaigns").send({ name: "Launch", clientId, budgetAmount: 1000, currency: "SAR" });
    expect(a.status).toBe(201);
    campaignId = a.body.data.id;
    const b = await auth(B.token).post("/api/v1/agency/campaigns").send({ name: "X", clientId });
    expect(b.status).toBe(403);
  });

  it("runs status transitions, budget revision, expense, deliverable", async () => {
    // The lifecycle is ordered: draft -> approved -> active (CAMPAIGN_TRANSITIONS).
    const approve = await auth(A.token).post(`/api/v1/agency/campaigns/${campaignId}/transition`).send({ status: "approved" });
    expect([200, 201]).toContain(approve.status);
    const t = await auth(A.token).post(`/api/v1/agency/campaigns/${campaignId}/transition`).send({ status: "active" });
    expect([200, 201]).toContain(t.status);
    const skipped = await auth(A.token).post(`/api/v1/agency/campaigns/${campaignId}/transition`).send({ status: "draft" });
    expect(skipped.status).toBe(400);
    const br = await auth(A.token).post(`/api/v1/agency/campaigns/${campaignId}/budget-revisions`).send({ newAmount: 2000, reason: "scope" });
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