import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma, ProductType } from "@prisma/client";

export class CreateProductDto {
  companyId!: string;
  name!: string;
  sku?: string;
  description?: string;
  type?: ProductType;
  unitOfMeasure?: string;
  salePrice?: number;
  purchasePrice?: number;
  taxRateId?: string;
  taxInclusive?: boolean;
  isActive?: boolean;
  trackInventory?: boolean;
  currentStock?: number;
  reorderLevel?: number;
  costCenterId?: string;
}

export class UpdateProductDto {
  name?: string;
  sku?: string;
  description?: string;
  type?: ProductType;
  unitOfMeasure?: string;
  salePrice?: number;
  purchasePrice?: number;
  taxRateId?: string;
  taxInclusive?: boolean;
  isActive?: boolean;
  trackInventory?: boolean;
  currentStock?: number;
  reorderLevel?: number;
  costCenterId?: string;
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, filters: {
    isActive?: boolean;
    type?: ProductType;
    search?: string;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId, deletedAt: null };
    if (filters.isActive !== undefined) where.isActive = filters.isActive;
    if (filters.type) where.type = filters.type;
    if (filters.search) {
      where.OR = [
        { name: { contains: filters.search, mode: "insensitive" } },
        { sku: { contains: filters.search, mode: "insensitive" } },
      ];
    }

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: { taxRate: true },
        orderBy: { name: "asc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.product.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async findOne(id: string, companyId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, companyId },
      include: { taxRate: true },
    });
    if (!product || product.deletedAt) {
      throw new NotFoundException("Product not found");
    }
    return product;
  }

  async create(data: CreateProductDto, requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a product in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    if (data.sku) {
      const existing = await this.prisma.product.findUnique({
        where: { companyId_sku: { companyId: data.companyId, sku: data.sku } },
      });
      if (existing) {
        throw new BadRequestException("SKU already exists");
      }
    }

    if (data.taxRateId) {
      const taxRate = await this.prisma.taxRate.findUnique({
        where: { id: data.taxRateId, companyId: data.companyId },
      });
      if (!taxRate) {
        throw new NotFoundException("Tax rate not found");
      }
    }

    if (data.costCenterId) {
      const costCenter = await this.prisma.costCenter.findUnique({
        where: { id: data.costCenterId, companyId: data.companyId },
      });
      if (!costCenter) {
        throw new NotFoundException("Cost center not found");
      }
    }

    const product = await this.prisma.product.create({
      data: {
        companyId: data.companyId,
        name: data.name,
        sku: data.sku ?? null,
        description: data.description ?? null,
        type: data.type ?? "GOODS",
        unitOfMeasure: data.unitOfMeasure ?? null,
        salePrice: data.salePrice ?? 0,
        purchasePrice: data.purchasePrice ?? 0,
        taxRateId: data.taxRateId ?? null,
        taxInclusive: data.taxInclusive ?? false,
        isActive: data.isActive ?? true,
        trackInventory: data.trackInventory ?? false,
        currentStock: data.currentStock ?? 0,
        reorderLevel: data.reorderLevel ?? 0,
        costCenterId: data.costCenterId ?? null,
      },
      include: { taxRate: true },
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "PRODUCT_CREATED",
      resourceType: "Product",
      resourceId: product.id,
      after: { name: product.name, sku: product.sku, type: product.type },
    });

    return product;
  }

  async update(id: string, data: UpdateProductDto, companyId: string, actorId?: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, companyId },
    });
    if (!product || product.deletedAt) {
      throw new NotFoundException("Product not found");
    }

    if (data.sku && data.sku !== product.sku) {
      const existing = await this.prisma.product.findUnique({
        where: { companyId_sku: { companyId, sku: data.sku } },
      });
      if (existing) {
        throw new BadRequestException("SKU already exists");
      }
    }

    if (data.taxRateId) {
      const taxRate = await this.prisma.taxRate.findUnique({
        where: { id: data.taxRateId, companyId },
      });
      if (!taxRate) {
        throw new NotFoundException("Tax rate not found");
      }
    }

    if (data.costCenterId) {
      const costCenter = await this.prisma.costCenter.findUnique({
        where: { id: data.costCenterId, companyId },
      });
      if (!costCenter) {
        throw new NotFoundException("Cost center not found");
      }
    }

    const before = { ...product };
    const updated = await this.prisma.product.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.sku !== undefined && { sku: data.sku }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.type !== undefined && { type: data.type }),
        ...(data.unitOfMeasure !== undefined && { unitOfMeasure: data.unitOfMeasure }),
        ...(data.salePrice !== undefined && { salePrice: data.salePrice }),
        ...(data.purchasePrice !== undefined && { purchasePrice: data.purchasePrice }),
        ...(data.taxRateId !== undefined && { taxRateId: data.taxRateId }),
        ...(data.taxInclusive !== undefined && { taxInclusive: data.taxInclusive }),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
        ...(data.trackInventory !== undefined && { trackInventory: data.trackInventory }),
        ...(data.currentStock !== undefined && { currentStock: data.currentStock }),
        ...(data.reorderLevel !== undefined && { reorderLevel: data.reorderLevel }),
        ...(data.costCenterId !== undefined && { costCenterId: data.costCenterId }),
      },
      include: { taxRate: true },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "PRODUCT_UPDATED",
      resourceType: "Product",
      resourceId: id,
      before: { name: before.name, sku: before.sku, salePrice: before.salePrice },
      after: { name: updated.name, sku: updated.sku, salePrice: updated.salePrice },
    });

    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, companyId },
    });
    if (!product || product.deletedAt) {
      throw new NotFoundException("Product not found");
    }

    await this.prisma.product.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "PRODUCT_DELETED",
      resourceType: "Product",
      resourceId: id,
      before: { name: product.name, sku: product.sku },
    });

    return { removed: true };
  }

  async adjustStock(id: string, companyId: string, quantity: number, actorId?: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, companyId },
    });
    if (!product || product.deletedAt) {
      throw new NotFoundException("Product not found");
    }

    if (!product.trackInventory) {
      throw new BadRequestException("Product does not track inventory");
    }

    const newStock = product.currentStock + quantity;
    if (newStock < 0) {
      throw new BadRequestException("Insufficient stock");
    }

    const updated = await this.prisma.product.update({
      where: { id },
      data: { currentStock: newStock },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "PRODUCT_STOCK_ADJUSTED",
      resourceType: "Product",
      resourceId: id,
      before: { currentStock: product.currentStock },
      after: { currentStock: updated.currentStock },
    });

    return updated;
  }
}