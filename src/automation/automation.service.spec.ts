import { AutomationService } from "./automation.service.js";

describe("AutomationService reliability", () => {
  function make(prisma: any, notifications: any = { create: jest.fn() }) {
    return new AutomationService(prisma, notifications);
  }

  it("skips duplicate events (idempotent) without notifying", async () => {
    const prisma: any = {
      automationEvent: {
        findUnique: jest.fn().mockResolvedValue({ id: "e1", outcome: "notified" }),
        create: jest.fn(),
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
    expect(prisma.automationEvent.create).not.toHaveBeenCalled();
  });

  it("records skipped_no_recipients when recipient list is empty", async () => {
    const prisma: any = {
      automationEvent: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "e2", outcome: "skipped_no_recipients" }),
      },
    };
    const svc = make(prisma, { create: jest.fn() });
    const res: any = await svc.fireIdempotent({
      companyId: "c1", ruleId: "r1", entityId: "x", period: "once",
      recipientUserIds: [], title: "t", message: "m",
    });
    expect(res.outcome).toBe("skipped_no_recipients");
    expect(prisma.automationEvent.create).toHaveBeenCalledTimes(1);
  });

  it("notifies recipients once and records the event", async () => {
    const prisma: any = {
      automationEvent: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "e3", outcome: "notified", notifiedCount: 2 }),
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
  });
});