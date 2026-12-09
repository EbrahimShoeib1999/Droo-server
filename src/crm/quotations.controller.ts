import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { IsString, IsOptional, IsNumber, IsDefined, Allow } from "class-validator";
import { QuotationsService } from "./quotations.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateQuotationBody {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsDefined()
  @Allow()
  form!: any;

  @IsOptional()
  @IsNumber()
  total?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  dealId?: string;

  @IsOptional()
  @IsString()
  createdBy?: string;
}

export class UpdateQuotationBody {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @Allow()
  form?: any;

  @IsOptional()
  @IsNumber()
  total?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  dealId?: string;

  @IsOptional()
  @IsString()
  createdBy?: string;
}

@Controller("crm/quotations")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
export class QuotationsController {
  constructor(private readonly quotationsService: QuotationsService) {}

  @Get()
  @RequirePermission("crm.view")
  @ResponseMessage("Quotations fetched successfully")
  async findAll(
    @CurrentUser() user: { companyId: string },
    @Query("contactId") contactId?: string,
    @Query("dealId") dealId?: string,
    @Query("status") status?: string
  ) {
    return this.quotationsService.findAll(user.companyId, {
      contactId,
      dealId,
      status,
    });
  }

  @Get(":id")
  @RequirePermission("crm.view")
  @ResponseMessage("Quotation fetched successfully")
  async findOne(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string
  ) {
    return this.quotationsService.findOne(id, user.companyId);
  }

  @Post()
  @RequirePermission("crm.manage_contracts")
  @ResponseMessage("Quotation created successfully")
  async create(
    @CurrentUser() user: { companyId: string; sub?: string; id?: string },
    @Body() body: CreateQuotationBody
  ) {
    const userId = user.id || user.sub || "system";
    return this.quotationsService.create(body, user.companyId, userId);
  }

  @Put(":id")
  @RequirePermission("crm.manage_contracts")
  @ResponseMessage("Quotation updated successfully")
  async update(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string,
    @Body() body: UpdateQuotationBody
  ) {
    return this.quotationsService.update(id, body, user.companyId);
  }

  @Patch(":id")
  @RequirePermission("crm.manage_contracts")
  @ResponseMessage("Quotation updated successfully")
  async patch(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string,
    @Body() body: UpdateQuotationBody
  ) {
    return this.quotationsService.update(id, body, user.companyId);
  }

  @Post(":id/approve")
  @RequirePermission("crm.manage_contracts")
  @ResponseMessage("Quotation approved successfully")
  async approve(
    @CurrentUser() user: { companyId: string; sub?: string; id?: string },
    @Param("id") id: string
  ) {
    const userId = user.id || user.sub || "system";
    return this.quotationsService.approve(id, user.companyId, userId);
  }

  @Delete(":id")
  @RequirePermission("crm.delete")
  @ResponseMessage("Quotation deleted successfully")
  async remove(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string
  ) {
    return this.quotationsService.remove(id, user.companyId);
  }
}
