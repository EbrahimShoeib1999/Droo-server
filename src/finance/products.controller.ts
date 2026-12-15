import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { IsEnum, IsNumber, IsOptional, IsString, Min, ValidateNested, IsArray, IsBoolean } from "class-validator";
import { Type } from "class-transformer";
import { ProductType } from "@prisma/client";
import { ProductsService } from "./products.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateProductBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  sku?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(ProductType)
  type?: ProductType;

  @IsOptional()
  @IsString()
  unitOfMeasure?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  salePrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  purchasePrice?: number;

  @IsOptional()
  @IsString()
  taxRateId?: string;

  @IsOptional()
  @IsBoolean()
  taxInclusive?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  trackInventory?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  currentStock?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  reorderLevel?: number;

  @IsOptional()
  @IsString()
  costCenterId?: string;
}

export class UpdateProductBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  sku?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(ProductType)
  type?: ProductType;

  @IsOptional()
  @IsString()
  unitOfMeasure?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  salePrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  purchasePrice?: number;

  @IsOptional()
  @IsString()
  taxRateId?: string;

  @IsOptional()
  @IsBoolean()
  taxInclusive?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  trackInventory?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  currentStock?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  reorderLevel?: number;

  @IsOptional()
  @IsString()
  costCenterId?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/products")
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @RequirePermission("finance.products.manage")
  @ResponseMessage("Product created")
  async create(@Body() body: CreateProductBody, @CurrentUser() user: any) {
    return this.productsService.create(
      { ...body, companyId: user.companyId },
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Get()
  @RequirePermission("finance.products.view")
  async findAll(
    @CurrentUser() user: any,
    @Query("isActive") isActive?: string,
    @Query("type") type?: ProductType,
    @Query("search") search?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.productsService.list(user.companyId, {
      isActive: isActive === "true" ? true : isActive === "false" ? false : undefined,
      type,
      search,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
  @RequirePermission("finance.products.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.productsService.findOne(id, user.companyId);
  }

  @Put(":id")
  @RequirePermission("finance.products.manage")
  @ResponseMessage("Product updated")
  async update(@Param("id") id: string, @Body() body: UpdateProductBody, @CurrentUser() user: any) {
    return this.productsService.update(id, body, user.companyId, user.id ?? user.userId);
  }

  @Delete(":id")
  @RequirePermission("finance.products.manage")
  @ResponseMessage("Product deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.productsService.remove(id, user.companyId, user.id ?? user.userId);
  }

  @Post(":id/adjust-stock")
  @RequirePermission("finance.products.manage")
  @ResponseMessage("Stock adjusted")
  async adjustStock(
    @Param("id") id: string,
    @Body("quantity") quantity: number,
    @CurrentUser() user: any,
  ) {
    return this.productsService.adjustStock(id, user.companyId, quantity, user.id ?? user.userId);
  }
}