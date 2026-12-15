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
import { IsOptional, IsString, IsBoolean, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { CostCentersService } from "./cost-centers.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateCostCenterBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  parentId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCostCenterBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  parentId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/cost-centers")
export class CostCentersController {
  constructor(private readonly costCentersService: CostCentersService) {}

  @Get("tree")
  @RequirePermission("finance.cost-centers.view")
  async getTree(@CurrentUser() user: any) {
    return this.costCentersService.getTree(user.companyId);
  }

  @Get()
  @RequirePermission("finance.cost-centers.view")
  async list(
    @CurrentUser() user: any,
    @Query("isActive") isActive?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.costCentersService.list(user.companyId, {
      isActive: isActive === "true" ? true : isActive === "false" ? false : undefined,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
  @RequirePermission("finance.cost-centers.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.costCentersService.findOne(id, user.companyId);
  }

  @Post()
  @RequirePermission("finance.cost-centers.manage")
  @ResponseMessage("Cost center created")
  async create(@Body() body: CreateCostCenterBody, @CurrentUser() user: any) {
    return this.costCentersService.create(
      { ...body, companyId: user.companyId },
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Put(":id")
  @RequirePermission("finance.cost-centers.manage")
  @ResponseMessage("Cost center updated")
  async update(@Param("id") id: string, @Body() body: UpdateCostCenterBody, @CurrentUser() user: any) {
    return this.costCentersService.update(id, body, user.companyId, user.id ?? user.userId);
  }

  @Delete(":id")
  @RequirePermission("finance.cost-centers.manage")
  @ResponseMessage("Cost center deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.costCentersService.remove(id, user.companyId, user.id ?? user.userId);
  }
}