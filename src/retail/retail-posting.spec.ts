import { BadRequestException } from "@nestjs/common";
import { RetailAccountingService } from "./retail-accounting.service.js";
import { RetailStockService } from "./retail-stock.service.js";

/**
 * The value side of retail: every movement that changes what the stock is worth
 * posts a balanced entry inside the movement's own transaction, and the roles it
 * needs are named when they are missing instead of guessed.
 *
 * A balanced entry is the one property every posting shares, so it is asserted
 * on each of them rather than trusted.
 */

const ACCOUNTS = {
  cashOnHand: "acc-cash",
  bankAccounts: "acc-bank",
  inventory: "acc-inventory",
  cogs: "acc-cogs",
  tradePayables: "acc-payables",
  salesRevenue: "acc-sales",
  vatPayable: "acc-vat",
  salesReturns: "acc-returns",
  inventoryShrinkage: "acc-shrinkage",
  cashShortage: "acc-cashshort",
  openingBalances: "acc-opening",
};

function accountingWith(accounts: Record<string, string | undefined> = ACCOUNTS) {
  const drafts: any[] = [];
  const tx: any = {
    journal: { findFirst: jest.fn(async () => ({ id: "j-gen" })) },
  };
  const engine: any = {
    createDraft: jest.fn(async (_companyId: string, _actorId: string, input: any) => {
      drafts.push(input);
      return { id: `je-${drafts.length}` };
    }),
    post: jest.fn(async () => ({ status: "POSTED" })),
  };
  const mapping: any = { getDefaultAccounts: jest.fn(async () => accounts) };
  return { service: new RetailAccountingService({} as any, engine, mapping), drafts, engine, tx };
}

function balanced(lines: any[]): { debit: number; credit: number } {
  return {
    debit: lines.reduce((sum, line) => sum + line.debit, 0),
    credit: lines.reduce((sum, line) => sum + line.credit, 0),
  };
}

const movement = (kind: string, quantity: number, unitCost: number | null = 7_500) => ({
  companyId: "c1",
  actorId: "u1",
  movementId: `mv-${kind}-${quantity}`,
  kind: kind as any,
  quantity,
  unitCost,
  reference: "REF-1",
  date: new Date("2026-12-19T10:00:00Z"),
});

describe("stock movements post value", () => {
  it("a receipt debits inventory and credits the supplier for the pieces that came in", async () => {
    const { service, drafts, tx } = accountingWith();

    const entryId = await service.postStockMovement(tx, movement("RECEIPT", 10));

    expect(entryId).toBe("je-1");
    expect(drafts).toHaveLength(1);
    const lines = drafts[0].lines;
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ accountId: "acc-inventory", debit: 75_000, credit: 0 });
    expect(lines[1]).toMatchObject({ accountId: "acc-payables", debit: 0, credit: 75_000 });
    expect(balanced(lines)).toEqual({ debit: 75_000, credit: 75_000 });
    expect(drafts[0]).toMatchObject({ sourceType: "retail_stock", sourceId: "mv-RECEIPT-10" });
  });

  it("a count that finds one piece missing books a loss against inventory", async () => {
    const { service, drafts, tx } = accountingWith();

    await service.postStockMovement(tx, movement("COUNT", -1));

    const lines = drafts[0].lines;
    expect(lines[0]).toMatchObject({ accountId: "acc-shrinkage", debit: 7_500, credit: 0 });
    expect(lines[1]).toMatchObject({ accountId: "acc-inventory", debit: 0, credit: 7_500 });
    expect(balanced(lines)).toEqual({ debit: 7_500, credit: 7_500 });
  });

  it("a count that finds an extra piece reverses it", async () => {
    const { service, drafts, tx } = accountingWith();

    await service.postStockMovement(tx, movement("ADJUSTMENT", 2));

    const lines = drafts[0].lines;
    expect(lines[0]).toMatchObject({ accountId: "acc-inventory", debit: 15_000, credit: 0 });
    expect(lines[1]).toMatchObject({ accountId: "acc-shrinkage", debit: 0, credit: 15_000 });
    expect(balanced(lines)).toEqual({ debit: 15_000, credit: 15_000 });
  });

  it("a transfer posts nothing: the same goods in another warehouse are worth the same", async () => {
    const { service, drafts, engine, tx } = accountingWith();

    expect(await service.postStockMovement(tx, movement("TRANSFER_OUT", -4))).toBeNull();
    expect(await service.postStockMovement(tx, movement("TRANSFER_IN", 4))).toBeNull();

    expect(drafts).toHaveLength(0);
    expect(engine.createDraft).not.toHaveBeenCalled();
  });

  it("a sale and a return are left to the till, so their cost is not counted twice", async () => {
    const { service, drafts, tx } = accountingWith();

    expect(await service.postStockMovement(tx, movement("SALE", -3))).toBeNull();
    expect(await service.postStockMovement(tx, movement("RETURN", 1))).toBeNull();
    expect(drafts).toHaveLength(0);
  });

  it("refuses by name when the chart has no inventory account", async () => {
    const { service, tx } = accountingWith({ ...ACCOUNTS, inventory: undefined });

    await expect(service.postStockMovement(tx, movement("RECEIPT", 1))).rejects.toThrow(/المخزون/);
  });

  it("refuses a value movement with no cost instead of booking nothing", async () => {
    const { service, drafts, tx } = accountingWith();

    await expect(service.postStockMovement(tx, movement("COUNT", -1, null))).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.postStockMovement(tx, movement("COUNT", -1, 0))).rejects.toThrow(/تكلفة/);
    expect(drafts).toHaveLength(0);
  });
});

