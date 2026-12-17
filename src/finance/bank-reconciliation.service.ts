import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma } from "@prisma/client";
import { DocumentSequencesService } from "./fiscal-periods.service.js";

export class CreateBankReconciliationDto {
  companyId!: string;
  bankAccountId!: string;
  statementDate!: Date;
  statementBalance!: number;
  bookBalance!: number;
  status?: string;
  reconciledById?: string;
}

export class UpdateBankReconciliationDto {
  statementBalance?: number;
  bookBalance?: number;
  status?: string;
  reconciledById?: string;
}

export class ImportStatementDto {
  bankAccountId!: string;
  statementDate!: Date | string;
  format?: string;
  content?: string;
  lines?: Array<{
    date?: string;
    amount?: number;
    direction?: string;
    reference?: string;
    description?: string;
  }>;
  statementBalance?: number;
}

export class MatchStatementLineDto {
  journalItemId?: string;
  journalEntryId?: string;
  paymentId?: string;
}

export class ReconcileTransactionDto {
  paymentId?: string;
  invoiceId?: string;
  billId?: string;
  journalEntryId?: string;
  matched!: boolean;
  notes?: string;
}

@Injectable()
export class BankReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, filters: {
    bankAccountId?: string;
    status?: string;
    fromDate?: Date;
    toDate?: Date;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId };
    if (filters.bankAccountId) where.bankAccountId = filters.bankAccountId;
    if (filters.status) where.status = filters.status;
    if (filters.fromDate || filters.toDate) {
      where.statementDate = {};
      if (filters.fromDate) where.statementDate.gte = filters.fromDate;
      if (filters.toDate) where.statementDate.lte = filters.toDate;
    }

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.bankReconciliation.findMany({
        where,
        include: { bankAccount: true, reconciledBy: true },
        orderBy: { statementDate: "desc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.bankReconciliation.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async findOne(id: string, companyId: string) {
    const reconciliation = await this.prisma.bankReconciliation.findFirst({
      where: { id, companyId },
      include: { bankAccount: true, reconciledBy: true },
    });
    if (!reconciliation) {
      throw new NotFoundException("Bank reconciliation not found");
    }
    return reconciliation;
  }

  async create(data: CreateBankReconciliationDto, requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a reconciliation for another company");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const bankAccount = await this.prisma.bankAccount.findUnique({
      where: { id: data.bankAccountId, companyId: data.companyId },
    });
    if (!bankAccount) {
      throw new NotFoundException("Bank account not found");
    }

    const existing = await this.prisma.bankReconciliation.findUnique({
      where: { bankAccountId_statementDate: { bankAccountId: data.bankAccountId, statementDate: data.statementDate } },
    });
    if (existing) {
      throw new BadRequestException("Reconciliation for this account and date already exists");
    }

    const difference = data.statementBalance - data.bookBalance;

    const reconciliation = await this.prisma.bankReconciliation.create({
      data: {
        companyId: data.companyId,
        bankAccountId: data.bankAccountId,
        statementDate: data.statementDate,
        statementBalance: data.statementBalance,
        bookBalance: data.bookBalance,
        difference,
        status: data.status ?? "DRAFT",
        reconciledById: data.reconciledById ?? null,
        reconciledAt: data.status === "COMPLETED" ? new Date() : null,
      },
      include: { bankAccount: true, reconciledBy: true },
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "BANK_RECONCILIATION_CREATED",
      resourceType: "BankReconciliation",
      resourceId: reconciliation.id,
      after: { statementDate: reconciliation.statementDate, statementBalance: reconciliation.statementBalance, difference: reconciliation.difference },
    });

    return reconciliation;
  }

  async update(id: string, data: UpdateBankReconciliationDto, companyId: string, actorId?: string) {
    const reconciliation = await this.prisma.bankReconciliation.findFirst({
      where: { id, companyId },
    });
    if (!reconciliation) {
      throw new NotFoundException("Bank reconciliation not found");
    }

    if (reconciliation.status === "COMPLETED") {
      throw new BadRequestException("Cannot modify a completed reconciliation");
    }

    const updateData: Prisma.BankReconciliationUpdateInput = {};
    if (data.statementBalance !== undefined) updateData.statementBalance = data.statementBalance;
    if (data.bookBalance !== undefined) updateData.bookBalance = data.bookBalance;
    if (data.status !== undefined) updateData.status = data.status;
    if (data.reconciledById !== undefined) updateData.reconciledBy = { connect: { id: data.reconciledById } };

    if (data.statementBalance !== undefined || data.bookBalance !== undefined) {
      const newStatementBalance = data.statementBalance ?? reconciliation.statementBalance;
      const newBookBalance = data.bookBalance ?? reconciliation.bookBalance;
      updateData.difference = newStatementBalance - newBookBalance;
    }

    if (data.status === "COMPLETED") {
      updateData.reconciledAt = new Date();
      updateData.reconciledBy = { connect: { id: actorId ?? "system" } };
    }

    const updated = await this.prisma.bankReconciliation.update({
      where: { id },
      data: updateData,
      include: { bankAccount: true, reconciledBy: true },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BANK_RECONCILIATION_UPDATED",
      resourceType: "BankReconciliation",
      resourceId: id,
      after: { statementBalance: updated.statementBalance, bookBalance: updated.bookBalance, difference: updated.difference, status: updated.status },
    });

    return updated;
  }

  async complete(
    id: string,
    companyId: string,
    actorId: string,
    dto?: { differenceAccountId?: string },
  ) {
    const reconciliation = await this.prisma.bankReconciliation.findFirst({
      where: { id, companyId },
      include: { bankAccount: true },
    });
    if (!reconciliation) {
      throw new NotFoundException("Bank reconciliation not found");
    }
    if (reconciliation.status === "COMPLETED") {
      throw new BadRequestException("Reconciliation already completed");
    }

    // a reconciliation is only finished when every line the bank sent has been
    // explained by the books
    const lines = await this.prisma.bankStatementLine.findMany({
      where: { reconciliationId: id, companyId },
      orderBy: { statementDate: "asc" },
    });
    if (lines.length === 0) {
      throw new BadRequestException(
        "Import the bank statement first: there are no statement lines in this reconciliation",
      );
    }
    const unmatched = lines.filter((line) => !line.matchedAt);
    // unmatched statement lines are the difference itself (bank charges, interest,
    // a line the books never recorded): the reconciliation can close on them only
    // when the caller names the account that absorbs the difference
    if (unmatched.length > 0 && !dto?.differenceAccountId) {
      throw new BadRequestException(
        `Cannot complete: ${unmatched.length} of ${lines.length} statement lines are not matched yet ` +
          `(${unmatched
            .slice(0, 5)
            .map((line) => `${line.reference ?? line.description ?? line.id} ${line.direction} ${line.amount}`)
            .join(", ")}) ` +
          "— match them to the books, or send differenceAccountId to post the difference",
      );
    }

    const statementTotal = lines.reduce(
      (sum, line) => sum + (line.direction === "out" ? -Math.abs(line.amount) : Math.abs(line.amount)),
      0,
    );
    const book = await this.bookBalance(companyId, reconciliation.bankAccountId, reconciliation.statementDate);
    let difference = statementTotal - book;
    // what the statement carries and the books never recorded: those are the
    // lines an adjustment can clear. A book entry the statement never showed
    // (a deposit in transit) is a reconciling item, not an error to post away.
    const bankOnlyAmount = unmatched.reduce(
      (sum, line) => sum + (line.direction === "out" ? -Math.abs(line.amount) : Math.abs(line.amount)),
      0,
    );

    let adjustmentEntryId: string | null = null;
    let postedAdjustment = 0;
    if (difference !== 0) {
      if (!dto?.differenceAccountId) {
        throw new BadRequestException(
          `The statement and the books differ by ${difference}; send differenceAccountId to post the difference ` +
            "(bank charges, interest, an unexplained amount) or fix the missing entry first",
        );
      }
      const differenceAccount = await this.prisma.account.findFirst({
        where: { id: dto.differenceAccountId, companyId, deletedAt: null },
      });
      if (!differenceAccount) {
        throw new NotFoundException("The difference account was not found in this company");
      }
      const journal =
        (await this.prisma.journal.findFirst({ where: { companyId, code: "GEN", isActive: true } })) ??
        (await this.prisma.journal.findFirst({
          where: { companyId, isActive: true },
          orderBy: { code: "asc" },
        }));
      if (!journal) throw new BadRequestException("No active journal is configured for this company");

      const bankIsDebited = bankOnlyAmount > 0;
      const amount = Math.abs(bankOnlyAmount);
      const entry = amount === 0 ? null : await this.prisma.journalEntry.create({
        data: {
          companyId,
          journalId: journal.id,
          journalNumber: await DocumentSequencesService.nextNumber(this.prisma, companyId, "bank_reconciliation"),
          date: reconciliation.statementDate,
          reference: `REC-${reconciliation.id.slice(0, 8)}`,
          memo: `تسوية بنكية ${reconciliation.bankAccount.name} - فرق ${amount}`,
          status: "POSTED",
          createdById: actorId,
          postedById: actorId,
          postedAt: new Date(),
          totalDebit: amount,
          totalCredit: amount,
          currency: reconciliation.bankAccount.currency,
          sourceType: "BankReconciliation",
          sourceId: reconciliation.id,
          items: {
            create: [
              {
                companyId,
                accountId: bankIsDebited ? reconciliation.bankAccount.accountId : differenceAccount.id,
                description: bankIsDebited ? "زيادة في رصيد البنك عن الدفاتر" : "فرق تسوية بنكية",
                debit: amount,
                credit: 0,
                lineNumber: 1,
              },
              {
                companyId,
                accountId: bankIsDebited ? differenceAccount.id : reconciliation.bankAccount.accountId,
                description: bankIsDebited ? "فرق تسوية بنكية" : "نقص في رصيد البنك عن الدفاتر",
                debit: 0,
                credit: amount,
                lineNumber: 2,
              },
            ],
          },
        },
      });
      if (entry) {
        adjustmentEntryId = entry.id;
        postedAdjustment = bankOnlyAmount;
        await this.prisma.account.update({
          where: { id: reconciliation.bankAccount.accountId },
          data: { currentBalance: { [bankIsDebited ? "increment" : "decrement"]: amount } },
        });
        await this.prisma.account.update({
          where: { id: differenceAccount.id },
          data: { currentBalance: { [bankIsDebited ? "decrement" : "increment"]: amount } },
        });
      }
      // what is left after the bank-only items are posted: book movements the
      // statement never showed, which the screen must still display
      difference = statementTotal - (book + postedAdjustment);
    }

    const updated = await this.prisma.bankReconciliation.update({
      where: { id },
      data: {
        statementBalance: statementTotal,
        bookBalance: book + postedAdjustment,
        difference,
        status: "COMPLETED",
        reconciledAt: new Date(),
        reconciledById: actorId,
      },
      include: { bankAccount: true, reconciledBy: true },
    });

    await this.prisma.bankAccount.update({
      where: { id: reconciliation.bankAccountId },
      data: { isReconciled: true, lastReconciledAt: reconciliation.statementDate },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BANK_RECONCILIATION_COMPLETED",
      resourceType: "BankReconciliation",
      resourceId: id,
      after: {
        status: updated.status,
        reconciledAt: updated.reconciledAt,
        statementBalance: statementTotal,
        bookBalance: book,
        lines: lines.length,
        adjustmentEntryId,
      },
    });

    return {
      ...updated,
      lines: lines.length,
      matchedLines: lines.length - unmatched.length,
      unmatchedLines: unmatched.length,
      unmatchedAmount: unmatched.reduce(
        (sum, line) => sum + (line.direction === "out" ? -Math.abs(line.amount) : Math.abs(line.amount)),
        0,
      ),
      statementTotal,
      adjustmentEntryId,
      postedAdjustment,
    };
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const reconciliation = await this.prisma.bankReconciliation.findFirst({
      where: { id, companyId },
    });
    if (!reconciliation) {
      throw new NotFoundException("Bank reconciliation not found");
    }

    if (reconciliation.status === "COMPLETED") {
      throw new BadRequestException("Cannot delete a completed reconciliation");
    }

    await this.prisma.bankReconciliation.delete({
      where: { id },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BANK_RECONCILIATION_DELETED",
      resourceType: "BankReconciliation",
      resourceId: id,
      before: { statementDate: reconciliation.statementDate, statementBalance: reconciliation.statementBalance },
    });

    return { removed: true };
  }

  async getUnmatchedTransactions(companyId: string, bankAccountId: string, statementDate: Date) {
    // the bank account has to be this company's before its reconciliation is
    // looked up: another tenant's id is a 404, never a record this caller can read
    const bank = await this.prisma.bankAccount.findFirst({
      where: { id: bankAccountId, companyId, deletedAt: null },
      select: { id: true },
    });
    if (!bank) throw new NotFoundException("Bank account not found");
    const reconciliation = await this.prisma.bankReconciliation.findFirst({
      where: { bankAccountId, statementDate, companyId },
    });
    if (!reconciliation) {
      throw new NotFoundException("Reconciliation not found for this date");
    }

    const payments = await this.prisma.payment.findMany({
      where: {
        companyId,
        bankAccountId,
        paidAt: { lte: statementDate },
        journalEntryId: null,
      },
      include: { invoice: true, bill: true },
    });

    return { reconciliation, payments };
  }

  // ---------------------------------------------------------------------------
  // Bank statement lines: what the bank says moved, and whether the books agree
  // ---------------------------------------------------------------------------

  /** CSV or JSON into statement lines; the delimiter and the sign are guessed. */
  private parseStatementLines(dto: ImportStatementDto) {
    const parsed: Array<{
      date: string;
      amount: number;
      direction: string;
      reference?: string;
      description?: string;
    }> = [];

    if (Array.isArray(dto.lines) && dto.lines.length > 0) {
      for (const row of dto.lines) {
        const amount = Number(row.amount ?? 0);
        if (!Number.isFinite(amount)) continue;
        // a statement arrives in currency units (4,500.00); everything else in
        // this API is minor units, so the conversion happens here, once
        parsed.push({
          date: row.date ?? new Date(dto.statementDate).toISOString(),
          amount,
          direction: (row.direction ?? (amount < 0 ? "out" : "in")).toLowerCase(),
          reference: row.reference,
          description: row.description,
        });
      }
      return parsed;
    }

    const content = (dto.content ?? "").trim();
    if (!content) {
      throw new BadRequestException(
        "Nothing to import: send lines[] or the CSV content of the statement",
      );
    }
    const rows = content.split(/\r?\n/).filter((line) => line.trim().length > 0);
    const delimiter = (rows[0].match(/;/g)?.length ?? 0) > (rows[0].match(/,/g)?.length ?? 0) ? ";" : ",";
    const split = (line: string) =>
      line.split(delimiter).map((cell) => cell.trim().replace(/^"|"$/g, ""));

    // Arabic headers come with and without the article (التاريخ / تاريخ), and
    // every bank names the columns a little differently, so the header is
    // normalised and matched against the usual words instead of exact strings
    const normalize = (value: string) =>
      value
        .trim()
        .replace(/^"|"$/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/^ال/, "");
    const COLUMNS = {
      date: ["date", "تاريخ", "value date", "تاريخ القيمة", "تاريخ العملية"],
      amount: ["amount", "قيمة", "مبلغ", "value", "مدين", "دائن", "debit", "credit"],
      reference: ["reference", "مرجع", "ref", "رقم مرجعي", "مرجع العملية"],
      description: ["description", "وصف", "بيان", "details", "التفاصيل", "notes"],
      direction: ["direction", "اتجاه", "type", "نوع", "نوع العملية"],
    };
    const headerIndex = (cells: string[], names: string[]) => {
      const normalized = cells.map(normalize);
      for (const name of names) {
        const at = normalized.indexOf(normalize(name));
        if (at >= 0) return at;
      }
      return -1;
    };

    const first = split(rows[0]);
    const allNames = Object.values(COLUMNS).flat();
    const looksLikeHeader = first.some((cell) => headerIndex([cell], allNames) >= 0);
    const header = looksLikeHeader ? first : null;

    const pick = (cells: string[], names: string[], fallbackIndex: number) => {
      if (header) {
        const at = headerIndex(header, names);
        if (at >= 0) return cells[at] ?? "";
      }
      return fallbackIndex >= 0 ? cells[fallbackIndex] ?? "" : "";
    };

    for (const row of header ? rows.slice(1) : rows) {
      const cells = split(row);
      if (cells.length < 2) continue;
      const dateCell = pick(cells, COLUMNS.date, 0);
      const amountCell = pick(cells, COLUMNS.amount, 1);
      const referenceCell = pick(cells, COLUMNS.reference, 2);
      const descriptionCell = pick(cells, COLUMNS.description, 3);
      const amount = Number(amountCell.replace(/[^0-9.\-]/g, ""));
      if (!Number.isFinite(amount) || amount === 0) continue;
      const directionCell = pick(cells, COLUMNS.direction, -1);
      const direction =
        directionCell && /out|debit|سحب|مدين/i.test(directionCell)
          ? "out"
          : directionCell && /in|credit|إيداع|دائن/i.test(directionCell)
            ? "in"
            : amount < 0
              ? "out"
              : "in";
      parsed.push({
        date: dateCell,
        amount,
        direction,
        reference: referenceCell || undefined,
        description: descriptionCell || undefined,
      });
    }
    return parsed;
  }

  /** Posted ledger movement on the bank account's own account, up to a date. */
  private async bookBalance(companyId: string, bankAccountId: string, asOf: Date) {
    const bank = await this.prisma.bankAccount.findFirst({
      where: { id: bankAccountId, companyId, deletedAt: null },
      select: { accountId: true },
    });
    if (!bank) throw new NotFoundException("Bank account not found");
    const totals = await this.prisma.journalItem.aggregate({
      where: {
        companyId,
        accountId: bank.accountId,
        entry: { status: "POSTED", deletedAt: null, date: { lte: asOf } },
      },
      _sum: { debit: true, credit: true },
    });
    return (totals._sum.debit ?? 0) - (totals._sum.credit ?? 0);
  }

  async importStatement(companyId: string, actorId: string, dto: ImportStatementDto) {
    const bankAccount = await this.prisma.bankAccount.findFirst({
      where: { id: dto.bankAccountId, companyId, deletedAt: null },
    });
    if (!bankAccount) throw new NotFoundException("Bank account not found");

    const statementDate = new Date(dto.statementDate);
    if (Number.isNaN(statementDate.getTime())) {
      throw new BadRequestException("statementDate is not a valid date");
    }
    const parsed = this.parseStatementLines(dto);
    if (parsed.length === 0) {
      throw new BadRequestException("The statement has no rows to import");
    }

    const book = await this.bookBalance(companyId, dto.bankAccountId, statementDate);
    // the sheet is in currency units: 4,500.00 becomes 450000 before it is stored
    const toMinor = (value: number) => Math.round(Math.abs(Number(value)) * 100);
    const statementTotal = parsed.reduce(
      (sum, row) => sum + (row.direction === "out" ? -toMinor(row.amount) : toMinor(row.amount)),
      0,
    );
    const statementBalance = dto.statementBalance === undefined ? statementTotal : Math.round(dto.statementBalance * 100);

    // one reconciliation per account and date: importing twice tops it up
    const reconciliation = await this.prisma.bankReconciliation.upsert({
      where: { bankAccountId_statementDate: { bankAccountId: dto.bankAccountId, statementDate } },
      create: {
        companyId,
        bankAccountId: dto.bankAccountId,
        statementDate,
        statementBalance,
        bookBalance: book,
        difference: statementBalance - book,
        status: "draft",
      },
      update: { statementBalance, bookBalance: book, difference: statementBalance - book },
    });

    let imported = 0;
    for (const row of parsed) {
      const rowDate = new Date(row.date);
      await this.prisma.bankStatementLine.create({
        data: {
          companyId,
          bankAccountId: dto.bankAccountId,
          reconciliationId: reconciliation.id,
          statementDate: Number.isNaN(rowDate.getTime()) ? statementDate : rowDate,
          amount: toMinor(row.amount),
          direction: row.direction,
          reference: row.reference ?? null,
          description: row.description ?? null,
          importedFrom: Array.isArray(dto.lines) && dto.lines.length ? "json" : (dto.format ?? "csv"),
        },
      });
      imported += 1;
    }

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BANK_STATEMENT_IMPORTED",
      resourceType: "BankReconciliation",
      resourceId: reconciliation.id,
      after: { bankAccountId: dto.bankAccountId, imported, statementBalance, bookBalance: book },
    });

    const lines = await this.prisma.bankStatementLine.findMany({
      where: { reconciliationId: reconciliation.id },
      orderBy: { statementDate: "asc" },
    });
    return { reconciliation, imported, lines };
  }

  async listLines(
    companyId: string,
    filters: { bankAccountId?: string; reconciliationId?: string; unmatchedOnly?: boolean } = {},
  ) {
    // a reconciliation that belongs to another company is not an empty list, it
    // is a record this caller may not see: 404 before reading its lines
    if (filters.reconciliationId) {
      const owned = await this.prisma.bankReconciliation.findFirst({
        where: { id: filters.reconciliationId, companyId },
        select: { id: true },
      });
      if (!owned) throw new NotFoundException("Bank reconciliation not found");
    }

    const where: any = { companyId };
    if (filters.bankAccountId) where.bankAccountId = filters.bankAccountId;
    if (filters.reconciliationId) where.reconciliationId = filters.reconciliationId;
    if (filters.unmatchedOnly) where.matchedAt = null;
    const records = await this.prisma.bankStatementLine.findMany({
      where,
      orderBy: [{ statementDate: "asc" }, { createdAt: "asc" }],
    });
    return { records, total: records.length, unmatched: records.filter((r) => !r.matchedAt).length };
  }

  /** Ties a statement line to the journal line or payment that explains it. */
  async matchLine(
    companyId: string,
    reconciliationId: string,
    lineId: string,
    dto: MatchStatementLineDto,
    actorId: string,
  ) {
    const reconciliation = await this.prisma.bankReconciliation.findFirst({
      where: { id: reconciliationId, companyId },
      include: { bankAccount: true },
    });
    if (!reconciliation) throw new NotFoundException("Bank reconciliation not found");
    if (reconciliation.status === "COMPLETED") {
      throw new BadRequestException("This reconciliation is completed; reopen it before matching");
    }

    const line = await this.prisma.bankStatementLine.findFirst({
      where: { id: lineId, companyId, reconciliationId },
    });
    if (!line) throw new NotFoundException("Statement line not found in this reconciliation");
    if (line.matchedAt) {
      throw new BadRequestException("This statement line is already matched; unmatch it first");
    }

    if (!dto.journalItemId && !dto.journalEntryId && !dto.paymentId) {
      throw new BadRequestException("Send journalItemId, journalEntryId or paymentId to match against");
    }

    let matchJournalEntryId: string | null = null;
    let matchJournalItemId: string | null = null;
    let matchPaymentId: string | null = null;

    if (dto.journalItemId) {
      const item = await this.prisma.journalItem.findFirst({
        where: { id: dto.journalItemId, companyId },
        include: { entry: true },
      });
      if (!item) throw new NotFoundException("Journal line not found");
      if (item.entry.status !== "POSTED") {
        throw new BadRequestException("The journal entry of this line is not posted");
      }
      if (item.accountId !== reconciliation.bankAccount.accountId) {
        throw new BadRequestException(
          "That journal line is not on this bank account's ledger account",
        );
      }
      const signed = item.debit - item.credit;
      this.assertLineMatchesAmount(line, signed);
      matchJournalItemId = item.id;
      matchJournalEntryId = item.entryId;
    } else if (dto.journalEntryId) {
      const entry = await this.prisma.journalEntry.findFirst({
        where: { id: dto.journalEntryId, companyId, status: "POSTED", deletedAt: null },
        include: { items: true },
      });
      if (!entry) throw new NotFoundException("Posted journal entry not found");
      const item = entry.items.find((i) => i.accountId === reconciliation.bankAccount.accountId);
      if (!item) {
        throw new BadRequestException(
          "That journal entry does not touch this bank account's ledger account",
        );
      }
      this.assertLineMatchesAmount(line, item.debit - item.credit);
      matchJournalItemId = item.id;
      matchJournalEntryId = entry.id;
    } else if (dto.paymentId) {
      const payment = await this.prisma.payment.findFirst({
        where: { id: dto.paymentId, companyId, deletedAt: null },
      });
      if (!payment) throw new NotFoundException("Payment not found");
      if (payment.bankAccountId !== reconciliation.bankAccountId) {
        throw new BadRequestException("That payment is not on this bank account");
      }
      const signed = /RECEIPT|IN|DEPOSIT/i.test(payment.type ?? "") ? payment.amount : -payment.amount;
      this.assertLineMatchesAmount(line, signed);
      matchPaymentId = payment.id;
      matchJournalEntryId = payment.journalEntryId ?? null;
    }

    const matched = await this.prisma.bankStatementLine.update({
      where: { id: lineId },
      data: { matchJournalEntryId, matchJournalItemId, matchPaymentId, matchedAt: new Date(), matchedById: actorId },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BANK_STATEMENT_LINE_MATCHED",
      resourceType: "BankStatementLine",
      resourceId: lineId,
      after: { reconciliationId, matchJournalEntryId, matchJournalItemId, matchPaymentId },
    });

    return matched;
  }

  private assertLineMatchesAmount(
    line: { amount: number; direction: string },
    signedJournalAmount: number,
  ) {
    const expected = line.direction === "out" ? -Math.abs(line.amount) : Math.abs(line.amount);
    if (signedJournalAmount !== expected) {
      const money = (minor: number) => (Math.abs(minor) / 100).toFixed(2);
      throw new BadRequestException(
        `Amount does not agree: the statement says ${money(expected)} (${expected} minor) ` +
          `and the books say ${money(signedJournalAmount)} (${signedJournalAmount} minor)`,
      );
    }
  }

  async unmatchLine(companyId: string, reconciliationId: string, lineId: string, actorId: string) {
    const reconciliation = await this.prisma.bankReconciliation.findFirst({
      where: { id: reconciliationId, companyId },
    });
    if (!reconciliation) throw new NotFoundException("Bank reconciliation not found");
    if (reconciliation.status === "COMPLETED") {
      throw new BadRequestException("This reconciliation is completed; reopen it before changing matches");
    }
    const line = await this.prisma.bankStatementLine.findFirst({
      where: { id: lineId, companyId, reconciliationId },
    });
    if (!line) throw new NotFoundException("Statement line not found in this reconciliation");
    if (!line.matchedAt) throw new BadRequestException("This statement line is not matched");

    const cleared = await this.prisma.bankStatementLine.update({
      where: { id: lineId },
      data: {
        matchJournalEntryId: null,
        matchJournalItemId: null,
        matchPaymentId: null,
        matchedAt: null,
        matchedById: null,
      },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BANK_STATEMENT_LINE_UNMATCHED",
      resourceType: "BankStatementLine",
      resourceId: lineId,
      before: {
        matchJournalEntryId: line.matchJournalEntryId,
        matchJournalItemId: line.matchJournalItemId,
        matchPaymentId: line.matchPaymentId,
      },
    });

    return cleared;
  }
}