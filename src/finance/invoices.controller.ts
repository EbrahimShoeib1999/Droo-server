import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
  Query,
} from "@nestjs/common";
import { IsString, IsOptional, IsInt, Min, Max, IsArray } from "class-validator";
import { InvoicesService } from "./invoices.service.js";
import { DocumentAccountingService } from "./document-accounting.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class CreateInvoiceBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  // a draft has no number; the issue step assigns one from the sequence
  @IsOptional()
  @IsString()
  invoiceNumber?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  issueDate?: Date;

  @IsOptional()
  dueDate?: Date;

  @IsOptional()
  subTotal?: number;

  @IsOptional()
  totalTax?: number;

  @IsOptional()
  totalDiscount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  invoiceDiscount?: number;

  @IsOptional()
  grandTotal?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  /** STANDARD needs the buyer's VAT number; SIMPLIFIED is for a buyer without one. */
  @IsOptional()
  @IsString()
  invoiceType?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  termsAndConditions?: string;

  @IsOptional()
  @IsArray()
  items?: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    taxRate?: number;
    discount?: number;
  }>;
}

export class UpdateInvoiceBody {
  @IsOptional()
  @IsString()
  invoiceNumber?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  issueDate?: Date;

  @IsOptional()
  dueDate?: Date;

  @IsOptional()
  subTotal?: number;

  @IsOptional()
  totalTax?: number;

  @IsOptional()
  totalDiscount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  invoiceDiscount?: number;

  @IsOptional()
  @IsArray()
  items?: CreateInvoiceBody["items"];

  @IsOptional()
  grandTotal?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  termsAndConditions?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/invoices")
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly documentAccounting: DocumentAccountingService,
  ) {}

  @Post()
  @RequirePermission("company.manage")
  async create(
    @Body() body: CreateInvoiceBody,
    @CurrentUser() user: any,
  ) {
    const invoice = await this.invoicesService.create(
      { ...body, companyId: user.companyId },
      body.items ?? [],
      user.companyId,
      user.id ?? user.userId,
    );
    return invoice;
  }

  // posting lives in the document accounting service, and the screen posts to
  // the invoice it just created: /finance/invoices/:id/post has to exist here,
  // not only under /finance/documents
  @Post(":id/post")
  @RequirePermission("finance.invoices.manage")
  async post(@Param("id") id: string, @CurrentUser() user: any) {
    return this.documentAccounting.postInvoice(
      user.companyId,
      user.id ?? user.userId,
      id,
    );
  }

  @Get()
  @RequirePermission("portals.billing")
  async findAll(@CurrentUser() user: any) {
    const invoices = await this.invoicesService.findAll(user.companyId);
    return invoices;
  }

  @Get(":id")
  @RequirePermission("portals.billing")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    const invoice = await this.invoicesService.findOne(id, user.companyId);
    return invoice;
  }

  // the QR the buyer scans: generated on the server when the invoice was
  // issued, decoded here so the values can be checked against the invoice
  @Get(":id/qr")
  @RequirePermission("portals.billing")
  async qr(@Param("id") id: string, @CurrentUser() user: any) {
    return this.invoicesService.qr(id, user.companyId);
  }

  @Put(":id")
  @RequirePermission("company.manage")
  async update(@Param("id") id: string, @Body() body: UpdateInvoiceBody, @CurrentUser() user: any) {
    const invoice = await this.invoicesService.update(id, body, user.companyId, user.id ?? user.userId);
    return invoice;
  }

  @Delete(":id")
  @RequirePermission("company.manage")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    const invoice = await this.invoicesService.remove(id, user.companyId, user.id ?? user.userId);
    return invoice;
  }
}
