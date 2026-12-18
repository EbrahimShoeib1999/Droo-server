import "reflect-metadata";
import { NotFoundException } from "@nestjs/common";
import { QuotationsController } from "./quotations.controller";
import { QuotationsService } from "./quotations.service";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator.js";

describe("Quotations approval & permission hardening (F-02)", () => {
  describe("Controller permission metadata", () => {
    it("requires crm.manage_contracts for create", () => {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, QuotationsController.prototype.create)).toEqual([
        "crm.manage_contracts",
      ]);
    });

    it("requires crm.manage_contracts for update", () => {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, QuotationsController.prototype.update)).toEqual([
        "crm.manage_contracts",
      ]);
    });

    it("requires crm.manage_contracts for patch", () => {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, QuotationsController.prototype.patch)).toEqual([
        "crm.manage_contracts",
      ]);
    });

    it("requires crm.manage_contracts for approve", () => {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, QuotationsController.prototype.approve)).toEqual([
        "crm.manage_contracts",
      ]);
    });

    it("requires crm.delete for remove", () => {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, QuotationsController.prototype.remove)).toEqual([
        "crm.delete",
      ]);
    });
  });

  describe("Service approval behavior", () => {
    const companyA = "company-a";
    const userA = "user-a";

    const makePrisma = () =>
      ({
        company: { findUnique: jest.fn().mockResolvedValue({ defaultCurrency: "SAR" }) },
        customer: { findFirst: jest.fn() },
        deal: { findFirst: jest.fn() },
        crmQuotation: {
          findFirst: jest.fn(),
          create: jest.fn(),
          update: jest.fn(),
        },
      }) as any;

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it("create() stores approvalStatus pending even when client sends approvalStatus=approved", async () => {
      const prisma = makePrisma();
      const service = new QuotationsService(prisma);
      prisma.crmQuotation.create.mockImplementation(async ({ data }: any) => ({
        id: "q-1",
        companyId: data.companyId,
        title: data.title,
        status: data.status,
        form: data.form,
        total: data.total,
        currency: data.currency,
        contactId: data.contactId,
        dealId: data.dealId,
        createdBy: data.createdBy,
        approvalStatus: data.approvalStatus,
        approvedAt: null,
        approvedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const res = await service.create(
        {
          title: "Quote",
          form: { lines: [] },
          approvalStatus: "approved",
          approvedBy: "attacker",
          approvedAt: "2020-01-01T00:00:00.000Z",
        } as any,
        companyA,
        userA
      );

      expect(prisma.crmQuotation.create).toHaveBeenCalledTimes(1);
      const createArg = prisma.crmQuotation.create.mock.calls[0][0];
      expect(createArg.data.approvalStatus).toBe("pending");
      expect(createArg.data.approvedBy).toBeUndefined();
      expect(createArg.data.approvedAt).toBeUndefined();
      expect(res.approvalStatus).toBe("pending");
    });

    it("update() does not persist approvalStatus when client sends it", async () => {
      const prisma = makePrisma();
      const service = new QuotationsService(prisma);
      prisma.crmQuotation.findFirst.mockResolvedValue({
        id: "q-1",
        companyId: companyA,
        title: "Old",
        status: "draft",
        form: { lines: [] },
        total: 0,
        currency: "SAR",
        contactId: null,
        dealId: null,
        createdBy: userA,
        approvalStatus: "pending",
        approvedAt: null,
        approvedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });
      prisma.crmQuotation.update.mockImplementation(async ({ data }: any) => ({
        id: "q-1",
        companyId: companyA,
        title: data.title ?? "Old",
        status: data.status ?? "draft",
        form: { lines: [] },
        total: 0,
        currency: "SAR",
        contactId: null,
        dealId: null,
        createdBy: userA,
        approvalStatus: "pending",
        approvedAt: null,
        approvedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      await service.update(
        "q-1",
        {
          title: "New title",
          approvalStatus: "approved",
          approvedBy: "attacker",
          approvedAt: "2020-01-01T00:00:00.000Z",
        } as any,
        companyA
      );

      expect(prisma.crmQuotation.update).toHaveBeenCalledTimes(1);
      const updateArg = prisma.crmQuotation.update.mock.calls[0][0];
      expect(updateArg.where).toEqual({ id: "q-1" });
      expect(updateArg.data).toEqual({ title: "New title" });
      expect(updateArg.data).not.toHaveProperty("approvalStatus");
      expect(updateArg.data).not.toHaveProperty("approvedBy");
      expect(updateArg.data).not.toHaveProperty("approvedAt");
    });

    it("approve() sets approved state using the authenticated actor", async () => {
      const prisma = makePrisma();
      const service = new QuotationsService(prisma);
      prisma.crmQuotation.findFirst.mockResolvedValue({
        id: "q-1",
        companyId: companyA,
        deletedAt: null,
      });
      prisma.crmQuotation.update.mockImplementation(async ({ data }: any) => ({
        id: "q-1",
        companyId: companyA,
        title: "Quote",
        status: "draft",
        form: { lines: [] },
        total: 0,
        currency: "SAR",
        contactId: null,
        dealId: null,
        createdBy: userA,
        approvalStatus: data.approvalStatus,
        approvedAt: data.approvedAt,
        approvedBy: data.approvedBy,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const before = Date.now();
      const res = await service.approve("q-1", companyA, userA);
      const after = Date.now();

      expect(prisma.crmQuotation.findFirst).toHaveBeenCalledWith({
        where: { id: "q-1", companyId: companyA, deletedAt: null },
      });
      const updateArg = prisma.crmQuotation.update.mock.calls[0][0];
      expect(updateArg.data.approvalStatus).toBe("approved");
      expect(updateArg.data.approvedBy).toBe(userA);
      expect(updateArg.data.approvedAt).toBeInstanceOf(Date);
      expect(updateArg.data.approvedAt.getTime()).toBeGreaterThanOrEqual(before);
      expect(updateArg.data.approvedAt.getTime()).toBeLessThanOrEqual(after);
      expect(res.approvalStatus).toBe("approved");
      expect(res.approvedBy).toBe(userA);
      expect(typeof res.approvedAt).toBe("string");
    });

    it("approve() rejects cross-company/not-found with NotFoundException", async () => {
      const prisma = makePrisma();
      const service = new QuotationsService(prisma);
      prisma.crmQuotation.findFirst.mockResolvedValue(null);

      await expect(service.approve("q-missing", companyA, userA)).rejects.toBeInstanceOf(
        NotFoundException
      );
      expect(prisma.crmQuotation.update).not.toHaveBeenCalled();
    });
  });
});
