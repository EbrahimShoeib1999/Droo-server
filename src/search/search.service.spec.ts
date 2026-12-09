import { SearchService } from "./search.service.js";

describe("SearchService", () => {
  // F-09: the service now issues a per-type `count()` alongside `findMany()`.
  const prisma: any = {
    employee: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([{ id: "e1", name: "Alice", employeeNumber: "E1", jobTitle: "Dev" }]) },
    customer: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([{ id: "c1", name: "Acme", email: "a@x", phone: "1" }]) },
    lead: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    deal: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    departmentTask: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    project: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    invoice: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
  };
  const entitlements: any = { hasModuleAccess: jest.fn().mockResolvedValue(true) };
  const svc = new SearchService(prisma, entitlements);

  it("returns entitlement-allowed entity types", async () => {
    const res = await svc.search("c1", "a", undefined, 1, 20);
    expect(res.items.some((i) => i.type === "employee")).toBe(true);
    expect(res.items.some((i) => i.type === "customer")).toBe(true);
  });

  it("excludes entities whose module is not entitled", async () => {
    entitlements.hasModuleAccess.mockImplementation(async (_c: string, m: string) => m !== "crm");
    const res = await svc.search("c1", "a", undefined, 1, 20);
    expect(res.items.some((i) => i.type === "customer")).toBe(false);
    expect(res.items.some((i) => i.type === "employee")).toBe(true);
  });

  it("paginates combined results", async () => {
    entitlements.hasModuleAccess.mockResolvedValue(true);
    const res = await svc.search("c1", "a", undefined, 2, 1);
    expect(res.page).toBe(2);
    expect(res.limit).toBe(1);
    expect(res.items.length).toBeLessThanOrEqual(1);
  });
});