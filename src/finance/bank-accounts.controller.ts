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
@Controller("finance/bank-accounts")
export class BankAccountsController {
  constructor(private readonly bankAccountsService: BankAccountsService) {}

  @Get()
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
  @RequirePermission("finance.bank.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.bankAccountsService.findOne(id, user.companyId);
  }

  @Post()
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
  @RequirePermission("finance.bank.manage")
  @ResponseMessage("Bank account deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.bankAccountsService.remove(id, user.companyId, user.id ?? user.userId);
  }
}