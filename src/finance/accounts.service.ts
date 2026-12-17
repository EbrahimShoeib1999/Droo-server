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
  ) {}

  private readonly DEFAULT_CHART_OF_ACCOUNTS = [
    { code: "1000", name: "Current Assets", nameAr: "الأصول المتداولة", type: AccountType.ASSET, subType: "current", isSystemAccount: true },
    { code: "1100", name: "Cash and Cash Equivalents", nameAr: "النقد وما في حكمه", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1110", name: "Cash on Hand", nameAr: "صندوق النقدية", type: AccountType.ASSET, subType: "current", parentCode: "1100", isSystemAccount: true, allowManualEntries: true },
    { code: "1120", name: "Bank Accounts", nameAr: "الحسابات البنكية", type: AccountType.ASSET, subType: "current", parentCode: "1100", isSystemAccount: true, allowManualEntries: true },
    { code: "1200", name: "Accounts Receivable", nameAr: "الحسابات المدينة", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1210", name: "Trade Receivables", nameAr: "ذمم تجارية", type: AccountType.ASSET, subType: "current", parentCode: "1200", isSystemAccount: true, reconcile: true },
    { code: "1220", name: "Other Receivables", nameAr: "ذمم أخرى", type: AccountType.ASSET, subType: "current", parentCode: "1200", isSystemAccount: true },
    { code: "1300", name: "Inventory", nameAr: "المخزون", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1310", name: "Raw Materials", nameAr: "مواد خام", type: AccountType.ASSET, subType: "current", parentCode: "1300", isSystemAccount: true },
    { code: "1320", name: "Finished Goods", nameAr: "منتجات تامة", type: AccountType.ASSET, subType: "current", parentCode: "1300", isSystemAccount: true },
    { code: "1400", name: "Prepaid Expenses", nameAr: "مصروفات مدفوعة مقدماً", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1500", name: "Non-Current Assets", nameAr: "الأصول غير المتداولة", type: AccountType.ASSET, subType: "non_current", isSystemAccount: true },
    { code: "1510", name: "Property, Plant & Equipment", nameAr: "الممتلكات والمصانع والمعدات", type: AccountType.ASSET, subType: "non_current", parentCode: "1500", isSystemAccount: true },
    { code: "1520", name: "Accumulated Depreciation", nameAr: "إهلاك متراكم", type: AccountType.ASSET, subType: "non_current", parentCode: "1500", isSystemAccount: true },
    { code: "1530", name: "Intangible Assets", nameAr: "أصول غير ملموسة", type: AccountType.ASSET, subType: "non_current", parentCode: "1500", isSystemAccount: true },

    { code: "2000", name: "Current Liabilities", nameAr: "الالتزامات المتداولة", type: AccountType.LIABILITY, subType: "current", isSystemAccount: true },
    { code: "2100", name: "Accounts Payable", nameAr: "الحسابات الدائنة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2110", name: "Trade Payables", nameAr: "ذمم تجارية دائنة", type: AccountType.LIABILITY, subType: "current", parentCode: "2100", isSystemAccount: true, reconcile: true },
    { code: "2120", name: "Other Payables", nameAr: "ذمم أخرى دائنة", type: AccountType.LIABILITY, subType: "current", parentCode: "2100", isSystemAccount: true },
    { code: "2200", name: "Accrued Expenses", nameAr: "مصروفات مستحقة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2300", name: "VAT Payable", nameAr: "ضريبة القيمة المضافة مستحقة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2400", name: "Zakat Payable", nameAr: "الزكاة مستحقة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2500", name: "Short-term Loans", nameAr: "قروض قصيرة الأجل", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },

    { code: "3000", name: "Equity", nameAr: "حقوق الملكية", type: AccountType.EQUITY, subType: "equity", isSystemAccount: true },
    { code: "3100", name: "Share Capital", nameAr: "رأس المال", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },
    { code: "3200", name: "Retained Earnings", nameAr: "الأرباح المحتجزة", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },
    { code: "3300", name: "Current Year Earnings", nameAr: "أرباح السنة الحالية", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },

    { code: "4000", name: "Revenue", nameAr: "الإيرادات", type: AccountType.INCOME, subType: "operating", isSystemAccount: true },
    { code: "4100", name: "Sales Revenue", nameAr: "إيرادات المبيعات", type: AccountType.INCOME, subType: "operating", parentCode: "4000", isSystemAccount: true },
    { code: "4110", name: "Product Sales", nameAr: "مبيعات منتجات", type: AccountType.INCOME, subType: "operating", parentCode: "4100", isSystemAccount: true },
    { code: "4120", name: "Service Revenue", nameAr: "إيرادات خدمات", type: AccountType.INCOME, subType: "operating", parentCode: "4100", isSystemAccount: true },
    // contra revenue: credit notes debit this instead of the sales account, so
    // net revenue stays readable in the income statement
    { code: "4103", name: "Sales Returns", nameAr: "مرتجع مبيعات", type: AccountType.INCOME, subType: "operating", parentCode: "4100", isSystemAccount: true },
    { code: "4200", name: "Other Income", nameAr: "إيرادات أخرى", type: AccountType.INCOME, subType: "non_operating", parentCode: "4000", isSystemAccount: true },

    { code: "5000", name: "Cost of Goods Sold", nameAr: "تكلفة البضاعة المباعة", type: AccountType.EXPENSE, subType: "cogs", isSystemAccount: true },
    { code: "5100", name: "Direct Materials", nameAr: "مواد مباشرة", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },
    { code: "5200", name: "Direct Labor", nameAr: "عمالة مباشرة", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },
    { code: "5300", name: "Manufacturing Overhead", nameAr: "تكاليف تصنيع غير مباشرة", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },

    { code: "6000", name: "Operating Expenses", nameAr: "مصروفات تشغيلية", type: AccountType.EXPENSE, subType: "operating", isSystemAccount: true },
    { code: "6100", name: "Salaries and Wages", nameAr: "الرواتب والأجور", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6200", name: "Rent Expense", nameAr: "إيجارات", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6300", name: "Utilities", nameAr: "مرافق", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6400", name: "Depreciation Expense", nameAr: "مصروف إهلاك", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6500", name: "Marketing Expense", nameAr: "مصروفات تسويق", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6600", name: "Professional Fees", nameAr: "أتعاب مهنية", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6700", name: "Travel Expense", nameAr: "مصروفات سفر", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },

    { code: "7000", name: "Finance Costs", nameAr: "تكاليف تمويل", type: AccountType.EXPENSE, subType: "finance", isSystemAccount: true },
    { code: "7100", name: "Interest Expense", nameAr: "مصروف فوائد", type: AccountType.EXPENSE, subType: "finance", parentCode: "7000", isSystemAccount: true },
    { code: "7200", name: "Bank Charges", nameAr: "رسوم بنكية", type: AccountType.EXPENSE, subType: "finance", parentCode: "7000", isSystemAccount: true },
  ];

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

  async seedDefaultChart(companyId: string, actorId: string) {
    const existing = await this.prisma.account.count({ where: { companyId, deletedAt: null } });
    if (existing > 0) {
      return { message: "Chart of accounts already exists", count: existing };
    }

    const accountMap = new Map<string, string>();

    for (const acc of this.DEFAULT_CHART_OF_ACCOUNTS) {
      let parentId: string | null = null;
      if (acc.parentCode) {
        parentId = accountMap.get(acc.parentCode) ?? null;
      }

      const created = await this.prisma.account.create({
        data: {
          companyId,
          code: acc.code,
          name: acc.name,
          type: acc.type,
          subType: acc.subType ?? "",
          parentId,
          description: "",
          isSystemAccount: acc.isSystemAccount,
          isActive: true,
          currency: "SAR",
          currentBalance: 0,
          reconcile: acc.reconcile ?? false,
          allowManualEntries: acc.allowManualEntries ?? true,
        },
      });
      accountMap.set(acc.code, created.id);
    }

    await this.auditService.record(companyId, actorId, {
      action: "CHART_OF_ACCOUNTS_SEEDED",
      resourceType: "Account",
      resourceId: companyId,
      after: { count: this.DEFAULT_CHART_OF_ACCOUNTS.length },
    });

    return { message: "Default chart of accounts seeded", count: this.DEFAULT_CHART_OF_ACCOUNTS.length };
  }
}