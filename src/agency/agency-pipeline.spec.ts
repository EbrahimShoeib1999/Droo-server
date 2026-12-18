import "reflect-metadata";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AgencyPipelineService } from "./agency-pipeline.service.js";
import { AgencyPipelineController } from "./agency-pipeline.controller.js";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator.js";

const decimal = (value: string | number) => new Prisma.Decimal(value);

function makePrisma() {
  const prisma: any = {
    lead: { groupBy: jest.fn() },
    crmQuotation: { groupBy: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    crmContract: { groupBy: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn() },
    project: { groupBy: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
    projectMember: { create: jest.fn() },
    departmentTask: { count: jest.fn(), create: jest.fn() },
    invoice: { aggregate: jest.fn(), groupBy: jest.fn(), findMany: jest.fn() },
    customer: { count: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    mktCampaign: { findMany: jest.fn() },
    mktContentItem: { groupBy: jest.fn() },
    mktExpense: { groupBy: jest.fn() },
    taskTimeLog: { findMany: jest.fn() },
    mktTimeEntry: { findMany: jest.fn() },
    companyMembership: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: any) =>
    fn({
      project: { create: jest.fn(async ({ data }: any) => ({ id: "prj-1", ...data })) },
      projectMember: { create: jest.fn() },
      departmentTask: {
        create: jest.fn(async ({ data }: any) => ({ id: `task-${data.title}`, ...data })),
      },
      crmContract: {
        update: jest.fn(async ({ data }: any) => ({
          id: "contract-1",
          title: "Brand launch",
          status: "draft",
          approvalStatus: "approved",
          currency: "SAR",
          ...data,
        })),
      },
    }),
  );
  return prisma;
}

function makeService(prisma: any) {
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  return { service: new AgencyPipelineService(prisma, audit as any), audit };
}

describe("AgencyPipelineService — the funnel", () => {
  beforeEach(() => jest.clearAllMocks());

  it("reads the funnel for one company and reports money in currency units", async () => {
    const prisma = makePrisma();
    prisma.lead.groupBy.mockResolvedValue([
      { status: "NEW", _count: { _all: 4 } },
      { status: "CLOSED_WON", _count: { _all: 2 } },
    ]);
    prisma.crmQuotation.groupBy.mockResolvedValue([
      { status: "draft", _count: { _all: 3 }, _sum: { total: 12000.5 } },
      { status: "sent", _count: { _all: 1 }, _sum: { total: 4000 } },
    ]);
    prisma.crmContract.groupBy.mockResolvedValue([{ status: "active", _count: { _all: 2 } }]);
    prisma.project.groupBy.mockResolvedValue([{ status: "active", _count: { _all: 3 } }]);
    prisma.departmentTask.count.mockResolvedValueOnce(9).mockResolvedValueOnce(2);
    prisma.invoice.aggregate.mockResolvedValue({
      _sum: { grandTotal: 500000, amountPaid: 200000 },
      _count: { _all: 4 },
    });
    prisma.customer.count.mockResolvedValue(6);
    const { service } = makeService(prisma);

    const board = await service.board("company-a", {});

    expect(prisma.lead.groupBy.mock.calls[0][0].where).toMatchObject({ companyId: "company-a" });
    expect(board.stages.leads).toMatchObject({ total: 6, won: 2 });
    expect(board.stages.quotations.openValue).toBe("16000.50");
    expect(board.stages.projects.active).toBe(3);
    expect(board.stages.tasks).toEqual({ open: 9, overdue: 2 });
    expect(board.stages.invoicing).toEqual({
      invoices: 4,
      invoiced: "5000.00",
      collected: "2000.00",
      outstanding: "3000.00",
    });
  });

  it("keeps the client list inside the company and hides deleted clients", async () => {
    const prisma = makePrisma();
    prisma.customer.findMany.mockResolvedValue([]);
    prisma.customer.count.mockResolvedValue(0);
    const { service } = makeService(prisma);

    await service.listClients("company-a", {});

    const where = prisma.customer.findMany.mock.calls[0][0].where;
    expect(where.companyId).toBe("company-a");
    expect(where.deletedAt).toBeNull();
  });

  it("reports what a client was billed and collected", async () => {
    const prisma = makePrisma();
    prisma.customer.findMany.mockResolvedValue([
      { id: "client-1", accountName: "Acme", firstName: null, lastName: null, email: null, phone: null, status: "active", createdAt: new Date() },
    ]);
    prisma.customer.count.mockResolvedValue(1);
    prisma.invoice.groupBy.mockResolvedValue([
      { customerId: "client-1", _sum: { grandTotal: 300000, amountPaid: 100000 } },
    ]);
    const { service } = makeService(prisma);

    const page = await service.listClients("company-a", {});

    expect(page.items[0]).toMatchObject({
      name: "Acme",
      invoiced: "3000.00",
      collected: "1000.00",
      outstanding: "2000.00",
    });
  });

  it("turns an accepted quotation into a contract draft that points back at it", async () => {
    const prisma = makePrisma();
    prisma.crmQuotation.findFirst.mockResolvedValue({
      id: "quo-1",
      companyId: "company-a",
      title: "Brand launch",
      total: 25000,
      currency: "SAR",
      contactId: "client-1",
      dealId: "deal-1",
      approvalStatus: "pending",
      form: { lines: [{ description: "Brand book", quantity: 1, unitPrice: 25000 }] },
    });
    prisma.customer.findFirst.mockResolvedValue({ id: "client-1" });
    prisma.crmContract.findFirst.mockResolvedValue(null);
    prisma.crmQuotation.update.mockImplementation(async ({ data }: any) => ({
      id: "quo-1",
      title: "Brand launch",
      total: 25000,
      currency: "SAR",
      ...data,
    }));
    prisma.crmContract.create.mockImplementation(async ({ data }: any) => ({
      id: "contract-1",
      ...data,
      createdAt: new Date(),
    }));
    const { service, audit } = makeService(prisma);

    const result = await service.acceptQuotation("company-a", "user-a", "quo-1", {});

    const created = prisma.crmContract.create.mock.calls[0][0].data;
    expect(created.form.sourceQuotationId).toBe("quo-1");
    expect(created).toMatchObject({
      companyId: "company-a",
      contactId: "client-1",
      currency: "SAR",
      status: "draft",
      approvalStatus: "pending",
    });
    expect(result.alreadyConverted).toBe(false);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_QUOTATION_ACCEPTED" }),
    );
  });

  it("returns the contract that already came from this quotation instead of writing another", async () => {
    const prisma = makePrisma();
    prisma.crmQuotation.findFirst.mockResolvedValue({
      id: "quo-1",
      companyId: "company-a",
      title: "Brand launch",
      total: 25000,
      currency: "SAR",
      contactId: "client-1",
      approvalStatus: "approved",
      form: {},
    });
    prisma.customer.findFirst.mockResolvedValue({ id: "client-1" });
    prisma.crmContract.findFirst.mockResolvedValue({
      id: "contract-1",
      title: "Brand launch",
      status: "draft",
      approvalStatus: "approved",
      currency: "SAR",
      contactId: "client-1",
      convertedToTasks: false,
      createdAt: new Date(),
    });
    const { service } = makeService(prisma);

    const result = await service.acceptQuotation("company-a", "user-a", "quo-1", {});

    expect(prisma.crmContract.create).not.toHaveBeenCalled();
    expect(result.alreadyConverted).toBe(true);
    expect(result.contract.id).toBe("contract-1");
  });

  it("asks for the client when the quotation has none", async () => {
    const prisma = makePrisma();
    prisma.crmQuotation.findFirst.mockResolvedValue({
      id: "quo-1",
      companyId: "company-a",
      title: "Brand launch",
      total: 100,
      currency: "SAR",
      contactId: null,
      form: {},
    });
    const { service } = makeService(prisma);

    await expect(service.acceptQuotation("company-a", "user-a", "quo-1", {})).rejects.toThrow(
      BadRequestException,
    );
  });

  it("refuses a quotation from another company", async () => {
    const prisma = makePrisma();
    prisma.crmQuotation.findFirst.mockResolvedValue(null);
    const { service } = makeService(prisma);

    await expect(service.acceptQuotation("company-a", "user-a", "quo-x", {})).rejects.toThrow(
      NotFoundException,
    );
  });

  it("will not start delivery on a contract nobody approved", async () => {
    const prisma = makePrisma();
    prisma.crmContract.findFirst.mockResolvedValue({
      id: "contract-1",
      companyId: "company-a",
      title: "Brand launch",
      approvalStatus: "pending",
      currency: "SAR",
      form: {},
    });
    const { service } = makeService(prisma);

    await expect(
      service.launchProject("company-a", "user-a", "contract-1", {}),
    ).rejects.toThrow(BadRequestException);
  });

  it("refuses to launch a second project for the same contract", async () => {
    const prisma = makePrisma();
    prisma.crmContract.findFirst.mockResolvedValue({
      id: "contract-1",
      companyId: "company-a",
      title: "Brand launch",
      approvalStatus: "approved",
      currency: "SAR",
      form: {},
    });
    prisma.project.findFirst.mockResolvedValue({ id: "prj-existing", name: "Brand launch" });
    const { service } = makeService(prisma);

    await expect(
      service.launchProject("company-a", "user-a", "contract-1", {}),
    ).rejects.toThrow(ConflictException);
  });

  it("launches one task per contract line with the contract's own value as budget", async () => {
    const prisma = makePrisma();
    prisma.crmContract.findFirst.mockResolvedValue({
      id: "contract-1",
      companyId: "company-a",
      title: "Brand launch",
      approvalStatus: "approved",
      currency: "SAR",
      contactId: "client-1",
      dealId: null,
      form: {
        vatRate: 15,
        lines: [
          { description: "Brand book", quantity: 1, unitPrice: 10000 },
          { description: "Social launch", quantity: 2, unitPrice: 2500 },
        ],
      },
    });
    prisma.project.findFirst.mockResolvedValue(null);
    prisma.companyMembership.findMany.mockResolvedValue([{ userId: "user-a" }]);
    const { service, audit } = makeService(prisma);

    const result = await service.launchProject("company-a", "user-a", "contract-1", {});

    // 15000 net plus 15% VAT
    expect(result.project.budget).toBe("17250.00");
    expect(result.tasks.map((task) => task.title)).toEqual(["Brand book", "Social launch"]);
    expect(result.contract.convertedToTasks).toBe(true);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_CONTRACT_LAUNCHED" }),
    );
  });

  it("refuses a member who is not in the company", async () => {
    const prisma = makePrisma();
    prisma.crmContract.findFirst.mockResolvedValue({
      id: "contract-1",
      companyId: "company-a",
      title: "Brand launch",
      approvalStatus: "approved",
      currency: "SAR",
      form: { lines: [] },
    });
    prisma.project.findFirst.mockResolvedValue(null);
    prisma.companyMembership.findMany.mockResolvedValue([{ userId: "user-a" }]);
    const { service } = makeService(prisma);

    await expect(
      service.launchProject("company-a", "user-a", "contract-1", { memberIds: ["outsider"] }),
    ).rejects.toThrow(BadRequestException);
  });

  it("shows one client's delivery, billing and logged hours", async () => {
    const prisma = makePrisma();
    prisma.customer.findFirst.mockResolvedValue({
      id: "client-1",
      accountName: "Acme",
      email: "a@acme.test",
      phone: null,
      status: "active",
    });
    prisma.crmContract.findMany.mockResolvedValue([]);
    prisma.project.findMany.mockResolvedValue([{ id: "prj-1", name: "Launch", status: "active", progress: 40 }]);
    prisma.invoice.findMany.mockResolvedValue([
      { id: "inv-1", status: "SENT", grandTotal: 200000, amountPaid: 50000, currency: "SAR", issueDate: new Date() },
      { id: "inv-2", status: "DRAFT", grandTotal: 999900, amountPaid: 0, currency: "SAR", issueDate: new Date() },
    ]);
    prisma.mktCampaign.findMany.mockResolvedValue([]);
    prisma.mktContentItem.groupBy.mockResolvedValue([{ status: "published", _count: { _all: 2 } }]);
    prisma.departmentTask.count.mockResolvedValueOnce(4).mockResolvedValueOnce(1);
    prisma.taskTimeLog.findMany.mockResolvedValue([{ hours: 2, minutes: 30 }]);
    prisma.mktTimeEntry.findMany.mockResolvedValue([{ minutes: 30 }]);
    prisma.mktExpense.groupBy.mockResolvedValue([]);
    const { service } = makeService(prisma);

    const overview = await service.clientOverview("company-a", "client-1");

    // a draft invoice is not money the client was billed
    expect(overview.billing).toMatchObject({
      invoices: 2,
      invoiced: "2000.00",
      collected: "500.00",
      outstanding: "1500.00",
    });
    expect(overview.work).toEqual({ openTasks: 4, overdueTasks: 1, loggedHours: "3.00" });
    expect(overview.content.total).toBe(2);
  });
});

describe("AgencyPipelineController — permission atoms", () => {
  const atoms = (handler: keyof AgencyPipelineController) =>
    Reflect.getMetadata(PERMISSIONS_KEY, AgencyPipelineController.prototype[handler] as any);

  it("reads the funnel with marketing.view and converts with marketing.manage", () => {
    expect(atoms("board")).toEqual(["marketing.view"]);
    expect(atoms("listClients")).toEqual(["marketing.view"]);
    expect(atoms("clientOverview")).toEqual(["marketing.view"]);
    expect(atoms("acceptQuotation")).toEqual(["marketing.manage"]);
    expect(atoms("launchProject")).toEqual(["marketing.manage"]);
  });
});
