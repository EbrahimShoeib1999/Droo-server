import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsOptional, IsString, IsDateString } from "class-validator";
import { FinancialReportsService } from "./financial-reports.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { dayBound } from "../common/date-bounds.js";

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

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@ApiTags("Finance")
@ApiBearerAuth("bearer")
@Controller("finance/reports")
export class FinancialReportsController {
  constructor(private readonly reportsService: FinancialReportsService) {}

  @Get("trial-balance")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Trial Balance (trial-balance)", description: "trial-balance" })
@ApiOperation({ summary: "عرض get Trial Balance (trial-balance)", description: "trial-balance" })

  @RequirePermission("finance.reports.view")
  async getTrialBalance(
    @CurrentUser() user: any,
    @Query() query: FinancialReportsQuery,
  ) {
    // no date means "everything posted": a screen that opens without a date
    // must show an entry dated later this month too, otherwise a posting that
    // just happened (December depreciation dated the 31st) reads as missing
    const asOf = query.asOfDate ?? query.asOf;
    return this.reportsService.getTrialBalance(
      user.companyId,
      asOf ? dayBound(asOf, "end")! : undefined,
      query.includeZeroBalance === "true",
    );
  }

  @Get("general-ledger")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get General Ledger (general-ledger)", description: "general-ledger" })
@ApiOperation({ summary: "عرض get General Ledger (general-ledger)", description: "general-ledger" })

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
      dayBound(query.fromDate, "start")!,
      dayBound(query.toDate, "end")!,
    );
  }

  @Get("profit-loss")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Profit Loss (profit-loss)", description: "profit-loss" })
@ApiOperation({ summary: "عرض get Profit Loss (profit-loss)", description: "profit-loss" })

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
      dayBound(query.fromDate, "start")!,
      dayBound(query.toDate, "end")!,
    );
  }

  @Get("balance-sheet")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Balance Sheet (balance-sheet)", description: "balance-sheet" })
@ApiOperation({ summary: "عرض get Balance Sheet (balance-sheet)", description: "balance-sheet" })

  @RequirePermission("finance.reports.view")
  async getBalanceSheet(
    @CurrentUser() user: any,
    @Query() query: FinancialReportsQuery,
  ) {
    const asOf = query.asOfDate ?? query.asOf;
    return this.reportsService.getBalanceSheet(
      user.companyId,
      asOf ? dayBound(asOf, "end")! : undefined,
    );
  }
}