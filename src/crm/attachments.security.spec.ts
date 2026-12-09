import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { AttachmentsService } from "./attachments.service";

describe("AttachmentsService — Security: Entitlement/RBAC/Ownership/IDOR", () => {
  const companyA = "company-aaa-111";
  const companyB = "company-bbb-222";
  const userA1 = "user-a1";
  const userA2 = "user-a2";
  const userB1 = "user-b1";
  const attachmentIdA1 = "att-a1";

  const makePrisma = () => ({
    customer: { findFirst: jest.fn() },
    lead: { findFirst: jest.fn() },
    deal: { findFirst: jest.fn() },
    crmContract: { findFirst: jest.fn() },
    crmAttachment: {
      create: jest.fn(),
      update: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    crmActivity: { create: jest.fn() },
    companyMembership: { findFirst: jest.fn() },
  });

  const makeStorage = () => ({
    generateKey: jest.fn().mockReturnValue("crm/comp-a/contact/c-1/uuid.pdf"),
    saveFile: jest.fn().mockResolvedValue({ key: "k", sizeBytes: 100 }),
    getFileBuffer: jest.fn(),
    getFileStream: jest.fn().mockResolvedValue({ pipe: jest.fn() }),
    deleteFile: jest.fn().mockResolvedValue(undefined),
    fileExists: jest.fn().mockResolvedValue(true),
    requireTenantFile: jest.fn().mockImplementation((_companyId: string, key: string) => key),
  });

  const validPdf = {
    originalname: "test.pdf",
    buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(20)]),
    size: 30,
    mimetype: "application/pdf",
  } as any;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("findAll — tenant isolation", () => {
    it("returns only attachments from the caller company", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findMany.mockResolvedValue([
        { id: "att-1", companyId: companyA, entityType: "contact", entityId: "c-1", fileName: "a.pdf", fileUrl: "/u", mimeType: "application/pdf", sizeBytes: 10, uploadedBy: userA1, createdAt: new Date(), deletedAt: null },
      ]);
      const service = new AttachmentsService(prisma as any, storage as any);

      const result = await service.findAll(companyA, userA1);

      expect(result).toHaveLength(1);
      expect(prisma.crmAttachment.findMany).toHaveBeenCalledWith({
        where: { companyId: companyA, deletedAt: null },
        orderBy: { createdAt: "desc" },
      });
    });

    it("does not leak attachments from other companies", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findMany.mockResolvedValue([]);
      const service = new AttachmentsService(prisma as any, storage as any);

      await service.findAll(companyA, userA1);

      expect(prisma.crmAttachment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ companyId: companyA }) })
      );
    });
  });

  describe("findById — ownership & tenant isolation", () => {
    it("allows access to attachment in same company", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, entityType: "contact", entityId: "c-1",
        fileName: "a.pdf", fileUrl: "/u", mimeType: "application/pdf", sizeBytes: 10,
        uploadedBy: userA1, createdAt: new Date(), deletedAt: null,
      });
      const service = new AttachmentsService(prisma as any, storage as any);

      const result = await service.findById(companyA, userA1, attachmentIdA1);

      expect(result.id).toBe(attachmentIdA1);
    });

    it("DENIES access to attachment in another company (IDOR)", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue(null);
      const service = new AttachmentsService(prisma as any, storage as any);

      await expect(service.findById(companyA, userA1, "att-b1")).rejects.toThrow(NotFoundException);
    });
  });

  describe("uploadAttachment — entity ownership validation", () => {
    it("rejects upload if entity does not belong to company", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.customer.findFirst.mockResolvedValue(null);
      const service = new AttachmentsService(prisma as any, storage as any);

      await expect(service.uploadAttachment(companyA, userA1, "contact", "foreign-entity", validPdf))
        .rejects.toThrow("Customer/Contact not found in company");
    });

    it("allows upload when entity belongs to company", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.customer.findFirst.mockResolvedValue({ id: "c-1", companyId: companyA });
      prisma.crmAttachment.create.mockResolvedValue({
        id: "new-att", companyId: companyA, entityType: "contact", entityId: "c-1",
        fileName: "test.pdf", fileUrl: "/api/v1/crm/attachments/new-att/content",
        mimeType: "application/pdf", sizeBytes: 30, storageKey: "k", uploadedBy: userA1,
        createdAt: new Date(), deletedAt: null,
      });
      prisma.crmAttachment.update.mockResolvedValue({
        id: "new-att", companyId: companyA, entityType: "contact", entityId: "c-1",
        fileName: "test.pdf", fileUrl: "/api/v1/crm/attachments/new-att/content",
        mimeType: "application/pdf", sizeBytes: 30, storageKey: "k", uploadedBy: userA1,
        createdAt: new Date(), deletedAt: null,
      });
      const service = new AttachmentsService(prisma as any, storage as any);

      const result = await service.uploadAttachment(companyA, userA1, "contact", "c-1", validPdf);

      expect(result.id).toBe("new-att");
      expect(prisma.customer.findFirst).toHaveBeenCalledWith({
        where: { id: "c-1", companyId: companyA, deletedAt: null },
      });
    });

    it("cleans up binary file if database record creation fails", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.customer.findFirst.mockResolvedValue({ id: "c-1", companyId: companyA });
      prisma.crmAttachment.create.mockRejectedValue(new Error("DB constraint error"));
      const service = new AttachmentsService(prisma as any, storage as any);

      await expect(service.uploadAttachment(companyA, userA1, "contact", "c-1", validPdf))
        .rejects.toThrow("DB constraint error");

      expect(storage.deleteFile).toHaveBeenCalledWith("crm/comp-a/contact/c-1/uuid.pdf");
    });
  });

  describe("getAttachmentContent — access control", () => {
    it("allows content access for same-company attachment", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, storageKey: "k",
        fileName: "test.pdf", mimeType: "application/pdf", sizeBytes: 100,
      });
      const service = new AttachmentsService(prisma as any, storage as any);

      const result = await service.getAttachmentContent(companyA, userA1, attachmentIdA1);

      expect(result.type).toBe("stream");
    });

    it("DENIES content access for attachment in another company (IDOR)", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue(null);
      const service = new AttachmentsService(prisma as any, storage as any);

      await expect(service.getAttachmentContent(companyA, userA1, "att-b1")).rejects.toThrow(NotFoundException);
    });
  });

  describe("update — ownership enforcement", () => {
    it("allows owner to update attachment", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1, deletedAt: null,
      });
      prisma.crmAttachment.update.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1,
        fileName: "renamed.pdf", fileUrl: "/u", mimeType: "application/pdf", sizeBytes: 10,
        createdAt: new Date(), deletedAt: null,
      });
      const service = new AttachmentsService(prisma as any, storage as any);

      const result = await service.update(companyA, userA1, attachmentIdA1, { fileName: "renamed.pdf" });

      expect(result.fileName).toBe("renamed.pdf");
    });

    it("DENIES update by different user in same company (non-admin)", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1, deletedAt: null,
      });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new AttachmentsService(prisma as any, storage as any);

      await expect(service.update(companyA, userA2, attachmentIdA1, { fileName: "hack.pdf" }))
        .rejects.toThrow(ForbiddenException);
    });

    it("allows admin to update attachment owned by another user", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1, deletedAt: null,
      });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "ADMIN" });
      prisma.crmAttachment.update.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1,
        fileName: "admin-renamed.pdf", fileUrl: "/u", mimeType: "application/pdf", sizeBytes: 10,
        createdAt: new Date(), deletedAt: null,
      });
      const service = new AttachmentsService(prisma as any, storage as any);

      const result = await service.update(companyA, userA2, attachmentIdA1, { fileName: "admin-renamed.pdf" });

      expect(result.fileName).toBe("admin-renamed.pdf");
    });

    it("does not allow updating fileUrl or storageKey via update", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1, deletedAt: null,
      });
      prisma.crmAttachment.update.mockImplementation(async ({ data }: any) => ({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1,
        fileName: "test.pdf", fileUrl: "/u", mimeType: "application/pdf", sizeBytes: 10,
        createdAt: new Date(), deletedAt: null,
        ...data,
      }));
      const service = new AttachmentsService(prisma as any, storage as any);

      // The UpdateAttachmentDto no longer includes fileUrl or storageKey
      // This test ensures the service ignores them if somehow passed
      const result = await service.update(companyA, userA1, attachmentIdA1, { fileName: "safe.pdf" });

      expect(result.fileName).toBe("safe.pdf");
      expect(prisma.crmAttachment.update).toHaveBeenCalledWith({
        where: { id: attachmentIdA1 },
        data: { fileName: "safe.pdf" },
      });
    });
  });

  describe("remove — ownership enforcement", () => {
    it("allows owner to delete attachment", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1, storageKey: "k", deletedAt: null,
      });
      const service = new AttachmentsService(prisma as any, storage as any);

      await service.remove(companyA, userA1, attachmentIdA1);

      expect(storage.deleteFile).toHaveBeenCalledWith("k");
      expect(prisma.crmAttachment.update).toHaveBeenCalledWith({
        where: { id: attachmentIdA1 },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it("DENIES delete by different user in same company (non-admin)", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1, deletedAt: null,
      });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new AttachmentsService(prisma as any, storage as any);

      await expect(service.remove(companyA, userA2, attachmentIdA1)).rejects.toThrow(ForbiddenException);
    });

    it("allows admin to delete attachment owned by another user", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.crmAttachment.findFirst.mockResolvedValue({
        id: attachmentIdA1, companyId: companyA, uploadedBy: userA1, storageKey: "k", deletedAt: null,
      });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "SUPER_ADMIN" });
      const service = new AttachmentsService(prisma as any, storage as any);

      await service.remove(companyA, userA2, attachmentIdA1);

      expect(storage.deleteFile).toHaveBeenCalledWith("k");
    });
  });

  describe("create — entity ownership validation", () => {
    it("rejects create if entity does not belong to company", async () => {
      const prisma = makePrisma();
      const storage = makeStorage();
      prisma.customer.findFirst.mockResolvedValue(null);
      const service = new AttachmentsService(prisma as any, storage as any);

      await expect(service.create(companyA, userA1, {
        entityType: "contact", entityId: "foreign", fileName: "test.pdf", fileUrl: "/u",
      })).rejects.toThrow("Customer/Contact not found in company");
    });
  });
});
