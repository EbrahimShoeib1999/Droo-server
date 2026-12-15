import { BadRequestException, ConflictException } from "@nestjs/common";
import { RealEstateService } from "../real-estate/real-estate.service.js";
import { FacilitiesService } from "../facilities/facilities.service.js";
import { AgencyService } from "../agency/agency.service.js";
import { AutomationService } from "../automation/automation.service.js";

describe("Vertical & automation domain invariants", () => {
  it("RealEstateService.activateLease rejects overlapping active lease on same unit", async () => {
    const prisma: any = {
      remLease: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: "l1",
            companyId: "c1",
            unitId: "u1",
            status: "draft",
            startDate: new Date("2026-01-01"),
            endDate: new Date("2026-12-31"),
          })
          .mockResolvedValueOnce({ id: "l0", code: "LSE-0001" }),
      },
      $transaction: jest.fn(async (fn: any) => fn(prisma)),
    };
    const svc = new RealEstateService(prisma, { log: jest.fn() } as any);
    await expect(svc.activateLease("c1", "actor1", "l1")).rejects.toThrow(ConflictException);
  });

  it("RealEstateService.recordPayment returns existing record on duplicate idempotencyKey", async () => {
    const existing = { id: "pay-1", code: "PAY-0001", idempotencyKey: "idem-123" };
    const prisma: any = {
      remPayment: {
        findFirst: jest.fn().mockResolvedValue(existing),
      },
    };
    const svc = new RealEstateService(prisma, { log: jest.fn() } as any);
    const res = await svc.recordPayment("c1", "actor1", {
      leaseId: "l1",
      amount: 1000,
      idempotencyKey: "idem-123",
    });
    expect(res).toBe(existing);
  });

  it("FacilitiesService.transitionWorkOrder rejects invalid status transitions", async () => {
    const prisma: any = {
      fmWorkOrder: {
        findFirst: jest.fn().mockResolvedValue({
          id: "wo-1",
          companyId: "c1",
          status: "completed",
          statusHistory: [],
        }),
      },
    };
    const svc = new FacilitiesService(prisma, { log: jest.fn() } as any);
    await expect(svc.transitionWorkOrder("c1", "u1", "wo-1", "in_progress")).rejects.toThrow(
      BadRequestException,
    );
  });

  it("AgencyService.transitionCampaign rejects invalid transitions", async () => {
    const prisma: any = {
      mktCampaign: {
        findFirst: jest.fn().mockResolvedValue({
          id: "cmp-1",
          companyId: "c1",
          status: "completed",
          statusHistory: [],
        }),
      },
    };
    const svc = new AgencyService(prisma, { log: jest.fn() } as any);
    await expect(svc.transitionCampaign("c1", "u1", "cmp-1", "active")).rejects.toThrow(
      BadRequestException,
    );
  });

  it("AutomationService.fireIdempotent skips duplicate event within same period", async () => {
    const prisma: any = {
      companyMembership: {
        findMany: jest.fn().mockResolvedValue([{ userId: "u1" }]),
      },
      automationEvent: {
        create: jest.fn().mockRejectedValue({ code: "P2002" }),
        findUnique: jest.fn().mockResolvedValue({ id: "ev-1", outcome: "notified" }),
        update: jest.fn(),
      },
    };
    const notifications: any = { create: jest.fn() };
    const svc = new AutomationService(prisma, notifications);
    const res = await svc.fireIdempotent({
      companyId: "c1",
      ruleId: "invoice_overdue",
      entityId: "inv-1",
      period: "day",
      recipientUserIds: ["u1"],
      title: "Overdue",
      message: "Overdue",
    });
    expect(res.outcome).toBe("skipped_duplicate");
    expect(notifications.create).not.toHaveBeenCalled();
  });
});
