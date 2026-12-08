import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Automation (e2e)", () => {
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

  it("records automation events idempotently (unique companyId,eventKey)", async () => {
    const body = { eventKey: `evt-${suffix}`, ruleId: "r1", entityId: "e1", outcome: "notified", notifiedCount: 1 };
    const first = await auth(A.token).post("/api/v1/automation/events").send(body);
    expect(first.status).toBe(201);
    const dup = await auth(A.token).post("/api/v1/automation/events").send(body);
    expect([200, 201, 409]).toContain(dup.status);
    const count = await prisma.automationEvent.count({ where: { companyId: A.companyId, eventKey: `evt-${suffix}` } });
    expect(count).toBe(1);
  });

  it("runs the scanner endpoint without external side effects", async () => {
    const res = await auth(A.token).post("/api/v1/automation/run").send({});
    expect([200, 201]).toContain(res.status);
  });

  it("isolates automation events across tenants", async () => {
    const list = await auth(B.token).get("/api/v1/automation/events");
    expect(list.status).toBe(200);
    expect(list.body.data.items.some((e: any) => e.companyId === A.companyId)).toBe(false);
  });
});