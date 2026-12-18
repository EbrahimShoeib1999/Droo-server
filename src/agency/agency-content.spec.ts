import "reflect-metadata";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { AgencyContentService } from "./agency-content.service.js";
import { AgencyContentController } from "./agency-content.controller.js";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator.js";

function contentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "cnt-1",
    companyId: "company-a",
    code: "CNT-0001",
    title: "Ramadan reel",
    titleAr: null,
    clientId: "client-1",
    campaignId: null,
    projectId: null,
    kind: "reel",
    channel: "instagram",
    status: "drafting",
    brief: null,
    assigneeId: "user-a",
    dueAt: new Date("2026-02-10T09:00:00.000Z"),
    scheduledAt: null,
    publishedAt: null,
    archived: false,
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    updatedAt: new Date("2026-02-01T00:00:00.000Z"),
    ...overrides,
  };
}

function makePrisma() {
  const prisma: any = {
    mktContentItem: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    mktContentVersion: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn() },
    mktApproval: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn() },
    mktApprovalComment: { create: jest.fn() },
    customer: { findFirst: jest.fn() },
    mktCampaign: { findFirst: jest.fn() },
    project: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: any) =>
    fn({
      mktContentItem: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(async ({ data }: any) => ({ id: "cnt-new", ...data })),
      },
      mktContentVersion: {
        findFirst: jest.fn().mockResolvedValue({ version: 2 }),
        create: jest.fn(async ({ data }: any) => ({ id: "ver-new", ...data })),
      },
    }),
  );
  return prisma;
}

function makeService(prisma: any) {
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  return { service: new AgencyContentService(prisma, audit as any), audit };
}

