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
  const auth = (t: string) => request(app.getHttpServer()).set("Authorization", `Bearer ${t}`);

  it("enforces the real_estate entitlement (A allowed, B denied)", async () => {
    const aRes = await auth(A.token).post("/api/v1/real-estate/properties").send({ code: `P-${suffix}`, nameEn: "Villa" });
    expect(aRes.status).toBe(201);
    const bRes = await auth(B.token).post("/api/v1/real-estate/properties").send({ code: `P-B-${suffix}`, nameEn: "Villa" });
    expect(bRes.status).toBe(403);
  });

  it("runs the property → unit → lease → installment → payment lifecycle", async () => {
    const prop = (await auth(A.token).post("/api/v1/real-estate/properties").send({ code: `P2-${suffix}`, nameEn: "Bldg" })).body.data;
    const unit = (await auth(A.token).post("/api/v1/real-estate/units").send({ propertyId: prop.id, code: `U-${suffix}`, name: "101" })).body.data;
    const lease = (await auth(A.token).post("/api/v1/real-estate/leases").send({ propertyId: prop.id, unitId: unit.id, code: `L-${suffix}`, tenantName: "T", startDate: new Date().toISOString(), endDate: new Date(Date.now() + 86400000).toISOString(), annualRent: 12000 })).body.data;
    const inst = (await auth(A.token).post("/api/v1/real-estate/installments").send({ leaseId: lease.id, sequenceNo: 1, dueDate: new Date().toISOString(), amount: 1000 })).body.data;
    const pay = await auth(A.token).post("/api/v1/real-estate/payments").send({ leaseId: lease.id, code: `PAY-${suffix}`, amount: 1000, allocations: [{ installmentId: inst.id, amount: 1000 }] });
    expect(pay.status).toBe(201);
    // Idempotent replay of the same payment code.
    const replay = await auth(A.token).post("/api/v1/real-estate/payments").send({ leaseId: lease.id, code: `PAY-${suffix}`, amount: 1000 });
    expect([200, 201, 409]).toContain(replay.status);
  });

  it("validates DTO (rejects unknown fields)", async () => {
    const res = await auth(A.token).post("/api/v1/real-estate/properties").send({ nameEn: "X", bogus: 1 });
    expect(res.status).toBe(400);
  });
});