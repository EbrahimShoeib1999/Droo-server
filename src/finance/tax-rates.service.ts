import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma } from "@prisma/client";

export class CreateTaxRateDto {
  companyId!: string;
  name!: string;
  rate!: number;
  isDefault?: boolean;
  isActive?: boolean;
  description?: string;
}

export class UpdateTaxRateDto {
  name?: string;
  rate?: number;
  isDefault?: boolean;
  isActive?: boolean;
  description?: string;
}

@Injectable()
export class TaxRatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, filters: {
    isActive?: boolean;
    isDefault?: boolean;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId };
    if (filters.isActive !== undefined) where.isActive = filters.isActive;
    if (filters.isDefault !== undefined) where.isDefault = filters.isDefault;

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.taxRate.findMany({
        where,
        orderBy: { name: "asc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.taxRate.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async findOne(id: string, companyId: string) {
    const taxRate = await this.prisma.taxRate.findFirst({
      where: { id, companyId },
    });
    if (!taxRate) {
      throw new NotFoundException("Tax rate not found");
    }
    return taxRate;
  }

  async create(data: CreateTaxRateDto, requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a tax rate in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    if (data.isDefault) {
      await this.prisma.taxRate.updateMany({
        where: { companyId: data.companyId, isDefault: true },
        data: { isDefault: false },
      });
    }

    const taxRate = await this.prisma.taxRate.create({
      data: {
        companyId: data.companyId,
        name: data.name,
        rate: Math.round(data.rate * 10000),
        isDefault: data.isDefault ?? false,
        isActive: data.isActive ?? true,
        description: data.description ?? null,
      },
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "TAX_RATE_CREATED",
      resourceType: "TaxRate",
      resourceId: taxRate.id,
      after: { name: taxRate.name, rate: taxRate.rate, isDefault: taxRate.isDefault },
    });

    return taxRate;
  }

  async update(id: string, data: UpdateTaxRateDto, companyId: string, actorId?: string) {
    const taxRate = await this.prisma.taxRate.findFirst({
      where: { id, companyId },
    });
    if (!taxRate) {
      throw new NotFoundException("Tax rate not found");
    }

    if (data.isDefault) {
      await this.prisma.taxRate.updateMany({
        where: { companyId, isDefault: true, id: { not: id } },
        data: { isDefault: false },
      });
    }

    const before = { ...taxRate };
    const updateData: Prisma.TaxRateUpdateInput = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.rate !== undefined) updateData.rate = Math.round(data.rate * 10000);
    if (data.isDefault !== undefined) updateData.isDefault = data.isDefault;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.description !== undefined) updateData.description = data.description;

    const updated = await this.prisma.taxRate.update({
      where: { id },
      data: updateData,
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "TAX_RATE_UPDATED",
      resourceType: "TaxRate",
      resourceId: id,
      before: { name: before.name, rate: before.rate, isDefault: before.isDefault, isActive: before.isActive },
      after: { name: updated.name, rate: updated.rate, isDefault: updated.isDefault, isActive: updated.isActive },
    });

    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const taxRate = await this.prisma.taxRate.findFirst({
      where: { id, companyId },
    });
    if (!taxRate) {
      throw new NotFoundException("Tax rate not found");
    }

    if (taxRate.isDefault) {
      throw new BadRequestException("Cannot delete default tax rate");
    }

    await this.prisma.taxRate.delete({
      where: { id },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "TAX_RATE_DELETED",
      resourceType: "TaxRate",
      resourceId: id,
      before: { name: taxRate.name, rate: taxRate.rate },
    });

    return { removed: true };
  }

  async setDefault(id: string, companyId: string, actorId?: string) {
    const taxRate = await this.prisma.taxRate.findFirst({
      where: { id, companyId },
    });
    if (!taxRate) {
      throw new NotFoundException("Tax rate not found");
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.taxRate.updateMany({
        where: { companyId, isDefault: true },
        data: { isDefault: false },
      });
      await tx.taxRate.update({
        where: { id },
        data: { isDefault: true },
      });
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "TAX_RATE_SET_DEFAULT",
      resourceType: "TaxRate",
      resourceId: id,
    });

    return { success: true };
  }
}