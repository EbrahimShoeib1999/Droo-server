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
import { IsArray, IsEnum, IsNumber, IsOptional, IsString, IsDateString, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { CreditNoteStatus } from "@prisma/client";
import { CreditNotesService } from "./credit-notes.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { dayBound } from "../common/date-bounds.js";

export class CreateCreditNoteItemBody {
  @IsString()
  description!: string;

  @IsNumber()
  @Min(1)
  quantity!: number;

  @IsNumber()
  @Min(0)
  unitPrice!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  taxRate?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discount?: number;
}

export class CreateCreditNoteBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsString()
  creditNoteNumber!: string;

  @IsOptional()
  @IsEnum(CreditNoteStatus)
  status?: CreditNoteStatus;

  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  invoiceId?: string;

  @IsOptional()
  @IsDateString()
  issueDate?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  subTotal?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  totalTax?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  totalDiscount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  grandTotal?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateCreditNoteItemBody)
  items!: CreateCreditNoteItemBody[];
}

export class UpdateCreditNoteBody {
  @IsOptional()
  @IsEnum(CreditNoteStatus)
  status?: CreditNoteStatus;

  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsDateString()
  issueDate?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/credit-notes")
export class CreditNotesController {
  constructor(private readonly creditNotesService: CreditNotesService) {}

  @Post()
  @RequirePermission("finance.credit-notes.manage")
  @ResponseMessage("Credit note created")
  async create(@Body() body: CreateCreditNoteBody, @CurrentUser() user: any) {
    const createData = {
      ...body,
      companyId: user.companyId,
      issueDate: body.issueDate ? new Date(body.issueDate) : new Date(),
    };
    return this.creditNotesService.create(
      createData,
      body.items,
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Get()
  @RequirePermission("finance.credit-notes.view")
  async findAll(
    @CurrentUser() user: any,
    @Query("status") status?: string,
    @Query("customerId") customerId?: string,
    @Query("invoiceId") invoiceId?: string,
    @Query("fromDate") fromDate?: string,
    @Query("toDate") toDate?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.creditNotesService.findAll(user.companyId, {
      status,
      customerId,
      invoiceId,
      fromDate: dayBound(fromDate, "start"),
      toDate: dayBound(toDate, "end"),
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
  @RequirePermission("finance.credit-notes.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.creditNotesService.findOne(id, user.companyId);
  }

  @Put(":id")
  @RequirePermission("finance.credit-notes.manage")
  @ResponseMessage("Credit note updated")
  async update(@Param("id") id: string, @Body() body: UpdateCreditNoteBody, @CurrentUser() user: any) {
    const updateData = {
      ...body,
      issueDate: body.issueDate ? new Date(body.issueDate) : undefined,
    };
    return this.creditNotesService.update(id, updateData, user.companyId, user.id ?? user.userId);
  }

  @Delete(":id")
  @RequirePermission("finance.credit-notes.manage")
  @ResponseMessage("Credit note deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.creditNotesService.remove(id, user.companyId, user.id ?? user.userId);
  }

  @Post(":id/post")
  @RequirePermission("finance.credit-notes.manage")
  @ResponseMessage("Credit note posted")
  async post(@Param("id") id: string, @CurrentUser() user: any) {
    return this.creditNotesService.postCreditNote(id, user.companyId, user.id ?? user.userId);
  }

  @Post(":id/apply")
  @RequirePermission("finance.credit-notes.manage")
  @ResponseMessage("Credit note applied")
  async apply(
    @Param("id") id: string,
    @Body("invoiceId") invoiceId: string,
    @Body("amount") amount: number,
    @CurrentUser() user: any,
  ) {
    return this.creditNotesService.applyCreditNote(id, user.companyId, user.id ?? user.userId, invoiceId, amount);
  }

  @Post(":id/cancel")
  @RequirePermission("finance.credit-notes.manage")
  @ResponseMessage("Credit note cancelled")
  async cancel(@Param("id") id: string, @CurrentUser() user: any) {
    return this.creditNotesService.cancel(id, user.companyId, user.id ?? user.userId);
  }
}