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
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsEnum, IsNumber, IsOptional, IsString, Min, IsBoolean } from "class-validator";
import { BankAccountType } from "@prisma/client";
import { BankAccountsService } from "./bank-accounts.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateBankAccountBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsString()
  accountId!: string;

  @IsString()
  name!: string;

  @IsString()
  accountNumber!: string;

  @IsOptional()
  @IsString()
  iban?: string;

  @IsOptional()
  @IsString()
  swift?: string;

  @IsOptional()
  @IsEnum(BankAccountType)
  type?: BankAccountType;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  openingBalance?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateBankAccountBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  iban?: string;

  @IsOptional()
  @IsString()
  swift?: string;

  @IsOptional()
  @IsEnum(BankAccountType)
  type?: BankAccountType;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isReconciled?: boolean;

  @IsOptional()
  @IsString()
  lastReconciledAt?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@ApiTags("Finance")
@ApiBearerAuth("bearer")
@Controller("finance/bank-accounts")
export class BankAccountsController {
  constructor(private readonly bankAccountsService: BankAccountsService) {}

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

  @RequirePermission("finance.bank.view")
  async list(
    @CurrentUser() user: any,
    @Query("isActive") isActive?: string,
    @Query("type") type?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.bankAccountsService.list(user.companyId, {
      isActive: isActive === "true" ? true : isActive === "false" ? false : undefined,
      type: type as any,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("finance.bank.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.bankAccountsService.findOne(id, user.companyId);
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

  @RequirePermission("finance.bank.manage")
  @ResponseMessage("Bank account created")
  async create(@Body() body: CreateBankAccountBody, @CurrentUser() user: any) {
    return this.bankAccountsService.create(
      { ...body, companyId: user.companyId },
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

  @RequirePermission("finance.bank.manage")
  @ResponseMessage("Bank account updated")
  async update(@Param("id") id: string, @Body() body: UpdateBankAccountBody, @CurrentUser() user: any) {
    return this.bankAccountsService.update(
      id,
      { ...body, lastReconciledAt: body.lastReconciledAt ? new Date(body.lastReconciledAt) : undefined },
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Delete(":id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })

  @RequirePermission("finance.bank.manage")
  @ResponseMessage("Bank account deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.bankAccountsService.remove(id, user.companyId, user.id ?? user.userId);
  }
}