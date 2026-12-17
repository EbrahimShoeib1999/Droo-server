import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { resolveCompanyCurrency } from "./company-currency.js";
import { Prisma, AccountType } from "@prisma/client";
import { seedCompanyAccounting } from "./default-chart.js";
import { FinancialReportsService } from "./financial-reports.service.js";

export interface CreateAccountDto {
  code: string;
  name: string;
  nameAr?: string;
  type: AccountType;
  subType?: string;
  parentId?: string | null;
  description?: string;
  isSystemAccount?: boolean;
  currency?: string;
  currentBalance?: number;
  reconcile?: boolean;
  allowManualEntries?: boolean;
}

export interface UpdateAccountDto {
  name?: string;
  nameAr?: string;
  subType?: string;
  parentId?: string | null;
  description?: string;
  isActive?: boolean;
  currency?: string;
  reconcile?: boolean;
  allowManualEntries?: boolean;
}

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly financialReports: FinancialReportsService,
  ) {}


  async list(companyId: string, includeInactive = false) {
    return this.prisma.account.findMany({
      where: {
        companyId,
        deletedAt: null,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { code: "asc" },
    });
  }

  async getTree(companyId: string) {
    const accounts = await this.list(companyId, true);
    type AccountNode = (typeof accounts)[number] & { children: AccountNode[] };
    const accountMap = new Map<string, AccountNode>(accounts.map((a) => [a.id, { ...a, children: [] }]));
    const roots: AccountNode[] = [];

    for (const account of accounts) {
      const node = accountMap.get(account.id)!;
      if (account.parentId && accountMap.has(account.parentId)) {
        accountMap.get(account.parentId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }

    return roots;
  }

  async get(companyId: string, id: string) {
    const account = await this.prisma.account.findFirst({
      where: { id, companyId, deletedAt: null },
      include: {
        parent: true,
        children: { where: { deletedAt: null } },
        journalItems: { take: 10, orderBy: { createdAt: "desc" } },
      },
    });
    if (!account) throw new NotFoundException("Account not found");
    return account;
  }

  async create(companyId: string, actorId: string, dto: CreateAccountDto) {
    if (dto.parentId) {
      const parent = await this.prisma.account.findFirst({
        where: { id: dto.parentId, companyId, deletedAt: null },
      });
      if (!parent) throw new NotFoundException("Parent account not found");
    }

    // Idempotent by contract: the same code and type is the same account, so a
    // retry (the invoice path retries account creation) gets the existing row
    // back instead of a 400. A code reused for a different type is a real
    // conflict and says so.
    const existing = await this.prisma.account.findFirst({
      where: { companyId, code: dto.code, deletedAt: null },
    });
    if (existing) {
      if (existing.type !== dto.type) {
        throw new ConflictException(
          `Account code ${dto.code} already exists as ${existing.type} ("${existing.name}"); ` +
            `refusing to reuse it as ${dto.type}`,
        );
      }
      return { account: existing, created: false };
    }

    // a balance only ever comes from the ledger; an opening balance is an
    // opening journal entry, not a number typed into the account form
    if (dto.currentBalance !== undefined && dto.currentBalance !== 0) {
      throw new BadRequestException(
        "Accounts start at zero; record an opening balance with an opening journal entry",
      );
    }

    const account = await this.prisma.account.create({
      data: {
        companyId,
        code: dto.code,
        name: dto.name,
        type: dto.type,
        subType: dto.subType ?? "",
        parentId: dto.parentId ?? null,
        description: dto.description ?? null,
        isSystemAccount: dto.isSystemAccount ?? false,
        currency: dto.currency ?? (await resolveCompanyCurrency(this.prisma, companyId)),
        currentBalance: 0,
        reconcile: dto.reconcile ?? false,
        allowManualEntries: dto.allowManualEntries ?? true,
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: "ACCOUNT_CREATED",
      resourceType: "Account",
      resourceId: account.id,
      after: { code: account.code, name: account.name, type: account.type },
    });

    return { account, created: true };
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateAccountDto) {
    const account = await this.prisma.account.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!account) throw new NotFoundException("Account not found");

    if (account.isSystemAccount && !dto.isActive) {
      throw new ForbiddenException("Cannot deactivate system account");
    }

    if (dto.parentId) {
      if (dto.parentId === id) throw new BadRequestException("Account cannot be its own parent");
      const parent = await this.prisma.account.findFirst({
        where: { id: dto.parentId, companyId, deletedAt: null },
      });
      if (!parent) throw new NotFoundException("Parent account not found");
      if (await this.wouldCreateCycle(id, dto.parentId)) {
        throw new BadRequestException("Setting this parent would create a cycle");
      }
    }

    const before = { ...account };
    const updated = await this.prisma.account.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
        ...(dto.subType !== undefined && { subType: dto.subType }),
        ...(dto.parentId !== undefined && { parentId: dto.parentId }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.reconcile !== undefined && { reconcile: dto.reconcile }),
        ...(dto.allowManualEntries !== undefined && { allowManualEntries: dto.allowManualEntries }),
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: "ACCOUNT_UPDATED",
      resourceType: "Account",
      resourceId: id,
      before: { name: before.name, isActive: before.isActive, parentId: before.parentId },
      after: { name: updated.name, isActive: updated.isActive, parentId: updated.parentId },
    });

    return updated;
  }

  private async wouldCreateCycle(accountId: string, newParentId: string): Promise<boolean> {
    let currentId: string | null = newParentId;
    while (currentId) {
      if (currentId === accountId) return true;
      const parent: { parentId: string | null } | null = await this.prisma.account.findUnique({
        where: { id: currentId },
        select: { parentId: true },
      });
      currentId = parent?.parentId ?? null;
    }
    return false;
  }

  async deactivate(companyId: string, actorId: string, id: string) {
    const account = await this.prisma.account.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!account) throw new NotFoundException("Account not found");

    if (account.isSystemAccount) {
      throw new ForbiddenException("Cannot deactivate system account");
    }

    const hasChildren = await this.prisma.account.findFirst({
      where: { parentId: id, companyId, deletedAt: null },
    });
    if (hasChildren) throw new BadRequestException("Cannot deactivate account with active children");

    const hasBalance = account.currentBalance !== 0;
    if (hasBalance) throw new BadRequestException("Cannot deactivate account with non-zero balance");

    const hasActivity = await this.prisma.journalItem.findFirst({
      where: { accountId: id, companyId },
    });
    if (hasActivity) throw new BadRequestException("Cannot deactivate account with transaction history");

    return this.update(companyId, actorId, id, { isActive: false });
  }

  /**
   * The ledger is the source of truth; Account.currentBalance is a cache. This
   * returns every account where the two disagree, so a fresh environment can be
   * checked instead of trusted.
   */
  async balanceConsistency(companyId: string) {
    const accounts = await this.prisma.account.findMany({
      where: { companyId, deletedAt: null },
      select: { id: true, code: true, name: true, currentBalance: true },
      orderBy: { code: "asc" },
    });
    const items = await this.prisma.journalItem.groupBy({
      by: ["accountId"],
      where: { companyId, entry: { status: "POSTED", deletedAt: null } },
      _sum: { debit: true, credit: true },
    });
    const ledger = new Map(
      items.map((row) => [row.accountId, (row._sum.debit ?? 0) - (row._sum.credit ?? 0)]),
    );
    const differences = accounts
      .map((account) => {
        const fromLedger = ledger.get(account.id) ?? 0;
        return {
          accountId: account.id,
          code: account.code,
          name: account.name,
          stored: account.currentBalance,
          ledger: fromLedger,
          difference: account.currentBalance - fromLedger,
        };
      })
      .filter((row) => row.difference !== 0);

    // the reports are a second opinion on the same ledger: a screen showing
    // less than the books is a defect even when every stored balance agrees, so
    // the trial balance is recomputed the way the screen asks for it and every
    // account it reports differently is listed with the entries that explain it
    const report = await this.financialReports.getTrialBalance(companyId, undefined, true);
    const reportRows = (report as any).records ?? (report as any).accounts ?? [];
    const reportByAccount = new Map<string, number>(
      reportRows.map((row: any) => [row.accountId, row.balance ?? 0]),
    );
    const reportDifferences = accounts
      .map((account) => {
        const fromLedger = ledger.get(account.id) ?? 0;
        const fromReport = reportByAccount.get(account.id) ?? 0;
        return {
          accountId: account.id,
          code: account.code,
          name: account.name,
          ledger: fromLedger,
          report: fromReport,
          difference: fromReport - fromLedger,
        };
      })
      .filter((row) => row.difference !== 0);

    // entries dated after today explain a report that is smaller than the
    // ledger, and they are listed instead of hidden
    const today = new Date();
    const futureEntries = await this.prisma.journalEntry.findMany({
      where: { companyId, status: "POSTED", deletedAt: null, date: { gt: today } },
      select: { id: true, journalNumber: true, date: true },
      orderBy: { date: "asc" },
      take: 20,
    });

    return {
      checked: accounts.length,
      consistent: differences.length === 0 && reportDifferences.length === 0,
      differences,
      reportVsLedger: {
        checked: accounts.length,
        consistent: reportDifferences.length === 0,
        differences: reportDifferences,
        entriesDatedAfterToday: futureEntries.length,
        futureEntries,
      },
    };
  }

  async seedDefaultChart(companyId: string, actorId: string) {
    const existing = await this.prisma.account.count({ where: { companyId, deletedAt: null } });
    if (existing > 0) {
      return { message: "Chart of accounts already exists", count: existing };
    }

    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { defaultCurrency: true },
    });
    const result = await seedCompanyAccounting(this.prisma, companyId, company?.defaultCurrency ?? "SAR");

    await this.auditService.record(companyId, actorId, {
      action: "CHART_OF_ACCOUNTS_SEEDED",
      resourceType: "Account",
      resourceId: companyId,
      after: { count: result.chart.created },
    });

    return { message: "Default chart of accounts seeded", count: result.chart.created };
  }
}