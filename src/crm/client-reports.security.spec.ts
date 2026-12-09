import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { ClientReportsService } from "./client-reports.service";

describe("ClientReportsService — Security: Entitlement/RBAC/Ownership/IDOR", () => {
  const companyA = "company-aaa-111";
  const companyB = "company-bbb-222";
  const userA1 = "user-a1";
  const userA2 = "user-a2";
  const userB1 = "user-b1";
  const reportIdA1 = "report-a1";

  const makePrisma = () => ({
    crmClientReport: {
      create: jest.fn(),
      update: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    companyMembership: { findFirst: jest.fn() },
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("findAll — tenant isolation & internalNotes protection", () => {
    it("returns only reports from the caller company", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findMany.mockResolvedValue([
        { id: "r-1", companyId: companyA, authorId: userA1, contactId: "c-1", contactName: "Client", title: "Report", description: null, internalNotes: "secret", reportType: "general", content: "content", keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted", reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: null, publicTokenExpiresAt: null, isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null },
      ]);
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      const result = await service.findAll(companyA, userA1);

      expect(result).toHaveLength(1);
      expect(prisma.crmClientReport.findMany).toHaveBeenCalledWith({
        where: { companyId: companyA, deletedAt: null },
        orderBy: { createdAt: "desc" },
      });
    });

    it("hides internalNotes from non-author non-admin users", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findMany.mockResolvedValue([
        { id: "r-1", companyId: companyA, authorId: userA2, contactId: "c-1", contactName: "Client", title: "Report", description: null, internalNotes: "confidential", reportType: "general", content: "content", keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted", reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: null, publicTokenExpiresAt: null, isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null },
      ]);
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      const result = await service.findAll(companyA, userA1);

      expect(result[0].internalNotes).toBeUndefined();
    });

    it("shows internalNotes to author", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findMany.mockResolvedValue([
        { id: "r-1", companyId: companyA, authorId: userA1, contactId: "c-1", contactName: "Client", title: "Report", description: null, internalNotes: "my notes", reportType: "general", content: "content", keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted", reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: null, publicTokenExpiresAt: null, isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null },
      ]);
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      const result = await service.findAll(companyA, userA1);

      expect(result[0].internalNotes).toBe("my notes");
    });

    it("shows internalNotes to admin", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findMany.mockResolvedValue([
        { id: "r-1", companyId: companyA, authorId: userA2, contactId: "c-1", contactName: "Client", title: "Report", description: null, internalNotes: "confidential", reportType: "general", content: "content", keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted", reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: null, publicTokenExpiresAt: null, isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null },
      ]);
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "ADMIN" });
      const service = new ClientReportsService(prisma as any);

      const result = await service.findAll(companyA, userA1);

      expect(result[0].internalNotes).toBe("confidential");
    });
  });

  describe("findById — ownership & tenant isolation", () => {
    it("allows access to report in same company", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({
        id: reportIdA1, companyId: companyA, authorId: userA1, contactId: "c-1", contactName: "Client",
        title: "Report", description: null, internalNotes: "notes", reportType: "general", content: "content",
        keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted",
        reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: null, publicTokenExpiresAt: null,
        isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
      });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      const result = await service.findById(companyA, userA1, reportIdA1);

      expect(result.id).toBe(reportIdA1);
      expect(result.internalNotes).toBe("notes");
    });

    it("DENIES access to report in another company (IDOR)", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue(null);
      const service = new ClientReportsService(prisma as any);

      await expect(service.findById(companyA, userA1, "report-b1")).rejects.toThrow(NotFoundException);
    });

    it("hides internalNotes from non-author non-admin", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({
        id: reportIdA1, companyId: companyA, authorId: userA2, contactId: "c-1", contactName: "Client",
        title: "Report", description: null, internalNotes: "confidential", reportType: "general", content: "content",
        keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted",
        reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: null, publicTokenExpiresAt: null,
        isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
      });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      const result = await service.findById(companyA, userA1, reportIdA1);

      expect(result.internalNotes).toBeUndefined();
    });
  });

  describe("create — author assignment", () => {
    it("creates report with correct author", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.create.mockResolvedValue({
        id: "new-r", companyId: companyA, authorId: userA1, contactId: "c-1", contactName: "Client",
        title: "New Report", description: "desc", internalNotes: "notes", reportType: "general", content: "content",
        keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted",
        reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: null, publicTokenExpiresAt: null,
        isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
      });
      const service = new ClientReportsService(prisma as any);

      const result = await service.create(companyA, { id: userA1, name: "User A1", email: "a1@test.com" }, {
        contactId: "c-1", contactName: "Client", title: "New Report", content: "content",
      });

      expect(result.authorId).toBe(userA1);
      expect(result.internalNotes).toBe("notes");
    });
  });

  describe("update — ownership enforcement", () => {
    it("allows author to update report", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      prisma.crmClientReport.update.mockResolvedValue({
        id: reportIdA1, companyId: companyA, authorId: userA1, contactId: "c-1", contactName: "Client",
        title: "Updated", description: null, internalNotes: "notes", reportType: "general", content: "content",
        keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted",
        reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: null, publicTokenExpiresAt: null,
        isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
      });
      const service = new ClientReportsService(prisma as any);

      const result = await service.update(companyA, userA1, reportIdA1, { title: "Updated" });

      expect(result.title).toBe("Updated");
    });

    it("DENIES update by different user in same company (non-admin)", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      await expect(service.update(companyA, userA2, reportIdA1, { title: "Hack" }))
        .rejects.toThrow(ForbiddenException);
    });

    it("allows admin to update report owned by another user", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "ADMIN" });
      prisma.crmClientReport.update.mockResolvedValue({
        id: reportIdA1, companyId: companyA, authorId: userA1, contactId: "c-1", contactName: "Client",
        title: "Admin Updated", description: null, internalNotes: "notes", reportType: "general", content: "content",
        keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted",
        reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: null, publicTokenExpiresAt: null,
        isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
      });
      const service = new ClientReportsService(prisma as any);

      const result = await service.update(companyA, userA2, reportIdA1, { title: "Admin Updated" });

      expect(result.title).toBe("Admin Updated");
    });
  });

  describe("approve — admin only", () => {
    it("allows admin to approve report", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "ADMIN" });
      prisma.crmClientReport.update.mockResolvedValue({
        id: reportIdA1, companyId: companyA, authorId: userA1, contactId: "c-1", contactName: "Client",
        title: "Report", description: null, internalNotes: "notes", reportType: "general", content: "content",
        keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "reviewed",
        reviewedBy: userA2, reviewedByName: "Admin", reviewedAt: new Date(), publicToken: null, publicTokenExpiresAt: null,
        isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
      });
      const service = new ClientReportsService(prisma as any);

      const result = await service.approve(companyA, userA2, reportIdA1, { id: userA2, name: "Admin" });

      expect(result.status).toBe("reviewed");
      expect(result.reviewedBy).toBe(userA2);
    });

    it("DENIES approve by non-admin", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      await expect(service.approve(companyA, userA2, reportIdA1, { id: userA2, name: "User" }))
        .rejects.toThrow(ForbiddenException);
    });

    it("DENIES approve by user from another company", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue(null);
      const service = new ClientReportsService(prisma as any);

      await expect(service.approve(companyA, userB1, "report-b1", { id: userB1, name: "User B" }))
        .rejects.toThrow(NotFoundException);
    });
  });

  describe("remove — ownership enforcement", () => {
    it("allows author to delete report", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      await service.remove(companyA, userA1, reportIdA1);

      expect(prisma.crmClientReport.update).toHaveBeenCalledWith({
        where: { id: reportIdA1 },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it("DENIES delete by different user (non-admin)", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      await expect(service.remove(companyA, userA2, reportIdA1)).rejects.toThrow(ForbiddenException);
    });

    it("allows admin to delete report owned by another user", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "SUPER_ADMIN" });
      const service = new ClientReportsService(prisma as any);

      await service.remove(companyA, userA2, reportIdA1);

      expect(prisma.crmClientReport.update).toHaveBeenCalledWith({
        where: { id: reportIdA1 },
        data: { deletedAt: expect.any(Date) },
      });
    });
  });

  describe("generatePublicToken — author or admin only", () => {
    it("allows author to generate public token", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      prisma.crmClientReport.update.mockResolvedValue({
        id: reportIdA1, companyId: companyA, authorId: userA1, publicToken: "token123", publicTokenExpiresAt: new Date(), isPublicRevoked: false,
      });
      const service = new ClientReportsService(prisma as any);

      const result = await service.generatePublicToken(companyA, userA1, reportIdA1);

      // Token is generated server-side (crypto.randomBytes(32) hex), never a
      // fixed/mock value. Assert its shape and that it is persisted.
      expect(result.token).toMatch(/^[a-f0-9]{64}$/);
      expect(prisma.crmClientReport.update).toHaveBeenCalledWith({
        where: { id: reportIdA1 },
        data: {
          publicToken: result.token,
          publicTokenExpiresAt: expect.any(Date),
          isPublicRevoked: false,
        },
      });
    });

    it("allows admin to generate public token for another user's report", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "ADMIN" });
      prisma.crmClientReport.update.mockResolvedValue({
        id: reportIdA1, companyId: companyA, authorId: userA1, publicToken: "token123", publicTokenExpiresAt: new Date(), isPublicRevoked: false,
      });
      const service = new ClientReportsService(prisma as any);

      const result = await service.generatePublicToken(companyA, userA2, reportIdA1);

      expect(result.token).toMatch(/^[a-f0-9]{64}$/);
      expect(prisma.crmClientReport.update).toHaveBeenCalledWith({
        where: { id: reportIdA1 },
        data: {
          publicToken: result.token,
          publicTokenExpiresAt: expect.any(Date),
          isPublicRevoked: false,
        },
      });
    });

    it("DENIES generatePublicToken by non-author non-admin", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      await expect(service.generatePublicToken(companyA, userA2, reportIdA1))
        .rejects.toThrow(ForbiddenException);
    });
  });

  describe("revokePublicToken — author or admin only", () => {
    it("allows author to revoke public token", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      await service.revokePublicToken(companyA, userA1, reportIdA1);

      expect(prisma.crmClientReport.update).toHaveBeenCalledWith({
        where: { id: reportIdA1 },
        data: { isPublicRevoked: true },
      });
    });

    it("DENIES revokePublicToken by non-author non-admin", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({ id: reportIdA1, companyId: companyA, authorId: userA1, deletedAt: null });
      prisma.companyMembership.findFirst.mockResolvedValue({ role: "EMPLOYEE" });
      const service = new ClientReportsService(prisma as any);

      await expect(service.revokePublicToken(companyA, userA2, reportIdA1))
        .rejects.toThrow(ForbiddenException);
    });
  });

  describe("findByPublicToken — public access control", () => {
    it("returns report for valid token", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({
        id: reportIdA1, companyId: companyA, authorId: userA1, contactId: "c-1", contactName: "Client",
        title: "Public Report", description: null, internalNotes: "secret", reportType: "general", content: "content",
        keyOutcomes: [], actionItems: [], clientMood: "satisfied", satisfactionRating: 5, status: "submitted",
        reviewedBy: null, reviewedByName: null, reviewedAt: null, publicToken: "valid-token-1234567890", publicTokenExpiresAt: new Date(Date.now() + 86400000),
        isPublicRevoked: false, createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
      });
      const service = new ClientReportsService(prisma as any);

      const result = await service.findByPublicToken("valid-token-1234567890");

      expect(result.id).toBe(reportIdA1);
      expect(result.internalNotes).toBeUndefined();
    });

    it("DENIES access for revoked token", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({
        id: reportIdA1, publicToken: "revoked-token-1234567890", isPublicRevoked: true, deletedAt: null,
      });
      const service = new ClientReportsService(prisma as any);

      await expect(service.findByPublicToken("revoked-token-1234567890")).rejects.toThrow(ForbiddenException);
    });

    it("DENIES access for expired token", async () => {
      const prisma = makePrisma();
      prisma.crmClientReport.findFirst.mockResolvedValue({
        id: reportIdA1, publicToken: "expired-token-1234567890", isPublicRevoked: false, publicTokenExpiresAt: new Date(Date.now() - 86400000), deletedAt: null,
      });
      const service = new ClientReportsService(prisma as any);

      await expect(service.findByPublicToken("expired-token-1234567890")).rejects.toThrow(ForbiddenException);
    });
  });
});
