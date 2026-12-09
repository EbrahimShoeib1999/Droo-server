import { AttachmentsService } from "./attachments.service";

/**
 * F-08 — a client-supplied `uploadedBy` must never be trusted; the attachment
 * is always attributed to the authenticated actor.
 */
describe("AttachmentsService — uploadedBy attribution (F-08)", () => {
  const companyId = "company-aaa-111";
  const realUserId = "user-real-1";
  const victimUserId = "user-victim-2";

  const makePrisma = () => ({
    customer: { findFirst: jest.fn() },
    crmAttachment: { create: jest.fn() },
  });

  const makeService = (prisma: any) =>
    new AttachmentsService(prisma as any, {} as any);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("ignores a client-supplied uploadedBy and records the authenticated user", async () => {
    const prisma = makePrisma();
    prisma.customer.findFirst.mockResolvedValue({ id: "c-1", companyId });
    prisma.crmAttachment.create.mockImplementation(async ({ data }: any) => ({
      id: "att-1",
      ...data,
      createdAt: new Date(),
    }));

    const service = makeService(prisma);

    const result = await service.create(companyId, realUserId, {
      entityType: "contact",
      entityId: "c-1",
      fileName: "proof.pdf",
      fileUrl: "/files/proof.pdf",
      uploadedBy: victimUserId,
    });

    expect(prisma.crmAttachment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ uploadedBy: realUserId }),
    });
    expect(result.uploadedBy).toBe(realUserId);
    expect(result.uploadedBy).not.toBe(victimUserId);
  });

  it("attributes the attachment to the authenticated user when uploadedBy is omitted", async () => {
    const prisma = makePrisma();
    prisma.customer.findFirst.mockResolvedValue({ id: "c-1", companyId });
    prisma.crmAttachment.create.mockImplementation(async ({ data }: any) => ({
      id: "att-2",
      ...data,
      createdAt: new Date(),
    }));

    const service = makeService(prisma);

    const result = await service.create(companyId, realUserId, {
      entityType: "contact",
      entityId: "c-1",
      fileName: "proof.pdf",
      fileUrl: "/files/proof.pdf",
    });

    expect(result.uploadedBy).toBe(realUserId);
  });
});
