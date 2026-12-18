import "reflect-metadata";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AgencyService } from "./agency.service.js";
import { AgencyController } from "./agency.controller.js";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator.js";

const decimal = (value: string | number) => new Prisma.Decimal(value);

function campaignRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "cmp-1",
    companyId: "company-a",
    code: "CMP-0001",
    name: "Launch",
    objective: null,
    clientId: "client-1",
    contractId: null,
    channels: [],
    ownerUserId: "user-a",
    startDate: null,
    endDate: null,
    status: "active",
    budgetAmount: decimal("1000.00"),
    currency: "SAR",
    budgetRevisions: [],
    statusHistory: [],
    notes: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
  };
}

function makePrisma() {
  const prisma: any = {
    mktCampaign: {
      findMany: jest.fn(),
      count: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
    mktExpense: {
      groupBy: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    mktDeliverable: {
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    mktCampaignResult: { upsert: jest.fn(), findMany: jest.fn() },
    customer: { findFirst: jest.fn() },
    crmContract: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: any) =>
    fn({
      mktCampaign: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(async ({ data }: any) => ({ id: "cmp-new", ...data })),
      },
    }),
  );
  return prisma;
}

function makeService(prisma: any) {
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  return { service: new AgencyService(prisma, audit as any), audit };
}

describe("AgencyService — campaigns, spend and results", () => {
  beforeEach(() => jest.clearAllMocks());

  it("scopes the list to the company and hides archived campaigns by default", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findMany.mockResolvedValue([]);
    prisma.mktCampaign.count.mockResolvedValue(0);
    const { service } = makeService(prisma);

    await service.listCampaigns("company-a", {});

    const args = prisma.mktCampaign.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ companyId: "company-a", status: { not: "archived" } });
    expect(prisma.mktCampaign.count).toHaveBeenCalledWith({
      where: { companyId: "company-a", status: { not: "archived" } },
    });
  });

  it("keeps archived campaigns out of the count as well when a status is asked for", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findMany.mockResolvedValue([]);
    prisma.mktCampaign.count.mockResolvedValue(0);
    const { service } = makeService(prisma);

    await service.listCampaigns("company-a", { status: "archived" });

    expect(prisma.mktCampaign.findMany.mock.calls[0][0].where).toEqual({
      companyId: "company-a",
      status: "archived",
    });
  });

  it("returns spend and remaining as decimal strings, ignoring voided expenses", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findMany.mockResolvedValue([campaignRow()]);
    prisma.mktCampaign.count.mockResolvedValue(1);
    prisma.mktExpense.groupBy.mockResolvedValue([
      { campaignId: "cmp-1", _sum: { amount: decimal("250.50") } },
    ]);
    const { service } = makeService(prisma);

    const page = await service.listCampaigns("company-a", {});

    expect(prisma.mktExpense.groupBy.mock.calls[0][0].where).toEqual({
      companyId: "company-a",
      campaignId: { in: ["cmp-1"] },
      status: { not: "void" },
    });
    expect(page.items[0].budgetAmount).toBe("1000.00");
    expect(page.items[0].spend).toBe("250.50");
    expect(page.items[0].remaining).toBe("749.50");
    expect(page).toMatchObject({ total: 1, page: 1, limit: 20 });
  });

  it("does not read expenses for an empty page", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findMany.mockResolvedValue([]);
    prisma.mktCampaign.count.mockResolvedValue(0);
    const { service } = makeService(prisma);

    await service.listCampaigns("company-a", {});

    expect(prisma.mktExpense.groupBy).not.toHaveBeenCalled();
  });

  it("refuses a campaign from another company", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findFirst.mockResolvedValue(null);
    const { service } = makeService(prisma);

    await expect(service.getCampaign("company-a", "cmp-x")).rejects.toThrow(NotFoundException);
    expect(prisma.mktCampaign.findFirst.mock.calls[0][0].where).toEqual({
      id: "cmp-x",
      companyId: "company-a",
    });
  });

  it("counts only live expenses in a campaign's spend", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findFirst.mockResolvedValue(
      campaignRow({
        expenses: [
          { id: "e1", amount: decimal("100.00"), status: "recorded", currency: "SAR" },
          { id: "e2", amount: decimal("50.00"), status: "void", currency: "SAR" },
        ],
        deliverables: [],
        results: [{ id: "r1", metric: "clicks", value: decimal("40"), periodStart: new Date() }],
      }),
    );
    const { service } = makeService(prisma);

    const campaign = await service.getCampaign("company-a", "cmp-1");

    expect(campaign.spend).toBe("100.00");
    expect(campaign.remaining).toBe("900.00");
    expect(campaign.budgetUsedPercent).toBe("10.00");
    expect(campaign.metrics.clicks).toBe("40.00");
    // no impressions were entered, so there is no click-through rate to report
    expect(campaign.performance.ctrPercent).toBeNull();
  });

  it("proposes a budget revision without moving the budget", async () => {
    const prisma = makePrisma();
    const campaign = campaignRow();
    prisma.mktCampaign.findFirst.mockResolvedValue(campaign);
    prisma.mktCampaign.update.mockImplementation(async ({ data }: any) => ({ ...campaign, ...data }));
    const { service, audit } = makeService(prisma);

    const result = await service.proposeBudgetRevision(
      "company-a",
      "user-a",
      "cmp-1",
      1500,
      "extra media",
    );

    const update = prisma.mktCampaign.update.mock.calls[0][0];
    expect(update.data.budgetAmount).toBeUndefined();
    expect(result.revision).toMatchObject({
      state: "pending",
      previousAmount: "1000.00",
      newAmount: "1500.00",
      reason: "extra media",
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_BUDGET_REVISION_PROPOSED" }),
    );
  });

  it("applies the new amount only when the revision is approved", async () => {
    const prisma = makePrisma();
    const proposed = {
      id: "rev-1",
      previousAmount: "1000.00",
      newAmount: "1500.00",
      reason: "extra media",
      state: "pending",
      proposedBy: "user-a",
    };
    prisma.mktCampaign.findFirst.mockResolvedValue(
      campaignRow({ budgetRevisions: [proposed] }),
    );
    prisma.mktCampaign.update.mockImplementation(async ({ data }: any) => ({
      ...campaignRow(),
      ...data,
    }));
    const { service, audit } = makeService(prisma);

    const result = await service.decideBudgetRevision(
      "company-a",
      "user-b",
      "cmp-1",
      "rev-1",
      "approved",
    );

    expect(prisma.mktCampaign.update.mock.calls[0][0].data.budgetAmount).toBe("1500.00");
    expect(result.revision.state).toBe("approved");
    expect(result.revision.selfApproved).toBe(false);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_BUDGET_REVISION_APPROVED" }),
    );
  });

  it("records a self-approved revision as such instead of hiding it", async () => {
    const prisma = makePrisma();
    const proposed = {
      id: "rev-1",
      previousAmount: "1000.00",
      newAmount: "1200.00",
      reason: "scope grew",
      state: "pending",
      proposedBy: "user-a",
    };
    prisma.mktCampaign.findFirst.mockResolvedValue(
      campaignRow({ budgetRevisions: [proposed] }),
    );
    prisma.mktCampaign.update.mockImplementation(async ({ data }: any) => ({
      ...campaignRow(),
      ...data,
    }));
    const { service } = makeService(prisma);

    const result = await service.decideBudgetRevision(
      "company-a",
      "user-a",
      "cmp-1",
      "rev-1",
      "approved",
    );

    expect(result.revision.selfApproved).toBe(true);
  });

  it("leaves the budget untouched when a revision is rejected", async () => {
    const prisma = makePrisma();
    const proposed = {
      id: "rev-1",
      previousAmount: "1000.00",
      newAmount: "9000.00",
      reason: "unclear",
      state: "pending",
      proposedBy: "user-a",
    };
    prisma.mktCampaign.findFirst.mockResolvedValue(
      campaignRow({ budgetRevisions: [proposed] }),
    );
    prisma.mktCampaign.update.mockImplementation(async ({ data }: any) => ({
      ...campaignRow(),
      ...data,
    }));
    const { service } = makeService(prisma);

    const result = await service.decideBudgetRevision(
      "company-a",
      "user-b",
      "cmp-1",
      "rev-1",
      "rejected",
      "not this quarter",
    );

    expect(prisma.mktCampaign.update.mock.calls[0][0].data.budgetAmount).toBeUndefined();
    expect(result.revision.state).toBe("rejected");
  });

  it("refuses to decide the same revision twice", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findFirst.mockResolvedValue(
      campaignRow({
        budgetRevisions: [{ id: "rev-1", state: "approved", newAmount: "1200.00" }],
      }),
    );
    const { service } = makeService(prisma);

    await expect(
      service.decideBudgetRevision("company-a", "user-b", "cmp-1", "rev-1", "approved"),
    ).rejects.toThrow(ConflictException);
  });

  it("refuses an unknown revision", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findFirst.mockResolvedValue(campaignRow());
    const { service } = makeService(prisma);

    await expect(
      service.decideBudgetRevision("company-a", "user-b", "cmp-1", "nope", "approved"),
    ).rejects.toThrow(NotFoundException);
  });

  it("refuses a budget change through the plain update route", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findFirst.mockResolvedValue(campaignRow());
    const { service } = makeService(prisma);

    await expect(
      service.updateCampaign("company-a", "user-a", "cmp-1", { budgetAmount: 5000 }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.updateCampaign("company-a", "user-a", "cmp-1", { status: "completed" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("requires a client and a non-negative budget when creating", async () => {
    const prisma = makePrisma();
    const { service } = makeService(prisma);

    await expect(
      service.createCampaign("company-a", "user-a", { name: "Launch" }),
    ).rejects.toThrow(BadRequestException);

    prisma.customer.findFirst.mockResolvedValue({ id: "client-1" });
    await expect(
      service.createCampaign("company-a", "user-a", {
        name: "Launch",
        clientId: "client-1",
        budgetAmount: -1,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("creates a draft campaign with a company code and an opening history entry", async () => {
    const prisma = makePrisma();
    prisma.customer.findFirst.mockResolvedValue({ id: "client-1" });
    const { service, audit } = makeService(prisma);

    const created = await service.createCampaign("company-a", "user-a", {
      name: " Launch ",
      clientId: "client-1",
      budgetAmount: 1000,
    });

    expect(created).toMatchObject({ code: "CMP-0001", status: "draft", budgetAmount: "1000.00" });
    expect((created as any).statusHistory).toHaveLength(1);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_CAMPAIGN_CREATED" }),
    );
  });

  it("refuses a client from another company when creating a campaign", async () => {
    const prisma = makePrisma();
    prisma.customer.findFirst.mockResolvedValue(null);
    const { service } = makeService(prisma);

    await expect(
      service.createCampaign("company-a", "user-a", { name: "Launch", clientId: "client-x" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("replaces a metric for the same period instead of counting it twice", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findFirst.mockResolvedValue(campaignRow());
    prisma.mktCampaignResult.upsert.mockImplementation(async ({ create }: any) => ({
      id: "res-1",
      ...create,
    }));
    const { service } = makeService(prisma);

    const periodStart = "2026-02-01T00:00:00.000Z";
    await service.recordResult("company-a", "user-a", "cmp-1", {
      metric: "clicks",
      value: 120,
      periodStart,
      periodEnd: "2026-03-01T00:00:00.000Z",
    });

    const args = prisma.mktCampaignResult.upsert.mock.calls[0][0];
    expect(args.where).toEqual({
      campaignId_metric_periodStart: {
        campaignId: "cmp-1",
        metric: "clicks",
        periodStart: new Date(periodStart),
      },
    });
    expect(args.create.value).toBe("120.00");
  });

  it("refuses a metric it does not know", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findFirst.mockResolvedValue(campaignRow());
    const { service } = makeService(prisma);

    await expect(
      service.recordResult("company-a", "user-a", "cmp-1", {
        metric: "bounce_rate",
        value: 1,
        periodStart: "2026-02-01T00:00:00.000Z",
        periodEnd: "2026-03-01T00:00:00.000Z",
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("refuses a result period that ends before it starts", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findFirst.mockResolvedValue(campaignRow());
    const { service } = makeService(prisma);

    await expect(
      service.recordResult("company-a", "user-a", "cmp-1", {
        metric: "clicks",
        value: 1,
        periodStart: "2026-03-01T00:00:00.000Z",
        periodEnd: "2026-02-01T00:00:00.000Z",
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("voids an expense once and keeps the row", async () => {
    const prisma = makePrisma();
    prisma.mktExpense.findFirst.mockResolvedValue({
      id: "exp-1",
      companyId: "company-a",
      campaignId: "cmp-1",
      amount: decimal("75.00"),
      status: "recorded",
      currency: "SAR",
    });
    prisma.mktExpense.update.mockResolvedValue({
      id: "exp-1",
      campaignId: "cmp-1",
      amount: decimal("75.00"),
      status: "void",
      currency: "SAR",
    });
    const { service, audit } = makeService(prisma);

    const voided = await service.voidExpense("company-a", "user-a", "cmp-1", "exp-1", "duplicate");

    expect(voided.status).toBe("void");
    expect(prisma.mktExpense.update).toHaveBeenCalledWith({
      where: { id: "exp-1" },
      data: { status: "void" },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_EXPENSE_VOIDED" }),
    );
  });

  it("archives a campaign through the transition it already allows", async () => {
    const prisma = makePrisma();
    prisma.mktCampaign.findFirst.mockResolvedValue(campaignRow({ status: "active" }));
    prisma.mktCampaign.update.mockImplementation(async ({ data }: any) => ({
      ...campaignRow(),
      ...data,
    }));
    const { service } = makeService(prisma);

    const archived = await service.archiveCampaign("company-a", "user-a", "cmp-1");

    expect(archived.status).toBe("archived");
  });
});

describe("AgencyController — permission atoms", () => {
  const atoms = (handler: keyof AgencyController) =>
    Reflect.getMetadata(PERMISSIONS_KEY, AgencyController.prototype[handler] as any);

  it("reads with marketing.view", () => {
    expect(atoms("listCampaigns")).toEqual(["marketing.view"]);
    expect(atoms("getCampaign")).toEqual(["marketing.view"]);
  });

  it("writes with marketing.manage", () => {
    expect(atoms("createCampaign")).toEqual(["marketing.manage"]);
    expect(atoms("updateCampaign")).toEqual(["marketing.manage"]);
    expect(atoms("transitionCampaign")).toEqual(["marketing.manage"]);
    expect(atoms("proposeBudgetRevision")).toEqual(["marketing.manage"]);
    expect(atoms("decideBudgetRevision")).toEqual(["marketing.manage"]);
    expect(atoms("recordResult")).toEqual(["marketing.manage"]);
  });

  it("archives with marketing.delete", () => {
    expect(atoms("archiveCampaign")).toEqual(["marketing.delete"]);
    expect(atoms("voidExpense")).toEqual(["marketing.delete"]);
    expect(atoms("archiveDeliverable")).toEqual(["marketing.delete"]);
  });
});
