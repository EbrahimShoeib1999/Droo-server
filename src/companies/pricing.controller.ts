import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { PrismaService } from "../common/prisma.service.js";

/**
 * /pricing is the company's own price list. The quotation and contract builders
 * read it to offer products on a line, so it is company-scoped: any signed-in
 * member may read it, and only someone with finance.products.manage may change
 * it. The rows come from Product (salePrice, minor units), which is the table
 * the rest of the accounting module already prices from.
 */
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@Controller("pricing")
export class PricingController {
  constructor(private readonly prisma: PrismaService) {}

  private async present(companyId: string) {
    const [products, company] = await Promise.all([
      this.prisma.product.findMany({
        where: { companyId, deletedAt: null },
        include: { taxRate: { select: { rate: true } } },
        orderBy: { name: "asc" },
      }),
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { defaultCurrency: true },
      }),
    ]);
    const currency = company?.defaultCurrency ?? "EGP";
    return products.map((product) => ({
      id: product.id,
      name: product.name,
      nameAr: product.name,
      sku: product.sku ?? undefined,
      description: product.description ?? undefined,
      unitPrice: product.salePrice,
      currency,
      taxRate: product.taxRate?.rate ?? undefined,
      status: product.isActive ? "active" : "inactive",
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    }));
  }

  @Get()
  @ResponseMessage("Price list")
  async list(@CurrentUser() user: any) {
    return this.present(user.companyId);
  }

  @Post()
  @RequirePermission("finance.products.manage")
  @ResponseMessage("Price created")
  async create(@Body() body: any, @CurrentUser() user: any) {
    const product = await this.prisma.product.create({
      data: {
        companyId: user.companyId,
        name: String(body?.name ?? body?.nameAr ?? "صنف جديد"),
        sku: body?.sku ? String(body.sku) : null,
        description: body?.description ? String(body.description) : null,
        salePrice: Math.round(Number(body?.unitPrice ?? 0)),
        isActive: body?.status ? String(body.status) === "active" : true,
      },
    });
    const rows = await this.present(user.companyId);
    return rows.find((r) => r.id === product.id) ?? rows[0];
  }

  @Put(":id")
  @RequirePermission("finance.products.manage")
  @ResponseMessage("Price updated")
  async update(@Param("id") id: string, @Body() body: any, @CurrentUser() user: any) {
    const existing = await this.prisma.product.findFirst({
      where: { id, companyId: user.companyId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException("Price not found");
    await this.prisma.product.update({
      where: { id },
      data: {
        name: body?.name === undefined ? undefined : String(body.name),
        sku: body?.sku === undefined ? undefined : String(body.sku),
        description: body?.description === undefined ? undefined : String(body.description),
        salePrice: body?.unitPrice === undefined ? undefined : Math.round(Number(body.unitPrice)),
        isActive: body?.status === undefined ? undefined : String(body.status) === "active",
      },
    });
    const rows = await this.present(user.companyId);
    return rows.find((r) => r.id === id) ?? null;
  }

  @Delete(":id")
  @RequirePermission("finance.products.manage")
  @ResponseMessage("Price deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    const existing = await this.prisma.product.findFirst({
      where: { id, companyId: user.companyId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException("Price not found");
    await this.prisma.product.update({ where: { id }, data: { deletedAt: new Date() } });
    return { id, deleted: true };
  }
}
