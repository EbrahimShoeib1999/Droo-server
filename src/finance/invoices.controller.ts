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
import {
  IsString,
  IsOptional,
  IsInt,
  Min,
  Max,
  IsArray,
  IsBoolean,
  IsIn,
  IsDateString,
  Length,
  MaxLength,
} from "class-validator";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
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

  @IsOptional()
  @IsBoolean()
  requestApproval?: boolean;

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

export class CancelInvoiceBody {
  @IsString()
  @Length(3, 500)
  reason!: string;

  @IsOptional()
  @IsDateString()
  reversalDate?: string;
}

export class UpdateInvoiceBody {
  @IsOptional()
  @IsIn(["DRAFT", "PENDING", "CANCELLED"], { message: "الترحيل والسداد لهما إجراءات مستقلة." })
  status?: "DRAFT" | "PENDING" | "CANCELLED";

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

  // sharing metadata: the public token behind the buyer's QR link and the
  // rendered PDF url. Kept on the invoice so the link survives a reload, and
  // accepted on posted invoices because sharing edits no number.
  @IsOptional()
  @IsString()
  @Length(8, 200)
  shareToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  pdfUrl?: string;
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
  @RequirePermission("finance.invoices.manage")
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

  // cancelling writes the reversing entry on the server: the screen used to
  // build the reversal itself, which let the paper and the ledger disagree
  @Post(":id/cancel")
  @RequirePermission("finance.invoices.manage")
  @ResponseMessage("Invoice cancelled")
  async cancel(
    @Param("id") id: string,
    @Body() body: CancelInvoiceBody,
    @CurrentUser() user: any,
  ) {
    return this.invoicesService.cancel(
      id,
      user.companyId,
      user.id ?? user.userId,
      body.reason,
      body.reversalDate ? new Date(body.reversalDate) : undefined,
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
  @RequirePermission("finance.invoices.manage")
  async update(@Param("id") id: string, @Body() body: UpdateInvoiceBody, @CurrentUser() user: any) {
    const invoice = await this.invoicesService.update(id, body, user.companyId, user.id ?? user.userId);
    return invoice;
  }

  @Delete(":id")
  @RequirePermission("finance.invoices.manage")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    const invoice = await this.invoicesService.remove(id, user.companyId, user.id ?? user.userId);
    return invoice;
  }
}
