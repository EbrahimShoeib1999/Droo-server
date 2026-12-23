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
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiBody,
  ApiParam,
  ApiQuery,
  ApiResponse,
} from "@nestjs/swagger";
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

  @IsOptional()
  @IsString()
  @Length(8, 200)
  shareToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  pdfUrl?: string;
}

@ApiTags("Finance")
@ApiBearerAuth("bearer")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/invoices")
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly documentAccountingService: DocumentAccountingService,
  ) {}

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })

  @RequirePermission("finance.invoices.manage")
  @ApiOperation({
    summary: "Create a new invoice",
    description: "Creates a draft invoice with optional line items. Requires finance.invoices.manage permission.",
  })
  @ApiBody({
    type: CreateInvoiceBody,
    examples: {
      standard: {
        summary: "Standard invoice",
        value: {
          customerId: "cust_12345678",
          customerName: "مؤسسة المثال للتجارة",
          issueDate: "2026-12-21",
          dueDate: "2026-12-28",
          currency: "SAR",
          subTotal: 1000,
          totalTax: 150,
          totalDiscount: 50,
          grandTotal: 1100,
          invoiceType: "STANDARD",
          notes: "فاتورة مبيعات شهرية",
          items: [
            {
              description: "خدمة استشارية",
              quantity: 2,
              unitPrice: 500,
              taxRate: 15,
              discount: 0,
            },
          ],
        },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: "Invoice created successfully",
    schema: {
      example: {
        id: "inv_12345678",
        companyId: "comp_12345678",
        customerId: "cust_12345678",
        status: "DRAFT",
        grandTotal: 1100,
        currency: "SAR",
        createdAt: "2026-12-21T10:00:00Z",
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Validation error - invalid fields",
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized - missing or invalid bearer token",
  })
  @ApiResponse({
    status: 403,
    description: "Forbidden - insufficient permissions",
  })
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

  @Post(":id/post")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })

  @RequirePermission("finance.invoices.manage")
  @ApiOperation({
    summary: "Post an invoice to the ledger",
    description: "Posts a DRAFT invoice to the accounting ledger. Creates journal entries.",
  })
  @ApiParam({
    name: "id",
    type: String,
    description: "Invoice ID",
    example: "inv_12345678",
  })
  @ApiResponse({
    status: 200,
    description: "Invoice posted successfully",
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized",
  })
  @ApiResponse({
    status: 403,
    description: "Forbidden",
  })
  @ApiResponse({
    status: 404,
    description: "Invoice not found",
  })
  async post(@Param("id") id: string, @CurrentUser() user: any) {
    return this.documentAccountingService.postInvoice(
      user.companyId,
      user.id ?? user.userId,
      id,
    );
  }

  @Post(":id/cancel")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })

  @RequirePermission("finance.invoices.manage")
  @ResponseMessage("Invoice cancelled")
  @ApiOperation({
    summary: "Cancel an invoice",
    description: "Cancels an invoice and creates a reversing journal entry.",
  })
  @ApiParam({
    name: "id",
    type: String,
    description: "Invoice ID",
    example: "inv_12345678",
  })
  @ApiBody({
    type: CancelInvoiceBody,
    examples: {
      standard: {
        summary: "Cancel with reason",
        value: {
          reason: "خطأ في بيانات العميل",
          reversalDate: "2026-12-21",
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: "Invoice cancelled successfully",
  })
  @ApiResponse({
    status: 400,
    description: "Validation error",
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized",
  })
  @ApiResponse({
    status: 403,
    description: "Forbidden",
  })
  @ApiResponse({
    status: 404,
    description: "Invoice not found",
  })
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
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })

  @RequirePermission("portals.billing")
  @ApiOperation({
    summary: "List invoices",
    description: "Retrieves all invoices for the current user's company.",
  })
  @ApiQuery({
    name: "status",
    type: String,
    required: false,
    description: "Filter by invoice status (DRAFT, PENDING, CANCELLED, POSTED)",
    example: "DRAFT",
  })
  @ApiResponse({
    status: 200,
    description: "List of invoices",
    schema: {
      type: "array",
      items: {
        example: {
          id: "inv_12345678",
          customerName: "مؤسسة المثال للتجارة",
          status: "DRAFT",
          grandTotal: 1100,
          currency: "SAR",
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized",
  })
  @ApiResponse({
    status: 403,
    description: "Forbidden",
  })
  async findAll(@CurrentUser() user: any) {
    const invoices = await this.invoicesService.findAll(user.companyId);
    return invoices;
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })

  @RequirePermission("portals.billing")
  @ApiOperation({
    summary: "Get invoice details",
    description: "Retrieves a single invoice by ID with line items.",
  })
  @ApiParam({
    name: "id",
    type: String,
    description: "Invoice ID",
    example: "inv_12345678",
  })
  @ApiResponse({
    status: 200,
    description: "Invoice details",
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized",
  })
  @ApiResponse({
    status: 403,
    description: "Forbidden",
  })
  @ApiResponse({
    status: 404,
    description: "Invoice not found",
  })
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    const invoice = await this.invoicesService.findOne(id, user.companyId);
    return invoice;
  }

  @Get(":id/qr")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })

  @RequirePermission("portals.billing")
  @ApiOperation({
    summary: "Get invoice QR code data",
    description: "Decodes the QR code embedded in the invoice for buyer verification.",
  })
  @ApiParam({
    name: "id",
    type: String,
    description: "Invoice ID",
    example: "inv_12345678",
  })
  @ApiResponse({
    status: 200,
    description: "QR code verification data",
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized",
  })
  @ApiResponse({
    status: 403,
    description: "Forbidden",
  })
  @ApiResponse({
    status: 404,
    description: "Invoice not found",
  })
  async qr(@Param("id") id: string, @CurrentUser() user: any) {
    return this.invoicesService.qr(id, user.companyId);
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })

  @RequirePermission("finance.invoices.manage")
  @ApiOperation({
    summary: "Update an invoice",
    description: "Updates a DRAFT invoice. Cannot update POSTED invoices.",
  })
  @ApiParam({
    name: "id",
    type: String,
    description: "Invoice ID",
    example: "inv_12345678",
  })
  @ApiBody({
    type: UpdateInvoiceBody,
    examples: {
      standard: {
        summary: "Update invoice status and notes",
        value: {
          status: "PENDING",
          notes: "تعديل ملاحظات الفاتورة",
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: "Invoice updated successfully",
  })
  @ApiResponse({
    status: 400,
    description: "Validation error",
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized",
  })
  @ApiResponse({
    status: 403,
    description: "Forbidden",
  })
  @ApiResponse({
    status: 404,
    description: "Invoice not found",
  })
  async update(@Param("id") id: string, @Body() body: UpdateInvoiceBody, @CurrentUser() user: any) {
    const invoice = await this.invoicesService.update(id, body, user.companyId, user.id ?? user.userId);
    return invoice;
  }

  @Delete(":id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })

  @RequirePermission("finance.invoices.manage")
  @ApiOperation({
    summary: "Delete an invoice",
    description: "Deletes a DRAFT invoice. POSTED invoices cannot be deleted.",
  })
  @ApiParam({
    name: "id",
    type: String,
    description: "Invoice ID",
    example: "inv_12345678",
  })
  @ApiResponse({
    status: 200,
    description: "Invoice deleted successfully",
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized",
  })
  @ApiResponse({
    status: 403,
    description: "Forbidden",
  })
  @ApiResponse({
    status: 404,
    description: "Invoice not found",
  })
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    const invoice = await this.invoicesService.remove(id, user.companyId, user.id ?? user.userId);
    return invoice;
  }
}
