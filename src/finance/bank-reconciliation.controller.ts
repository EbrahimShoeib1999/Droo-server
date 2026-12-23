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

import { IsEnum, IsNumber, IsOptional, IsString, IsDateString, ValidateNested, Min } from "class-validator";
import { Type } from "class-transformer";
import {
  BankReconciliationService,
  ImportStatementDto,
  MatchStatementLineDto,
} from "./bank-reconciliation.service.js";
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

export class ImportStatementBody {
  @IsString()
  bankAccountId!: string;

  @IsDateString()
  statementDate!: string;

  @IsOptional()
  @IsString()
  format?: string;

  // the CSV text of the statement, or lines[] as JSON
  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  lines?: any[];

  @IsOptional()
  @IsNumber()
  statementBalance?: number;
}

export class MatchStatementLineBody {
  @IsOptional()
  @IsString()
  journalItemId?: string;

  @IsOptional()
  @IsString()
  journalEntryId?: string;

  @IsOptional()
  @IsString()
  paymentId?: string;
}

export class CompleteReconciliationBody {
  // where a difference between the statement and the books is posted
  @IsOptional()
  @IsString()
  differenceAccountId?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@ApiTags("Finance")
@ApiBearerAuth("bearer")
@Controller("finance/bank-reconciliations")
export class BankReconciliationController {
  constructor(private readonly reconciliationService: BankReconciliationService) {}

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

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

  // declared before ":id", or the static path would be read as an id
  @Get("lines")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Lines (lines)", description: "lines" })
@ApiOperation({ summary: "عرض list Lines (lines)", description: "lines" })

  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Bank statement lines listed")
  async listLines(
    @CurrentUser() user: any,
    @Query("bankAccountId") bankAccountId?: string,
    @Query("reconciliationId") reconciliationId?: string,
    @Query("unmatched") unmatched?: string,
  ) {
    return this.reconciliationService.listLines(user.companyId, {
      bankAccountId,
      reconciliationId,
      unmatchedOnly: unmatched === "true" || unmatched === "1",
    });
  }

  @Post("import")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء import Statement (import)", description: "import" })
@ApiOperation({ summary: "إنشاء import Statement (import)", description: "import" })

  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Bank statement imported")
  async importStatement(@Body() body: ImportStatementBody, @CurrentUser() user: any) {
    return this.reconciliationService.importStatement(
      user.companyId,
      user.id ?? user.userId,
      body as ImportStatementDto,
    );
  }

  @Get(":id/lines")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض lines Of (id/lines)", description: ":id/lines" })
@ApiOperation({ summary: "عرض lines Of (id/lines)", description: ":id/lines" })

  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Bank statement lines listed")
  async linesOf(@Param("id") id: string, @CurrentUser() user: any) {
    return this.reconciliationService.listLines(user.companyId, { reconciliationId: id });
  }

  @Post(":id/lines/:lineId/match")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء match Line (id/lines/:lineId/match)", description: ":id/lines/:lineId/match" })
@ApiOperation({ summary: "إنشاء match Line (id/lines/:lineId/match)", description: ":id/lines/:lineId/match" })

  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Statement line matched")
  async matchLine(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Body() body: MatchStatementLineBody,
    @CurrentUser() user: any,
  ) {
    return this.reconciliationService.matchLine(
      user.companyId,
      id,
      lineId,
      body as MatchStatementLineDto,
      user.id ?? user.userId,
    );
  }

  @Delete(":id/lines/:lineId/match")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف unmatch Line (id/lines/:lineId/match)", description: ":id/lines/:lineId/match" })
@ApiOperation({ summary: "حذف unmatch Line (id/lines/:lineId/match)", description: ":id/lines/:lineId/match" })

  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Statement line unmatched")
  async unmatchLine(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @CurrentUser() user: any,
  ) {
    return this.reconciliationService.unmatchLine(
      user.companyId,
      id,
      lineId,
      user.id ?? user.userId,
    );
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("finance.bank.reconcile")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.reconciliationService.findOne(id, user.companyId);
  }

  @Get("unmatched/:bankAccountId/:statementDate")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Unmatched (unmatched/:bankAccountId/:statementDate)", description: "unmatched/:bankAccountId/:statementDate" })
@ApiOperation({ summary: "عرض get Unmatched (unmatched/:bankAccountId/:statementDate)", description: "unmatched/:bankAccountId/:statementDate" })

  @RequirePermission("finance.bank.reconcile")
  async getUnmatched(
    @Param("bankAccountId") bankAccountId: string,
    @Param("statementDate") statementDate: string,
    @CurrentUser() user: any,
  ) {
    return this.reconciliationService.getUnmatchedTransactions(user.companyId, bankAccountId, new Date(statementDate));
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
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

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
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء complete (id/complete)", description: ":id/complete" })
@ApiOperation({ summary: "إنشاء complete (id/complete)", description: ":id/complete" })

  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Bank reconciliation completed")
  async complete(
    @Param("id") id: string,
    @Body() body: CompleteReconciliationBody,
    @CurrentUser() user: any,
  ) {
    return this.reconciliationService.complete(
      id,
      user.companyId,
      user.id ?? user.userId,
      body ?? {},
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

  @RequirePermission("finance.bank.reconcile")
  @ResponseMessage("Bank reconciliation deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.reconciliationService.remove(id, user.companyId, user.id ?? user.userId);
  }
}