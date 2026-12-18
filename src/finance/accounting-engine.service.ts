import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { resolveCompanyCurrency } from "./company-currency.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma, AccountType, JournalEntryStatus } from "@prisma/client";
import { DocumentSequencesService } from "./fiscal-periods.service.js";

export interface JournalLineInput {
  accountId: string;
  partnerId?: string;
  description?: string;
  debit: number;
  credit: number;
  taxId?: string;
  taxAmount?: number;
  analyticAccountId?: string;
  costCenterId?: string;
  maturityDate?: Date | string;
}

export interface CreateJournalEntryInput {
  journalId: string;
  date: Date | string;
  reference?: string;
  notes?: string;
  lines: JournalLineInput[];
  currency?: string;
  sourceType?: string;
  sourceId?: string;
  partnerId?: string;
  reversalOfId?: string;
  idempotencyKey?: string;
}

export interface PostJournalEntryInput {
  idempotencyKey?: string;
}

export interface JournalLineWithAccount extends JournalLineInput {
  account: {
    id: string;
    code: string;
    name: string;
    type: AccountType;
    isActive: boolean;
    currency: string;
    allowManualEntries: boolean;
  };
}

export interface PostingResult {
  journalEntry: {
    id: string;
    journalNumber: string;
    status: JournalEntryStatus;
    postedAt: Date | null;
    postedById: string | null;
  };
  glEntries: Array<{
    accountId: string;
    accountCode: string;
    accountName: string;
    debit: number;
    credit: number;
    balance: number;
  }>;
}