describe("the drawer posts value", () => {
  it("opening cash debits the drawer and credits opening balances, never revenue", async () => {
    const { service, drafts, tx } = accountingWith();

    const entryId = await service.postShiftOpening(tx, {
      companyId: "c1",
      actorId: "u1",
      shiftId: "sh-1",
      reference: "SH-1",
      date: new Date("2026-12-19T09:00:00Z"),
      amount: 100_000,
    });

    expect(entryId).toBe("je-1");
    const lines = drafts[0].lines;
    expect(lines[0]).toMatchObject({ accountId: "acc-cash", debit: 100_000, credit: 0 });
    expect(lines[1]).toMatchObject({ accountId: "acc-opening", debit: 0, credit: 100_000 });
    expect(balanced(lines)).toEqual({ debit: 100_000, credit: 100_000 });
    expect(lines.some((line: any) => line.accountId === "acc-sales")).toBe(false);
  });

  it("a short drawer is an expense and a real fall in cash", async () => {
    const { service, drafts, tx } = accountingWith();

    await service.postShiftDifference(tx, {
      companyId: "c1",
      actorId: "u1",
      shiftId: "sh-1",
      reference: "SH-1",
      date: new Date("2026-12-19T20:00:00Z"),
      difference: -1_000,
    });

    const lines = drafts[0].lines;
    expect(lines[0]).toMatchObject({ accountId: "acc-cashshort", debit: 1_000, credit: 0 });
    expect(lines[1]).toMatchObject({ accountId: "acc-cash", debit: 0, credit: 1_000 });
    expect(balanced(lines)).toEqual({ debit: 1_000, credit: 1_000 });
  });

  it("an over drawer is the same entry reversed", async () => {
    const { service, drafts, tx } = accountingWith();

    await service.postShiftDifference(tx, {
      companyId: "c1",
      actorId: "u1",
      shiftId: "sh-1",
      reference: "SH-1",
      date: new Date("2026-12-19T20:00:00Z"),
      difference: 500,
    });

    const lines = drafts[0].lines;
    expect(lines[0]).toMatchObject({ accountId: "acc-cash", debit: 500, credit: 0 });
    expect(lines[1]).toMatchObject({ accountId: "acc-cashshort", debit: 0, credit: 500 });
    expect(balanced(lines)).toEqual({ debit: 500, credit: 500 });
  });

  it("a drawer that matches its arithmetic posts nothing", async () => {
    const { service, drafts, tx } = accountingWith();

    expect(
      await service.postShiftDifference(tx, {
        companyId: "c1",
        actorId: "u1",
        shiftId: "sh-1",
        reference: "SH-1",
        date: new Date(),
        difference: 0,
      }),
    ).toBeNull();
    expect(drafts).toHaveLength(0);
  });
});

