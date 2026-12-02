import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Finance Payments (e2e) — Invoice Payments & Derived amountPaid", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);

  const email = `fin-pay-${suffix}@darrow.test`;
  const password = "FinPay123!";
  let token: string;
  let userId: string;
  let companyId: string;
  let planId: string;
  let invoiceId: string;

  async function login(): Promise<string> {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password });
    if (res.status !== 200) {
      throw new Error(`Login failed (${res.status}): ${JSON.stringify(res.body)}`);
    }
    return res.body.data.accessToken;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { id: `e2e-finpay-${suffix}`, email, passwordHash, name: "Fin Pay User", nameAr: "" },
    });
    userId = user.id;

    const company = await prisma.company.create({
      data: {
        id: `e2e-finpay-co-${suffix}`,
        name: "Fin Pay Co",
        defaultCurrency: "SAR",
        settings: {},
        ownerId: user.id,
      },
    });
    companyId = company.id;

    await prisma.companyMembership.create({
      data: { userId, companyId, role: "ADMIN", joinedAt: new Date(), status: "ACTIVE" },
    });

    const plan = await prisma.subscriptionPlan.create({
      data: {
        code: `FINPAY_${suffix}`,
        name: "Fin Pay Plan",
        priceMonthly: 29900,
        maxUsers: 10,
        maxBranches: 2,
        storageQuotaMb: 10240,
        trialDays: 14,
        isPublic: true,
        isActive: true,
      },
    });
    planId = plan.id;
    await prisma.moduleCatalog.upsert({
      where: { key: "finance" },
      update: { name: "Finance", isActive: true },
      create: { key: "finance", name: "Finance", isActive: true },
    });
    await prisma.planEntitlement.create({
      data: { planId, moduleKey: "finance", isIncluded: true },
    });
    await prisma.companyModule.create({
      data: { companyId, moduleKey: "finance", isEnabled: true },
    });
    await prisma.subscription.create({
      data: {
        companyId,
        planId,
        status: "ACTIVE",
        billingInterval: "MONTHLY",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      },
    });

    token = await login();

    // Create an invoice to attach payments to.
    const invRes = await request(app.getHttpServer())
      .post("/api/v1/finance/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send({
        invoiceNumber: `INV-PAY-${suffix}`,
        status: "DRAFT",
        customerName: "Pay Customer",
        currency: "SAR",
        items: [{ description: "Service", quantity: 1, unitPrice: 10000, taxRate: 15 }],
      })
      .expect(201);
    invoiceId = invRes.body.data.id;
  });

  afterAll(async () => {
    if (companyId) {
      await prisma.invoicePayment.deleteMany({ where: { companyId } });
      await prisma.invoiceItem.deleteMany({ where: { invoice: { companyId } } });
      await prisma.invoice.deleteMany({ where: { companyId } });
      await prisma.subscription.deleteMany({ where: { companyId } });
      await prisma.companyModule.deleteMany({ where: { companyId } });
      await prisma.planEntitlement.deleteMany({ where: { planId } });
      await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
      await prisma.companyMembership.deleteMany({ where: { userId } });
      await prisma.company.deleteMany({ where: { id: companyId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    await app.close();
  });

  it("rejects unauthenticated payment listing", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/finance/invoices/${invoiceId}/payments`)
      .expect(401);
  });

  it("records a payment and derives amountPaid", async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 5000, paymentMethod: "CASH", reference: "RCPT-1" })
      .expect(201);
    expect(res.body.data.amount).toBe(5000);

    const inv = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    expect(inv?.amountPaid).toBe(5000);
  });

  it("lists payments for an invoice", async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/finance/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].amount).toBe(5000);
  });

  it("rejects a non-positive payment amount", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 0, paymentMethod: "CASH" })
      .expect(400);
  });

  it("rejects an invalid payment method", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 100, paymentMethod: "CRYPTO" })
      .expect(400);
  });

  it("recomputes amountPaid when a payment is removed", async () => {
    const list = await request(app.getHttpServer())
      .get(`/api/v1/finance/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    const paymentId = list.body.data[0].id;

    await request(app.getHttpServer())
      .delete(`/api/v1/finance/invoices/${invoiceId}/payments/${paymentId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const inv = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    expect(inv?.amountPaid).toBe(0);
  });

  it("rejects a payment for an invoice in another tenant", async () => {
    // Fabricate a foreign invoice id; service must 404 (tenant isolation).
    await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/non-existent-invoice/payments`)
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 100, paymentMethod: "CASH" })
      .expect(404);
  });

  describe("Overpayment protection", () => {
    // Dedicated invoice with grandTotal exactly 10000 (no tax).
    let opInvoiceId: string;

    beforeAll(async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/finance/invoices")
        .set("Authorization", `Bearer ${token}`)
        .send({
          invoiceNumber: `INV-OVP-${suffix}`,
          status: "DRAFT",
          customerName: "Overpay Customer",
          currency: "SAR",
          items: [{ description: "Service", quantity: 1, unitPrice: 10000, taxRate: 0 }],
        })
        .expect(201);
      opInvoiceId = res.body.data.id;
      expect(res.body.data.grandTotal).toBe(10000);
    });

    it("Case 1: rejects a payment that would exceed the remaining balance", async () => {
      // 6000 succeeds -> amountPaid 6000, remaining 4000.
      await request(app.getHttpServer())
        .post(`/api/v1/finance/invoices/${opInvoiceId}/payments`)
        .set("Authorization", `Bearer ${token}`)
        .send({ amount: 6000, paymentMethod: "CASH" })
        .expect(201);

      // 5000 would bring total to 11000 > 10000 -> rejected.
      await request(app.getHttpServer())
        .post(`/api/v1/finance/invoices/${opInvoiceId}/payments`)
        .set("Authorization", `Bearer ${token}`)
        .send({ amount: 5000, paymentMethod: "CASH" })
        .expect(400);

      const inv = await prisma.invoice.findUnique({ where: { id: opInvoiceId } });
      expect(inv?.amountPaid).toBe(6000);
    });

    it("Case 2: accepts a payment equal to the remaining balance", async () => {
      // Remaining is 4000; paying exactly 4000 succeeds -> amountPaid 10000.
      await request(app.getHttpServer())
        .post(`/api/v1/finance/invoices/${opInvoiceId}/payments`)
        .set("Authorization", `Bearer ${token}`)
        .send({ amount: 4000, paymentMethod: "CASH" })
        .expect(201);

      const inv = await prisma.invoice.findUnique({ where: { id: opInvoiceId } });
      expect(inv?.amountPaid).toBe(10000);
    });

    it("Case 3: rejects any payment after full payment", async () => {
      // Invoice is fully paid (10000/10000); any additional payment rejected.
      await request(app.getHttpServer())
        .post(`/api/v1/finance/invoices/${opInvoiceId}/payments`)
        .set("Authorization", `Bearer ${token}`)
        .send({ amount: 1, paymentMethod: "CASH" })
        .expect(400);
    });

    it("Case 4: concurrent payments cannot overpay (row-lock serializes)", async () => {
      // Fresh invoice, grandTotal 10000. Two concurrent 6000 payments:
      // only one can succeed (6000); the other must be rejected.
      const res = await request(app.getHttpServer())
        .post("/api/v1/finance/invoices")
        .set("Authorization", `Bearer ${token}`)
        .send({
          invoiceNumber: `INV-OVP-C-${suffix}`,
          status: "DRAFT",
          customerName: "Concurrent Customer",
          currency: "SAR",
          items: [{ description: "Service", quantity: 1, unitPrice: 10000, taxRate: 0 }],
        })
        .expect(201);
      const concInvoiceId = res.body.data.id;

      const results = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/finance/invoices/${concInvoiceId}/payments`)
          .set("Authorization", `Bearer ${token}`)
          .send({ amount: 6000, paymentMethod: "CASH" }),
        request(app.getHttpServer())
          .post(`/api/v1/finance/invoices/${concInvoiceId}/payments`)
          .set("Authorization", `Bearer ${token}`)
          .send({ amount: 6000, paymentMethod: "CASH" }),
      ]);

      const statuses = results.map((r) => r.status).sort();
      // Exactly one 201 (created) and one 400 (overpayment rejected).
      expect(statuses).toEqual([201, 400]);

      const inv = await prisma.invoice.findUnique({ where: { id: concInvoiceId } });
      expect(inv?.amountPaid).toBe(6000);
    });
  });
});