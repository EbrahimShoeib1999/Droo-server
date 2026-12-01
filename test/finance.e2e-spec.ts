import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Finance (e2e) — Invoices", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);

  const email = `finance-e2e-${suffix}@darrow.test`;
  const password = "FinanceE2E123!";
  let token: string;
  let userId: string;
  let companyId: string;
  let planId: string;

  async function login(email: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password });
    if (response.status !== 200) {
      throw new Error(`Login failed (${response.status}): ${JSON.stringify(response.body)}`);
    }
    return response.body.data.accessToken;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        id: `e2e-finance-${suffix}`,
        email,
        passwordHash,
        name: "Finance E2E User",
        nameAr: "",
      },
    });
    userId = user.id;

    const company = await prisma.company.create({
      data: {
        id: `e2e-finance-co-${suffix}`,
        name: "Finance E2E Co",
        defaultCurrency: "SAR",
        settings: {},
        ownerId: user.id,
      },
    });
    companyId = company.id;

    await prisma.companyMembership.create({
      data: {
        userId: user.id,
        companyId: company.id,
        role: "ADMIN",
        joinedAt: new Date(),
        status: "ACTIVE",
      },
    });

    const plan = await prisma.subscriptionPlan.create({
      data: {
        code: `FINANCE_TEST_${suffix}`,
        name: "Finance Test Plan",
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
      data: {
        planId: plan.id,
        moduleKey: "finance",
        isIncluded: true,
      },
    });
    await prisma.companyModule.create({
      data: {
        companyId: company.id,
        moduleKey: "finance",
        isEnabled: true,
      },
    });
    await prisma.subscription.create({
      data: {
        companyId: company.id,
        planId: plan.id,
        status: "ACTIVE",
        billingInterval: "MONTHLY",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      },
    });

    token = await login(email);
  });

  afterAll(async () => {
    await prisma.invoiceItem.deleteMany({ where: { invoice: { companyId } } });
    await prisma.invoice.deleteMany({ where: { companyId } });
    await prisma.subscription.deleteMany({ where: { companyId } });
    await prisma.companyModule.deleteMany({ where: { companyId } });
    await prisma.planEntitlement.deleteMany({ where: { planId } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    await prisma.companyMembership.deleteMany({ where: { userId } });
    await prisma.company.deleteMany({ where: { id: companyId } });
    await prisma.user.deleteMany({ where: { email } });
    await app?.close();
  });

  it("rejects unauthenticated requests to /finance/invoices", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/finance/invoices")
      .expect(401);
  });

  it("creates an invoice", async () => {
    const issueDate = new Date();
    const dueDate = new Date(Date.now() + 30 * 86400000);
    const response = await request(app.getHttpServer())
      .post("/api/v1/finance/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send({
        invoiceNumber: `INV-${suffix}-001`,
        status: "DRAFT",
        customerName: "Test Customer",
        issueDate: issueDate.toISOString(),
        dueDate: dueDate.toISOString(),
        subTotal: 10000,
        totalTax: 1500,
        totalDiscount: 0,
        grandTotal: 11500,
        currency: "SAR",
        notes: "Test invoice",
        items: [
          { description: "Consulting services", quantity: 1, unitPrice: 10000, taxRate: 15 },
        ],
      })
      .expect(201);

    const invoice = response.body.data;
    expect(invoice.invoiceNumber).toBe(`INV-${suffix}-001`);
    expect(invoice.status).toBe("DRAFT");
    expect(invoice.grandTotal).toBe(11500);
    expect(invoice.items).toHaveLength(1);
    expect(invoice.items[0].description).toBe("Consulting services");
    expect(invoice.companyId).toBe(companyId);

    const persisted = await prisma.invoice.findUnique({ where: { id: invoice.id }, include: { items: true } });
    expect(persisted).not.toBeNull();
    expect(persisted?.invoiceNumber).toBe(`INV-${suffix}-001`);
    expect(persisted?.items).toHaveLength(1);
  });

  it("lists invoices for company", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/finance/invoices")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const invoices = response.body.data;
    expect(Array.isArray(invoices)).toBe(true);
    expect(invoices.length).toBeGreaterThan(0);
    const inv = invoices.find((i: any) => i.invoiceNumber === `INV-${suffix}-001`);
    expect(inv).toBeDefined();
  });

  it("gets invoice by ID", async () => {
    const dbInvoice = await prisma.invoice.findFirst({ where: { companyId } });
    expect(dbInvoice).not.toBeNull();
    const response = await request(app.getHttpServer())
      .get(`/api/v1/finance/invoices/${dbInvoice!.id}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const invoice = response.body.data;
    expect(invoice.id).toBe(dbInvoice!.id);
    expect(invoice.invoiceNumber).toBe(`INV-${suffix}-001`);
    expect(invoice.items).toHaveLength(1);
    expect(invoice.customer).toBeDefined();
  });

  it("updates an invoice", async () => {
    const dbInvoice = await prisma.invoice.findFirst({ where: { companyId } });
    expect(dbInvoice).not.toBeNull();
    const response = await request(app.getHttpServer())
      .put(`/api/v1/finance/invoices/${dbInvoice!.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        status: "SENT",
        notes: "Updated notes",
      })
      .expect(200);

    const invoice = response.body.data;
    expect(invoice.status).toBe("SENT");
    expect(invoice.notes).toBe("Updated notes");

    const persisted = await prisma.invoice.findUnique({ where: { id: dbInvoice!.id } });
    expect(persisted?.status).toBe("SENT");
    expect(persisted?.notes).toBe("Updated notes");
  });

  it("soft deletes an invoice", async () => {
    const dbInvoice = await prisma.invoice.findFirst({ where: { companyId } });
    expect(dbInvoice).not.toBeNull();
    const response = await request(app.getHttpServer())
      .delete(`/api/v1/finance/invoices/${dbInvoice!.id}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const invoice = response.body.data;
    expect(invoice.deletedAt).not.toBeNull();

    const persisted = await prisma.invoice.findUnique({ where: { id: dbInvoice!.id } });
    expect(persisted?.deletedAt).not.toBeNull();

    const listRes = await request(app.getHttpServer())
      .get("/api/v1/finance/invoices")
      .set("Authorization", `Bearer ${token}`);
    const invoices = listRes.body.data;
    expect(invoices.find((i: any) => i.id === dbInvoice!.id)).toBeUndefined();
  });

  it("rejects creating invoice with duplicate number", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/finance/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send({
        invoiceNumber: `INV-${suffix}-001`,
        customerName: "Duplicate",
        subTotal: 5000,
        grandTotal: 5000,
      })
      .expect(400);
  });
});
