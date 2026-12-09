import { SearchService } from "./search.service.js";

/**
 * F-09 — `total` must be the true match count (per-type count queries with the
 * same filters as the row queries) and `page`/`limit` must actually slice a
 * candidate set large enough to reach later pages.
 */
describe("SearchService — true total and pagination (F-09)", () => {
  const companyId = "company-aaa-111";

  const makePrisma = () => ({
    customer: { count: jest.fn(), findMany: jest.fn() },
    lead: { count: jest.fn(), findMany: jest.fn() },
  });

  const makeEntitlements = () => ({
    hasModuleAccess: jest.fn().mockResolvedValue(true),
  });

  const makeCustomerRow = (i: number) => ({
    id: `c-${i}`,
    firstName: "Acme",
    lastName: String(i),
    accountName: `Acme ${i}`,
    legalName: null,
    email: null,
    phone: null,
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns the sum of per-type counts as the true total", async () => {
    const prisma = makePrisma();
    prisma.customer.count.mockResolvedValue(25);
    prisma.lead.count.mockResolvedValue(15);
    prisma.customer.findMany.mockResolvedValue([]);
    prisma.lead.findMany.mockResolvedValue([]);

    const service = new SearchService(prisma as any, makeEntitlements() as any);

    const result = await service.search(
      companyId,
      "acme",
      ["customer", "lead"],
      1,
      20
    );

    expect(result.total).toBe(40);
    expect(result.items).toHaveLength(0);
    expect(prisma.customer.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ companyId, deletedAt: null }),
    });
    expect(prisma.lead.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ companyId, deletedAt: null }),
    });
    expect(prisma.customer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 20 })
    );
    expect(prisma.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 20 })
    );
  });

  it("uses the same where clause for count and row queries", async () => {
    const prisma = makePrisma();
    prisma.customer.count.mockResolvedValue(3);
    prisma.customer.findMany.mockResolvedValue([]);

    const service = new SearchService(prisma as any, makeEntitlements() as any);

    await service.search(companyId, "acme", ["customer"], 1, 10);

    const findManyArgs = prisma.customer.findMany.mock.calls[0][0];
    expect(prisma.customer.count).toHaveBeenCalledWith({
      where: findManyArgs.where,
    });
  });

  it("fetches enough candidates to return rows on page > 1", async () => {
    const prisma = makePrisma();
    const rows = Array.from({ length: 25 }, (_, i) => makeCustomerRow(i));
    prisma.customer.count.mockResolvedValue(25);
    prisma.customer.findMany.mockImplementation(async ({ take }: any) =>
      rows.slice(0, take)
    );

    const service = new SearchService(prisma as any, makeEntitlements() as any);

    const page2 = await service.search(companyId, "acme", ["customer"], 2, 5);

    expect(prisma.customer.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ take: 10 })
    );
    expect(page2.total).toBe(25);
    expect(page2.page).toBe(2);
    expect(page2.limit).toBe(5);
    expect(page2.items.map((i) => i.id)).toEqual([
      "c-5",
      "c-6",
      "c-7",
      "c-8",
      "c-9",
    ]);

    const page3 = await service.search(companyId, "acme", ["customer"], 3, 5);

    expect(prisma.customer.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ take: 15 })
    );
    expect(page3.items.map((i) => i.id)).toEqual([
      "c-10",
      "c-11",
      "c-12",
      "c-13",
      "c-14",
    ]);
  });

  it("keeps the response shape { items, total, page, limit }", async () => {
    const prisma = makePrisma();
    prisma.customer.count.mockResolvedValue(0);
    prisma.customer.findMany.mockResolvedValue([]);

    const service = new SearchService(prisma as any, makeEntitlements() as any);
    const result = await service.search(companyId, "acme", ["customer"], 1, 10);

    expect(Object.keys(result).sort()).toEqual(
      ["items", "limit", "page", "total"].sort()
    );
  });
});
