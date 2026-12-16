import { AutomationService } from "./automation.service.js";

describe("AutomationService reliability", () => {
  function make(prisma: any, notifications: any = { create: jest.fn() }) {
    return new AutomationService(prisma, notifications);
  }

  function membersFor(...userIds: string[]) {
    return { findMany: jest.fn().mockImplementation(async ({ where }: any) =>
      (where.userId?.in ?? []).filter((id: string) => userIds.includes(id)).map((userId: string) => ({ userId })),
    ) };
  }

  it("skips duplicate events (create-first P2002) without notifying", async () => {
    const prisma: any = {
      companyMembership: membersFor("u1"),
      automationEvent: {
        create: jest.fn().mockRejectedValue({ code: "P2002" }),
        findUnique: jest.fn().mockResolvedValue({ id: "e1", outcome: "notified" }),
        update: jest.fn(),
      },
    };
    const notifications = { create: jest.fn() };
    const svc = make(prisma, notifications);
    const res: any = await svc.fireIdempotent({
      companyId: "c1", ruleId: "r1", entityId: "x", period: "day",
      recipientUserIds: ["u1"], title: "t", message: "m",
    });
    expect(res.outcome).toBe("skipped_duplicate");
    expect(notifications.create).not.toHaveBeenCalled();
    expect(prisma.automationEvent.update).not.toHaveBeenCalled();
  });

  it("records skipped_no_recipients when recipient list is empty", async () => {
    const prisma: any = {
      companyMembership: membersFor(),
      automationEvent: {
        create: jest.fn().mockResolvedValue({ id: "e2" }),
        update: jest.fn().mockImplementation(async ({ data }: any) => ({ id: "e2", ...data })),
      },
    };
    const svc = make(prisma, { create: jest.fn() });
    const res: any = await svc.fireIdempotent({
      companyId: "c1", ruleId: "r1", entityId: "x", period: "once",
      recipientUserIds: [], title: "t", message: "m",
    });
    expect(res.outcome).toBe("skipped_no_recipients");
    expect(prisma.automationEvent.create).toHaveBeenCalledTimes(1);
    expect(prisma.automationEvent.create.mock.calls[0][0].data.outcome).toBe("in_progress");
  });

  it("filters out recipients who are not ACTIVE members of the company", async () => {
    const prisma: any = {
      companyMembership: membersFor("u1"),
      automationEvent: {
        create: jest.fn().mockResolvedValue({ id: "e4" }),
        update: jest.fn().mockImplementation(async ({ data }: any) => ({ id: "e4", ...data })),
      },
    };
    const notifications = { create: jest.fn().mockResolvedValue({}) };
    const svc = make(prisma, notifications);
    const res: any = await svc.fireIdempotent({
      companyId: "c1", ruleId: "r1", entityId: "x", period: "day",
      recipientUserIds: ["u1", "outsider"], title: "t", message: "m",
    });
    expect(notifications.create).toHaveBeenCalledTimes(1);
    expect(notifications.create.mock.calls[0][0].userId).toBe("u1");
    expect(res.outcome).toBe("notified");
    expect(res.notifiedCount).toBe(1);
  });

  it("notifies recipients once (deduped) and records the event", async () => {
    const prisma: any = {
      companyMembership: membersFor("u1", "u2"),
      automationEvent: {
        create: jest.fn().mockResolvedValue({ id: "e3" }),
        update: jest.fn().mockImplementation(async ({ data }: any) => ({ id: "e3", ...data })),
      },
    };
    const notifications = { create: jest.fn().mockResolvedValue({}) };
    const svc = make(prisma, notifications);
    const res: any = await svc.fireIdempotent({
      companyId: "c1", ruleId: "r1", entityId: "x", period: "day",
      recipientUserIds: ["u1", "u2", "u2"], title: "t", message: "m",
    });
    expect(notifications.create).toHaveBeenCalledTimes(2);
    expect(res.outcome).toBe("notified");
    expect(res.notifiedCount).toBe(2);
  });

  it("records failed outcome with errorMessage when every notification fails", async () => {
    const prisma: any = {
      companyMembership: membersFor("u1"),
      automationEvent: {
        create: jest.fn().mockResolvedValue({ id: "e5" }),
        update: jest.fn().mockImplementation(async ({ data }: any) => ({ id: "e5", ...data })),
      },
    };
    const notifications = { create: jest.fn().mockRejectedValue(new Error("boom")) };
    const svc = make(prisma, notifications);
    const res: any = await svc.fireIdempotent({
      companyId: "c1", ruleId: "r1", entityId: "x", period: "day",
      recipientUserIds: ["u1"], title: "t", message: "m",
    });
    expect(res.outcome).toBe("failed");
    expect(res.notifiedCount).toBe(0);
    expect(res.errorMessage).toContain("boom");
  });

  it("scan continues with the next invoice after one invoice fails", async () => {
    let createCalls = 0;
    const prisma: any = {
      invoice: {
        findMany: jest.fn().mockResolvedValue([
          { id: "inv1", invoiceNumber: "INV-1" },
          { id: "inv2", invoiceNumber: "INV-2" },
        ]),
      },
      companyMembership: {
        findMany: jest.fn()
          .mockResolvedValueOnce([{ userId: "uAdmin" }])
          .mockImplementation(async ({ where }: any) =>
            (where.userId?.in ?? []).map((userId: string) => ({ userId })),
          ),
      },
      automationEvent: {
        create: jest.fn().mockImplementation(async () => {
          createCalls += 1;
          if (createCalls === 1) throw new Error("db down");
          return { id: "e6" };
        }),
        update: jest.fn().mockImplementation(async ({ data }: any) => ({ id: "e6", ...data })),
      },
    };
    const notifications = { create: jest.fn().mockResolvedValue({}) };
    const svc = make(prisma, notifications);
    const res: any = await svc.scanOverdueInvoices("c1");
    expect(res.scanned).toBe(2);
    expect(res.events[0].outcome).toBe("failed");
    expect(res.events[0].errorMessage).toContain("db down");
    expect(res.events[1].outcome).toBe("notified");
  });
});
