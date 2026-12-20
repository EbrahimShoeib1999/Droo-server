import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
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
@Controller("finance/invoices/:invoiceId/payments")
export class InvoicePaymentsController {
  constructor(private readonly service: InvoicePaymentsService) {}

  @Post()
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
  @RequirePermission("portals.billing")
  async list(@Param("invoiceId") invoiceId: string, @CurrentUser() user: any) {
    return this.service.list(invoiceId, user.companyId);
  }

  @Delete(":paymentId")
  @RequirePermission("finance.payments.manage")
  async remove(
    @Param("paymentId") paymentId: string,
    @CurrentUser() user: any,
  ) {
    return this.service.remove(paymentId, user.companyId, user.userId || user.id);
  }
}