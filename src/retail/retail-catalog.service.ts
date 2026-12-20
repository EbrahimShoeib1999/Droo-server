import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { money } from "./retail-shared.js";

export interface VariantInput {
  size?: string;
  color?: string;
  barcode: string;
  salePrice: number;
  purchasePrice?: number;
}

export interface ProductInput {
  name: string;
  nameAr?: string;
  category?: string;
  taxRateId?: string | null;
  isActive?: boolean;
  variants?: VariantInput[];
}

/**
 * Products, their variants (a size and a colour each), the barcode the cashier
 * scans, and the warehouses a tenant stocks.
 *
 * A variant is the only thing that carries a barcode and a price: "قميص"
 * alone cannot be sold, "قميص / L / أزرق" can. That is why the cashier searches
 * variants, never products.
 */
@Injectable()
export class RetailCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private assertPrice(value: unknown, label: string): number {
    const amount = Number(value ?? 0);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new BadRequestException(`${label}: السعر لازم يكون رقمًا صحيحًا غير سالب`);
    }
    return money(amount);
  }

  private assertBarcode(value: unknown): string {
    const barcode = String(value ?? "").trim();
    if (!barcode) throw new BadRequestException("الباركود مطلوب لكل مقاس ولون");
    if (barcode.length > 64) throw new BadRequestException("الباركود أطول من المسموح (64 حرفًا)");
    return barcode;
  }

  async listProducts(companyId: string, query?: string) {
    const search = (query ?? "").trim();
    const where: Prisma.RetailProductWhereInput = {
      companyId,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { nameAr: { contains: search, mode: "insensitive" as const } },
              { category: { contains: search, mode: "insensitive" as const } },
              { variants: { some: { barcode: { contains: search, mode: "insensitive" as const } } } },
            ],
          }
        : {}),
    };

    return this.prisma.retailProduct.findMany({
      where,
      include: {
        variants: { orderBy: [{ size: "asc" }, { color: "asc" }] },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async getProduct(companyId: string, id: string) {
    const product = await this.prisma.retailProduct.findFirst({
      where: { id, companyId },
      include: { variants: { orderBy: [{ size: "asc" }, { color: "asc" }] } },
    });
    if (!product) throw new NotFoundException("المنتج غير موجود");
    return product;
  }

  async createProduct(companyId: string, actorId: string, input: ProductInput) {
    const name = String(input.name ?? "").trim();
    if (!name) throw new BadRequestException("اسم المنتج مطلوب");

    const variants = (input.variants ?? []).map((variant) => ({
      companyId,
      size: String(variant.size ?? "").trim(),
      color: String(variant.color ?? "").trim(),
      barcode: this.assertBarcode(variant.barcode),
      salePrice: this.assertPrice(variant.salePrice, "سعر البيع"),
      purchasePrice: this.assertPrice(variant.purchasePrice ?? 0, "سعر الشراء"),
    }));

    const seen = new Set<string>();
    for (const variant of variants) {
      if (seen.has(variant.barcode)) {
        throw new BadRequestException(`الباركود ${variant.barcode} مكرر في نفس المنتج`);
      }
      seen.add(variant.barcode);
    }

    try {
      const product = await this.prisma.retailProduct.create({
        data: {
          companyId,
          name,
          nameAr: String(input.nameAr ?? "").trim(),
          category: input.category ? String(input.category).trim() : null,
          taxRateId: input.taxRateId || null,
          isActive: input.isActive ?? true,
          variants: variants.length > 0 ? { create: variants } : undefined,
        },
        include: { variants: true },
      });

      await this.audit.record(companyId, actorId, {
        action: "RETAIL_PRODUCT_CREATED",
        resourceType: "RetailProduct",
        resourceId: product.id,
        after: { name: product.name, variants: product.variants.length },
      });
      return product;
    } catch (error) {
      throw this.translate(error);
    }
  }

  async updateProduct(companyId: string, actorId: string, id: string, input: Partial<ProductInput>) {
    await this.getProduct(companyId, id);
    try {
      const product = await this.prisma.retailProduct.update({
        where: { id },
        data: {
          ...(input.name !== undefined && { name: String(input.name).trim() }),
          ...(input.nameAr !== undefined && { nameAr: String(input.nameAr).trim() }),
          ...(input.category !== undefined && { category: input.category ? String(input.category).trim() : null }),
          ...(input.taxRateId !== undefined && { taxRateId: input.taxRateId || null }),
          ...(input.isActive !== undefined && { isActive: input.isActive }),
        },
        include: { variants: true },
      });
      await this.audit.record(companyId, actorId, {
        action: "RETAIL_PRODUCT_UPDATED",
        resourceType: "RetailProduct",
        resourceId: id,
      });
      return product;
    } catch (error) {
      throw this.translate(error);
    }
  }

  async addVariant(companyId: string, actorId: string, productId: string, input: VariantInput) {
    await this.getProduct(companyId, productId);
    try {
      const variant = await this.prisma.retailVariant.create({
        data: {
          companyId,
          productId,
          size: String(input.size ?? "").trim(),
          color: String(input.color ?? "").trim(),
          barcode: this.assertBarcode(input.barcode),
          salePrice: this.assertPrice(input.salePrice, "سعر البيع"),
          purchasePrice: this.assertPrice(input.purchasePrice ?? 0, "سعر الشراء"),
        },
      });
      await this.audit.record(companyId, actorId, {
        action: "RETAIL_VARIANT_CREATED",
        resourceType: "RetailVariant",
        resourceId: variant.id,
        after: { barcode: variant.barcode },
      });
      return variant;
    } catch (error) {
      throw this.translate(error);
    }
  }

  async updateVariant(companyId: string, actorId: string, variantId: string, input: Partial<VariantInput> & { isActive?: boolean }) {
    const existing = await this.prisma.retailVariant.findFirst({ where: { id: variantId, companyId } });
    if (!existing) throw new NotFoundException("المقاس/اللون غير موجود");
    try {
      const variant = await this.prisma.retailVariant.update({
        where: { id: variantId },
        data: {
          ...(input.size !== undefined && { size: String(input.size).trim() }),
          ...(input.color !== undefined && { color: String(input.color).trim() }),
          ...(input.barcode !== undefined && { barcode: this.assertBarcode(input.barcode) }),
          ...(input.salePrice !== undefined && { salePrice: this.assertPrice(input.salePrice, "سعر البيع") }),
          ...(input.purchasePrice !== undefined && {
            purchasePrice: this.assertPrice(input.purchasePrice, "سعر الشراء"),
          }),
          ...(input.isActive !== undefined && { isActive: input.isActive }),
        },
      });
      await this.audit.record(companyId, actorId, {
        action: "RETAIL_VARIANT_UPDATED",
        resourceType: "RetailVariant",
        resourceId: variantId,
      });
      return variant;
    } catch (error) {
      throw this.translate(error);
    }
  }

  /** What the cashier's scanner asks for: one barcode, the variant it belongs to. */
  async findVariantByBarcode(companyId: string, barcode: string) {
    const code = String(barcode ?? "").trim();
    if (!code) throw new BadRequestException("امسح الباركود أو اكتبه");
    const variant = await this.prisma.retailVariant.findFirst({
      where: { companyId, barcode: code },
      include: { product: true },
    });
    if (!variant) throw new NotFoundException(`لا يوجد صنف بالباركود ${code}`);
    if (!variant.isActive || !variant.product.isActive) {
      throw new BadRequestException(`الصنف ${variant.product.name} موقوف، مش ينفع يتباع`);
    }
    const rates = await this.effectiveRates(companyId, [variant.product.taxRateId]);
    return { ...variant, taxRate: rates.of(variant.product.taxRateId) };
  }

  /** The cashier's second path: search by name when the label is torn. */
  async searchVariants(companyId: string, query: string, limit = 20) {
    const search = String(query ?? "").trim();
    if (!search) return [];
    const rows = await this.prisma.retailVariant.findMany({
      where: {
        companyId,
        isActive: true,
        product: { isActive: true },
        OR: [
          { barcode: { contains: search, mode: "insensitive" } },
          { size: { contains: search, mode: "insensitive" } },
          { color: { contains: search, mode: "insensitive" } },
          { product: { name: { contains: search, mode: "insensitive" } } },
          { product: { nameAr: { contains: search, mode: "insensitive" } } },
        ],
      },
      include: { product: true },
      take: Math.min(Math.max(limit, 1), 50),
      orderBy: [{ product: { name: "asc" } }, { size: "asc" }],
    });
    const rates = await this.effectiveRates(companyId, rows.map((row) => row.product.taxRateId));
    return rows.map((row) => ({ ...row, taxRate: rates.of(row.product.taxRateId) }));
  }


  /**
   * The rate a sale of this variant would carry, in the ledger's own unit
   * (percent × 10,000).
   *
   * The till has to show the customer the total before the money is taken, and
   * the tax belongs to the product (or the company default when it names none),
   * so the rate travels with the variant instead of being guessed on screen.
   */
  private async effectiveRates(companyId: string, taxRateIds: Array<string | null | undefined>) {
    const ids = [...new Set(taxRateIds.filter((id): id is string => Boolean(id)))];
    const [rates, fallback] = await Promise.all([
      ids.length > 0
        ? this.prisma.taxRate.findMany({ where: { companyId, id: { in: ids }, isActive: true }, select: { id: true, rate: true } })
        : Promise.resolve([] as Array<{ id: string; rate: number }>),
      this.prisma.taxRate.findFirst({ where: { companyId, isDefault: true, isActive: true }, select: { rate: true } }),
    ]);
    const byId = new Map(rates.map((row) => [row.id, row.rate]));
    return {
      of: (taxRateId?: string | null) => (taxRateId ? byId.get(taxRateId) ?? fallback?.rate ?? 0 : fallback?.rate ?? 0),
    };
  }

  // ---- Warehouses ----

  async listWarehouses(companyId: string) {
    return this.prisma.retailWarehouse.findMany({
      where: { companyId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
  }

  async createWarehouse(companyId: string, actorId: string, input: { name: string; code?: string; branchId?: string; isDefault?: boolean }) {
    const name = String(input.name ?? "").trim();
    if (!name) throw new BadRequestException("اسم المستودع مطلوب");
    const code = String(input.code ?? "").trim() || (await this.nextWarehouseCode(companyId));

    if (input.isDefault) {
      await this.prisma.retailWarehouse.updateMany({ where: { companyId, isDefault: true }, data: { isDefault: false } });
    }

    try {
      const warehouse = await this.prisma.retailWarehouse.create({
        data: {
          companyId,
          name,
          code,
          branchId: input.branchId || null,
          isDefault: input.isDefault ?? false,
        },
      });
      await this.audit.record(companyId, actorId, {
        action: "RETAIL_WAREHOUSE_CREATED",
        resourceType: "RetailWarehouse",
        resourceId: warehouse.id,
        after: { name, code },
      });
      return warehouse;
    } catch (error) {
      throw this.translate(error);
    }
  }

  async updateWarehouse(companyId: string, actorId: string, id: string, input: { name?: string; code?: string; branchId?: string | null; isDefault?: boolean; isActive?: boolean }) {
    const existing = await this.prisma.retailWarehouse.findFirst({ where: { id, companyId } });
    if (!existing) throw new NotFoundException("المستودع غير موجود");

    if (input.isDefault) {
      await this.prisma.retailWarehouse.updateMany({ where: { companyId, isDefault: true }, data: { isDefault: false } });
    }

    try {
      const warehouse = await this.prisma.retailWarehouse.update({
        where: { id },
        data: {
          ...(input.name !== undefined && { name: String(input.name).trim() }),
          ...(input.code !== undefined && { code: String(input.code).trim() }),
          ...(input.branchId !== undefined && { branchId: input.branchId || null }),
          ...(input.isDefault !== undefined && { isDefault: input.isDefault }),
          ...(input.isActive !== undefined && { isActive: input.isActive }),
        },
      });
      await this.audit.record(companyId, actorId, {
        action: "RETAIL_WAREHOUSE_UPDATED",
        resourceType: "RetailWarehouse",
        resourceId: id,
      });
      return warehouse;
    } catch (error) {
      throw this.translate(error);
    }
  }

  private async nextWarehouseCode(companyId: string): Promise<string> {
    const count = await this.prisma.retailWarehouse.count({ where: { companyId } });
    return `WH-${String(count + 1).padStart(2, "0")}`;
  }

  /** A unique-violation the person can act on, not a raw Prisma error. */
  private translate(error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const target = (error.meta?.target as string[] | undefined)?.join(", ") ?? "";
      if (target.includes("barcode")) return new BadRequestException("الباركود مستخدم بالفعل لصنف آخر");
      if (target.includes("code")) return new BadRequestException("كود المستودع مستخدم بالفعل");
      return new BadRequestException("القيمة مكررة، غيّرها وحاول تاني");
    }
    return error;
  }
}
