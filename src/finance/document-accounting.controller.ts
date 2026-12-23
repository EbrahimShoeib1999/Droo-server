import {
  Body,
  Controller,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsOptional, IsString } from "class-validator";
import { DocumentAccountingService } from "./document-accounting.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class PostDocumentBody {
  @IsOptional()
  @IsString()
  customMapping?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@ApiTags("Finance")
@ApiBearerAuth("bearer")
@Controller("finance/documents")
export class DocumentAccountingController {
  constructor(private readonly service: DocumentAccountingService) {}

  @Post("invoices/:id/post")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء post Invoice (invoices/:id/post)", description: "invoices/:id/post" })
@ApiOperation({ summary: "إنشاء post Invoice (invoices/:id/post)", description: "invoices/:id/post" })

  @RequirePermission("finance.invoices.manage")
  @ResponseMessage("Invoice posted to journal")
  async postInvoice(
    @Param("id") id: string,
    @Body() body: PostDocumentBody,
    @CurrentUser() user: any,
  ) {
    const mapping = body.customMapping ? JSON.parse(body.customMapping) : undefined;
    return this.service.postInvoice(user.companyId, user.id, id, mapping);
  }

  @Post("bills/:id/post")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء post Bill (bills/:id/post)", description: "bills/:id/post" })
@ApiOperation({ summary: "إنشاء post Bill (bills/:id/post)", description: "bills/:id/post" })

  @RequirePermission("finance.bills.manage")
  @ResponseMessage("Bill posted to journal")
  async postBill(
    @Param("id") id: string,
    @Body() body: PostDocumentBody,
    @CurrentUser() user: any,
  ) {
    const mapping = body.customMapping ? JSON.parse(body.customMapping) : undefined;
    return this.service.postBill(user.companyId, user.id, id, mapping);
  }

  @Post("payments/:id/post")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء post Payment (payments/:id/post)", description: "payments/:id/post" })
@ApiOperation({ summary: "إنشاء post Payment (payments/:id/post)", description: "payments/:id/post" })

  @RequirePermission("finance.payments.manage")
  @ResponseMessage("Payment posted to journal")
  async postPayment(
    @Param("id") id: string,
    @Body() body: PostDocumentBody,
    @CurrentUser() user: any,
  ) {
    const mapping = body.customMapping ? JSON.parse(body.customMapping) : undefined;
    return this.service.postPayment(user.companyId, user.id, id, mapping);
  }

  @Post("vouchers/:id/post")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء post Voucher (vouchers/:id/post)", description: "vouchers/:id/post" })
@ApiOperation({ summary: "إنشاء post Voucher (vouchers/:id/post)", description: "vouchers/:id/post" })

  @RequirePermission("finance.journals.manage")
  @ResponseMessage("Voucher posted to journal")
  async postVoucher(
    @Param("id") id: string,
    @Body() body: PostDocumentBody,
    @CurrentUser() user: any,
  ) {
    const mapping = body.customMapping ? JSON.parse(body.customMapping) : undefined;
    return this.service.postVoucher(user.companyId, user.id, id, mapping);
  }
}