import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Custom Modules (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  let B: Tenant;
  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    A = await provisionTenant(app, prisma, "A", suffix, "hr_core");
    B = await provisionTenant(app, prisma, "B", suffix, "hr_core");
    await auth(A.token).post("/api/v1/custom-modules/definitions").send({
      key: `mod-${suffix}`,
      nameEn: "Loans",
      fields: [
        { key: "amount", label: "Amount", type: "number", required: true },
        { key: "note", label: "Note", type: "string" },
      ],
    });
  });
  afterAll(async () => {
    await cleanupTenant(prisma, A);
    await cleanupTenant(prisma, B);
    await app.close();
  });
  const auth = (t: string) => request(app.getHttpServer()).set("Authorization", `Bearer ${t}`);

  it("rejects a record missing a required field", async () => {
    const res = await auth(A.token).post("/api/v1/custom-modules/records").send({ moduleKey: `mod-${suffix}`, data: { note: "x" } });
    expect(res.status).toBe(400);
  });

  it("rejects a record with an unknown field", async () => {
    const res = await auth(A.token).post("/api/v1/custom-modules/records").send({ moduleKey: `mod-${suffix}`, data: { amount: 1, bogus: true } });
    expect(res.status).toBe(400);
  });

  it("creates a valid tenant-scoped record and isolates it from B", async () => {
    const res = await auth(A.token).post("/api/v1/custom-modules/records").send({ moduleKey: `mod-${suffix}`, data: { amount: 5, note: "ok" } });
    expect(res.status).toBe(201);
    const bList = await auth(B.token).get("/api/v1/custom-modules/records");
    expect(bList.body.data.items.some((r: any) => r.companyId === A.companyId)).toBe(false);
  });
});