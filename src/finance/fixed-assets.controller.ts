import {
  BadRequestException,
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
import { IsEnum, IsIn, IsNumber, IsOptional, IsString, IsDateString, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { DepreciationMethod } from "@prisma/client";
import { FixedAssetsService } from "./fixed-assets.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class PostAssetPurchaseBody {
  // defaults to OPENING: an asset already on the register was owned before the
  // books started, so its entry is an opening balance
  @IsOptional()
  @IsString()
  @IsIn(["CASH", "BANK", "PAYABLE", "OPENING"])
  fundingSource?: string;
}

export class CreateFixedAssetBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  // CASH, BANK, PAYABLE or OPENING: what paid for the asset, and therefore
  // which account the purchase entry credits
  @IsOptional()
  @IsString()
  @IsIn(["CASH", "BANK", "PAYABLE", "OPENING"])
  fundingSource?: string;

  @IsString()
  assetNumber!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsDateString()
  purchaseDate!: string;

  @IsNumber()
  @Min(1)
  purchaseCost!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  salvageValue?: number;

  @IsNumber()
  @Min(1)
  usefulLifeMonths!: number;

  @IsOptional()
  @IsEnum(DepreciationMethod)
  depreciationMethod?: DepreciationMethod;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;
}

export class UpdateFixedAssetBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsDateString()
  purchaseDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  purchaseCost?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  salvageValue?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  usefulLifeMonths?: number;

  @IsOptional()
  @IsEnum(DepreciationMethod)
  depreciationMethod?: DepreciationMethod;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/fixed-assets")
export class FixedAssetsController {
  constructor(private readonly fixedAssetsService: FixedAssetsService) {}

  @Get()
  @RequirePermission("finance.assets.view")
  async list(
    @CurrentUser() user: any,
    @Query("status") status?: string,
    @Query("category") category?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.fixedAssetsService.list(user.companyId, {
      status,
      category,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
  @RequirePermission("finance.assets.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.fixedAssetsService.findOne(id, user.companyId);
  }

  @Post()
  @RequirePermission("finance.assets.manage")
  @ResponseMessage("Fixed asset created")
  async create(@Body() body: CreateFixedAssetBody, @CurrentUser() user: any) {
    const createData = {
      ...body,
      companyId: user.companyId,
      purchaseDate: new Date(body.purchaseDate),
    };
    return this.fixedAssetsService.create(
      createData,
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Put(":id")
  @RequirePermission("finance.assets.manage")
  @ResponseMessage("Fixed asset updated")
  async update(@Param("id") id: string, @Body() body: UpdateFixedAssetBody, @CurrentUser() user: any) {
    const updateData = {
      ...body,
      purchaseDate: body.purchaseDate ? new Date(body.purchaseDate) : undefined,
    };
    return this.fixedAssetsService.update(id, updateData, user.companyId, user.id ?? user.userId);
  }

  @Delete(":id")
  @RequirePermission("finance.assets.manage")
  @ResponseMessage("Fixed asset deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.fixedAssetsService.remove(id, user.companyId, user.id ?? user.userId);
  }

  // an asset recorded before purchase entries existed owes the books an opening
  // entry; this posts it, and a body { fundingSource } says what paid for it
  @Post(":id/post-purchase")
  @RequirePermission("finance.assets.manage")
  @ResponseMessage("Asset purchase entry posted")
  async postPurchase(
    @Param("id") id: string,
    @Body() body: PostAssetPurchaseBody,
    @CurrentUser() user: any,
  ) {
    return this.fixedAssetsService.postPurchase(
      user.companyId,
      id,
      body?.fundingSource ?? "OPENING",
      user.id ?? user.userId,
    );
  }

  @Post("depreciation/run")
  @RequirePermission("finance.assets.manage")
  @ResponseMessage("Depreciation run completed")
  async runDepreciation(
    @CurrentUser() user: any,
    @Query("periodStart") periodStart: string,
    @Query("periodEnd") periodEnd: string,
  ) {
    // a missing or unparsable period used to reach Prisma as new Date("Invalid Date")
    const end = periodEnd ? new Date(periodEnd) : new Date();
    const start = periodStart ? new Date(periodStart) : new Date(end.getFullYear(), end.getMonth(), 1);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException("periodStart and periodEnd must be valid ISO dates");
    }
    return this.fixedAssetsService.runDepreciation(
      user.companyId,
      start,
      end,
      user.id ?? user.userId,
    );
  }
}