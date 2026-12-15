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
  let overdueInvoiceId: string;

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    A = await provisionTenant(app, prisma, "A", suffix, "hr_core");
    B = await provisionTenant(app, prisma, "B", suffix, "hr_core");

    const now = new Date();
    const invoice = await prisma.invoice.create({
      data: {
        companyId: A.companyId,
        invoiceNumber: `INV-AUTO-${suffix}`,
        status: "PENDING",
        issueDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
        dueDate: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        subTotal: 1000,
        grandTotal: 1000,
      },
    });
    overdueInvoiceId = invoice.id;
  });
  afterAll(async () => {
    await cleanupTenant(prisma, A);
    await cleanupTenant(prisma, B);
    await app.close();
  });
  const auth = (t: string) => request(app.getHttpServer()).set("Authorization", `Bearer ${t}`);

  it("requires authentication for automation routes", async () => {
    const res = await request(app.getHttpServer()).get("/api/v1/automation/events");
    expect(res.status).toBe(401);
  });

  it("runs the overdue-invoice scanner and notifies company admins once", async () => {
    const res = await auth(A.token).post("/api/v1/automation/scan/overdue-invoices").send({});
    expect(res.status).toBe(200);
    expect(res.body.data.scanned).toBeGreaterThanOrEqual(1);
    const ev = res.body.data.events.find((e: any) => e.entityId === overdueInvoiceId);
    expect(ev).toBeDefined();
    expect(ev.outcome).toBe("notified");
  });

  it("is idempotent: a second same-day scan skips the duplicate event", async () => {
    const res = await auth(A.token).post("/api/v1/automation/scan/overdue-invoices").send({});
    expect(res.status).toBe(200);
    const ev = res.body.data.events.find((e: any) => e.entityId === overdueInvoiceId);
    expect(ev.outcome).toBe("skipped_duplicate");
    const count = await prisma.automationEvent.count({
      where: { companyId: A.companyId, ruleId: "invoice_overdue", entityId: overdueInvoiceId },
    });
    expect(count).toBe(1);
  });

  it("isolates automation events across tenants", async () => {
    const list = await auth(B.token).get("/api/v1/automation/events");
    expect(list.status).toBe(200);
    const items = list.body.data?.items ?? list.body.data;
    expect(Array.isArray(items)).toBe(true);
    expect(items.some((e: any) => e.companyId === A.companyId)).toBe(false);
  });
});
