import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RetailPosService } from "./retail-pos.service.js";

export class OpenShiftBody {
  @IsString()
  warehouseId!: string;

  @IsInt()
  @Min(0)
  openingCash!: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class CloseShiftBody {
  @IsInt()
  @Min(0)
  closingCash!: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class SaleLineBody {
  @IsString()
  variantId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  unitPrice?: number;
}

export class SellBody {
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => SaleLineBody)
  lines!: SaleLineBody[];

  @IsOptional()
  @IsInt()
  @Min(0)
  discount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  cashPaid?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  cardPaid?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  customerName?: string;
}

export class ReturnLineBody {
  @IsString()
  saleLineId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateReturnBody {
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => ReturnLineBody)
  lines!: ReturnLineBody[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;

  @IsOptional()
  @IsIn(["cash", "card"])
  refundMethod?: "cash" | "card";
}

@ApiTags("Retail — cashier")
@ApiBearerAuth()
@RequireModule("retail")
@Controller("retail")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class RetailPosController {
  constructor(private readonly pos: RetailPosService) {}

  @Post("shifts")
  @RequirePermission("retail.sell")
  @ApiOperation({ summary: "فتح وردية بكاش افتتاحي" })
  openShift(@CurrentUser() user: any, @Body() body: OpenShiftBody) {
    return this.pos.openShift(user.companyId, user.userId, body);
  }

  @Get("shifts/current")
  @RequirePermission("retail.sell")
  currentShift(@CurrentUser() user: any) {
    return this.pos.currentShift(user.companyId, user.userId);
  }

  @Get("shifts")
  @RequirePermission("retail.view")
  listShifts(@CurrentUser() user: any) {
    return this.pos.listShifts(user.companyId);
  }

  @Get("shifts/:id")
  @RequirePermission("retail.view")
  shiftSummary(@CurrentUser() user: any, @Param("id") id: string) {
    return this.pos.shiftSummary(user.companyId, id);
  }

  @Post("shifts/:id/close")
  @RequirePermission("retail.sell")
  @ApiOperation({ summary: "إغلاق الوردية بكاش ختامي وفرق مبرر" })
  closeShift(@CurrentUser() user: any, @Param("id") id: string, @Body() body: CloseShiftBody) {
    return this.pos.closeShift(user.companyId, user.userId, id, body);
  }

  @Post("sales")
  @RequirePermission("retail.sell")
  @ApiOperation({ summary: "بيع: يخصم المخزون ويرحّل القيد" })
  sell(@CurrentUser() user: any, @Body() body: SellBody) {
    return this.pos.sell(user.companyId, user.userId, body);
  }

  @Get("sales")
  @RequirePermission("retail.view")
  listSales(@CurrentUser() user: any, @Query("shiftId") shiftId?: string, @Query("limit") limit?: string) {
    return this.pos.listSales(user.companyId, { shiftId, limit: limit ? Number(limit) : undefined });
  }

  @Get("sales/:id")
  @RequirePermission("retail.view")
  getSale(@CurrentUser() user: any, @Param("id") id: string) {
    return this.pos.getSale(user.companyId, id);
  }

  @Get("sales/:id/receipt")
  @RequirePermission("retail.view")
  @ApiOperation({ summary: "بيانات فاتورة 80mm" })
  receipt(@CurrentUser() user: any, @Param("id") id: string) {
    return this.pos.receipt(user.companyId, id);
  }

  @Post("sales/:id/returns")
  @RequirePermission("retail.sell")
  @ApiOperation({ summary: "مرتجع: يرجّع المخزون ويعكس القيد" })
  createReturn(@CurrentUser() user: any, @Param("id") id: string, @Body() body: CreateReturnBody) {
    return this.pos.createReturn(user.companyId, user.userId, id, body);
  }

  @Get("returns")
  @RequirePermission("retail.view")
  listReturns(@CurrentUser() user: any) {
    return this.pos.listReturns(user.companyId);
  }
}
