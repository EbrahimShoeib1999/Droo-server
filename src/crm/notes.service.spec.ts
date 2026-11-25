import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { NotesService } from "./notes.service";

describe("WP-SaaS-04: NotesService Security & Tenant Isolation Tests", () => {
  const companyA = "company-aaa-111";
  const companyB = "company-bbb-222";
  const userA = "user-aaa-111";
  const userB = "user-bbb-222";

  const makePrisma = () =>
    ({
      crmNote: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      lead: {
        findFirst: jest.fn(),
      },
      customer: {
        findFirst: jest.fn(),
      },
      deal: {
        findFirst: jest.fn(),
      },
      crmContract: {
        findFirst: jest.fn(),
      },
    }) as any;

  describe("Create Operations (F-Notes-01, F-Notes-02, F-Notes-03, F-Notes-04)", () => {
    it("1. Valid same-company Lead note", async () => {
      const prisma = makePrisma();
      prisma.lead.findFirst.mockResolvedValue({
        id: "lead-1",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmNote.create.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Call summary",
        entityType: "lead",
        entityId: "lead-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      const res = await service.create(companyA, userA, {
        content: "Call summary",
        entityType: "lead",
        entityId: "lead-1",
      });

      expect(res.id).toBe("note-1");
      expect(res.content).toBe("Call summary");
      expect(prisma.lead.findFirst).toHaveBeenCalledWith({
        where: { id: "lead-1", companyId: companyA, deletedAt: null },
      });
      expect(prisma.crmNote.create).toHaveBeenCalledWith({
        data: {
          companyId: companyA,
          content: "Call summary",
          entityType: "lead",
          entityId: "lead-1",
          authorId: userA,
        },
      });
    });

    it("2. Valid same-company Contact note", async () => {
      const prisma = makePrisma();
      prisma.customer.findFirst.mockResolvedValue({
        id: "cust-1",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmNote.create.mockResolvedValue({
        id: "note-2",
        companyId: companyA,
        content: "Customer preference recorded",
        entityType: "contact",
        entityId: "cust-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      const res = await service.create(companyA, userA, {
        content: "Customer preference recorded",
        entityType: "contact",
        entityId: "cust-1",
      });

      expect(res.id).toBe("note-2");
      expect(prisma.customer.findFirst).toHaveBeenCalledWith({
        where: { id: "cust-1", companyId: companyA, deletedAt: null },
      });
    });

    it("3. Valid same-company Deal note", async () => {
      const prisma = makePrisma();
      prisma.deal.findFirst.mockResolvedValue({
        id: "deal-1",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmNote.create.mockResolvedValue({
        id: "note-3",
        companyId: companyA,
        content: "Negotiation update",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      const res = await service.create(companyA, userA, {
        content: "Negotiation update",
        entityType: "deal",
        entityId: "deal-1",
      });

      expect(res.id).toBe("note-3");
      expect(prisma.deal.findFirst).toHaveBeenCalledWith({
        where: { id: "deal-1", companyId: companyA, deletedAt: null },
      });
    });

    it("4. Valid same-company Contract note, only if officially supported", async () => {
      const prisma = makePrisma();
      prisma.crmContract.findFirst.mockResolvedValue({
        id: "contract-1",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmNote.create.mockResolvedValue({
        id: "note-4",
        companyId: companyA,
        content: "Legal review completed",
        entityType: "contract",
        entityId: "contract-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      const res = await service.create(companyA, userA, {
        content: "Legal review completed",
        entityType: "contract",
        entityId: "contract-1",
      });

      expect(res.id).toBe("note-4");
      expect(prisma.crmContract.findFirst).toHaveBeenCalledWith({
        where: { id: "contract-1", companyId: companyA, deletedAt: null },
      });
    });

    it("5. Forged authorId ignored or rejected", async () => {
      const prisma = makePrisma();
      prisma.lead.findFirst.mockResolvedValue({
        id: "lead-1",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmNote.create.mockResolvedValue({
        id: "note-5",
        companyId: companyA,
        content: "Attempted forged note",
        entityType: "lead",
        entityId: "lead-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      await service.create(companyA, userA, {
        content: "Attempted forged note",
        entityType: "lead",
        entityId: "lead-1",
        authorId: userB, // Attacker tries to impersonate userB
      });

      expect(prisma.crmNote.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          authorId: userA, // Persisted as authenticated userA, userB ignored
        }),
      });
    });

    it("6. Authenticated author ID persisted", async () => {
      const prisma = makePrisma();
      prisma.lead.findFirst.mockResolvedValue({
        id: "lead-1",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmNote.create.mockResolvedValue({
        id: "note-6",
        companyId: companyA,
        content: "Authenticated author note",
        entityType: "lead",
        entityId: "lead-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      await service.create(companyA, userA, {
        content: "Authenticated author note",
        entityType: "lead",
        entityId: "lead-1",
      });

      expect(prisma.crmNote.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          authorId: userA,
        }),
      });
    });

    it("7. Missing authenticated user ID rejected", async () => {
      const prisma = makePrisma();
      const service = new NotesService(prisma);

      await expect(
        service.create(companyA, "", {
          content: "Invalid call",
          entityType: "lead",
          entityId: "lead-1",
        })
      ).rejects.toThrow(UnauthorizedException);

      await expect(
        service.create(companyA, "   ", {
          content: "Invalid call",
          entityType: "lead",
          entityId: "lead-1",
        })
      ).rejects.toThrow(UnauthorizedException);

      expect(prisma.crmNote.create).not.toHaveBeenCalled();
    });

    it("8. Unsupported entityType rejected", async () => {
      const prisma = makePrisma();
      const service = new NotesService(prisma);

      await expect(
        service.create(companyA, userA, {
          content: "Invalid entity",
          entityType: "crm_task", // Unsupported entityType
          entityId: "task-1",
        })
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create(companyA, userA, {
          content: "Arbitrary entity",
          entityType: "unsupported_unknown",
          entityId: "x-1",
        })
      ).rejects.toThrow(BadRequestException);

      expect(prisma.crmNote.create).not.toHaveBeenCalled();
    });

    it("9. Nonexistent target rejected", async () => {
      const prisma = makePrisma();
      prisma.deal.findFirst.mockResolvedValue(null); // Does not exist
      const service = new NotesService(prisma);

      await expect(
        service.create(companyA, userA, {
          content: "Note on missing deal",
          entityType: "deal",
          entityId: "nonexistent-deal-999",
        })
      ).rejects.toThrow(NotFoundException);

      expect(prisma.crmNote.create).not.toHaveBeenCalled();
    });

    it("10. Cross-company target rejected", async () => {
      const prisma = makePrisma();
      // Target exists in companyB, but companyA is caller -> query returns null
      prisma.customer.findFirst.mockResolvedValue(null);
      const service = new NotesService(prisma);

      await expect(
        service.create(companyA, userA, {
          content: "Cross-company target attempt",
          entityType: "contact",
          entityId: "foreign-cust-1",
        })
      ).rejects.toThrow(NotFoundException);

      expect(prisma.customer.findFirst).toHaveBeenCalledWith({
        where: { id: "foreign-cust-1", companyId: companyA, deletedAt: null },
      });
      expect(prisma.crmNote.create).not.toHaveBeenCalled();
    });

    it("11. Soft-deleted target rejected", async () => {
      const prisma = makePrisma();
      // Target was soft-deleted -> findFirst with deletedAt: null returns null
      prisma.lead.findFirst.mockResolvedValue(null);
      const service = new NotesService(prisma);

      await expect(
        service.create(companyA, userA, {
          content: "Note on deleted lead",
          entityType: "lead",
          entityId: "deleted-lead-1",
        })
      ).rejects.toThrow(NotFoundException);

      expect(prisma.lead.findFirst).toHaveBeenCalledWith({
        where: { id: "deleted-lead-1", companyId: companyA, deletedAt: null },
      });
      expect(prisma.crmNote.create).not.toHaveBeenCalled();
    });
  });

  describe("Update Operations (F-Notes-05)", () => {
    it("12. Content-only update succeeds for an owned note", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });
      prisma.crmNote.update.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Updated content only",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      const res = await service.update(companyA, "note-1", {
        content: "Updated content only",
      });

      expect(res.content).toBe("Updated content only");
      expect(prisma.deal.findFirst).not.toHaveBeenCalled(); // No target validation triggered when target unchanged
      expect(prisma.crmNote.update).toHaveBeenCalledWith({
        where: { id: "note-1" },
        data: { content: "Updated content only" },
      });
    });

    it("13. Target reassignment to a valid same-company entity succeeds", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });
      prisma.lead.findFirst.mockResolvedValue({
        id: "lead-2",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmNote.update.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "lead",
        entityId: "lead-2",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      const res = await service.update(companyA, "note-1", {
        entityType: "lead",
        entityId: "lead-2",
      });

      expect(prisma.lead.findFirst).toHaveBeenCalledWith({
        where: { id: "lead-2", companyId: companyA, deletedAt: null },
      });
      expect(prisma.crmNote.update).toHaveBeenCalledWith({
        where: { id: "note-1" },
        data: { entityType: "lead", entityId: "lead-2" },
      });
    });

    it("14. Reassignment to a foreign-company entity fails", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });
      // Foreign entity not found in companyA
      prisma.deal.findFirst.mockResolvedValue(null);

      const service = new NotesService(prisma);
      await expect(
        service.update(companyA, "note-1", {
          entityType: "deal",
          entityId: "foreign-deal-b",
        })
      ).rejects.toThrow(NotFoundException);

      expect(prisma.crmNote.update).not.toHaveBeenCalled();
    });

    it("15. Reassignment to a nonexistent entity fails", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });
      prisma.customer.findFirst.mockResolvedValue(null);

      const service = new NotesService(prisma);
      await expect(
        service.update(companyA, "note-1", {
          entityType: "contact",
          entityId: "nonexistent-contact",
        })
      ).rejects.toThrow(NotFoundException);

      expect(prisma.crmNote.update).not.toHaveBeenCalled();
    });

    it("16. Invalid entityType fails", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });

      const service = new NotesService(prisma);
      await expect(
        service.update(companyA, "note-1", {
          entityType: "unsupported_type",
          entityId: "some-id",
        })
      ).rejects.toThrow(BadRequestException);

      expect(prisma.crmNote.update).not.toHaveBeenCalled();
    });

    it("17. Changing only entityId validates against existing entityType", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });
      prisma.deal.findFirst.mockResolvedValue({
        id: "deal-2",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmNote.update.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "deal",
        entityId: "deal-2",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      await service.update(companyA, "note-1", {
        entityId: "deal-2", // entityType omitted, should use existing "deal"
      });

      expect(prisma.deal.findFirst).toHaveBeenCalledWith({
        where: { id: "deal-2", companyId: companyA, deletedAt: null },
      });
      expect(prisma.crmNote.update).toHaveBeenCalledWith({
        where: { id: "note-1" },
        data: { entityId: "deal-2" },
      });
    });

    it("18. Changing only entityType validates the resulting target pair", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "customer",
        entityId: "shared-uuid-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });
      prisma.lead.findFirst.mockResolvedValue({
        id: "shared-uuid-1",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmNote.update.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "lead",
        entityId: "shared-uuid-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      await service.update(companyA, "note-1", {
        entityType: "lead", // entityId omitted, should use existing "shared-uuid-1"
      });

      expect(prisma.lead.findFirst).toHaveBeenCalledWith({
        where: { id: "shared-uuid-1", companyId: companyA, deletedAt: null },
      });
      expect(prisma.crmNote.update).toHaveBeenCalledWith({
        where: { id: "note-1" },
        data: { entityType: "lead" },
      });
    });

    it("19. AuthorId and companyId cannot be modified", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Original content",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });
      prisma.crmNote.update.mockResolvedValue({
        id: "note-1",
        companyId: companyA,
        content: "Tamper attempt",
        entityType: "deal",
        entityId: "deal-1",
        authorId: userA,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new NotesService(prisma);
      // Attempt to tamper with authorId and companyId via untrusted update payload
      await service.update(companyA, "note-1", {
        content: "Tamper attempt",
        authorId: userB,
        companyId: companyB,
      } as any);

      expect(prisma.crmNote.update).toHaveBeenCalledWith({
        where: { id: "note-1" },
        data: { content: "Tamper attempt" }, // authorId and companyId are strictly omitted
      });
    });
  });

  describe("Read / Delete & Tenant Isolation", () => {
    it("20. Same-company list and find succeed", async () => {
      const prisma = makePrisma();
      const mockNotes = [
        {
          id: "note-1",
          companyId: companyA,
          content: "Note 1",
          entityType: "lead",
          entityId: "lead-1",
          authorId: userA,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
        },
      ];
      prisma.crmNote.findMany.mockResolvedValue(mockNotes);
      prisma.crmNote.findFirst.mockResolvedValue(mockNotes[0]);

      const service = new NotesService(prisma);
      const list = await service.findAll(companyA, { entityType: "lead" });
      const one = await service.findById(companyA, "note-1");

      expect(list).toHaveLength(1);
      expect(one.id).toBe("note-1");
      expect(prisma.crmNote.findMany).toHaveBeenCalledWith({
        where: { companyId: companyA, deletedAt: null, entityType: "lead" },
        orderBy: { createdAt: "desc" },
      });
      expect(prisma.crmNote.findFirst).toHaveBeenCalledWith({
        where: { id: "note-1", companyId: companyA, deletedAt: null },
      });
    });

    it("21. Cross-company note lookup returns the existing safe not-found behavior", async () => {
      const prisma = makePrisma();
      // Note exists in companyB, but companyA queries -> findFirst returns null
      prisma.crmNote.findFirst.mockResolvedValue(null);

      const service = new NotesService(prisma);
      await expect(service.findById(companyA, "foreign-note-b")).rejects.toThrow(
        NotFoundException
      );

      expect(prisma.crmNote.findFirst).toHaveBeenCalledWith({
        where: { id: "foreign-note-b", companyId: companyA, deletedAt: null },
      });
    });

    it("22. Cross-company update fails", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue(null);

      const service = new NotesService(prisma);
      await expect(
        service.update(companyA, "foreign-note-b", { content: "Malicious update" })
      ).rejects.toThrow(NotFoundException);

      expect(prisma.crmNote.update).not.toHaveBeenCalled();
    });

    it("23. Cross-company delete fails", async () => {
      const prisma = makePrisma();
      prisma.crmNote.findFirst.mockResolvedValue(null);

      const service = new NotesService(prisma);
      await expect(service.remove(companyA, "foreign-note-b")).rejects.toThrow(
        NotFoundException
      );

      expect(prisma.crmNote.update).not.toHaveBeenCalled();
    });

    it("24. Soft-deleted note remains inaccessible", async () => {
      const prisma = makePrisma();
      // Soft-deleted note -> findFirst with deletedAt: null returns null
      prisma.crmNote.findFirst.mockResolvedValue(null);

      const service = new NotesService(prisma);
      await expect(service.findById(companyA, "soft-deleted-note")).rejects.toThrow(
        NotFoundException
      );

      expect(prisma.crmNote.findFirst).toHaveBeenCalledWith({
        where: { id: "soft-deleted-note", companyId: companyA, deletedAt: null },
      });
    });
  });
});
