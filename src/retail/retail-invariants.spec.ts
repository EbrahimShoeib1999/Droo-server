import { BadRequestException } from "@nestjs/common";
import { RetailStockService } from "./retail-stock.service.js";
import { RetailPosService } from "./retail-pos.service.js";
import { allocateDiscount, lineTax } from "./retail-shared.js";

/**
 * The three promises the module makes to a shop, tested where they are decided:
 * stock is the sum of its movements, a sale cannot take more than the shelf
 * holds, and a drawer that does not match its own arithmetic has to be
 * explained before it closes.
 */

function stockServiceWith(quantity: number, calls: { movements: any[]; balances: any[] }) {
  const prisma: any = {
    $executeRaw: jest.fn(async () => 1),
    $queryRaw: jest.fn(async () => [{ quantity }]),
    retailStockMovement: {
      create: jest.fn(async ({ data }: any) => {
        calls.movements.push(data);
        return { id: `mv-${calls.movements.length}`, ...data };
      }),
      update: jest.fn(async ({ data }: any) => data),
    },
    retailStockBalance: {
      update: jest.fn(async ({ data }: any) => {
        calls.balances.push(data);
        return data;
      }),
    },
    retailVariant: {
      findUnique: jest.fn(async () => ({ size: "L", color: "أزرق", product: { name: "قميص" } })),
    },
  };
  const accounting = { postStockMovement: jest.fn(async () => null) };
  return {
    service: new RetailStockService(prisma, { record: jest.fn() } as any, accounting as any),
    prisma,
    accounting,
  };
}

describe("retail stock", () => {
  it("refuses a movement that would take the balance below zero, and writes nothing", async () => {
    const calls = { movements: [] as any[], balances: [] as any[] };
    const { service, prisma } = stockServiceWith(2, calls);

    await expect(
      service.applyMovement(prisma as any, {
        companyId: "c1",
        warehouseId: "w1",
        variantId: "v1",
        kind: "SALE" as any,
        quantity: -3,
        createdById: "u1",
      }),
    ).rejects.toThrow(BadRequestException);

    expect(calls.movements).toHaveLength(0);
    expect(calls.balances).toHaveLength(0);
  });

  it("moves the balance by exactly the movement it writes", async () => {
    const calls = { movements: [] as any[], balances: [] as any[] };
    const { service, prisma } = stockServiceWith(10, calls);

    const next = await service.applyMovement(prisma as any, {
      companyId: "c1",
      warehouseId: "w1",
      variantId: "v1",
      kind: "SALE" as any,
      quantity: -3,
      unitCost: 6_000,
      createdById: "u1",
    });

    expect(next).toBe(7);
    expect(calls.movements).toHaveLength(1);
    expect(calls.movements[0]).toMatchObject({ quantity: -3, unitCost: 6_000, kind: "SALE" });
    expect(calls.balances[0]).toEqual({ quantity: 7 });
  });

  it("a receipt raises the balance by what came in", async () => {
    const calls = { movements: [] as any[], balances: [] as any[] };
    const { service, prisma } = stockServiceWith(4, calls);

    const next = await service.applyMovement(prisma as any, {
      companyId: "c1",
      warehouseId: "w1",
      variantId: "v1",
      kind: "RECEIPT" as any,
      quantity: 6,
      createdById: "u1",
    });

    expect(next).toBe(10);
  });
});

describe("retail money", () => {
  it("splits a discount so the parts add back to the whole", () => {
    const parts = allocateDiscount(1_000, [3_333, 3_333, 3_334]);
    expect(parts.reduce((sum, value) => sum + value, 0)).toBe(1_000);
  });

  it("never discounts more than the basket is worth", () => {
    const parts = allocateDiscount(9_999, [1_000, 1_000]);
    expect(parts.reduce((sum, value) => sum + value, 0)).toBe(2_000);
  });

  it("computes VAT the way the ledger stores the rate (percent × 10,000)", () => {
    // 15% of 300.00 is 45.00
    expect(lineTax(30_000, 150_000)).toBe(4_500);
    expect(lineTax(30_000, 0)).toBe(0);
  });
});

describe("retail shift close", () => {
  function posServiceWith(shift: any, sales: any[], cashRefund: number) {
    const tx: any = {
      retailShift: {
        findFirst: jest.fn(async () => shift),
        update: jest.fn(async ({ data }: any) => ({ ...shift, ...data })),
      },
      retailSale: { findMany: jest.fn(async () => sales) },
      retailReturn: { aggregate: jest.fn(async () => ({ _sum: { cashRefund } })) },
    };
    const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
    const service = new RetailPosService(
      prisma,
      { record: jest.fn() } as any,
      {} as any,
      { postShiftDifference: jest.fn(async () => null), postShiftOpening: jest.fn(async () => null) } as any,
    );
    return { service, tx };
  }

  it("refuses to close on a difference nobody explained", async () => {
    const { service } = posServiceWith(
      { id: "s1", companyId: "c1", status: "OPEN", openingCash: 50_000 },
      [{ cashPaid: 35_000, changeDue: 500 }],
      11_500,
    );

    await expect(
      service.closeShift("c1", "u1", "s1", { closingCash: 72_000 }),
    ).rejects.toThrow(/لازم تكتب سببه/);
  });

  it("closes with zero difference when the drawer holds opening + cash − refunds", async () => {
    const { service } = posServiceWith(
      { id: "s1", companyId: "c1", status: "OPEN", openingCash: 50_000 },
      [{ cashPaid: 35_000, changeDue: 500 }],
      11_500,
    );

    const closed = await service.closeShift("c1", "u1", "s1", { closingCash: 73_000 });
    expect(closed.expectedCash).toBe(73_000);
    expect(closed.difference).toBe(0);
  });
});