describe("AgencyContentService — versions and client approvals", () => {
  beforeEach(() => jest.clearAllMocks());

  it("numbers a new version after the latest one", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findFirst.mockResolvedValue(contentRow());
    const { service, audit } = makeService(prisma);

    const version = await service.addVersion("company-a", "user-a", "cnt-1", {
      body: "First cut with the new voice over",
    });

    expect(version.version).toBe(3);
    expect(version.body).toBe("First cut with the new voice over");
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_CONTENT_VERSION_CREATED" }),
    );
  });

  it("refuses a version with neither text nor media", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findFirst.mockResolvedValue(contentRow());
    const { service } = makeService(prisma);

    await expect(service.addVersion("company-a", "user-a", "cnt-1", {})).rejects.toThrow(
      BadRequestException,
    );
  });

  it("refuses a content item from another company", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findFirst.mockResolvedValue(null);
    const { service } = makeService(prisma);

    await expect(
      service.addVersion("company-a", "user-a", "cnt-x", { body: "text" }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.mktContentItem.findFirst.mock.calls[0][0].where).toEqual({
      id: "cnt-x",
      companyId: "company-a",
    });
  });

  it("will not ask for approval before a version exists", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findFirst.mockResolvedValue(contentRow());
    prisma.mktContentVersion.findFirst.mockResolvedValue(null);
    const { service } = makeService(prisma);

    await expect(
      service.requestApproval("company-a", "user-a", "cnt-1", {}),
    ).rejects.toThrow(BadRequestException);
  });

  it("attaches the approval to the latest version and moves the item to review", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findFirst.mockResolvedValue(contentRow());
    prisma.mktContentVersion.findFirst.mockResolvedValue({ id: "ver-3", version: 3 });
    prisma.mktApproval.findFirst.mockResolvedValue(null);
    prisma.mktApproval.create.mockImplementation(async ({ data }: any) => ({
      id: "apr-1",
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    prisma.mktContentItem.update.mockImplementation(async ({ data }: any) => ({
      ...contentRow(),
      ...data,
    }));
    const { service, audit } = makeService(prisma);

    const approval = await service.requestApproval("company-a", "user-a", "cnt-1", {});

    expect(approval.versionId).toBe("ver-3");
    expect(approval.status).toBe("pending");
    expect(prisma.mktContentItem.update).toHaveBeenCalledWith({
      where: { id: "cnt-1" },
      data: { status: "review" },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_APPROVAL_REQUESTED" }),
    );
  });

  it("refuses a second open approval on the same item", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findFirst.mockResolvedValue(contentRow());
    prisma.mktContentVersion.findFirst.mockResolvedValue({ id: "ver-3", version: 3 });
    prisma.mktApproval.findFirst.mockResolvedValue({ id: "apr-open", status: "pending" });
    const { service } = makeService(prisma);

    await expect(
      service.requestApproval("company-a", "user-a", "cnt-1", {}),
    ).rejects.toThrow(ConflictException);
  });

  it("moves the content with an approved decision", async () => {
    const prisma = makePrisma();
    prisma.mktApproval.findFirst.mockResolvedValue({
      id: "apr-1",
      companyId: "company-a",
      contentItemId: "cnt-1",
      status: "pending",
    });
    prisma.mktApproval.update.mockImplementation(async ({ data }: any) => ({
      id: "apr-1",
      contentItemId: "cnt-1",
      ...data,
    }));
    prisma.mktContentItem.update.mockImplementation(async ({ data }: any) => ({
      ...contentRow(),
      ...data,
    }));
    const { service, audit } = makeService(prisma);

    const result = await service.decideApproval("company-a", "user-a", "apr-1", "approved", "go");

    expect(result.status).toBe("approved");
    expect(result.contentStatus).toBe("approved");
    expect(prisma.mktContentItem.update).toHaveBeenCalledWith({
      where: { id: "cnt-1" },
      data: { status: "approved" },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_APPROVAL_DECIDED" }),
    );
  });

  it("returns a change request to drafting and a rejection to rejected", async () => {
    const prisma = makePrisma();
    prisma.mktApproval.findFirst.mockResolvedValue({
      id: "apr-1",
      companyId: "company-a",
      contentItemId: "cnt-1",
      status: "pending",
    });
    prisma.mktApproval.update.mockImplementation(async ({ data }: any) => ({
      id: "apr-1",
      contentItemId: "cnt-1",
      ...data,
    }));
    prisma.mktContentItem.update.mockImplementation(async ({ data }: any) => ({
      ...contentRow(),
      ...data,
    }));
    const { service } = makeService(prisma);

    const changes = await service.decideApproval(
      "company-a",
      "user-a",
      "apr-1",
      "changes_requested",
    );
    expect(changes.contentStatus).toBe("drafting");

    prisma.mktApproval.findFirst.mockResolvedValue({
      id: "apr-2",
      companyId: "company-a",
      contentItemId: "cnt-1",
      status: "pending",
    });
    const rejected = await service.decideApproval("company-a", "user-a", "apr-2", "rejected");
    expect(rejected.contentStatus).toBe("rejected");
  });

  it("refuses a decision on an approval that is already decided", async () => {
    const prisma = makePrisma();
    prisma.mktApproval.findFirst.mockResolvedValue({
      id: "apr-1",
      companyId: "company-a",
      contentItemId: "cnt-1",
      status: "approved",
    });
    const { service } = makeService(prisma);

    await expect(
      service.decideApproval("company-a", "user-a", "apr-1", "approved"),
    ).rejects.toThrow(ConflictException);
  });

  it("refuses a decision it does not understand", async () => {
    const prisma = makePrisma();
    const { service } = makeService(prisma);

    await expect(
      service.decideApproval("company-a", "user-a", "apr-1", "maybe"),
    ).rejects.toThrow(BadRequestException);
  });

  it("keeps the approval thread readable in order", async () => {
    const prisma = makePrisma();
    prisma.mktApproval.findFirst.mockResolvedValue({ id: "apr-1", companyId: "company-a" });
    prisma.mktApprovalComment.create.mockImplementation(async ({ data }: any) => ({
      id: "com-1",
      ...data,
      createdAt: new Date("2026-02-02T10:00:00.000Z"),
    }));
    const { service } = makeService(prisma);

    const comment = await service.addApprovalComment("company-a", "user-a", "apr-1", {
      body: "the logo is too close to the edge",
      authorName: "Client",
    });

    expect(comment.body).toBe("the logo is too close to the edge");
    expect(comment.authorName).toBe("Client");
    expect(prisma.mktApprovalComment.create.mock.calls[0][0].data.authorId).toBe("user-a");
  });

  it("refuses an empty comment", async () => {
    const prisma = makePrisma();
    prisma.mktApproval.findFirst.mockResolvedValue({ id: "apr-1", companyId: "company-a" });
    const { service } = makeService(prisma);

    await expect(
      service.addApprovalComment("company-a", "user-a", "apr-1", { body: "   " }),
    ).rejects.toThrow(BadRequestException);
  });

  it("refuses a content status jump the life cycle does not allow", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findFirst.mockResolvedValue(contentRow({ status: "idea" }));
    const { service } = makeService(prisma);

    await expect(
      service.transitionContent("company-a", "user-a", "cnt-1", "published"),
    ).rejects.toThrow(BadRequestException);
  });

  it("stamps the publish time when the item is published", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findFirst.mockResolvedValue(contentRow({ status: "scheduled" }));
    prisma.mktContentItem.update.mockImplementation(async ({ data }: any) => ({
      ...contentRow(),
      ...data,
    }));
    const { service } = makeService(prisma);

    const published = await service.transitionContent(
      "company-a",
      "user-a",
      "cnt-1",
      "published",
    );

    expect(published.status).toBe("published");
    expect(published.publishedAt).toBeTruthy();
  });

  it("groups the calendar by the day an item is planned for", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findMany.mockResolvedValue([
      contentRow({ id: "a", dueAt: new Date("2026-02-10T09:00:00.000Z") }),
      contentRow({ id: "b", dueAt: new Date("2026-02-10T18:00:00.000Z"), status: "review" }),
      contentRow({ id: "c", dueAt: new Date("2026-02-11T09:00:00.000Z") }),
    ]);
    const { service } = makeService(prisma);

    const calendar = await service.calendar("company-a", "2026-02-01", "2026-03-01");

    expect(calendar.total).toBe(3);
    expect(calendar.days.map((day) => day.date)).toEqual(["2026-02-10", "2026-02-11"]);
    expect(calendar.days[0].count).toBe(2);
    expect(calendar.statusCounts).toEqual({ drafting: 2, review: 1 });
  });

  it("hides archived items from the list unless they are asked for", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findMany.mockResolvedValue([]);
    prisma.mktContentItem.count.mockResolvedValue(0);
    const { service } = makeService(prisma);

    await service.listContent("company-a", {});
    expect(prisma.mktContentItem.findMany.mock.calls[0][0].where).toEqual({
      companyId: "company-a",
      archived: false,
    });

    await service.listContent("company-a", { includeArchived: true });
    expect(prisma.mktContentItem.findMany.mock.calls[1][0].where).toEqual({
      companyId: "company-a",
    });
  });

  it("archives rather than deletes", async () => {
    const prisma = makePrisma();
    prisma.mktContentItem.findFirst.mockResolvedValue(contentRow());
    prisma.mktContentItem.update.mockImplementation(async ({ data }: any) => ({
      ...contentRow(),
      ...data,
    }));
    const { service } = makeService(prisma);

    const archived = await service.archiveContent("company-a", "user-a", "cnt-1");

    expect(archived.archived).toBe(true);
    expect(prisma.mktContentItem.update).toHaveBeenCalledWith({
      where: { id: "cnt-1" },
      data: { archived: true },
    });
  });
});

describe("AgencyContentController — permission atoms", () => {
  const atoms = (handler: keyof AgencyContentController) =>
    Reflect.getMetadata(PERMISSIONS_KEY, AgencyContentController.prototype[handler] as any);

  it("reads with marketing.view and writes with marketing.manage", () => {
    expect(atoms("list")).toEqual(["marketing.view"]);
    expect(atoms("calendar")).toEqual(["marketing.view"]);
    expect(atoms("create")).toEqual(["marketing.manage"]);
    expect(atoms("addVersion")).toEqual(["marketing.manage"]);
    expect(atoms("requestApproval")).toEqual(["marketing.manage"]);
    expect(atoms("decideApproval")).toEqual(["marketing.manage"]);
    expect(atoms("archive")).toEqual(["marketing.delete"]);
  });
});
