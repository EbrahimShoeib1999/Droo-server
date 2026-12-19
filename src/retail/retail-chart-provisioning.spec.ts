import { describe, expect, it, jest } from "@jest/globals";
import { PlatformController } from "../platform/platform.controller.js";
import { DocumentAccountingService } from "../finance/document-accounting.service.js";
import { RetailAccountingService } from "./retail-accounting.service.js";
import { DEFAULT_CHART_OF_ACCOUNTS } from "../finance/default-chart.js";

/**
 * The case that hurts: a company was created before the drawer's over/short
 * account existed, so its chart has everything except 6900. Enabling retail on
 * that company must leave it able to close its first shift, not fail on the
 * first posting with "the chart has no account for cash over/short".
 */

type Row = Record<string, any>;

function buildFakePrisma(options: { withCashDifference: boolean }) {
  const accounts: Row[] = DEFAULT_CHART_OF_ACCOUNTS.filter(
    (acc) => options.withCashDifference || acc.code !== "6900",
  ).map((acc, index) => ({
    id: `acc-${acc.code}`,
    code: acc.code,
    name: acc.name,
    type: acc.type,
    subType: acc.subType ?? "",
    isSystemAccount: acc.isSystemAccount,
    isActive: true,
    deletedAt: null,
    parentId: acc.parentCode ? `acc-${acc.parentCode}` : null,
    currency: "EGP",
    currentBalance: 0,
    reconcile: acc.reconcile ?? false,
    allowManualEntries: acc.allowManualEntries ?? true,
    order: index,
  }));

  const companyModules: Row[] = [];
  const journal = { id: "journal-gen", code: "GEN", companyId: "c1" };

  const prisma: any = {
    accounts,
    companyModules,
    company: {
      findUnique: jest.fn(async () => ({ id: "c1", name: "شركة قديمة", status: "ACTIVE", currency: "EGP" })),
    },
    moduleCatalog: {
      findUnique: jest.fn(async ({ where }: any) => ({ id: `mod-${where.key}`, key: where.key, name: "Retail", isActive: true })),
    },
    subscription: {
      findUnique: jest.fn(async () => ({
        id: "sub-1",
        status: "ACTIVE",
        currentPeriodEnd: new Date("2099-01-01"),
        plan: { id: "plan-1", entitlements: [{ moduleKey: "retail", isIncluded: true }] },
      })),
    },
    platformModuleOverride: {
      findUnique: jest.fn(async () => null),
      delete: jest.fn(async () => ({})),
    },
    companyModule: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const key = where.companyId_moduleKey;
        const found = companyModules.find(
          (row) => row.companyId === key.companyId && row.moduleKey === key.moduleKey,
        );
        if (found) {
          Object.assign(found, update);
          return found;
        }
        const row = { id: `cm-${companyModules.length + 1}`, ...create };
        companyModules.push(row);
        return row;
      }),
    },
    account: {
      findFirst: jest.fn(async ({ where }: any) => {
        const hit = accounts.find(
          (row) =>
            row.companyId === undefined ||
            row.companyId === where.companyId,
        ) && accounts.find(
          (row) =>
            row.code === where.code &&
            (where.companyId === undefined || row.companyId === undefined || row.companyId === where.companyId) &&
            (where.deletedAt === undefined || row.deletedAt === where.deletedAt),
        );
        return hit ? { id: hit.id, code: hit.code } : null;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        accounts
          .filter((row) => (where?.companyId ? row.companyId === undefined || row.companyId === where.companyId : true))
          .filter((row) => (where?.isActive === undefined ? true : row.isActive === where.isActive))
          .map((row) => ({
            id: row.id,
            code: row.code,
            name: row.name,
            type: row.type,
            isSystemAccount: row.isSystemAccount,
          })),
      ),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `acc-${data.code}-${accounts.length}`, companyId: "c1", deletedAt: null, isActive: true, ...data };
        accounts.push(row);
        return row;
      }),
    },
    journal: {
      findFirst: jest.fn(async () => journal),
    },
    $transaction: jest.fn(async (cb: any) => cb(prisma)),
  };

  return prisma;
}

