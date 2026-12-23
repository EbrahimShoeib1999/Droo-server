import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsNumber, IsOptional, IsString } from "class-validator";
import { InvoicePaymentsService } from "./invoice-payments.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class CreateInvoicePaymentBody {
  @IsNumber()
  amount!: number;

  @IsString()
  paymentMethod!: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@ApiTags("Finance")
@ApiBearerAuth("bearer")
@Controller("finance/invoices/:invoiceId/payments")
export class InvoicePaymentsController {
  constructor(private readonly service: InvoicePaymentsService) {}

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (العامة)" })
@ApiOperation({ summary: "إنشاء create (العامة)" })

  @RequirePermission("finance.payments.manage")
  async create(
    @Param("invoiceId") invoiceId: string,
    @Body() body: CreateInvoicePaymentBody,
    @CurrentUser() user: any,
  ) {
    return this.service.create(
      { ...body, invoiceId, companyId: user.companyId },
      user.companyId,
      user.userId || user.id,
    );
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

  @RequirePermission("portals.billing")
  async list(@Param("invoiceId") invoiceId: string, @CurrentUser() user: any) {
    return this.service.list(invoiceId, user.companyId);
  }

  @Delete(":paymentId")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (paymentId)", description: ":paymentId" })
@ApiOperation({ summary: "حذف remove (paymentId)", description: ":paymentId" })

  @RequirePermission("finance.payments.manage")
  async remove(
    @Param("paymentId") paymentId: string,
    @CurrentUser() user: any,
  ) {
    return this.service.remove(paymentId, user.companyId, user.userId || user.id);
  }
}