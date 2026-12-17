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
import { IsOptional, IsString, IsDateString, IsEnum, IsNumber, IsBoolean, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { FiscalPeriodsService, BillingSettingsService, DocumentSequencesService } from "./fiscal-periods.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateFiscalPeriodBody {
  @IsString()
  name!: string;

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;
}

export class UpdateFiscalPeriodBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsBoolean()
  isClosed?: boolean;
}

export class CreateBillingSettingsBody {
  @IsOptional()
  companyProfile?: Record<string, unknown>;

  @IsOptional()
  currencies?: Record<string, unknown>;

  @IsOptional()
  taxes?: Record<string, unknown>;

  @IsOptional()
  paymentMethods?: Record<string, unknown>;

  @IsOptional()
  invoiceSequence?: Record<string, unknown>;

  @IsOptional()
  quotationSequence?: Record<string, unknown>;

  @IsOptional()
  estimateSequence?: Record<string, unknown>;

  @IsOptional()
  proposalSequence?: Record<string, unknown>;
}

export class UpdateBillingSettingsBody {
  @IsOptional()
  companyProfile?: Record<string, unknown>;

  @IsOptional()
  currencies?: Record<string, unknown>;

  @IsOptional()
  taxes?: Record<string, unknown>;

  @IsOptional()
  paymentMethods?: Record<string, unknown>;

  @IsOptional()
  invoiceSequence?: Record<string, unknown>;

  @IsOptional()
  quotationSequence?: Record<string, unknown>;

  @IsOptional()
  estimateSequence?: Record<string, unknown>;

  @IsOptional()
  proposalSequence?: Record<string, unknown>;
}

export class CreateDocumentSequenceBody {
  @IsString()
  type!: string;

  @IsString()
  prefix!: string;

  @IsOptional()
  @IsNumber()
  nextNumber?: number;

  @IsOptional()
  @IsNumber()
  padding?: number;
}

export class UpdateDocumentSequenceBody {
  @IsOptional()
  @IsString()
  prefix?: string;

  @IsOptional()
  @IsNumber()
  nextNumber?: number;

  @IsOptional()
  @IsNumber()
  padding?: number;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/periods")
export class FiscalPeriodsController {
  constructor(
    private readonly periodsService: FiscalPeriodsService,
    private readonly settingsService: BillingSettingsService,
    private readonly sequencesService: DocumentSequencesService,
  ) {}

  @Get()
  @RequirePermission("finance.fiscal_periods.view")
  async list(@CurrentUser() user: any) {
    return this.periodsService.list(user.companyId);
  }

  @Get("settings")
  @RequirePermission("finance.settings.view")
  async getSettings(@CurrentUser() user: any) {
    return this.settingsService.get(user.companyId);
  }

  @Put("settings")
  @RequirePermission("finance.settings.manage")
  @ResponseMessage("Billing settings updated")
  async updateSettings(@Body() body: UpdateBillingSettingsBody, @CurrentUser() user: any) {
    return this.settingsService.update(user.companyId, user.id, body);
  }

  // Document Sequences
  @Post()
  @RequirePermission("finance.fiscal_periods.manage")
  @ResponseMessage("Fiscal period created")
  async create(@Body() body: CreateFiscalPeriodBody, @CurrentUser() user: any) {
    return this.periodsService.create(user.companyId, user.id, body);
  }

  @Put(":id")
  @RequirePermission("finance.fiscal_periods.manage")
  @ResponseMessage("Fiscal period updated")
  async update(@Param("id") id: string, @Body() body: UpdateFiscalPeriodBody, @CurrentUser() user: any) {
    return this.periodsService.update(user.companyId, user.id, id, body);
  }

  @Post(":id/close")
  @RequirePermission("finance.fiscal_periods.manage")
  @ResponseMessage("Fiscal period closed")
  async close(@Param("id") id: string, @CurrentUser() user: any) {
    return this.periodsService.close(user.companyId, user.id, id);
  }

  // Billing Settings
  @Get("sequences")
  @RequirePermission("finance.sequences.view")
  async listSequences(@CurrentUser() user: any) {
    return this.sequencesService.list(user.companyId);
  }

  @Get("sequences/:id")
  @RequirePermission("finance.sequences.view")
  async getSequence(@Param("id") id: string, @CurrentUser() user: any) {
    return this.sequencesService.get(user.companyId, id);
  }

  @Get("sequences/type/:type")
  @RequirePermission("finance.sequences.view")
  async getSequenceByType(@Param("type") type: string, @CurrentUser() user: any) {
    return this.sequencesService.getByType(user.companyId, type);
  }

  @Post("sequences")
  @RequirePermission("finance.sequences.manage")
  @ResponseMessage("Document sequence created")
  async createSequence(@Body() body: CreateDocumentSequenceBody, @CurrentUser() user: any) {
    return this.sequencesService.create(user.companyId, user.id, body);
  }

  @Put("sequences/:id")
  @RequirePermission("finance.sequences.manage")
  @ResponseMessage("Document sequence updated")
  async updateSequence(@Param("id") id: string, @Body() body: UpdateDocumentSequenceBody, @CurrentUser() user: any) {
    return this.sequencesService.update(user.companyId, user.id, id, body);
  }

  @Post("sequences/next/:type")
  @RequirePermission("finance.sequences.manage")
  @ResponseMessage("Next sequence number generated")
  async getNextNumber(@Param("type") type: string, @CurrentUser() user: any) {
    const number = await this.sequencesService.getNextNumber(user.companyId, type);
    return { number };
  }
  // last: a ":id" route above "sequences" answered the sequence list with
  // "fiscal period not found"
  @Get(":id")
  @RequirePermission("finance.fiscal_periods.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.periodsService.get(user.companyId, id);
  }

}