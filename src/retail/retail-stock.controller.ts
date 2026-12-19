import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RetailStockService } from "./retail-stock.service.js";

export class ReceiptLineBody {
  @IsString()
  variantId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  unitCost?: number;
}

export class ReceiveStockBody {
  @IsString()
  warehouseId!: string;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ReceiptLineBody)
  lines!: ReceiptLineBody[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class AdjustStockBody {
  @IsString()
  warehouseId!: string;

  @IsString()
  variantId!: string;

  @IsInt()
  @Min(0)
  countedQty!: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class TransferLineBody {
  @IsString()
  variantId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateTransferBody {
  @IsString()
  fromWarehouseId!: string;

  @IsString()
  toWarehouseId!: string;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => TransferLineBody)
  lines!: TransferLineBody[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class CountLineBody {
  @IsString()
  variantId!: string;

  @IsInt()
  @Min(0)
  countedQty!: number;
}

export class SetCountLinesBody {
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => CountLineBody)
  lines!: CountLineBody[];
}

export class CreateCountBody {
  @IsString()
  warehouseId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

@ApiTags("Retail — stock")
@ApiBearerAuth()
@RequireModule("retail")
@Controller("retail")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class RetailStockController {
  constructor(private readonly stock: RetailStockService) {}

  @Get("stock/balances")
  @RequirePermission("retail.view")
  @ApiOperation({ summary: "أرصدة المخزون لكل مستودع (محسوبة من الحركات)" })
  balances(@CurrentUser() user: any, @Query("warehouseId") warehouseId?: string, @Query("q") q?: string) {
    return this.stock.balances(user.companyId, { warehouseId, query: q });
  }

  @Get("stock/in-transit")
  @RequirePermission("retail.view")
  @ApiOperation({ summary: "بضاعة في الطريق بين المستودعات (اتبعتت ولسه ما استلمتش)" })
  inTransit(@CurrentUser() user: any) {
    return this.stock.inTransit(user.companyId);
  }

  @Get("stock/movements")
  @RequirePermission("retail.view")
  movements(
    @CurrentUser() user: any,
    @Query("warehouseId") warehouseId?: string,
    @Query("variantId") variantId?: string,
    @Query("limit") limit?: string,
  ) {
    return this.stock.movements(user.companyId, {
      warehouseId,
      variantId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post("stock/receipts")
  @RequirePermission("retail.manage")
  @ApiOperation({ summary: "وارد من مورّد" })
  receive(@CurrentUser() user: any, @Body() body: ReceiveStockBody) {
    return this.stock.receive(user.companyId, user.userId, body);
  }

  @Post("stock/adjustments")
  @RequirePermission("retail.manage")
  @ApiOperation({ summary: "تسوية مخزون بالكمية الفعلية" })
  adjust(@CurrentUser() user: any, @Body() body: AdjustStockBody) {
    return this.stock.adjustTo(user.companyId, user.userId, body);
  }

  @Get("transfers")
  @RequirePermission("retail.view")
  listTransfers(@CurrentUser() user: any) {
    return this.stock.listTransfers(user.companyId);
  }

  @Post("transfers")
  @RequirePermission("retail.manage")
  createTransfer(@CurrentUser() user: any, @Body() body: CreateTransferBody) {
    return this.stock.createTransfer(user.companyId, user.userId, body);
  }

  @Post("transfers/:id/send")
  @RequirePermission("retail.manage")
  sendTransfer(@CurrentUser() user: any, @Param("id") id: string) {
    return this.stock.sendTransfer(user.companyId, user.userId, id);
  }

  @Post("transfers/:id/receive")
  @RequirePermission("retail.manage")
  receiveTransfer(@CurrentUser() user: any, @Param("id") id: string) {
    return this.stock.receiveTransfer(user.companyId, user.userId, id);
  }

  @Get("counts")
  @RequirePermission("retail.view")
  listCounts(@CurrentUser() user: any) {
    return this.stock.listCounts(user.companyId);
  }

  @Get("counts/:id")
  @RequirePermission("retail.view")
  getCount(@CurrentUser() user: any, @Param("id") id: string) {
    return this.stock.getCount(user.companyId, id);
  }

  @Post("counts")
  @RequirePermission("retail.manage")
  createCount(@CurrentUser() user: any, @Body() body: CreateCountBody) {
    return this.stock.createCount(user.companyId, user.userId, body);
  }

  @Post("counts/:id/lines")
  @RequirePermission("retail.manage")
  setCountLines(@CurrentUser() user: any, @Param("id") id: string, @Body() body: SetCountLinesBody) {
    return this.stock.setCountLines(user.companyId, user.userId, id, body.lines);
  }

  @Post("counts/:id/apply")
  @RequirePermission("retail.manage")
  applyCount(@CurrentUser() user: any, @Param("id") id: string) {
    return this.stock.applyCount(user.companyId, user.userId, id);
  }
}