@Injectable()
export class AccountingEngineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private readonly ROUNDING_PRECISION = 2;
  private readonly MINOR_UNITS = 100;

  private round(value: number): number {
    return Math.round(value * this.MINOR_UNITS) / this.MINOR_UNITS;
  }

  private async validateAccountForEntry(
    tx: Prisma.TransactionClient,
    accountId: string,
    companyId: string,
  ) {
    const account = await tx.account.findFirst({
      where: { id: accountId, companyId, deletedAt: null },
    });

    if (!account) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }

    if (!account.isActive) {
      throw new BadRequestException(`Account ${account.code} (${account.name}) is inactive`);
    }

    if (!account.allowManualEntries) {
      throw new BadRequestException(`Account ${account.code} (${account.name}) does not allow manual entries`);
    }

    return account;
  }

  private validateDoubleEntry(lines: JournalLineInput[]): { totalDebit: number; totalCredit: number } {
    if (!lines || lines.length < 2) {
      throw new BadRequestException("Journal entry must have at least 2 lines");
    }

    let totalDebit = 0;
    let totalCredit = 0;

    for (const line of lines) {
      const debit = Math.trunc(line.debit ?? 0);
      const credit = Math.trunc(line.credit ?? 0);

      if (debit < 0 || credit < 0) {
        throw new BadRequestException("Debit and credit amounts must be non-negative");
      }

      if (debit > 0 && credit > 0) {
        throw new BadRequestException("A line cannot have both debit and credit");
      }

      if (debit === 0 && credit === 0) {
        throw new BadRequestException("A line must have either debit or credit");
      }

      totalDebit += debit;
      totalCredit += credit;
    }

    if (totalDebit !== totalCredit) {
      throw new BadRequestException(
        `Journal entry is not balanced: total debit (${totalDebit}) !== total credit (${totalCredit})`
      );
    }

    return { totalDebit, totalCredit };
  }

  private async validateFiscalPeriod(
    tx: Prisma.TransactionClient,
    companyId: string,
    date: Date,
  ) {
    const period = await tx.fiscalPeriod.findFirst({
      where: {
        companyId,
        startDate: { lte: date },
        endDate: { gte: date },
      },
    });

    if (!period) {
      throw new BadRequestException("No open fiscal period for the entry date");
    }

    if (period.isClosed) {
      throw new BadRequestException("Cannot post in a closed fiscal period");
    }

    return period;
  }

  async createDraft(
    companyId: string,
    actorId: string,
    input: CreateJournalEntryInput,
    client?: Prisma.TransactionClient,
  ) {
    const journal = await (client ?? this.prisma).journal.findFirst({
      where: { id: input.journalId, companyId, isActive: true },
    });

    if (!journal) {
      throw new NotFoundException("Journal not found or inactive");
    }

    const { totalDebit, totalCredit } = this.validateDoubleEntry(input.lines);

    const accountIds = [...new Set(input.lines.map((l) => l.accountId))];
    const accounts = await (client ?? this.prisma).account.findMany({
      where: { id: { in: accountIds }, companyId, deletedAt: null },
    });

    if (accounts.length !== accountIds.length) {
      throw new NotFoundException("One or more accounts not found or not accessible");
    }

    const date = new Date(input.date);

    await this.validateFiscalPeriod((client ?? this.prisma), companyId, date);

    // the entry is booked in the company's own currency unless the caller names
    // one (documents pass their own). It used to default to a hardcoded "SAR",
    // so an EGP company's ledger recorded foreign-currency entries.
    const currency = input.currency ?? (await resolveCompanyCurrency((client ?? this.prisma), companyId));

    const work = async (tx: Prisma.TransactionClient) => {
      const entry = await tx.journalEntry.create({
        data: {
          companyId,
          journalId: input.journalId,
          journalNumber: await DocumentSequencesService.nextNumber(tx, companyId, "journal_entry"),
          date,
          reference: input.reference ?? "",
          memo: input.notes ?? "",
          status: "DRAFT",
          createdById: actorId,
          totalDebit,
          totalCredit,
          currency,
          sourceType: input.sourceType ?? "manual",
          sourceId: input.sourceId ?? null,
          reversalOfId: input.reversalOfId ?? null,
          items: {
            create: input.lines.map((line, index) => ({
              companyId,
              account: { connect: { id: line.accountId } },
              description: line.description ?? "",
              debit: line.debit,
              credit: line.credit,
              partnerId: line.partnerId ?? null,
              taxId: line.taxId ?? null,
              taxAmount: line.taxAmount ?? null,
              analyticAccountId: line.analyticAccountId ?? null,
              costCenterId: line.costCenterId ?? null,
              maturityDate: line.maturityDate ? new Date(line.maturityDate) : null,
              lineNumber: index + 1,
            })),
          },
        },
        include: { items: { include: { account: true } }, journal: true },
      });

      if (input.idempotencyKey) {
        await tx.idempotencyKey.upsert({
          where: { key: input.idempotencyKey },
          create: { key: input.idempotencyKey, resourceType: "JournalEntry", resourceId: entry.id },
          update: { resourceId: entry.id },
        });
      }

      await this.auditService.record(companyId, actorId, {
        action: "JOURNAL_ENTRY_CREATED",
        resourceType: "JournalEntry",
        resourceId: entry.id,
        after: {
          journalNumber: entry.journalNumber,
          date: entry.date.toISOString().split("T")[0],
          totalDebit,
          totalCredit,
          lineCount: entry.items.length,
        },
      }, tx);

      return entry;
    };

    return client ? work(client) : this.prisma.$transaction(work);
  }

  async post(
    companyId: string,
    actorId: string,
    entryId: string,
    input: PostJournalEntryInput = {},
    client?: Prisma.TransactionClient,
  ): Promise<PostingResult> {
    const work = async (tx: Prisma.TransactionClient) => {
      const existing = await tx.journalEntry.findFirst({
        where: { id: entryId, companyId },
        include: { items: { include: { account: true } }, journal: true },
      });

      if (!existing) {
        throw new NotFoundException("Journal entry not found");
      }

      if (existing.status === "POSTED") {
        if (input.idempotencyKey) {
          const existingKey = await tx.idempotencyKey.findUnique({
            where: { key: input.idempotencyKey },
          });
          if (existingKey && existingKey.resourceId === entryId) {
            return this.buildPostingResult(existing);
          }
        }
        throw new BadRequestException("Journal entry already posted");
      }

      if (existing.status === "CANCELLED") {
        throw new BadRequestException("Cannot post a cancelled journal entry");
      }

      if (existing.reversalOfId) {
        const original = await tx.journalEntry.findUnique({
          where: { id: existing.reversalOfId },
        });
        if (!original || original.status !== "POSTED") {
          throw new BadRequestException("Cannot post reversal of non-posted entry");
        }
      }

      this.validateDoubleEntry(
        existing.items.map((item) => ({
          accountId: item.accountId,
          debit: item.debit,
          credit: item.credit,
        })),
      );

      await this.validateFiscalPeriod(tx, companyId, existing.date);

      for (const item of existing.items) {
        await this.validateAccountForEntry(tx, item.accountId, companyId);
      }

      const posted = await tx.journalEntry.update({
        where: { id: entryId },
        data: {
          status: "POSTED",
          postedAt: new Date(),
          postedById: actorId,
        },
        include: { items: { include: { account: true } } },
      });

      await this.updateAccountBalances(tx, companyId, posted.items, "add");

      if (input.idempotencyKey) {
        await tx.idempotencyKey.upsert({
          where: { key: input.idempotencyKey },
          create: { key: input.idempotencyKey, resourceType: "JournalEntry", resourceId: entryId },
          update: { resourceId: entryId },
        });
      }

      await this.auditService.record(companyId, actorId, {
        action: "JOURNAL_ENTRY_POSTED",
        resourceType: "JournalEntry",
        resourceId: entryId,
        after: {
          journalNumber: posted.journalNumber,
          status: posted.status,
          postedAt: posted.postedAt?.toISOString(),
        },
      }, tx);

      return this.buildPostingResult(posted);
    };
    return client ? work(client) : this.prisma.$transaction(work);
  }

  private async updateAccountBalances(
    tx: Prisma.TransactionClient,
    companyId: string,
    items: Array<{ accountId: string; debit: number; credit: number }>,
    operation: "add" | "subtract",
  ) {
    const multiplier = operation === "add" ? 1 : -1;

    for (const item of items) {
      const netChange = multiplier * (item.debit - item.credit);

      if (netChange === 0) continue;

      await tx.account.update({
        where: { id: item.accountId },
        data: {
          currentBalance: {
            increment: netChange,
          },
        },
      });

      await tx.generalLedger.create({
        data: {
          companyId,
          accountId: item.accountId,
          debit: operation === "add" ? item.debit : 0,
          credit: operation === "add" ? item.credit : 0,
          balanceChange: netChange,
          description: `Journal entry ${operation === "add" ? "posted" : "reversed"}`,
        },
      });
    }
  }

  async reverse(
    companyId: string,
    actorId: string,
    entryId: string,
    reason: string,
    reversalDate?: Date,
    client?: Prisma.TransactionClient,
  ) {
    const work = async (tx: Prisma.TransactionClient) => {
      const original = await tx.journalEntry.findFirst({
        where: { id: entryId, companyId, status: "POSTED" },
        include: { items: { include: { account: true } } },
      });

      if (!original) {
        throw new NotFoundException("Posted journal entry not found");
      }

      const existingReversal = await tx.journalEntry.findFirst({
        where: { reversalOfId: entryId, status: { not: "CANCELLED" } },
      });

      if (existingReversal) {
        throw new BadRequestException("Entry already reversed");
      }

      const reversalDateToUse = reversalDate ?? new Date();
      await this.validateFiscalPeriod(tx, companyId, reversalDateToUse);

      const reversal = await tx.journalEntry.create({
        data: {
          companyId,
          journalId: original.journalId,
          date: reversalDateToUse,
          journalNumber: await DocumentSequencesService.nextNumber(tx, companyId, "journal_reversal"),
          reference: `REV-${original.journalNumber}`,
          memo: `Reversal of ${original.journalNumber}: ${reason}`,
          status: "POSTED",
          createdById: actorId,
          totalDebit: original.totalCredit,
          totalCredit: original.totalDebit,
          currency: original.currency,
          sourceType: "reversal",
          sourceId: original.id,
          reversalOfId: original.id,
          postedAt: new Date(),
          postedById: actorId,
          items: {
            create: original.items.map((item) => ({
              companyId,
              account: { connect: { id: item.accountId } },
              description: `Reversal: ${item.description ?? ""}`,
              debit: item.credit,
              credit: item.debit,
              partnerId: item.partnerId,
              taxId: item.taxId,
              taxAmount: item.taxAmount,
              analyticAccountId: item.analyticAccountId,
              costCenterId: item.costCenterId,
              maturityDate: item.maturityDate,
              lineNumber: item.lineNumber,
            })),
          },
        },
        include: { items: { include: { account: true } } },
      });

      await this.updateAccountBalances(tx, companyId, reversal.items.map((i) => ({
        accountId: i.accountId,
        debit: i.debit,
        credit: i.credit,
      })), "add");

      await this.auditService.record(companyId, actorId, {
        action: "JOURNAL_ENTRY_REVERSED",
        resourceType: "JournalEntry",
        resourceId: entryId,
        after: {
          reversalId: reversal.id,
          reversalNumber: reversal.journalNumber,
          reason,
        },
      });

      return reversal;
    };
    return client ? work(client) : this.prisma.$transaction(work);
  }

  private buildPostingResult(entry: any): PostingResult {
    const glEntries = entry.items.map((item: any) => ({
      accountId: item.account.id,
      accountCode: item.account.code,
      accountName: item.account.name,
      debit: item.debit,
      credit: item.credit,
      balance: item.account.currentBalance,
    }));

    return {
      journalEntry: {
        id: entry.id,
        journalNumber: entry.journalNumber,
        status: entry.status,
        postedAt: entry.postedAt,
        postedById: entry.postedById,
      },
      glEntries,
    };
  }

  async getTrialBalance(
    companyId: string,
    asOfDate: Date,
    includeZeroBalance = false,
  ) {
    const accounts = await this.prisma.account.findMany({
      where: { companyId, isActive: true, deletedAt: null },
      orderBy: { code: "asc" },
    });

    const trialBalance = [];

    for (const account of accounts) {
      const balance = await this.calculateAccountBalance(companyId, account.id, asOfDate);

      if (balance === 0 && !includeZeroBalance) continue;

      trialBalance.push({
        accountId: account.id,
        accountCode: account.code,
        accountName: account.name,
        accountType: account.type,
        debitBalance: balance > 0 ? balance : 0,
        creditBalance: balance < 0 ? Math.abs(balance) : 0,
        balance,
      });
    }

    const totalDebits = trialBalance.reduce((sum, r) => sum + r.debitBalance, 0);
    const totalCredits = trialBalance.reduce((sum, r) => sum + r.creditBalance, 0);

    return {
      asOfDate: asOfDate.toISOString().split("T")[0],
      accounts: trialBalance,
      totalDebits,
      totalCredits,
      isBalanced: totalDebits === totalCredits,
    };
  }

  async calculateAccountBalance(
    companyId: string,
    accountId: string,
    asOfDate: Date,
  ): Promise<number> {
    const glEntries = await this.prisma.generalLedger.findMany({
      where: {
        companyId,
        accountId,
        createdAt: { lte: asOfDate },
      },
      select: { balanceChange: true },
    });

    return glEntries.reduce((sum, entry) => sum + entry.balanceChange, 0);
  }

  async getGeneralLedger(
    companyId: string,
    accountId: string,
    fromDate: Date,
    toDate: Date,
  ) {
    const account = await this.prisma.account.findFirst({
      where: { id: accountId, companyId },
    });

    if (!account) throw new NotFoundException("Account not found");

    const entries = await this.prisma.generalLedger.findMany({
      where: {
        companyId,
        accountId,
        createdAt: { gte: fromDate, lte: toDate },
      },
      orderBy: { createdAt: "asc" },
    });

    let runningBalance = 0;
    const openingBalance = await this.calculateAccountBalance(companyId, accountId, fromDate);

    runningBalance = openingBalance;

    return {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
      },
      period: { from: fromDate.toISOString().split("T")[0], to: toDate.toISOString().split("T")[0] },
      openingBalance,
      entries: entries.map((entry) => {
        runningBalance += entry.balanceChange;
        return {
          date: entry.createdAt.toISOString().split("T")[0],
          debit: entry.debit,
          credit: entry.credit,
          balanceChange: entry.balanceChange,
          runningBalance,
          description: entry.description ?? "",
        };
      }),
      closingBalance: runningBalance,
    };
  }
}