describe("stock movements keep their entry", () => {
  function stockService(accounting: any) {
    const updates: any[] = [];
    const tx: any = {
      $executeRaw: jest.fn(async () => 1),
      $queryRaw: jest.fn(async () => [{ quantity: 0 }]),
      retailStockMovement: {
        create: jest.fn(async ({ data }: any) => ({ id: "mv-1", ...data })),
        update: jest.fn(async ({ data }: any) => {
          updates.push(data);
          return data;
        }),
      },
      retailStockBalance: { update: jest.fn(async ({ data }: any) => data) },
      retailVariant: {
        findFirst: jest.fn(async () => ({ purchasePrice: 7_500 })),
        findUnique: jest.fn(async () => ({ size: "", color: "", product: { name: "قميص" } })),
      },
    };
    return {
      service: new RetailStockService({} as any, { record: jest.fn() } as any, accounting),
      tx,
      updates,
    };
  }

  it("writes the entry id onto the movement that posted it", async () => {
    const accounting = { postStockMovement: jest.fn(async () => "je-9") };
    const { service, tx, updates } = stockService(accounting);

    await service.applyMovement(tx, {
      companyId: "c1",
      warehouseId: "w1",
      variantId: "v1",
      kind: "RECEIPT" as any,
      quantity: 5,
      unitCost: 7_500,
      createdById: "u1",
    });

    expect(accounting.postStockMovement).toHaveBeenCalledTimes(1);
    expect(accounting.postStockMovement.mock.calls[0][1]).toMatchObject({
      kind: "RECEIPT",
      quantity: 5,
      unitCost: 7_500,
      movementId: "mv-1",
    });
    expect(updates).toEqual([{ journalEntryId: "je-9" }]);
  });

  it("a count difference is valued at the piece cost, not at zero", async () => {
    const accounting = { postStockMovement: jest.fn(async () => "je-10") };
    const { service, tx } = stockService(accounting);
    (tx as any).$queryRaw = jest.fn(async () => [{ quantity: 5 }]);

    await service.applyMovement(tx, {
      companyId: "c1",
      warehouseId: "w1",
      variantId: "v1",
      kind: "COUNT" as any,
      quantity: -1,
      unitCost: 7_500,
      createdById: "u1",
    });

    expect(accounting.postStockMovement.mock.calls[0][1].unitCost).toBe(7_500);
  });
});

describe("goods in transit stay visible", () => {
  it("counts what left one warehouse and has not arrived in the other", async () => {
    const prisma: any = {
      retailTransfer: {
        findMany: jest.fn(async () => [
          { lines: [{ variantId: "v1", quantity: 4 }, { variantId: "v2", quantity: 1 }] },
          { lines: [{ variantId: "v1", quantity: 2 }] },
        ]),
      },
    };
    const service = new RetailStockService(prisma, { record: jest.fn() } as any, {} as any);

    const totals = await service.inTransitByVariant("c1");

    expect(totals.get("v1")).toBe(6);
    expect(totals.get("v2")).toBe(1);
    expect(prisma.retailTransfer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: "c1", status: "SENT" } }),
    );
  });

  it("every balance row of a variant reports the same in-transit number", async () => {
    const prisma: any = {
      retailStockBalance: {
        findMany: jest.fn(async () => [
          { variantId: "v1", warehouseId: "w1", quantity: 4 },
          { variantId: "v2", warehouseId: "w1", quantity: 9 },
        ]),
      },
      retailTransfer: {
        findMany: jest.fn(async () => [{ lines: [{ variantId: "v1", quantity: 4 }] }]),
      },
    };
    const service = new RetailStockService(prisma, { record: jest.fn() } as any, {} as any);

    const rows = await service.balances("c1");

    expect(rows[0]).toMatchObject({ variantId: "v1", quantity: 4, inTransit: 4 });
    expect(rows[1]).toMatchObject({ variantId: "v2", quantity: 9, inTransit: 0 });
    // on hand + in transit is the shop's real total, before and after the trip
    expect(rows[0].quantity + rows[0].inTransit).toBe(8);
    // and the API states it, so no screen has to add the two numbers itself
    expect(rows[0].total).toBe(8);
    expect(rows[1].total).toBe(9);
  });
});
