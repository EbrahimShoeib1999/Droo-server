import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Meetings (e2e)", () => {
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

  it("creates a meeting with participants", async () => {
    const res = await auth(A.token)
      .post("/api/v1/meetings")
      .send({ title: "Sync", startAt: new Date().toISOString(), attendeeIds: [A.userId] });
    expect(res.status).toBe(201);
    expect(res.body.data.companyId).toBe(A.companyId);
  });

  it("isolates meetings across tenants", async () => {
    const created = await auth(A.token)
      .post("/api/v1/meetings")
      .send({ title: "Private", startAt: new Date().toISOString() });
    const id = created.body.data.id;
    const bRes = await auth(B.token).get(`/api/v1/meetings/${id}`);
    expect(bRes.status).toBe(404);
  });

  it("updates and cancels a meeting (owner)", async () => {
    const created = await auth(A.token)
      .post("/api/v1/meetings")
      .send({ title: "ToCancel", startAt: new Date().toISOString() });
    const id = created.body.data.id;
    const upd = await auth(A.token).patch(`/api/v1/meetings/${id}`).send({ title: "Renamed" });
    expect(upd.status).toBe(200);
    const del = await auth(A.token).delete(`/api/v1/meetings/${id}`);
    expect(del.status).toBe(200);
  });

  it("rejects invalid DTO", async () => {
    const res = await auth(A.token).post("/api/v1/meetings").send({ startAt: "not-a-date" });
    expect(res.status).toBe(400);
  });
});