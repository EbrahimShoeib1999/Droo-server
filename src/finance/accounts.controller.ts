import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import type { Response } from "express";
import { IsOptional, IsString, IsEnum, IsNumber, IsBoolean, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { AccountType } from "@prisma/client";
import { AccountsService } from "./accounts.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateAccountBody {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsEnum(AccountType)
  type!: AccountType;

  @IsOptional()
  @IsString()
  subType?: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isSystemAccount?: boolean;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsNumber()
  currentBalance?: number;

  @IsOptional()
  @IsBoolean()
  reconcile?: boolean;

  @IsOptional()
  @IsBoolean()
  allowManualEntries?: boolean;
}

export class UpdateAccountBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  subType?: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsBoolean()
  reconcile?: boolean;

  @IsOptional()
  @IsBoolean()
  allowManualEntries?: boolean;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@ApiTags("Finance")
@ApiBearerAuth("bearer")
@Controller("finance/accounts")
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Post("seed")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء seed Defaults (seed)", description: "seed" })
@ApiOperation({ summary: "إنشاء seed Defaults (seed)", description: "seed" })

  @RequirePermission("finance.accounts.manage")
  @ResponseMessage("Default chart of accounts seeded")
  async seedDefaults(@CurrentUser() user: any) {
    return this.accountsService.seedDefaultChart(user.companyId, user.id);
  }

  @Get("tree")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Tree (tree)", description: "tree" })
@ApiOperation({ summary: "عرض get Tree (tree)", description: "tree" })

  @RequirePermission("finance.accounts.view")
  async getTree(@CurrentUser() user: any) {
    return this.accountsService.getTree(user.companyId);
  }

  @Get("balance-consistency")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض balance Consistency (balance-consistency)", description: "balance-consistency" })
@ApiOperation({ summary: "عرض balance Consistency (balance-consistency)", description: "balance-consistency" })

  @RequirePermission("finance.accounts.view")
  @ResponseMessage("Account balances checked against the ledger")
  async balanceConsistency(@CurrentUser() user: any) {
    return this.accountsService.balanceConsistency(user.companyId);
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

  @RequirePermission("finance.accounts.view")
  async list(
    @CurrentUser() user: any,
    @Query("includeInactive") includeInactive?: string,
  ) {
    return this.accountsService.list(user.companyId, includeInactive === "true");
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("finance.accounts.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.accountsService.get(user.companyId, id);
  }

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (العامة)" })
@ApiOperation({ summary: "إنشاء create (العامة)" })

  @RequirePermission("finance.accounts.manage")
  @ResponseMessage("Account created")
  async create(
    @Body() body: CreateAccountBody,
    @CurrentUser() user: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    // 201 when the account is new, 200 when the same code and type already
    // existed (idempotent retry), 409 when the code belongs to another type.
    const { account, created } = await this.accountsService.create(user.companyId, user.id, body);
    res.status(created ? 201 : 200);
    return account;
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

  @RequirePermission("finance.accounts.manage")
  @ResponseMessage("Account updated")
  async update(@Param("id") id: string, @Body() body: UpdateAccountBody, @CurrentUser() user: any) {
    return this.accountsService.update(user.companyId, user.id, id, body);
  }

  @Post(":id/deactivate")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء deactivate (id/deactivate)", description: ":id/deactivate" })
@ApiOperation({ summary: "إنشاء deactivate (id/deactivate)", description: ":id/deactivate" })

  @RequirePermission("finance.accounts.manage")
  @ResponseMessage("Account deactivated")
  async deactivate(@Param("id") id: string, @CurrentUser() user: any) {
    return this.accountsService.deactivate(user.companyId, user.id, id);
  }
}