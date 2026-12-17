import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma, BankAccountType } from "@prisma/client";

export class CreateBankAccountDto {
  companyId!: string;
  accountId!: string;
  name!: string;
  accountNumber!: string;
  iban?: string;
  swift?: string;
  type?: BankAccountType;
  currency?: string;
  openingBalance?: number;
  isActive?: boolean;
}

export class UpdateBankAccountDto {
  name?: string;
  iban?: string;
  swift?: string;
  type?: BankAccountType;
  currency?: string;
  isActive?: boolean;
  isReconciled?: boolean;
  lastReconciledAt?: Date;
}

@Injectable()
export class BankAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, filters: {
    isActive?: boolean;
    type?: BankAccountType;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId, deletedAt: null };
    if (filters.isActive !== undefined) where.isActive = filters.isActive;
    if (filters.type) where.type = filters.type;

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.bankAccount.findMany({
        where,
        include: { account: true, reconciliations: { take: 1, orderBy: { statementDate: "desc" } } },
        orderBy: { name: "asc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.bankAccount.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async findOne(id: string, companyId: string) {
    const bankAccount = await this.prisma.bankAccount.findFirst({
      where: { id, companyId },
      include: { account: true, reconciliations: { orderBy: { statementDate: "desc" }, take: 5 } },
    });
    if (!bankAccount || bankAccount.deletedAt) {
      throw new NotFoundException("Bank account not found");
    }
    return bankAccount;
  }

  async create(data: CreateBankAccountDto, requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a bank account in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const account = await this.prisma.account.findUnique({
      where: { id: data.accountId, companyId: data.companyId },
    });
    if (!account) {
      throw new NotFoundException("Linked chart of accounts account not found");
    }

    const existing = await this.prisma.bankAccount.findUnique({
      where: { companyId_accountNumber: { companyId: data.companyId, accountNumber: data.accountNumber } },
    });
    if (existing) {
      throw new BadRequestException("Bank account number already exists");
    }

    const bankAccount = await this.prisma.bankAccount.create({
      data: {
        companyId: data.companyId,
        accountId: data.accountId,
        name: data.name,
        accountNumber: data.accountNumber,
        iban: data.iban ?? null,
        swift: data.swift ?? null,
        type: data.type ?? "CHECKING",
        currency: data.currency ?? "SAR",
        openingBalance: data.openingBalance ?? 0,
        currentBalance: data.openingBalance ?? 0,
        isActive: data.isActive ?? true,
        isReconciled: false,
      },
      include: { account: true },
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "BANK_ACCOUNT_CREATED",
      resourceType: "BankAccount",
      resourceId: bankAccount.id,
      after: { name: bankAccount.name, accountNumber: bankAccount.accountNumber, type: bankAccount.type },
    });

    return bankAccount;
  }

  async update(id: string, data: UpdateBankAccountDto, companyId: string, actorId?: string) {
    const bankAccount = await this.prisma.bankAccount.findFirst({
      where: { id, companyId },
    });
    if (!bankAccount || bankAccount.deletedAt) {
      throw new NotFoundException("Bank account not found");
    }

    const before = { ...bankAccount };
    const updateData: Prisma.BankAccountUpdateInput = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.iban !== undefined) updateData.iban = data.iban;
    if (data.swift !== undefined) updateData.swift = data.swift;
    if (data.type !== undefined) updateData.type = data.type;
    if (data.currency !== undefined) updateData.currency = data.currency;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.isReconciled !== undefined) updateData.isReconciled = data.isReconciled;
    if (data.lastReconciledAt !== undefined) updateData.lastReconciledAt = data.lastReconciledAt;

    const updated = await this.prisma.bankAccount.update({
      where: { id },
      data: updateData,
      include: { account: true },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BANK_ACCOUNT_UPDATED",
      resourceType: "BankAccount",
      resourceId: id,
      before: { name: before.name, type: before.type, isActive: before.isActive },
      after: { name: updated.name, type: updated.type, isActive: updated.isActive },
    });

    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const bankAccount = await this.prisma.bankAccount.findFirst({
      where: { id, companyId },
    });
    if (!bankAccount || bankAccount.deletedAt) {
      throw new NotFoundException("Bank account not found");
    }

    if (bankAccount.currentBalance !== 0) {
      throw new BadRequestException("Cannot delete bank account with non-zero balance");
    }

    const hasReconciliations = await this.prisma.bankReconciliation.findFirst({
      where: { bankAccountId: id },
    });
    if (hasReconciliations) {
      throw new BadRequestException("Cannot delete bank account with reconciliation history");
    }

    await this.prisma.bankAccount.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BANK_ACCOUNT_DELETED",
      resourceType: "BankAccount",
      resourceId: id,
      before: { name: bankAccount.name, accountNumber: bankAccount.accountNumber },
    });

    return { removed: true };
  }

  async updateBalance(id: string, companyId: string, delta: number) {
    const bankAccount = await this.prisma.bankAccount.findFirst({
      where: { id, companyId },
    });
    if (!bankAccount || bankAccount.deletedAt) {
      throw new NotFoundException("Bank account not found");
    }

    const updated = await this.prisma.bankAccount.update({
      where: { id },
      data: { currentBalance: { increment: delta } },
    });

    return updated;
  }
}