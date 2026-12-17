import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { resolveCompanyCurrency } from "./company-currency.js";
import { Prisma, JournalEntryStatus } from "@prisma/client";
import { assertTenantRefs } from "../common/tenant-refs.js";
import { DocumentSequencesService } from "./fiscal-periods.service.js";

export interface CreateJournalDto {
  code: string;
  name: string;
  description?: string;
}

export interface UpdateJournalDto {
  name?: string;
  description?: string;
  isActive?: boolean;
}

export interface JournalLineInput {
  accountId: string;
  description?: string;
  debit: number;
  credit: number;
  partnerId?: string;
  taxId?: string;
  taxAmount?: number;
  analyticAccountId?: string;
  costCenterId?: string;
  maturityDate?: Date | string;
}

export interface CreateJournalEntryDto {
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

export interface UpdateJournalEntryDto {
  date?: Date | string;
  reference?: string;
  notes?: string;
  lines?: JournalLineInput[];
  currency?: string;
  sourceType?: string;
  sourceId?: string;
  partnerId?: string;
}

@Injectable()
export class JournalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private validateLines(lines: JournalLineInput[]) {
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

  async list(companyId: string, includeInactive = false) {
    return this.prisma.journal.findMany({
      where: { companyId, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: { code: "asc" },
    });
  }

  async get(companyId: string, id: string) {
    const journal = await this.prisma.journal.findFirst({
      where: { id, companyId },
    });
    if (!journal) throw new NotFoundException("Journal not found");
    return journal;
  }

  async create(companyId: string, actorId: string, dto: CreateJournalDto) {
    const existing = await this.prisma.journal.findFirst({
      where: { companyId, code: dto.code },
    });
    if (existing) throw new BadRequestException("Journal code already exists");

    const journal = await this.prisma.journal.create({
      data: {
        companyId,
        code: dto.code,
        name: dto.name,
        description: dto.description ?? null,
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: "JOURNAL_CREATED",
      resourceType: "Journal",
      resourceId: journal.id,
      after: { code: journal.code, name: journal.name },
    });

    return journal;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateJournalDto) {
    const journal = await this.prisma.journal.findFirst({
      where: { id, companyId },
    });
    if (!journal) throw new NotFoundException("Journal not found");

    const before = { ...journal };
    const updateData: Prisma.JournalUpdateInput = {};
    if (dto.name !== undefined) updateData.name = dto.name;
    if (dto.description !== undefined) updateData.description = dto.description;
    if (dto.isActive !== undefined) updateData.isActive = dto.isActive;

    const updated = await this.prisma.journal.update({
      where: { id },
      data: updateData,
    });

    await this.auditService.record(companyId, actorId, {
      action: "JOURNAL_UPDATED",
      resourceType: "Journal",
      resourceId: id,
      before: { name: before.name, isActive: before.isActive },
      after: { name: updated.name, isActive: updated.isActive },
    });

    return updated;
  }

  async seedDefaults(companyId: string, actorId: string) {
    const defaults = [
      { code: "GEN", name: "General Journal", description: "General purpose journal entries" },
      { code: "SAL", name: "Sales Journal", description: "Sales and revenue entries" },
      { code: "PUR", name: "Purchase Journal", description: "Purchase and expense entries" },
      { code: "BNK", name: "Bank Journal", description: "Bank and cash transactions" },
      { code: "PAY", name: "Payroll Journal", description: "Payroll and HR entries" },
      { code: "ADJ", name: "Adjusting Journal", description: "Period-end adjusting entries" },
      { code: "CLS", name: "Closing Journal", description: "Year-end closing entries" },
    ];

    for (const j of defaults) {
      const existing = await this.prisma.journal.findFirst({
        where: { companyId, code: j.code },
      });
      if (!existing) {
        await this.prisma.journal.create({
          data: { companyId, code: j.code, name: j.name, description: j.description, isActive: true },
        });
      }
    }

    return { message: "Default journals seeded", count: defaults.length };
  }
}

@Injectable()
export class JournalEntriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private validateLines(lines: JournalLineInput[]) {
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

  async list(companyId: string, filters: {
    journalId?: string;
    status?: "DRAFT" | "POSTED" | "CANCELLED";
    fromDate?: Date;
    toDate?: Date;
    sourceType?: string;
    sourceId?: string;
    limit?: number;
    offset?: number;
  }) {
    const where: any = { companyId, deletedAt: null };
    if (filters.journalId) where.journalId = filters.journalId;
    if (filters.status) where.status = filters.status;
    if (filters.fromDate || filters.toDate) {
      where.date = {};
      if (filters.fromDate) where.date.gte = filters.fromDate;
      if (filters.toDate) where.date.lte = filters.toDate;
    }
    if (filters.sourceType) where.sourceType = filters.sourceType;
    if (filters.sourceId) where.sourceId = filters.sourceId;

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where,
        include: { items: { include: { account: true } }, journal: true },
        orderBy: { date: "desc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.journalEntry.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async get(companyId: string, id: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id, companyId },
      include: { items: { include: { account: true } }, journal: true },
    });
    if (!entry || entry.deletedAt) throw new NotFoundException("Journal entry not found");
    return entry;
  }

  async createDraft(companyId: string, actorId: string, dto: CreateJournalEntryDto) {
    const journal = await this.prisma.journal.findFirst({
      where: { id: dto.journalId, companyId, isActive: true },
    });
    if (!journal) throw new NotFoundException("Journal not found or inactive");

    const { totalDebit, totalCredit } = this.validateLines(dto.lines);

    const accountIds = [...new Set(dto.lines.map((l) => l.accountId))];
    const accounts = await this.prisma.account.findMany({
      where: { id: { in: accountIds }, companyId, deletedAt: null },
    });
    if (accounts.length !== accountIds.length) {
      throw new NotFoundException("One or more accounts not found or not accessible");
    }

    await assertTenantRefs(companyId, [
      ...dto.lines.map((line: any, index: number) => ({
        value: line.costCenterId,
        model: this.prisma.costCenter,
        label: `cost center on line ${index + 1}`,
      })),
    ]);

    for (const line of dto.lines) {
      const account = accounts.find((a) => a.id === line.accountId);
      if (!account) throw new NotFoundException("One or more accounts not found or not accessible");
      if (!account.isActive) throw new BadRequestException(`Account ${account.code} is inactive`);
      if (!account.allowManualEntries) {
        throw new BadRequestException(`Account ${account.code} does not allow manual entries`);
      }
    }

    const date = new Date(dto.date);
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: {
        companyId,
        startDate: { lte: date },
        endDate: { gte: date },
      },
    });
    if (!period) throw new BadRequestException("No open fiscal period for the entry date");
    if (period.isClosed) throw new BadRequestException("Cannot create entry in closed fiscal period");

