import "reflect-metadata";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AgencyRetainersService } from "./agency-retainers.service.js";
import { AgencyRetainersController } from "./agency-retainers.controller.js";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator.js";

const decimal = (value: string | number) => new Prisma.Decimal(value);

function retainerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "ret-1",
    companyId: "company-a",
    code: "RET-0001",
    name: "Social retainer",
    clientId: "client-1",
    contractId: null,
    monthlyAmount: decimal("3500.00"),
    currency: "SAR",
    billingDay: 1,
    startsAt: new Date("2026-01-01T00:00:00.000Z"),
    endsAt: null,
    status: "active",
    autoInvoice: true,
    notes: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

function makePrisma() {
  const prisma: any = {
    mktRetainer: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    mktRetainerRun: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    customer: { findFirst: jest.fn() },
    crmContract: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: any) =>
    fn({
      mktRetainer: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(async ({ data }: any) => ({ id: "ret-new", ...data })),
      },
    }),
  );
  return prisma;
}

function makeService(prisma: any, invoices: any = { create: jest.fn() }) {
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  return { service: new AgencyRetainersService(prisma, audit as any, invoices as any), audit, invoices };
}

describe("AgencyRetainersService — recurring invoices", () => {
  beforeEach(() => jest.clearAllMocks());

  it("invoices the first period in minor units through finance", async () => {
    const prisma = makePrisma();
    prisma.mktRetainer.findFirst.mockResolvedValue(retainerRow());
    prisma.mktRetainerRun.findMany.mockResolvedValue([]);
    prisma.mktRetainerRun.findFirst.mockResolvedValue(null);
    prisma.mktRetainerRun.create.mockImplementation(async ({ data }: any) => ({
      id: "run-1",
      ...data,
      generatedAt: new Date(),
    }));
    prisma.mktRetainerRun.update.mockImplementation(async ({ data }: any) => ({
      id: "run-1",
      retainerId: "ret-1",
      periodStart: new Date("2026-01-01T00:00:00.000Z"),
      periodEnd: new Date("2026-02-01T00:00:00.000Z"),
      amount: decimal("3500.00"),
      currency: "SAR",
      ...data,
    }));
    const invoices = { create: jest.fn().mockResolvedValue({ id: "inv-1" }) };
    const { service, audit } = makeService(prisma, invoices);

    const run = await service.generate("company-a", "user-a", "ret-1", {});

    expect(prisma.mktRetainerRun.create.mock.calls[0][0].data).toMatchObject({
      periodStart: new Date("2026-01-01T00:00:00.000Z"),
      periodEnd: new Date("2026-02-01T00:00:00.000Z"),
      amount: "3500.00",
      status: "pending",
    });
    const invoiceArgs = invoices.create.mock.calls[0];
    expect(invoiceArgs[0]).toMatchObject({ companyId: "company-a", customerId: "client-1", status: "DRAFT" });
    expect(invoiceArgs[1]).toEqual([
      expect.objectContaining({ quantity: 1, unitPrice: 350000 }),
    ]);
    expect(run).toMatchObject({ status: "invoiced", invoiceId: "inv-1", alreadyGenerated: false });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_RETAINER_INVOICED" }),
    );
  });

  it("returns the run that already exists instead of invoicing the period twice", async () => {
    const prisma = makePrisma();
    prisma.mktRetainer.findFirst.mockResolvedValue(retainerRow());
    prisma.mktRetainerRun.findMany.mockResolvedValue([
      { periodStart: new Date("2026-01-01T00:00:00.000Z") },
    ]);
    prisma.mktRetainerRun.findFirst.mockResolvedValue({
      id: "run-2",
      retainerId: "ret-1",
      periodStart: new Date("2026-02-01T00:00:00.000Z"),
      periodEnd: new Date("2026-03-01T00:00:00.000Z"),
      amount: decimal("3500.00"),
      currency: "SAR",
      status: "invoiced",
      invoiceId: "inv-2",
      generatedAt: new Date(),
    });
    const invoices = { create: jest.fn() };
    const { service } = makeService(prisma, invoices);

    const run = await service.generate("company-a", "user-a", "ret-1", {});

    expect(invoices.create).not.toHaveBeenCalled();
    expect(run).toMatchObject({ alreadyGenerated: true, invoiceId: "inv-2" });
    expect(prisma.mktRetainerRun.findFirst.mock.calls[0][0].where).toMatchObject({
      periodStart: new Date("2026-02-01T00:00:00.000Z"),
    });
  });

  it("refuses to invoice a retainer that is paused or ended", async () => {
    const prisma = makePrisma();
    prisma.mktRetainer.findFirst.mockResolvedValue(retainerRow({ status: "paused" }));
    const { service } = makeService(prisma);

    await expect(service.generate("company-a", "user-a", "ret-1", {})).rejects.toThrow(
      BadRequestException,
    );
  });

  it("refuses a period that starts before the retainer does", async () => {
    const prisma = makePrisma();
    prisma.mktRetainer.findFirst.mockResolvedValue(retainerRow());
    prisma.mktRetainerRun.findMany.mockResolvedValue([]);
    const { service } = makeService(prisma);

    await expect(
      service.generate("company-a", "user-a", "ret-1", { periodStart: "2025-12-01" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("refuses a period after the retainer has ended", async () => {
    const prisma = makePrisma();
    prisma.mktRetainer.findFirst.mockResolvedValue(
      retainerRow({ endsAt: new Date("2026-03-31T00:00:00.000Z") }),
    );
    prisma.mktRetainerRun.findMany.mockResolvedValue([]);
    const { service } = makeService(prisma);

    await expect(
      service.generate("company-a", "user-a", "ret-1", { periodStart: "2026-05-01" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("refuses a retainer from another company", async () => {
    const prisma = makePrisma();
    prisma.mktRetainer.findFirst.mockResolvedValue(null);
    const { service } = makeService(prisma);

    await expect(service.get("company-a", "ret-x")).rejects.toThrow(NotFoundException);
  });

  it("rejects a billing day that February cannot honour", async () => {
    const prisma = makePrisma();
    prisma.customer.findFirst.mockResolvedValue({ id: "client-1" });
    const { service } = makeService(prisma);

    await expect(
      service.create("company-a", "user-a", {
        name: "Retainer",
        clientId: "client-1",
        monthlyAmount: 1000,
        billingDay: 31,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("rejects a retainer worth nothing", async () => {
    const prisma = makePrisma();
    prisma.customer.findFirst.mockResolvedValue({ id: "client-1" });
    const { service } = makeService(prisma);

    await expect(
      service.create("company-a", "user-a", {
        name: "Retainer",
        clientId: "client-1",
        monthlyAmount: 0,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("creates an active retainer with a company code", async () => {
    const prisma = makePrisma();
    prisma.customer.findFirst.mockResolvedValue({ id: "client-1" });
    const { service, audit } = makeService(prisma);

    const created = await service.create("company-a", "user-a", {
      name: " Social retainer ",
      clientId: "client-1",
      monthlyAmount: 3500,
      startsAt: "2026-01-01",
    });

    expect(created).toMatchObject({
      code: "RET-0001",
      status: "active",
      monthlyAmount: "3500.00",
      billingDay: 1,
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_RETAINER_CREATED" }),
    );
  });

  it("marks a run paid without touching the invoice", async () => {
    const prisma = makePrisma();
    prisma.mktRetainerRun.findFirst.mockResolvedValue({
      id: "run-1",
      companyId: "company-a",
      status: "invoiced",
      invoiceId: "inv-1",
    });
    prisma.mktRetainerRun.update.mockImplementation(async ({ data }: any) => ({
      id: "run-1",
      retainerId: "ret-1",
      amount: decimal("3500.00"),
      currency: "SAR",
      periodStart: new Date("2026-01-01T00:00:00.000Z"),
      periodEnd: new Date("2026-02-01T00:00:00.000Z"),
      generatedAt: new Date(),
      invoiceId: "inv-1",
      ...data,
    }));
    const { service } = makeService(prisma);

    const run = await service.markRunPaid("company-a", "user-a", "run-1");

    expect(run.status).toBe("paid");
  });

  it("will not void a run that already produced an invoice", async () => {
    const prisma = makePrisma();
    prisma.mktRetainerRun.findFirst.mockResolvedValue({
      id: "run-1",
      companyId: "company-a",
      status: "invoiced",
      invoiceId: "inv-1",
    });
    const { service } = makeService(prisma);

    await expect(service.voidRun("company-a", "user-a", "run-1")).rejects.toThrow(
      ConflictException,
    );
  });

  it("sums the active retainers into a monthly forecast", async () => {
    const prisma = makePrisma();
    prisma.mktRetainer.findMany.mockResolvedValue([
      retainerRow({ id: "ret-1", monthlyAmount: decimal("3500.00") }),
      retainerRow({ id: "ret-2", monthlyAmount: decimal("1500.50") }),
    ]);
    const { service } = makeService(prisma);

    const forecast = await service.forecast("company-a");

    expect(forecast.total).toBe(2);
    expect(forecast.monthlyTotal).toBe("5000.50");
  });
});

describe("AgencyRetainersController — permission atoms", () => {
  const atoms = (handler: keyof AgencyRetainersController) =>
    Reflect.getMetadata(PERMISSIONS_KEY, AgencyRetainersController.prototype[handler] as any);

  it("gates invoicing behind marketing.manage and voiding behind marketing.delete", () => {
    expect(atoms("list")).toEqual(["marketing.view"]);
    expect(atoms("generate")).toEqual(["marketing.manage"]);
    expect(atoms("markPaid")).toEqual(["marketing.manage"]);
    expect(atoms("voidRun")).toEqual(["marketing.delete"]);
  });
});
