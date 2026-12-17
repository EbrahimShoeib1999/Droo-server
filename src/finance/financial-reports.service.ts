import { Injectable, InternalServerErrorException } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { Prisma, AccountType } from "@prisma/client";

export interface TrialBalanceResult {
  asOfDate: string;
  currency?: string;
  records?: unknown[];
  rows?: unknown[];
  totalDebit?: number;
  totalCredit?: number;
  accounts: Array<{
    accountId: string;
    accountCode: string;
    accountName: string;
    accountType: AccountType;
    debitBalance: number;
    creditBalance: number;
    balance: number;
  }>;
  totalDebits: number;
  totalCredits: number;
  isBalanced: boolean;
}

export interface GeneralLedgerResult {
  records?: unknown[];
  rows?: unknown[];
  account: {
    id: string;
    code: string;
    name: string;
    type: AccountType;
  };
  period: { from: string; to: string };
  openingBalance: number;
  entries: Array<{
    date: string;
    debit: number;
    credit: number;
    balanceChange: number;
    runningBalance: number;
    description: string;
    journalEntryId?: string;
    journalNumber?: string;
  }>;
  closingBalance: number;
}

export interface ProfitLossResult {
  period: { from: string; to: string };
  revenue: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
  totalRevenue: number;
  cogs: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
  totalCogs: number;
  grossProfit: number;
  operatingExpenses: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
  totalOperatingExpenses: number;
  operatingIncome: number;
  otherIncome: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
  totalOtherIncome: number;
  financeCosts: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
  totalFinanceCosts: number;
  netProfit: number;
}

export interface BalanceSheetResult {
  asOfDate: string;
  assets: {
    current: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
    nonCurrent: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
    totalCurrent: number;
    totalNonCurrent: number;
    totalAssets: number;
  };
  liabilities: {
    current: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
    nonCurrent: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
    totalCurrent: number;
    totalNonCurrent: number;
    totalLiabilities: number;
  };
  equity: Array<{ accountId: string; accountCode: string; accountName: string; amount: number }>;
  totalEquity: number;
  isBalanced: boolean;
}