    const entry = await this.prisma.$transaction(async (tx) => {
      const entry = await tx.journalEntry.create({
        data: {
          companyId,
          journalId: dto.journalId,
          journalNumber: await DocumentSequencesService.nextNumber(this.prisma, companyId, "journal_entry"),
          date,
          reference: dto.reference ?? "",
          memo: dto.notes ?? "",
          status: "DRAFT",
          createdById: actorId,
          totalDebit,
          totalCredit,
          currency: dto.currency ?? (await resolveCompanyCurrency(this.prisma, companyId)),
          sourceType: dto.sourceType ?? "manual",
          sourceId: dto.sourceId ?? null,
          reversalOfId: dto.reversalOfId ?? null,
          items: {
            create: dto.lines.map((line, index) => ({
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

      if (dto.idempotencyKey) {
        await tx.idempotencyKey.upsert({
          where: { key: dto.idempotencyKey },
          create: { key: dto.idempotencyKey, resourceType: "JournalEntry", resourceId: entry.id },
          update: { resourceId: entry.id },
        });
      }

      return entry;
    });

    return entry;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateJournalEntryDto) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!entry || entry.deletedAt) throw new NotFoundException("Journal entry not found");
    if (entry.status !== "DRAFT") throw new BadRequestException("Only draft entries can be updated");

    if (dto.lines) {
      this.validateLines(dto.lines);
    }

    const entryData: Prisma.JournalEntryUpdateInput = {
      ...(dto.date !== undefined && { date: new Date(dto.date) }),
      ...(dto.reference !== undefined && { reference: dto.reference }),
      ...(dto.notes !== undefined && { memo: dto.notes }),
      ...(dto.currency !== undefined && { currency: dto.currency }),
      ...(dto.sourceType !== undefined && { sourceType: dto.sourceType }),
      ...(dto.sourceId !== undefined && { sourceId: dto.sourceId }),
    };

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.lines) {
        await tx.journalItem.deleteMany({ where: { entryId: id } });
        const { totalDebit, totalCredit } = this.validateLines(dto.lines);
        entryData.totalDebit = totalDebit;
        entryData.totalCredit = totalCredit;
        entryData.items = {
          create: dto.lines.map((line, index) => ({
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
        };
      }

      const updated = await tx.journalEntry.update({
        where: { id },
        data: entryData,
        include: { items: { include: { account: true } }, journal: true },
      });
      return updated;
    });

    return updated;
  }

  async post(companyId: string, actorId: string, id: string, idempotencyKey?: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id, companyId },
      include: { items: { include: { account: true } } },
    });
    if (!entry) throw new NotFoundException("Journal entry not found");
    if (entry.status === "POSTED") {
      if (idempotencyKey) {
        const existingKey = await this.prisma.idempotencyKey.findUnique({
          where: { key: idempotencyKey },
        });
        if (existingKey && existingKey.resourceId === id) return entry;
      }
      throw new BadRequestException("Journal entry already posted");
    }
    if (entry.status === "CANCELLED") throw new BadRequestException("Cannot post a cancelled entry");

    this.validateLines(entry.items.map((i) => ({ accountId: i.accountId, description: i.description ?? "", debit: i.debit, credit: i.credit })));

    const period = await this.prisma.fiscalPeriod.findFirst({
      where: {
        companyId,
        startDate: { lte: entry.date },
        endDate: { gte: entry.date },
      },
    });
    if (!period) throw new BadRequestException("No open fiscal period for the entry date");
    if (period.isClosed) throw new BadRequestException("Cannot post in closed fiscal period");

    for (const item of entry.items) {
      const account = await this.prisma.account.findFirst({
        where: { id: item.accountId, companyId, deletedAt: null },
      });
      if (!account || !account.isActive) throw new BadRequestException(`Account ${item.accountId} not available`);
      if (!account.allowManualEntries) throw new BadRequestException(`Account does not allow manual entries`);
    }

    const posted = await this.prisma.$transaction(async (tx) => {
      const posted = await tx.journalEntry.update({
        where: { id },
        data: {
          status: "POSTED",
          postedAt: new Date(),
          postedById: actorId,
        },
        include: { items: { include: { account: true } } },
      });

      for (const item of posted.items) {
        const netChange = item.debit - item.credit;
        if (netChange !== 0) {
          await tx.account.update({
            where: { id: item.accountId },
            data: { currentBalance: { increment: netChange } },
          });
          await tx.generalLedger.create({
            data: {
              companyId,
              accountId: item.accountId,
              debit: item.debit,
              credit: item.credit,
              balanceChange: netChange,
              description: `Journal entry ${posted.journalNumber} posted`,
            },
          });
        }
      }

      return posted;
    });

    return posted;
  }

  async reverse(companyId: string, actorId: string, id: string, reason: string, reversalDate?: Date) {
    const original = await this.prisma.journalEntry.findFirst({
      where: { id, companyId, status: "POSTED" },
      include: { items: { include: { account: true } } },
    });
    if (!original) throw new NotFoundException("Posted journal entry not found");

    const existingReversal = await this.prisma.journalEntry.findFirst({
      where: { reversalOfId: id, status: { not: "CANCELLED" } },
    });
    if (existingReversal) throw new BadRequestException("Entry already reversed");

    const reversalDateToUse = reversalDate ?? new Date();
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: {
        companyId,
        startDate: { lte: reversalDateToUse },
        endDate: { gte: reversalDateToUse },
      },
    });
    if (!period) throw new BadRequestException("No open fiscal period for reversal date");
    if (period.isClosed) throw new BadRequestException("Cannot reverse in closed fiscal period");

