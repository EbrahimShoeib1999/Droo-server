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
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsEnum, IsNumber, IsOptional, IsString, IsDateString, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { PaymentMethod, PaymentType } from "@prisma/client";
import { PaymentsService } from "./payments.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { dayBound } from "../common/date-bounds.js";

export class CreateCustomerPaymentBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsEnum(PaymentType)
  type!: PaymentType;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsNumber()
  @Min(1)
  amount!: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsDateString()
  paidAt?: string;

  @IsString()
  invoiceId!: string;

  @IsOptional()
  @IsString()
  bankAccountId?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export class CreateVendorPaymentBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsEnum(PaymentType)
  type!: PaymentType;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsNumber()
  @Min(1)
  amount!: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsDateString()
  paidAt?: string;

  @IsString()
  billId!: string;

  @IsOptional()
  @IsString()
  bankAccountId?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export class CreateGeneralPaymentBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsEnum(PaymentType)
  type!: PaymentType;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsNumber()
  @Min(1)
  amount!: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsDateString()
  paidAt?: string;

  @IsOptional()
  @IsString()
  invoiceId?: string;

  @IsOptional()
  @IsString()
  billId?: string;

  @IsOptional()
  @IsString()
  bankAccountId?: string;

  @IsOptional()
  @IsString()
  voucherId?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@ApiTags("Finance")
@ApiBearerAuth("bearer")
@Controller("finance/payments")
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post("customer")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Customer Payment (customer)", description: "customer" })
@ApiOperation({ summary: "إنشاء create Customer Payment (customer)", description: "customer" })

  @RequirePermission("finance.payments.manage")
  @ResponseMessage("Customer payment created")
  async createCustomerPayment(@Body() body: CreateCustomerPaymentBody, @CurrentUser() user: any) {
    const createData = {
      ...body,
      companyId: user.companyId,
      paidAt: body.paidAt ? new Date(body.paidAt) : new Date(),
    };
    return this.paymentsService.createCustomerPayment(
      createData,
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Post("vendor")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Vendor Payment (vendor)", description: "vendor" })
@ApiOperation({ summary: "إنشاء create Vendor Payment (vendor)", description: "vendor" })

  @RequirePermission("finance.payments.manage")
  @ResponseMessage("Vendor payment created")
  async createVendorPayment(@Body() body: CreateVendorPaymentBody, @CurrentUser() user: any) {
    const createData = {
      ...body,
      companyId: user.companyId,
      paidAt: body.paidAt ? new Date(body.paidAt) : new Date(),
    };
    return this.paymentsService.createVendorPayment(
      createData,
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Post("general")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create General Payment (general)", description: "general" })
@ApiOperation({ summary: "إنشاء create General Payment (general)", description: "general" })

  @RequirePermission("finance.payments.manage")
  @ResponseMessage("Payment created")
  async createGeneralPayment(@Body() body: CreateGeneralPaymentBody, @CurrentUser() user: any) {
    const createData = {
      ...body,
      companyId: user.companyId,
      paidAt: body.paidAt ? new Date(body.paidAt) : new Date(),
    };
    return this.paymentsService.createGeneralPayment(
      createData,
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find All (العامة)" })
@ApiOperation({ summary: "عرض find All (العامة)" })

  @RequirePermission("finance.payments.view")
  async findAll(
    @CurrentUser() user: any,
    @Query("type") type?: string,
    @Query("invoiceId") invoiceId?: string,
    @Query("billId") billId?: string,
    @Query("fromDate") fromDate?: string,
    @Query("toDate") toDate?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.paymentsService.list(user.companyId, {
      type,
      invoiceId,
      billId,
      fromDate: dayBound(fromDate, "start"),
      toDate: dayBound(toDate, "end"),
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("finance.payments.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.paymentsService.findOne(id, user.companyId);
  }

  @Post(":id/post")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء post (id/post)", description: ":id/post" })
@ApiOperation({ summary: "إنشاء post (id/post)", description: ":id/post" })

  @RequirePermission("finance.payments.manage")
  @ResponseMessage("Payment posted to journal")
  async post(@Param("id") id: string, @CurrentUser() user: any) {
    return this.paymentsService.postPayment(id, user.companyId, user.id ?? user.userId);
  }

  @Post(":id/cancel")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء cancel (id/cancel)", description: ":id/cancel" })
@ApiOperation({ summary: "إنشاء cancel (id/cancel)", description: ":id/cancel" })

  @RequirePermission("finance.payments.manage")
  @ResponseMessage("Payment cancelled")
  async cancel(@Param("id") id: string, @CurrentUser() user: any) {
    return this.paymentsService.cancelPayment(id, user.companyId, user.id ?? user.userId);
  }
}