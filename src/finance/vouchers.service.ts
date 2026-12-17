import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { DocumentAccountingService } from "./document-accounting.service.js";
import { Prisma, VoucherType } from "@prisma/client";
import { assertTenantRefs } from "../common/tenant-refs.js";

export class CreateVoucherItemDto {
  accountId!: string;
  description?: string;
  debit!: number;
  credit!: number;
  partyId?: string;
  partyType?: string;
}

export class CreateVoucherDto {
  companyId!: string;
  voucherNumber!: string;
  type!: VoucherType;
  date?: Date;
  reference?: string;
  memo?: string;
}

@Injectable()
export class VouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly documentAccounting: DocumentAccountingService,
  ) {}

  private voucherSnapshot(voucher: any) {
    return {
      voucherNumber: voucher.voucherNumber,
      type: voucher.type,
      totalDebit: voucher.totalDebit,
      totalCredit: voucher.totalCredit,
      status: voucher.status,
    };
  }

  private validateVoucherLines(lines: CreateVoucherItemDto[]) {
    if (!lines || lines.length < 2) {
      throw new BadRequestException("Voucher must have at least 2 lines");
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
        `Voucher is not balanced: total debit (${totalDebit}) !== total credit (${totalCredit})`,
      );
    }

    return { totalDebit, totalCredit };
  }

  async create(data: CreateVoucherDto, items: CreateVoucherItemDto[], requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a voucher in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const { totalDebit, totalCredit } = this.validateVoucherLines(items);

    const accountIds = [...new Set(items.map((l) => l.accountId))];
    const accounts = await this.prisma.account.findMany({
      where: { id: { in: accountIds }, companyId: data.companyId, deletedAt: null },
    });
    // partyId is polymorphic: the party type decides which table has to own it
    const partyModels: Record<string, any> = {
      customer: this.prisma.customer,
      vendor: this.prisma.fmVendor,
      employee: this.prisma.employee,
    };
    await assertTenantRefs(
      data.companyId,
      items.map((item: any, index: number) => ({
        value: item.partyId,
        model: partyModels[String(item.partyType ?? "").toLowerCase()],
        label: `party on line ${index + 1}`,
      })).filter((ref: any) => ref.model),
    );
    for (const item of items as any[]) {
      if (item.partyId && !partyModels[String(item.partyType ?? "").toLowerCase()]) {
        throw new BadRequestException(
          `Line ${item.partyId}: partyType must be customer, vendor or employee`,
        );
      }
    }

    if (accounts.length !== accountIds.length) {
      throw new NotFoundException("One or more accounts not found or not accessible");
    }

    const parsedDate = data.date ? new Date(data.date) : new Date();

    const voucher = await this.prisma.voucher.create({
      data: {
        companyId: data.companyId,
        voucherNumber: data.voucherNumber,
        type: data.type,
        date: parsedDate,
        reference: data.reference ?? null,
        memo: data.memo ?? null,
        status: "POSTED",
        totalDebit,
        totalCredit,
        createdById: actorId ?? "system",
        items: {
          create: items.map((item, index) => ({
            company: { connect: { id: data.companyId } },
            account: { connect: { id: item.accountId } },
            description: item.description ?? "",
            debit: item.debit,
            credit: item.credit,
            partyId: item.partyId ?? null,
            partyType: item.partyType ?? null,
          })),
        },
      },
      include: { items: { include: { account: true } } },
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "VOUCHER_CREATED",
      resourceType: "Voucher",
      resourceId: voucher.id,
      after: this.voucherSnapshot(voucher),
    });

    // a voucher is money in or out: it carries its own journal entry from the
    // moment it exists, so the ledger never lags behind the voucher
    try {
      await this.documentAccounting.postVoucher(
        data.companyId,
        actorId ?? voucher.createdById,
        voucher.id,
      );
    } catch (error) {
      await this.prisma.voucher.delete({ where: { id: voucher.id } }).catch(() => undefined);
      throw error;
    }

    return this.findOne(voucher.id, data.companyId);
  }

  async findAll(companyId: string, filters: {
    type?: string;
    status?: string;
    fromDate?: Date;
    toDate?: Date;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId, deletedAt: null };
    if (filters.type) where.type = filters.type;
    if (filters.status) where.status = filters.status;
    if (filters.fromDate || filters.toDate) {
      where.date = {};
      if (filters.fromDate) where.date.gte = filters.fromDate;
      if (filters.toDate) where.date.lte = filters.toDate;
    }

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.voucher.findMany({
        where,
        include: { items: { include: { account: true } } },
        orderBy: { date: "desc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.voucher.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async findOne(id: string, companyId: string) {
    const voucher = await this.prisma.voucher.findFirst({
      where: { id, companyId },
      include: { items: { include: { account: true } } },
    });
    if (!voucher || voucher.deletedAt) {
      throw new NotFoundException("Voucher not found");
    }
    return voucher;
  }

  async update(id: string, data: Partial<CreateVoucherDto>, companyId: string, actorId?: string) {
    const voucher = await this.prisma.voucher.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!voucher || voucher.deletedAt) {
      throw new NotFoundException("Voucher not found");
    }

    if (voucher.status === "POSTED") {
      throw new BadRequestException("Cannot modify a posted voucher");
    }

    const updateData: any = {};
    if (data.voucherNumber !== undefined) updateData.voucherNumber = data.voucherNumber;
    if (data.type !== undefined) updateData.type = data.type;
    if (data.date !== undefined) updateData.date = data.date ? new Date(data.date) : null;
    if (data.reference !== undefined) updateData.reference = data.reference;
    if (data.memo !== undefined) updateData.memo = data.memo;

    const updated = await this.prisma.voucher.update({
      where: { id },
      data: updateData,
      include: { items: { include: { account: true } } },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "VOUCHER_UPDATED",
      resourceType: "Voucher",
      resourceId: id,
      before: this.voucherSnapshot(voucher),
      after: this.voucherSnapshot(updated),
    });

    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const voucher = await this.prisma.voucher.findFirst({
      where: { id, companyId },
    });
    if (!voucher || voucher.deletedAt) {
      throw new NotFoundException("Voucher not found");
    }

    if (voucher.status === "POSTED") {
      throw new BadRequestException("Cannot delete a posted voucher");
    }

    await this.prisma.voucher.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "VOUCHER_DELETED",
      resourceType: "Voucher",
      resourceId: id,
      before: this.voucherSnapshot(voucher),
    });

    return { removed: true };
  }

  async postVoucher(id: string, companyId: string, actorId: string) {
    return this.documentAccounting.postVoucher(companyId, actorId, id);
  }
}