    const reversal = await this.prisma.$transaction(async (tx) => {
      const reversal = await tx.journalEntry.create({
        data: {
          companyId,
          journalId: original.journalId,
          date: reversalDateToUse,
          journalNumber: await DocumentSequencesService.nextNumber(this.prisma, companyId, "journal_reversal"),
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

      for (const item of reversal.items) {
        const netChange = item.debit - item.credit;
        if (netChange !== 0) {
          await tx.account.update({
            where: { id: item.accountId },
            data: { currentBalance: { increment: netChange } },
          });
          await tx.generalLedger.create({
            data: {
              companyId,
              accountId: item.accountId,
              debit: item.debit,
              credit: item.credit,
              balanceChange: netChange,
              description: `Reversal of ${original.journalNumber}`,
            },
          });
        }
      }

      return reversal;
    });

    return reversal;
  }

  async cancel(companyId: string, actorId: string, id: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id, companyId },
    });
    if (!entry) throw new NotFoundException("Journal entry not found");
    if (entry.status === "POSTED") throw new BadRequestException("Cannot cancel posted entry");
    if (entry.status === "CANCELLED") throw new BadRequestException("Entry already cancelled");

    const cancelled = await this.prisma.journalEntry.update({
      where: { id },
      data: { status: "CANCELLED" },
    });

    return cancelled;
  }
}