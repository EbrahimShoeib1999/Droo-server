import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Real Estate (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  let B: Tenant;
  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    A = await provisionTenant(app, prisma, "A", suffix, "real_estate");
    B = await provisionTenant(app, prisma, "B", suffix, "real_estate"); // B lacks add-on grant
    // Ensure B is NOT entitled to the optional add-on.
    await prisma.planEntitlement.deleteMany({ where: { planId: B.planId, moduleKey: "real_estate" } });
    await prisma.companyModule.deleteMany({ where: { companyId: B.companyId, moduleKey: "real_estate" } });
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

  it("enforces the real_estate entitlement (A allowed, B denied)", async () => {
    const aRes = await auth(A.token).post("/api/v1/real-estate/properties").send({ nameEn: `Villa ${suffix}` });
    expect(aRes.status).toBe(201);
    const bRes = await auth(B.token).post("/api/v1/real-estate/properties").send({ nameEn: `Villa B ${suffix}` });
    expect(bRes.status).toBe(403);
  });

  it("runs the property → unit → lease → payment lifecycle", async () => {
    const prop = (await auth(A.token).post("/api/v1/real-estate/properties").send({ nameEn: `Bldg ${suffix}` })).body.data;
    const unit = (await auth(A.token).post("/api/v1/real-estate/units").send({ propertyId: prop.id, name: "101" })).body.data;

    const leaseRes = await auth(A.token).post("/api/v1/real-estate/leases").send({
      unitId: unit.id,
      tenantName: "Tenant One",
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 365 * 86400000).toISOString(),
      annualRent: "12000.00",
    });
    expect(leaseRes.status).toBe(201);
    const lease = leaseRes.body.data;

    const activated = await auth(A.token).post(`/api/v1/real-estate/leases/${lease.id}/activate`).send({});
    expect([200, 201]).toContain(activated.status);

    const pay = await auth(A.token).post("/api/v1/real-estate/payments").send({
      leaseId: lease.id,
      amount: "1000.00",
      method: "cash",
      idempotencyKey: `pay-${suffix}`,
    });
    expect([200, 201]).toContain(pay.status);

    // The same idempotency key must not create a second payment.
    const replay = await auth(A.token).post("/api/v1/real-estate/payments").send({
      leaseId: lease.id,
      amount: "1000.00",
      method: "cash",
      idempotencyKey: `pay-${suffix}`,
    });
    expect([200, 201, 409]).toContain(replay.status);
    const rows = await prisma.remPayment.count({ where: { companyId: A.companyId, leaseId: lease.id } });
    expect(rows).toBe(1);
  });

  it("validates DTO (rejects unknown fields)", async () => {
    const res = await auth(A.token).post("/api/v1/real-estate/properties").send({ nameEn: "X", bogus: 1 });
    expect(res.status).toBe(400);
  });
});