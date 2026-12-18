import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { SaleContractsService } from "./sale-contracts.service.js";
import { SalePaymentsService } from "./sale-payments.service.js";
import {
  CancelSaleContractBody,
  CollectSalePaymentBody,
  CreateSaleContractBody,
  PaymentListQuery,
  ReversePaymentBody,
  SaleContractListQuery,
  SaleInstallmentListQuery,
  UpdateSaleContractBody,
} from "./dto/sales.dto.js";

const actor = (user: any) => user.userId || user.id;

@ApiTags("Real Estate - Sale contracts")
@ApiBearerAuth("bearer")
@Controller("real-estate")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class SaleContractsController {
  constructor(
    private readonly contracts: SaleContractsService,
    private readonly payments: SalePaymentsService,
  ) {}

  @Get("sale-contracts")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List sale contracts (q, status, project, unit, buyer, date range, sort)" })
  list(@CurrentUser() user: any, @Query() query: SaleContractListQuery) {
    return this.contracts.list(user.companyId, query);
  }

  @Post("sale-contracts")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Create a draft sale contract with an optional installment plan" })
  create(@CurrentUser() user: any, @Body() body: CreateSaleContractBody) {
    return this.contracts.create(user.companyId, actor(user), body);
  }

  @Get("sale-contracts/:id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Contract detail with plan, installments, payments and commission" })
  get(@CurrentUser() user: any, @Param("id") id: string) {
    return this.contracts.get(user.companyId, id);
  }

  @Patch("sale-contracts/:id")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Edit a draft contract; sending a plan rebuilds the schedule" })
  update(@CurrentUser() user: any, @Param("id") id: string, @Body() body: UpdateSaleContractBody) {
    return this.contracts.update(user.companyId, actor(user), id, body);
  }

  @Post("sale-contracts/:id/activate")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Activate a draft contract: unit sold, commission raised" })
  activate(@CurrentUser() user: any, @Param("id") id: string) {
    return this.contracts.activate(user.companyId, actor(user), id);
  }

  @Post("sale-contracts/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Cancel a contract, refunding collected money through a ledger entry" })
  cancel(@CurrentUser() user: any, @Param("id") id: string, @Body() body: CancelSaleContractBody) {
    return this.contracts.cancel(user.companyId, actor(user), id, body);
  }

  @Get("sale-contracts/:id/installments")
  @RequirePermission("real_estate.view")
  getInstallments(@CurrentUser() user: any, @Param("id") id: string) {
    return this.contracts.installmentsOf(user.companyId, id);
  }

  @Get("sale-installments")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Sale installments across contracts (due range, status, overdue)" })
  listInstallments(@CurrentUser() user: any, @Query() query: SaleInstallmentListQuery) {
    return this.contracts.listInstallments(user.companyId, query);
  }

  @Get("sale-contracts/:id/payments")
  @RequirePermission("real_estate.collect")
  listPayments(@CurrentUser() user: any, @Param("id") id: string, @Query() query: PaymentListQuery) {
    return this.payments.list(user.companyId, id, query);
  }

  @Post("sale-contracts/:id/payments")
  @RequirePermission("real_estate.collect")
  @ApiOperation({ summary: "Collect a sale installment (idempotencyKey required)" })
  collect(@CurrentUser() user: any, @Param("id") id: string, @Body() body: CollectSalePaymentBody) {
    return this.payments.collect(user.companyId, actor(user), id, body);
  }

  @Post("sale-contracts/:id/payments/:paymentId/reverse")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Reverse a posted payment with a mirror ledger entry" })
  reverse(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Param("paymentId") paymentId: string,
    @Body() body: ReversePaymentBody,
  ) {
    return this.payments.reverse(user.companyId, actor(user), id, paymentId, body);
  }
}
