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
import { IsEnum, IsNumber, IsOptional, IsString, IsDateString, ValidateNested, Min } from "class-validator";
import { Type } from "class-transformer";
import { BankReconciliationService } from "./bank-reconciliation.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { dayBound } from "../common/date-bounds.js";

export class CreateBankReconciliationBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsString()
  bankAccountId!: string;

  @IsDateString()
  statementDate!: string;

  @IsNumber()
  @Min(0)
  statementBalance!: number;

  @IsNumber()
  @Min(0)
  bookBalance!: number;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  reconciledById?: string;
}

export class UpdateBankReconciliationBody {
  @IsOptional()
  @IsNumber()
  @Min(0)
  statementBalance?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  bookBalance?: number;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  reconciledById?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/bank-reconciliations")
export class BankReconciliationController {
  constructor(private readonly reconciliationService: BankReconciliationService) {}

  @Get()
  @RequirePermission("finance.bank.reconcile")
  async list(
    @CurrentUser() user: any,
    @Query("bankAccountId") bankAccountId?: string,
    @Query("status") status?: string,
    @Query("fromDate") fromDate?: string,
    @Query("toDate") toDate?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.reconciliationService.list(user.companyId, {
      bankAccountId,
      status,
      fromDate: dayBound(fromDate, "start"),
      toDate: dayBound(toDate, "end"),
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
  @RequirePermission("finance.bank.reconcile")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.reconciliationService.findOne(id, user.companyId);
  }

  @Get("unmatched/:bankAccountId/:statementDate")
  @RequirePermission("finance.bank.reconcile")
  async getUnmatched(
    @Param("bankAccountId") bankAccountId: string,
    @Param("statementDate") statementDate: string,
    @CurrentUser() user: any,
  ) {
    return this.reconciliationService.getUnmatchedTransactions(user.companyId, bankAccountId, new Date(statementDate));
  }

  @Post()
  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Bank reconciliation created")
  async create(@Body() body: CreateBankReconciliationBody, @CurrentUser() user: any) {
    return this.reconciliationService.create(
      { ...body, companyId: user.companyId, statementDate: new Date(body.statementDate) },
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Put(":id")
  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Bank reconciliation updated")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateBankReconciliationBody,
    @CurrentUser() user: any,
  ) {
    return this.reconciliationService.update(id, body, user.companyId, user.id ?? user.userId);
  }

  @Post(":id/complete")
  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Bank reconciliation completed")
  async complete(@Param("id") id: string, @CurrentUser() user: any) {
    return this.reconciliationService.complete(id, user.companyId, user.id ?? user.userId);
  }

  @Delete(":id")
  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Bank reconciliation deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.reconciliationService.remove(id, user.companyId, user.id ?? user.userId);
  }
}