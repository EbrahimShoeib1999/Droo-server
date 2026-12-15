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
import { IsNumber, IsOptional, IsString, Min, IsBoolean } from "class-validator";
import { TaxRatesService } from "./tax-rates.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateTaxRateBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsString()
  name!: string;

  @IsNumber()
  @Min(0)
  rate!: number;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateTaxRateBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  rate?: number;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  description?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/tax-rates")
export class TaxRatesController {
  constructor(private readonly taxRatesService: TaxRatesService) {}

  @Post()
  @RequirePermission("finance.tax.manage")
  @ResponseMessage("Tax rate created")
  async create(@Body() body: CreateTaxRateBody, @CurrentUser() user: any) {
    return this.taxRatesService.create(
      { ...body, companyId: user.companyId },
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Get()
  @RequirePermission("finance.tax.view")
  async findAll(
    @CurrentUser() user: any,
    @Query("isActive") isActive?: string,
    @Query("isDefault") isDefault?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.taxRatesService.list(user.companyId, {
      isActive: isActive === "true" ? true : isActive === "false" ? false : undefined,
      isDefault: isDefault === "true" ? true : isDefault === "false" ? false : undefined,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
  @RequirePermission("finance.tax.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.taxRatesService.findOne(id, user.companyId);
  }

  @Put(":id")
  @RequirePermission("finance.tax.manage")
  @ResponseMessage("Tax rate updated")
  async update(@Param("id") id: string, @Body() body: UpdateTaxRateBody, @CurrentUser() user: any) {
    return this.taxRatesService.update(id, body, user.companyId, user.id ?? user.userId);
  }

  @Delete(":id")
  @RequirePermission("finance.tax.manage")
  @ResponseMessage("Tax rate deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.taxRatesService.remove(id, user.companyId, user.id ?? user.userId);
  }

  @Post(":id/set-default")
  @RequirePermission("finance.tax.manage")
  @ResponseMessage("Tax rate set as default")
  async setDefault(@Param("id") id: string, @CurrentUser() user: any) {
    return this.taxRatesService.setDefault(id, user.companyId, user.id ?? user.userId);
  }
}