function buildController(prisma: any) {
  const auditService = { record: jest.fn(async () => ({})) };
  return new PlatformController(
    prisma,
    auditService as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
}

describe("enabling retail gives the company the accounts retail posts to", () => {
  it("creates the missing over/short account in the same step as the switch", async () => {
    const prisma = buildFakePrisma({ withCashDifference: false });
    const controller = buildController(prisma);

    expect(prisma.accounts.some((row: Row) => row.code === "6900")).toBe(false);

    await controller.enableCompanyModule(
      { user: { id: "admin-1", email: "admin@droo.local" }, headers: {} } as any,
      "c1",
      "retail",
    );

    const account = prisma.accounts.find((row: Row) => row.code === "6900");
    expect(account).toBeDefined();
    expect(account.name).toBe("فروق نقدية (عجز/زيادة)");
    expect(account.parentId).toBe("acc-6000");
    expect(prisma.companyModules.find((row: Row) => row.moduleKey === "retail")?.isEnabled).toBe(true);
  });

  it("is idempotent: a second enable adds no second account", async () => {
    const prisma = buildFakePrisma({ withCashDifference: false });
    const controller = buildController(prisma);
    const request = { user: { id: "admin-1" }, headers: {} } as any;

    await controller.enableCompanyModule(request, "c1", "retail");
    const afterFirst = prisma.accounts.filter((row: Row) => row.code === "6900").length;

    await controller.enableCompanyModule(request, "c1", "retail");
    const afterSecond = prisma.accounts.filter((row: Row) => row.code === "6900").length;

    expect(afterFirst).toBe(1);
    expect(afterSecond).toBe(1);
    expect(prisma.companyModules.filter((row: Row) => row.moduleKey === "retail")).toHaveLength(1);
  });

  it("leaves an account the company already had exactly as it was", async () => {
    const prisma = buildFakePrisma({ withCashDifference: true });
    prisma.accounts.find((row: Row) => row.code === "6900").name = "اسم الشركة الخاص";
    const controller = buildController(prisma);

    await controller.enableCompanyModule({ user: { id: "admin-1" }, headers: {} } as any, "c1", "retail");

    const rows = prisma.accounts.filter((row: Row) => row.code === "6900");
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("اسم الشركة الخاص");
  });

  it("names the account by its current name when it is still missing", async () => {
    // The refusal has to send the user to an account that exists. It used to
    // say «عجز النقدية» while the account had already been renamed, so the
    // person reading it would search for a name that is nowhere in the chart.
    const prisma = buildFakePrisma({ withCashDifference: false });
    const mapping = new DocumentAccountingService(prisma);
    const engine = { createDraft: jest.fn(), post: jest.fn() } as any;
    const service = new RetailAccountingService(prisma, engine, mapping);

    await expect(
      service.postShiftDifference(prisma, {
        companyId: "c1",
        actorId: "user-1",
        shiftId: "shift-1",
        reference: "SHIFT-1",
        date: new Date("2026-12-19T20:00:00Z"),
        difference: -1500,
      }),
    ).rejects.toThrow(/فروق نقدية/);

    await expect(
      service.postShiftDifference(prisma, {
        companyId: "c1",
        actorId: "user-1",
        shiftId: "shift-1",
        reference: "SHIFT-1",
        date: new Date("2026-12-19T20:00:00Z"),
        difference: -1500,
      }),
    ).rejects.not.toThrow(/عجز النقدية/);
  });

  it("closes a shift with a difference onto 6900 without the posting refusing", async () => {
    const prisma = buildFakePrisma({ withCashDifference: false });
    const controller = buildController(prisma);
    await controller.enableCompanyModule({ user: { id: "admin-1" }, headers: {} } as any, "c1", "retail");

    const mapping = new DocumentAccountingService(prisma);
    const drafts: any[] = [];
    const engine = {
      createDraft: jest.fn(async (_companyId: string, _actorId: string, input: any) => {
        drafts.push(input);
        return { id: "entry-1" };
      }),
      post: jest.fn(async () => ({ id: "entry-1" })),
    } as any;

    const service = new RetailAccountingService(prisma, engine, mapping);
    const entryId = await service.postShiftDifference(prisma, {
      companyId: "c1",
      actorId: "user-1",
      shiftId: "shift-1",
      reference: "SHIFT-1",
      date: new Date("2026-12-19T20:00:00Z"),
      difference: -2000,
    });

    expect(entryId).toBe("entry-1");
    expect(drafts).toHaveLength(1);
    const shortageAccount = prisma.accounts.find((row: Row) => row.code === "6900");
    expect(drafts[0].lines[0].accountId).toBe(shortageAccount.id);
    expect(drafts[0].lines[0].debit).toBe(2000);
    expect(drafts[0].lines[1].accountId).toBe(prisma.accounts.find((row: Row) => row.code === "1110").id);
  });
});
