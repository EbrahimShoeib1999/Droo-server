import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Notifications (e2e)", () => {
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

  it("rejects unauthenticated access", async () => {
    const res = await request(app.getHttpServer()).get("/api/v1/notifications");
    expect(res.status).toBe(401);
  });

  it("creates and lists own notifications only (tenant isolation)", async () => {
    await prisma.appNotification.create({
      data: { companyId: A.companyId, userId: A.userId, title: "t", message: "m" },
    });
    const res = await auth(A.token).get("/api/v1/notifications");
    expect(res.status).toBe(200);
    expect(res.body.data.items.every((n: any) => n.companyId === A.companyId)).toBe(true);

    const bRes = await auth(B.token).get("/api/v1/notifications");
    expect(bRes.status).toBe(200);
    expect(bRes.body.data.items.some((n: any) => n.companyId === A.companyId)).toBe(false);
  });

  it("enforces ownership on mark-read (B cannot read A's notification)", async () => {
    const n = await prisma.appNotification.create({
      data: { companyId: A.companyId, userId: A.userId, title: "t2", message: "m2" },
    });
    const res = await auth(B.token).patch(`/api/v1/notifications/${n.id}/read`);
    expect(res.status).toBe(404);
  });

  it("validates preferences DTO (rejects unknown fields)", async () => {
    const res = await auth(A.token).put("/api/v1/notifications/preferences").send({ bogus: true });
    expect(res.status).toBe(400);
  });
});