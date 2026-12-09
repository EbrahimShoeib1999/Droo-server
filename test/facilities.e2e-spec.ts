import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Facilities (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  let B: Tenant;
  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    A = await provisionTenant(app, prisma, "A", suffix, "hr_core");
    B = await provisionTenant(app, prisma, "B", suffix, "hr_core");
  });
  afterAll(async () => {
    await cleanupTenant(prisma, A);
    await cleanupTenant(prisma, B);
    await app.close();
  });
  const auth = (t: string) => request(app.getHttpServer()).set("Authorization", `Bearer ${t}`);

  it("creates facility/asset/vendor/pm/work-order and enforces tenant isolation", async () => {
    const facility = (await auth(A.token).post("/api/v1/facilities").send({ name: "HQ", kind: "building" })).body.data;
    expect(facility.companyId).toBe(A.companyId);
    const asset = (await auth(A.token).post("/api/v1/facilities/assets").send({ tag: `T-${suffix}`, name: "Pump" })).body.data;
    const vendor = (await auth(A.token).post("/api/v1/facilities/vendors").send({ name: "ACME" })).body.data;
    const pm = (await auth(A.token).post("/api/v1/facilities/pm-schedules").send({ title: "PM", nextDueDate: new Date().toISOString(), assetId: asset.id })).body.data;
    const wo = await auth(A.token).post("/api/v1/facilities/work-orders").send({ code: `WO-${suffix}`, title: "Fix", requestedBy: A.userId, facilityId: facility.id, assetId: asset.id, vendorId: vendor.id, scheduleId: pm.id });
    expect(wo.status).toBe(201);

    // B cannot read A's facility.
    const bRes = await auth(B.token).get(`/api/v1/facilities/${facility.id}`);
    expect(bRes.status).toBe(404);
  });

  it("rejects unknown DTO fields on PATCH", async () => {
    const facility = (await auth(A.token).post("/api/v1/facilities").send({ name: "WH" })).body.data;
    const res = await auth(A.token).patch(`/api/v1/facilities/${facility.id}`).send({ name: "X", companyId: "evil" });
    expect(res.status).toBe(400);
  });
});