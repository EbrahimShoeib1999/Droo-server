import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { Prisma, AccountType } from "@prisma/client";

export interface TrialBalanceResult {
  asOfDate: string;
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

  private async getAccountBalances(
    companyId: string,
    asOfDate: Date,
    accountIds?: string[],
  ): Promise<Map<string, number>> {
    const where: Prisma.GeneralLedgerWhereInput = {
      companyId,
      createdAt: { lte: asOfDate },
    };
    if (accountIds) where.accountId = { in: accountIds };

    const entries = await this.prisma.generalLedger.findMany({
      where,
      select: { accountId: true, balanceChange: true },
    });

    const balances = new Map<string, number>();
    for (const entry of entries) {
      const current = balances.get(entry.accountId) ?? 0;
      balances.set(entry.accountId, current + entry.balanceChange);
    }
    return balances;
  }

  private async getPeriodBalances(
    companyId: string,
    fromDate: Date,
    toDate: Date,
    accountIds?: string[],
  ): Promise<Map<string, number>> {
    const where: Prisma.GeneralLedgerWhereInput = {
      companyId,
      createdAt: { gte: fromDate, lte: toDate },
    };
    if (accountIds) where.accountId = { in: accountIds };

    const entries = await this.prisma.generalLedger.findMany({
      where,
      select: { accountId: true, balanceChange: true },
    });

    const balances = new Map<string, number>();
    for (const entry of entries) {
      const current = balances.get(entry.accountId) ?? 0;
      balances.set(entry.accountId, current + entry.balanceChange);
    }
    return balances;
  }

  async getTrialBalance(
    companyId: string,
    asOfDate: Date,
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

    return {
      asOfDate: asOfDate.toISOString().split("T")[0],
      accounts: result,
      totalDebits,
      totalCredits,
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

    const entries = await this.prisma.generalLedger.findMany({
      where: {
        companyId,
        accountId,
        createdAt: { gte: fromDate, lte: toDate },
      },
      orderBy: { createdAt: "asc" },
      include: {
        account: { select: { code: true, name: true } },
      },
    });

    let runningBalance = await this.calculateBalance(companyId, accountId, fromDate);

    const entriesResult = entries.map((entry) => {
      runningBalance += entry.balanceChange;
      return {
        date: entry.createdAt.toISOString().split("T")[0],
        debit: entry.debit,
        credit: entry.credit,
        balanceChange: entry.balanceChange,
        runningBalance,
        description: entry.description ?? "",
      };
    });

    return {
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
    const entries = await this.prisma.generalLedger.findMany({
      where: {
        companyId,
        accountId,
        createdAt: { lte: asOfDate },
      },
      select: { balanceChange: true },
    });
    return entries.reduce((sum, e) => sum + e.balanceChange, 0);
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

      const entry = {
        accountId: account.id,
        accountCode: account.code,
        accountName: account.name,
        amount: Math.abs(balance),
      };

      if (account.type === AccountType.INCOME) {
        if (account.subType === "operating") revenue.push(entry);
        else otherIncome.push(entry);
      } else if (account.type === AccountType.EXPENSE) {
        if (account.subType === "cogs") cogs.push(entry);
        else if (account.subType === "operating") operatingExpenses.push(entry);
        else if (account.subType === "finance") financeCosts.push(entry);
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
    asOfDate: Date,
  ): Promise<any> {
    const accounts = await this.prisma.account.findMany({
      where: {
        companyId,
        type: { in: [AccountType.ASSET, AccountType.LIABILITY, AccountType.EQUITY] },
        isActive: true,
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

      const absBalance = Math.abs(balance);
      const entry = { accountId: account.id, accountCode: account.code, accountName: account.name, amount: absBalance };

      if (account.type === AccountType.ASSET) {
        if (account.subType === "current") {
          assets.current.push(entry);
          assets.totalCurrent += absBalance;
        } else {
          assets.nonCurrent.push(entry);
          assets.totalNonCurrent += absBalance;
        }
      } else if (account.type === AccountType.LIABILITY) {
        if (account.subType === "current") {
          liabilities.current.push(entry);
          liabilities.totalCurrent += absBalance;
        } else {
          liabilities.nonCurrent.push(entry);
          liabilities.totalNonCurrent += absBalance;
        }
      } else if (account.type === AccountType.EQUITY) {
        equity.push(entry);
        totalEquity += absBalance;
      }
    }

    assets.totalAssets = assets.totalCurrent + assets.totalNonCurrent;
    liabilities.totalLiabilities = liabilities.totalCurrent + liabilities.totalNonCurrent;

    return {
      asOfDate: asOfDate.toISOString().split("T")[0],
      assets,
      liabilities,
      equity,
      totalEquity,
      isBalanced: assets.totalAssets === liabilities.totalLiabilities + totalEquity,
    };
  }
}