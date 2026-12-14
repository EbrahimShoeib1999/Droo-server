import {
  Body,
  Controller,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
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
@Controller("finance/documents")
export class DocumentAccountingController {
  constructor(private readonly service: DocumentAccountingService) {}

  @Post("invoices/:id/post")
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