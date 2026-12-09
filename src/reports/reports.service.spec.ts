import { ReportsService } from "./reports.service.js";

describe("ReportsService", () => {
  function make(entitled: Record<string, boolean>) {
    const prisma: any = {
      departmentTask: { count: jest.fn().mockResolvedValue(4) },
      project: { count: jest.fn().mockResolvedValue(2) },
      attendance: { count: jest.fn().mockResolvedValue(3) },
      crmActivity: { count: jest.fn().mockResolvedValue(5) },
      invoice: { count: jest.fn().mockResolvedValue(1) },
    };
    const entitlements: any = {
      hasModuleAccess: jest.fn(async (_c: string, m: string) => !!entitled[m]),
    };
    return { svc: new ReportsService(prisma, entitlements), prisma };
  }

  it("daily returns real counts and gates crm/finance", async () => {
    const { svc } = make({ crm: true, finance: false });
    const res = await svc.daily("c1", "2026-12-06");
    expect(res.tasksCreated).toBe(4);
    expect(res.crmActivities).toBe(5);
    expect(res.invoicesIssued).toBeNull();
  });

  it("performance computes completionRate = completed/max(created,1)", async () => {
    const { svc } = make({});
    const res = await svc.performance("c1", "2026-12-01", "2026-12-06");
    expect(res.tasksCreated).toBe(4);
    expect(res.tasksCompleted).toBe(4);
    expect(res.completionRate).toBe(1);
  });
});