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
    const def = await auth(A.token).put("/api/v1/custom-modules/definitions").send({
      key: `mod-${suffix}`,
      nameEn: "Loans",
      fields: [
        { key: "amount", label: "Amount", type: "number", required: true },
        { key: "note", label: "Note", type: "string" },
      ],
    });
    expect(def.status).toBeLessThan(300);
  });
  afterAll(async () => {
    await cleanupTenant(prisma, A);
    await cleanupTenant(prisma, B);
    await app.close();
  });
  // supertest 7 no longer carries headers on the root agent: apply them per request.
  const auth = (t: string) => ({
    get: (path: string) => request(app.getHttpServer()).get(path).set("Authorization", `Bearer ${t}`),
    put: (path: string) => request(app.getHttpServer()).put(path).set("Authorization", `Bearer ${t}`),
    post: (path: string) => request(app.getHttpServer()).post(path).set("Authorization", `Bearer ${t}`),
    patch: (path: string) => request(app.getHttpServer()).patch(path).set("Authorization", `Bearer ${t}`),
    delete: (path: string) => request(app.getHttpServer()).delete(path).set("Authorization", `Bearer ${t}`),
  });

  it("rejects a record missing a required field", async () => {
    const res = await auth(A.token).post(`/api/v1/custom-modules/mod-${suffix}/records`).send({ data: { note: "x" } });
    expect(res.status).toBe(400);
  });

  it("rejects a record with an unknown field", async () => {
    const res = await auth(A.token).post(`/api/v1/custom-modules/mod-${suffix}/records`).send({ data: { amount: 1, bogus: true } });
    expect(res.status).toBe(400);
  });

  it("creates a valid tenant-scoped record and isolates it from B", async () => {
    const res = await auth(A.token).post(`/api/v1/custom-modules/mod-${suffix}/records`).send({ data: { amount: 5, note: "ok" } });
    expect(res.status).toBe(201);
    const createdId = res.body.data.id;
    const bList = await auth(B.token).get(`/api/v1/custom-modules/mod-${suffix}/records`);
    // B either has no such module at all (404) or lists only its own rows.
    if (bList.status === 200) {
      const rows = bList.body.data.items ?? bList.body.data;
      expect(rows.some((r: any) => r.id === createdId)).toBe(false);
      expect(rows.some((r: any) => r.companyId === A.companyId)).toBe(false);
    } else {
      expect(bList.status).toBe(404);
    }
  });
});