@Injectable()
export class FinancialReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The ledger of record is the posted journal: JournalItem rows of POSTED
   * entries. GeneralLedger is a mirror only the accounting engine writes, so a
   * report reading it misses anything posted another way. Amounts are stored in
   * minor units (piastres/cents) and are returned in the same scale.
   */
  private journalWhere(
    companyId: string,
    opts: { asOf?: Date; from?: Date; to?: Date; accountIds?: string[] },
  ): Prisma.JournalItemWhereInput {
    const entry: Prisma.JournalEntryWhereInput = {
      companyId,
      status: "POSTED",
      deletedAt: null,
    };
    if (opts.asOf) entry.date = { lte: opts.asOf };
    else if (opts.from || opts.to) entry.date = { gte: opts.from, lte: opts.to };
    const where: Prisma.JournalItemWhereInput = { companyId, entry };
    if (opts.accountIds) where.accountId = { in: opts.accountIds };
    return where;
  }

  private async aggregate(
    companyId: string,
    opts: { asOf?: Date; from?: Date; to?: Date; accountIds?: string[] },
  ): Promise<Map<string, { debit: number; credit: number; balance: number }>> {
    const rows = await this.prisma.journalItem.groupBy({
      by: ["accountId"],
      where: this.journalWhere(companyId, opts),
      _sum: { debit: true, credit: true },
    });
    const out = new Map<string, { debit: number; credit: number; balance: number }>();
    for (const row of rows) {
      const debit = row._sum.debit ?? 0;
      const credit = row._sum.credit ?? 0;
      out.set(row.accountId, { debit, credit, balance: debit - credit });
    }
    return out;
  }

  private async currencyOf(companyId: string): Promise<string> {
    // the ledger's own currency wins: a company row can still hold the default
    // it was created with while its entries are posted in another currency
    const entry = await this.prisma.journalEntry.findFirst({
      where: { companyId, status: "POSTED", deletedAt: null },
      orderBy: { date: "desc" },
      select: { currency: true },
    });
    if (entry?.currency) return entry.currency;
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { defaultCurrency: true },
    });
    return company?.defaultCurrency ?? "EGP";
  }

  private async getAccountBalances(
    companyId: string,
    asOfDate?: Date,
    accountIds?: string[],
  ): Promise<Map<string, number>> {
    const totals = await this.aggregate(companyId, { asOf: asOfDate, accountIds });
    const balances = new Map<string, number>();
    for (const [accountId, t] of totals) balances.set(accountId, t.balance);
    return balances;
  }

  private async getPeriodBalances(
    companyId: string,
    fromDate: Date,
    toDate: Date,
    accountIds?: string[],
  ): Promise<Map<string, number>> {
    const totals = await this.aggregate(companyId, { from: fromDate, to: toDate, accountIds });
    const balances = new Map<string, number>();
    for (const [accountId, t] of totals) balances.set(accountId, t.balance);
    return balances;
  }

  async getTrialBalance(
    companyId: string,
    asOfDate?: Date,
    includeZeroBalance = false,
  ): Promise<TrialBalanceResult> {
    const accounts = await this.prisma.account.findMany({
      where: { companyId, isActive: true, deletedAt: null },
      orderBy: { code: "asc" },
    });

    const balances = await this.getAccountBalances(companyId, asOfDate);

    const result: TrialBalanceResult["accounts"] = [];
    for (const account of accounts) {
      const balance = balances.get(account.id) ?? 0;
      if (balance === 0 && !includeZeroBalance) continue;

      result.push({
        accountId: account.id,
        accountCode: account.code,
        accountName: account.name,
        accountType: account.type,
        debitBalance: balance > 0 ? balance : 0,
        creditBalance: balance < 0 ? Math.abs(balance) : 0,
        balance,
      });
    }

    const totalDebits = result.reduce((sum, r) => sum + r.debitBalance, 0);
    const totalCredits = result.reduce((sum, r) => sum + r.creditBalance, 0);

    const currency = await this.currencyOf(companyId);

    // `records` is the key the accounting screen reads; `accounts` stays for
    // the callers that already used it. Amounts are minor units.
    return {
      asOfDate: (asOfDate ?? new Date()).toISOString().split("T")[0],
      currency,
      records: result,
      rows: result,
      accounts: result,
      totalDebits,
      totalCredits,
      totalDebit: totalDebits,
      totalCredit: totalCredits,
      isBalanced: totalDebits === totalCredits,
    };
  }

  async getGeneralLedger(
    companyId: string,
    accountId: string,
    fromDate: Date,
    toDate: Date,
  ): Promise<GeneralLedgerResult> {
    const account = await this.prisma.account.findFirst({
      where: { id: accountId, companyId },
    });
    if (!account) throw new Error("Account not found");

    const openingBalance = await this.calculateBalance(companyId, accountId, fromDate);

    const entries = await this.prisma.journalItem.findMany({
      where: {
        companyId,
        accountId,
        entry: { companyId, status: "POSTED", deletedAt: null, date: { gte: fromDate, lte: toDate } },
      },
      orderBy: { entry: { date: "asc" } },
      include: {
        account: { select: { code: true, name: true } },
        entry: { select: { id: true, journalNumber: true, date: true, memo: true, reference: true } },
      },
    });

    let runningBalance = await this.calculateBalance(companyId, accountId, fromDate);

    const entriesResult = entries.map((entry: any) => {
      const balanceChange = entry.debit - entry.credit;
      runningBalance += balanceChange;
      return {
        date: (entry.entry?.date ?? entry.createdAt).toISOString().split("T")[0],
        debit: entry.debit,
        credit: entry.credit,
        balanceChange,
        runningBalance,
        description: entry.description ?? entry.entry?.memo ?? "",
        journalEntryId: entry.entry?.id,
        journalNumber: entry.entry?.journalNumber,
        reference: entry.entry?.reference ?? "",
      };
    });

    // the ledger screen reads `records`, one row per line with the account on it
    const records = entriesResult.map((e) => ({
      accountId: account.id,
      accountCode: account.code,
      accountName: account.name,
      date: e.date,
      description: e.description,
      debit: e.debit,
      credit: e.credit,
      balance: e.runningBalance,
      journalEntryId: e.journalEntryId,
    }));

    return {
      records,
      rows: records,
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
      },
      period: {
        from: fromDate.toISOString().split("T")[0],
        to: toDate.toISOString().split("T")[0],
      },
      openingBalance: await this.calculateBalance(companyId, accountId, fromDate),
      entries: entriesResult,
      closingBalance: runningBalance,
    };
  }

  private async calculateBalance(
    companyId: string,
    accountId: string,
    asOfDate: Date,
  ): Promise<number> {
    const totals = await this.aggregate(companyId, { asOf: asOfDate, accountIds: [accountId] });
    return totals.get(accountId)?.balance ?? 0;
  }

  async getProfitLoss(
    companyId: string,
    fromDate: Date,
    toDate: Date,
  ): Promise<ProfitLossResult> {
    const accounts = await this.prisma.account.findMany({
      where: {
        companyId,
        type: { in: [AccountType.INCOME, AccountType.EXPENSE] },
        isActive: true,
        deletedAt: null,
      },
      orderBy: { code: "asc" },
    });

    const balances = await this.getPeriodBalances(companyId, fromDate, toDate);

    const revenue: ProfitLossResult["revenue"] = [];
    const cogs: ProfitLossResult["cogs"] = [];
    const operatingExpenses: ProfitLossResult["operatingExpenses"] = [];
    const otherIncome: ProfitLossResult["otherIncome"] = [];
    const financeCosts: ProfitLossResult["financeCosts"] = [];

    for (const account of accounts) {
      const balance = balances.get(account.id) ?? 0;
      if (balance === 0) continue;

      // income is signed, not absolute: a contra account (sales returns) holds
      // a debit balance and must reduce revenue, not add to it
      const entry = {
        accountId: account.id,
        accountCode: account.code,
        accountName: account.name,
        amount: account.type === AccountType.INCOME ? -balance : Math.abs(balance),
      };

      // An account without a subType is treated as the ordinary case for its
      // type - revenue for income, operating expense for expense - instead of
      // falling into "other income", which used to report a company's whole
      // turnover as non-operating.
      // subType is free text and has been seeded in more than one case
      // ("OPERATING", "operating"), so it is compared case-insensitively. A
      // 41xx income account is operating revenue whatever its subType says:
      // sales revenue reported as other income is how totalRevenue came out 0
      // while the ledger held a posted sale.
      const subType = (account.subType ?? "").toLowerCase();
      if (account.type === AccountType.INCOME) {
        const isOperatingRevenue = account.code.startsWith("41");
        if (subType === "other" && !isOperatingRevenue) otherIncome.push(entry);
        else revenue.push(entry);
      } else if (account.type === AccountType.EXPENSE) {
        if (subType === "cogs") cogs.push(entry);
        else if (subType === "finance") financeCosts.push(entry);
        else operatingExpenses.push(entry);
      }
    }

    const totalRevenue = revenue.reduce((sum, r) => sum + r.amount, 0);
    const totalCogs = cogs.reduce((sum, r) => sum + r.amount, 0);
    const totalOperatingExpenses = operatingExpenses.reduce((sum, r) => sum + r.amount, 0);
    const totalOtherIncome = otherIncome.reduce((sum, r) => sum + r.amount, 0);
    const totalFinanceCosts = financeCosts.reduce((sum, r) => sum + r.amount, 0);

    const grossProfit = totalRevenue - totalCogs;
    const operatingIncome = grossProfit - totalOperatingExpenses;
    const netProfit = operatingIncome + totalOtherIncome - totalFinanceCosts;

    return {
      period: {
        from: fromDate.toISOString().split("T")[0],
        to: toDate.toISOString().split("T")[0],
      },
      revenue,
      totalRevenue,
      cogs,
      totalCogs,
      grossProfit,
      operatingExpenses,
      totalOperatingExpenses,
      operatingIncome,
      otherIncome,
      totalOtherIncome,
      financeCosts,
      totalFinanceCosts,
      netProfit,
    };
  }

  async getBalanceSheet(
    companyId: string,
    asOfDate?: Date,
  ): Promise<any> {
    // every account that carries a posted balance belongs on the sheet, active
    // or not: deactivating an account stops new entries, it does not make the
    // money disappear. The P&L below reads the same set, so the two sides of the
    // equation always come from one population.
    const accounts = await this.prisma.account.findMany({
      where: {
        companyId,
        type: { in: [AccountType.ASSET, AccountType.LIABILITY, AccountType.EQUITY] },
        deletedAt: null,
      },
      orderBy: { code: "asc" },
    });

    const balances = await this.getAccountBalances(companyId, asOfDate);

    const assets: any = { current: [], nonCurrent: [], totalCurrent: 0, totalNonCurrent: 0, totalAssets: 0 };
    const liabilities: any = { current: [], nonCurrent: [], totalCurrent: 0, totalNonCurrent: 0, totalLiabilities: 0 };
    const equity: any[] = [];
    let totalEquity = 0;

    for (const account of accounts) {
      const balance = balances.get(account.id) ?? 0;
      if (balance === 0) continue;

      // Signed, not absolute: an asset account holding a credit balance (a bank
      // overdrawn after paying a bill before any money came in) reduces assets
      // instead of adding to them. Liabilities and equity hold credits, so their
      // sign is flipped to read as positive amounts.
      const amount = account.type === AccountType.ASSET ? balance : -balance;
      const entry = { accountId: account.id, accountCode: account.code, accountName: account.name, amount };

      if (account.type === AccountType.ASSET) {
        if (account.subType === "current") {
          assets.current.push(entry);
          assets.totalCurrent += amount;
        } else {
          assets.nonCurrent.push(entry);
          assets.totalNonCurrent += amount;
        }
      } else if (account.type === AccountType.LIABILITY) {
        if (account.subType === "current") {
          liabilities.current.push(entry);
          liabilities.totalCurrent += amount;
        } else {
          liabilities.nonCurrent.push(entry);
          liabilities.totalNonCurrent += amount;
        }
      } else if (account.type === AccountType.EQUITY) {
        equity.push(entry);
        totalEquity += amount;
      }
    }

    assets.totalAssets = assets.totalCurrent + assets.totalNonCurrent;
    liabilities.totalLiabilities = liabilities.totalCurrent + liabilities.totalNonCurrent;

    // net income up to the same date, from the same posted lines
    const plBalances = await this.getAccountBalances(companyId, asOfDate);
    const plAccounts = await this.prisma.account.findMany({
      where: {
        companyId,
        type: { in: [AccountType.INCOME, AccountType.EXPENSE] },
        deletedAt: null,
      },
      select: { id: true, type: true },
    });
    let income = 0;
    let expense = 0;
    for (const account of plAccounts) {
      const balance = plBalances.get(account.id) ?? 0;
      if (account.type === AccountType.INCOME) income += -balance;
      else expense += balance;
    }
    const netIncome = income - expense;
    const currency = await this.currencyOf(companyId);

    // flat totals for the screen, sectioned detail for anything deeper
    const result = {
      asOfDate: (asOfDate ?? new Date()).toISOString().split("T")[0],
      currency,
      assets: assets.totalAssets,
      liabilities: liabilities.totalLiabilities,
      equity: totalEquity,
      netIncome,
      totalAssets: assets.totalAssets,
      totalLiabilities: liabilities.totalLiabilities,
      totalEquity,
      assetsDetail: assets,
      liabilitiesDetail: liabilities,
      equityDetail: equity,
      isBalanced: assets.totalAssets === liabilities.totalLiabilities + totalEquity + netIncome,
    };

    // A balance sheet that does not balance is a defect in the books, not a
    // report that politely says "false": the caller gets an error carrying the
    // numbers instead of a page nobody can trust.
    if (!result.isBalanced) {
      throw new InternalServerErrorException({
        code: "BALANCE_SHEET_UNBALANCED",
        message: "The balance sheet does not balance; the ledger needs review",
        details: {
          totalAssets: result.totalAssets,
          totalLiabilities: result.totalLiabilities,
          totalEquity: result.totalEquity,
          netIncome: result.netIncome,
          difference:
            result.totalAssets - (result.totalLiabilities + result.totalEquity + result.netIncome),
        },
      });
    }
    return result;
  }
}