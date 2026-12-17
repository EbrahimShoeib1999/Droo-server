import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseGuards,
} from "@nestjs/common";
import { IsOptional, IsString, IsDateString } from "class-validator";
import { FinancialReportsService } from "./financial-reports.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class FinancialReportsQuery {
  @IsOptional()
  @IsDateString()
  asOfDate?: string;

  /** the accounting screens send ?asOf=; both names are accepted */
  @IsOptional()
  @IsDateString()
  asOf?: string;

  @IsOptional()
  @IsDateString()
  fromDate?: string;

  @IsOptional()
  @IsDateString()
  toDate?: string;

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  includeZeroBalance?: string;
}

/**
 * "2026-12-17" parses to the first instant of that day, so a report asked for
 * "up to today" silently dropped everything posted today. A date-only bound is
 * widened to the end of its day; a full timestamp is used as given.
 */
function endOfDay(value: string): Date {
  const date = new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    date.setUTCHours(23, 59, 59, 999);
  }
  return date;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/reports")
export class FinancialReportsController {
  constructor(private readonly reportsService: FinancialReportsService) {}

  @Get("trial-balance")
  @RequirePermission("finance.reports.view")
  async getTrialBalance(
    @CurrentUser() user: any,
    @Query() query: FinancialReportsQuery,
  ) {
    const asOf = query.asOfDate ?? query.asOf;
    return this.reportsService.getTrialBalance(
      user.companyId,
      asOf ? endOfDay(asOf) : new Date(),
      query.includeZeroBalance === "true",
    );
  }

  @Get("general-ledger")
  @RequirePermission("finance.reports.view")
  async getGeneralLedger(
    @CurrentUser() user: any,
    @Query() query: FinancialReportsQuery,
  ) {
    if (!query.accountId || !query.fromDate || !query.toDate) {
      throw new BadRequestException("accountId, fromDate, and toDate are required");
    }
    return this.reportsService.getGeneralLedger(
      user.companyId,
      query.accountId,
      new Date(query.fromDate),
      endOfDay(query.toDate),
    );
  }

  @Get("profit-loss")
  @RequirePermission("finance.reports.view")
  async getProfitLoss(
    @CurrentUser() user: any,
    @Query() query: FinancialReportsQuery,
  ) {
    if (!query.fromDate || !query.toDate) {
      throw new BadRequestException("fromDate and toDate are required");
    }
    return this.reportsService.getProfitLoss(
      user.companyId,
      new Date(query.fromDate),
      endOfDay(query.toDate),
    );
  }

  @Get("balance-sheet")
  @RequirePermission("finance.reports.view")
  async getBalanceSheet(
    @CurrentUser() user: any,
    @Query() query: FinancialReportsQuery,
  ) {
    const asOf = query.asOfDate ?? query.asOf;
    return this.reportsService.getBalanceSheet(
      user.companyId,
      asOf ? endOfDay(asOf) : new Date(),
    );
  }
}