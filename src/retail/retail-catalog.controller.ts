import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RetailCatalogService } from "./retail-catalog.service.js";

export class VariantBody {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  size?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  color?: string;

  @IsString()
  @MaxLength(64)
  barcode!: string;

  @IsInt()
  @Min(0)
  salePrice!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  purchasePrice?: number;
}

export class CreateProductBody {
  @IsString()
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @IsOptional()
  @IsString()
  taxRateId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => VariantBody)
  variants?: VariantBody[];
}

export class UpdateProductBody {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @IsOptional()
  @IsString()
  taxRateId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateVariantBody {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  size?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  barcode?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  salePrice?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  purchasePrice?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateWarehouseBody {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  code?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateWarehouseBody {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  code?: string;

  @IsOptional()
  @IsString()
  branchId?: string | null;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@ApiTags("Retail — catalog")
@ApiBearerAuth()
@RequireModule("retail")
@Controller("retail")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class RetailCatalogController {
  constructor(private readonly catalog: RetailCatalogService) {}

  @Get("products")
  @RequirePermission("retail.view")
  @ApiOperation({ summary: "المنتجات مع المقاسات والألوان" })
  listProducts(@CurrentUser() user: any, @Query("q") q?: string) {
    return this.catalog.listProducts(user.companyId, q);
  }

  @Get("products/:id")
  @RequirePermission("retail.view")
  getProduct(@CurrentUser() user: any, @Param("id") id: string) {
    return this.catalog.getProduct(user.companyId, id);
  }

  @Post("products")
  @RequirePermission("retail.manage")
  createProduct(@CurrentUser() user: any, @Body() body: CreateProductBody) {
    return this.catalog.createProduct(user.companyId, user.userId, body);
  }

  @Patch("products/:id")
  @RequirePermission("retail.manage")
  updateProduct(@CurrentUser() user: any, @Param("id") id: string, @Body() body: UpdateProductBody) {
    return this.catalog.updateProduct(user.companyId, user.userId, id, body);
  }

  @Post("products/:id/variants")
  @RequirePermission("retail.manage")
  addVariant(@CurrentUser() user: any, @Param("id") id: string, @Body() body: VariantBody) {
    return this.catalog.addVariant(user.companyId, user.userId, id, body);
  }

  @Patch("variants/:id")
  @RequirePermission("retail.manage")
  updateVariant(@CurrentUser() user: any, @Param("id") id: string, @Body() body: UpdateVariantBody) {
    return this.catalog.updateVariant(user.companyId, user.userId, id, body);
  }

  /** The scanner's endpoint: one barcode in, one sellable variant out. */
  @Get("variants/by-barcode/:barcode")
  @RequirePermission("retail.sell")
  byBarcode(@CurrentUser() user: any, @Param("barcode") barcode: string) {
    return this.catalog.findVariantByBarcode(user.companyId, barcode);
  }

  @Get("variants/search")
  @RequirePermission("retail.sell")
  searchVariants(@CurrentUser() user: any, @Query("q") q: string, @Query("limit") limit?: string) {
    return this.catalog.searchVariants(user.companyId, q, limit ? Number(limit) : 20);
  }

  @Get("warehouses")
  @RequirePermission("retail.view")
  listWarehouses(@CurrentUser() user: any) {
    return this.catalog.listWarehouses(user.companyId);
  }

  @Post("warehouses")
  @RequirePermission("retail.manage")
  createWarehouse(@CurrentUser() user: any, @Body() body: CreateWarehouseBody) {
    return this.catalog.createWarehouse(user.companyId, user.userId, body);
  }

  @Patch("warehouses/:id")
  @RequirePermission("retail.manage")
  updateWarehouse(@CurrentUser() user: any, @Param("id") id: string, @Body() body: UpdateWarehouseBody) {
    return this.catalog.updateWarehouse(user.companyId, user.userId, id, body);
  }
}
