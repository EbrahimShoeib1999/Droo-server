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
import { IsArray, IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { AccountType, JournalEntryStatus } from "@prisma/client";
import { JournalsService, JournalEntriesService } from "./journals.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { dayBound } from "../common/date-bounds.js";

export class CreateJournalBody {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateJournalBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class JournalLineBody {
  @IsString()
  accountId!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumber()
  @Min(0)
  debit!: number;

  @IsNumber()
  @Min(0)
  credit!: number;

  @IsOptional()
  @IsString()
  partnerId?: string;

  @IsOptional()
  @IsString()
  taxId?: string;

  @IsOptional()
  @IsNumber()
  taxAmount?: number;

  @IsOptional()
  @IsString()
  analyticAccountId?: string;

  @IsOptional()
  @IsString()
  costCenterId?: string;

  @IsOptional()
  @IsString()
  maturityDate?: string;
}

export class CreateJournalEntryBody {
  @IsString()
  journalId!: string;

  @IsString()
  date!: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalLineBody)
  lines!: JournalLineBody[];

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  sourceType?: string;

  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @IsString()
  partnerId?: string;

  @IsOptional()
  @IsString()
  reversalOfId?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export class UpdateJournalEntryBody {
  @IsOptional()
  @IsString()
  date?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalLineBody)
  lines?: JournalLineBody[];

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  sourceType?: string;

  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @IsString()
  partnerId?: string;
}

export class PostJournalEntryBody {
  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export class ReverseJournalEntryBody {
  @IsString()
  reason!: string;

  @IsOptional()
  @IsString()
  reversalDate?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/journals")
export class JournalsController {
  constructor(
    private readonly journalsService: JournalsService,
    private readonly entriesService: JournalEntriesService,
  ) {}

  @Post("seed")
  @RequirePermission("finance.journals.manage")
  @ResponseMessage("Default journals seeded")
  async seedDefaults(@CurrentUser() user: any) {
    return this.journalsService.seedDefaults(user.companyId, user.id);
  }

  @Get()
  @RequirePermission("finance.journals.view")
  async list(
    @CurrentUser() user: any,
    @Query("includeInactive") includeInactive?: string,
  ) {
    return this.journalsService.list(user.companyId, includeInactive === "true");
  }

  @Post()
  @RequirePermission("finance.journals.manage")
  @ResponseMessage("Journal created")
  async create(@Body() body: CreateJournalBody, @CurrentUser() user: any) {
    return this.journalsService.create(user.companyId, user.id, body);
  }

  @Put(":id")
  @RequirePermission("finance.journals.manage")
  @ResponseMessage("Journal updated")
  async update(@Param("id") id: string, @Body() body: UpdateJournalBody, @CurrentUser() user: any) {
    return this.journalsService.update(user.companyId, user.id, id, body);
  }

  // Journal Entries
  @Get("entries")
  @RequirePermission("finance.journals.view")
  async listEntries(
    @CurrentUser() user: any,
    @Query("journalId") journalId?: string,
    @Query("status") status?: JournalEntryStatus,
    @Query("fromDate") fromDate?: string,
    @Query("toDate") toDate?: string,
    @Query("sourceType") sourceType?: string,
    @Query("sourceId") sourceId?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.entriesService.list(user.companyId, {
      journalId,
      status: status as JournalEntryStatus,
      fromDate: dayBound(fromDate, "start"),
      toDate: dayBound(toDate, "end"),
      sourceType,
      sourceId,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get("entries/:id")
  @RequirePermission("finance.journals.view")
  async getEntry(@Param("id") id: string, @CurrentUser() user: any) {
    return this.entriesService.get(user.companyId, id);
  }

  @Post("entries")
  @RequirePermission("finance.journals.manage")
  @ResponseMessage("Journal entry created")
  async createEntry(@Body() body: CreateJournalEntryBody, @CurrentUser() user: any) {
    return this.entriesService.createDraft(user.companyId, user.id, body);
  }

  @Put("entries/:id")
  @RequirePermission("finance.journals.manage")
  @ResponseMessage("Journal entry updated")
  async updateEntry(@Param("id") id: string, @Body() body: UpdateJournalEntryBody, @CurrentUser() user: any) {
    return this.entriesService.update(user.companyId, user.id, id, body);
  }

  @Post("entries/:id/post")
  @RequirePermission("finance.journals.post")
  @ResponseMessage("Journal entry posted")
  async postEntry(
    @Param("id") id: string,
    @Body() body: PostJournalEntryBody,
    @CurrentUser() user: any,
  ) {
    return this.entriesService.post(user.companyId, user.id, id, body.idempotencyKey);
  }

  @Post("entries/:id/reverse")
  @RequirePermission("finance.journals.reverse")
  @ResponseMessage("Journal entry reversed")
  async reverseEntry(
    @Param("id") id: string,
    @Body() body: ReverseJournalEntryBody,
    @CurrentUser() user: any,
  ) {
    return this.entriesService.reverse(user.companyId, user.id, id, body.reason, body.reversalDate ? new Date(body.reversalDate) : undefined);
  }

  @Post("entries/:id/cancel")
  @RequirePermission("finance.journals.manage")
  @ResponseMessage("Journal entry cancelled")
  async cancelEntry(@Param("id") id: string, @CurrentUser() user: any) {
    return this.entriesService.cancel(user.companyId, user.id, id);
  }
  // declared last: a ":id" route above "entries" swallowed the entry list and
  // answered GET /finance/journals/entries with 404 "Journal not found"
  @Get(":id")
  @RequirePermission("finance.journals.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.journalsService.get(user.companyId, id);
  }
}