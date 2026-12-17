import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma } from "@prisma/client";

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

  async complete(id: string, companyId: string, actorId: string) {
    const reconciliation = await this.prisma.bankReconciliation.findFirst({
      where: { id, companyId },
    });
    if (!reconciliation) {
      throw new NotFoundException("Bank reconciliation not found");
    }

    if (reconciliation.status === "COMPLETED") {
      throw new BadRequestException("Reconciliation already completed");
    }

    if (reconciliation.difference !== 0) {
      throw new BadRequestException("Cannot complete reconciliation with non-zero difference");
    }

    const updated = await this.prisma.bankReconciliation.update({
      where: { id },
      data: {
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
      after: { status: updated.status, reconciledAt: updated.reconciledAt },
    });

    return updated;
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
    const reconciliation = await this.prisma.bankReconciliation.findUnique({
      where: { bankAccountId_statementDate: { bankAccountId, statementDate } },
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
}