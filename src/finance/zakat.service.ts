import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma, ZakatStatus } from "@prisma/client";

export class CreateZakatRecordDto {
  companyId!: string;
  fiscalYear!: string;
  status?: ZakatStatus;
  calculationDate?: Date;
  zakatBase?: number;
  zakatAmount?: number;
  paidAmount?: number;
  dueDate?: Date;
  paidAt?: Date;
  paidById?: string;
  notes?: string;
  calculationDetails?: any;
}

export class UpdateZakatRecordDto {
  status?: ZakatStatus;
  calculationDate?: Date;
  zakatBase?: number;
  zakatAmount?: number;
  paidAmount?: number;
  dueDate?: Date;
  paidAt?: Date;
  paidById?: string;
  notes?: string;
  calculationDetails?: any;
}

@Injectable()
export class ZakatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, filters: {
    status?: ZakatStatus;
    fiscalYear?: string;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId };
    if (filters.status) where.status = filters.status;
    if (filters.fiscalYear) where.fiscalYear = filters.fiscalYear;

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.zakatRecord.findMany({
        where,
        include: { paidBy: true },
        orderBy: { fiscalYear: "desc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.zakatRecord.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async findOne(id: string, companyId: string) {
    const record = await this.prisma.zakatRecord.findFirst({
      where: { id, companyId },
      include: { paidBy: true },
    });
    if (!record || record.deletedAt) {
      throw new NotFoundException("Zakat record not found");
    }
    return record;
  }

  async create(data: CreateZakatRecordDto, requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a zakat record in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const existing = await this.prisma.zakatRecord.findUnique({
      where: { companyId_fiscalYear: { companyId: data.companyId, fiscalYear: data.fiscalYear } },
    });
    if (existing) {
      throw new BadRequestException("Zakat record for this fiscal year already exists");
    }

    const record = await this.prisma.zakatRecord.create({
      data: {
        companyId: data.companyId,
        fiscalYear: data.fiscalYear,
        status: data.status ?? "DRAFT",
        calculationDate: data.calculationDate ? new Date(data.calculationDate) : new Date(),
        zakatBase: data.zakatBase ?? 0,
        zakatAmount: data.zakatAmount ?? 0,
        paidAmount: data.paidAmount ?? 0,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        paidAt: data.paidAt ? new Date(data.paidAt) : null,
        paidById: data.paidById ?? null,
        notes: data.notes ?? null,
        calculationDetails: data.calculationDetails ?? null,
      },
      include: { paidBy: true },
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "ZAKAT_RECORD_CREATED",
      resourceType: "ZakatRecord",
      resourceId: record.id,
      after: { fiscalYear: record.fiscalYear, zakatAmount: record.zakatAmount, status: record.status },
    });

    return record;
  }

  async update(id: string, data: UpdateZakatRecordDto, companyId: string, actorId?: string) {
    const record = await this.prisma.zakatRecord.findFirst({
      where: { id, companyId },
    });
    if (!record || record.deletedAt) {
      throw new NotFoundException("Zakat record not found");
    }

    const before = { ...record };
    const updateData: any = {};
    if (data.status !== undefined) updateData.status = data.status;
    if (data.calculationDate !== undefined) updateData.calculationDate = data.calculationDate ? new Date(data.calculationDate) : null;
    if (data.zakatBase !== undefined) updateData.zakatBase = data.zakatBase;
    if (data.zakatAmount !== undefined) updateData.zakatAmount = data.zakatAmount;
    if (data.paidAmount !== undefined) updateData.paidAmount = data.paidAmount;
    if (data.dueDate !== undefined) updateData.dueDate = data.dueDate ? new Date(data.dueDate) : null;
    if (data.paidAt !== undefined) updateData.paidAt = data.paidAt ? new Date(data.paidAt) : null;
    if (data.paidById !== undefined) updateData.paidById = data.paidById;
    if (data.notes !== undefined) updateData.notes = data.notes;
    if (data.calculationDetails !== undefined) updateData.calculationDetails = data.calculationDetails;

    if (data.status === "PAID" && record.status !== "PAID") {
      updateData.paidAt = new Date();
      updateData.paidById = actorId ?? "system";
    }

    const updated = await this.prisma.zakatRecord.update({
      where: { id },
      data: updateData,
      include: { paidBy: true },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "ZAKAT_RECORD_UPDATED",
      resourceType: "ZakatRecord",
      resourceId: id,
      before: { status: before.status, zakatAmount: before.zakatAmount, paidAmount: before.paidAmount },
      after: { status: updated.status, zakatAmount: updated.zakatAmount, paidAmount: updated.paidAmount },
    });

    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const record = await this.prisma.zakatRecord.findFirst({
      where: { id, companyId },
    });
    if (!record || record.deletedAt) {
      throw new NotFoundException("Zakat record not found");
    }

    if (record.status === "PAID") {
      throw new BadRequestException("Cannot delete a paid zakat record");
    }

    await this.prisma.zakatRecord.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "ZAKAT_RECORD_DELETED",
      resourceType: "ZakatRecord",
      resourceId: id,
      before: { fiscalYear: record.fiscalYear, status: record.status },
    });

    return { removed: true };
  }

  async calculateZakat(companyId: string, fiscalYear: string, actorId?: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      include: {
        accounts: { where: { isActive: true, deletedAt: null } },
      },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const zakatBase = company.accounts
      .filter(a => ["ASSET", "CASH", "BANK"].includes(a.type))
      .reduce((sum, a) => sum + a.currentBalance, 0);

    const zakatAmount = Math.round(zakatBase * 0.025);

    const existing = await this.prisma.zakatRecord.findUnique({
      where: { companyId_fiscalYear: { companyId, fiscalYear } },
    });

    if (existing) {
      return this.update(existing.id, { zakatBase, zakatAmount, status: "CALCULATED" }, companyId, actorId);
    }

    return this.create(
      { companyId, fiscalYear, zakatBase, zakatAmount, status: "CALCULATED" },
      companyId,
      actorId,
    );
  }

  async markPaid(id: string, companyId: string, paidAmount: number, actorId?: string) {
    const record = await this.findOne(id, companyId);
    if (record.status === "PAID") {
      throw new BadRequestException("Zakat record already marked as paid");
    }
    if (paidAmount > record.zakatAmount) {
      throw new BadRequestException("Paid amount cannot exceed zakat amount");
    }

    const updated = await this.prisma.zakatRecord.update({
      where: { id },
      data: {
        status: "PAID",
        paidAmount,
        paidAt: new Date(),
        paidById: actorId ?? "system",
      },
      include: { paidBy: true },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "ZAKAT_RECORD_PAID",
      resourceType: "ZakatRecord",
      resourceId: id,
      after: { status: updated.status, paidAmount: updated.paidAmount, paidAt: updated.paidAt },
    });

    return updated;
  }
}