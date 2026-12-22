import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequireFeature } from "../../entitlements/require-feature.decorator.js";
import { parseListQuery } from "../leasing/support/query.js";
import { CollectionService } from "./collection.service.js";
import {
  CreateLateFeePolicyDto,
  DepositMovementDto,
  RecordPaymentDto,
  ReversePaymentDto,
  SendReminderDto,
  UpdateLateFeePolicyDto,
} from "./dto/collection.dto.js";

@ApiTags("Real Estate — Collection")
@ApiBearerAuth("bearer")
@Controller("real-estate")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireFeature("real_estate.collections")
export class CollectionController {
  constructor(private readonly collection: CollectionService) {}

  @Get("installments")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Rent schedule (leaseId, status, dueFrom/dueTo, overdueOnly, sort, pagination)" })
  async installments(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    return this.collection.listInstallments(
      user.companyId,
      parseListQuery(
        query,
        { dueDate: ["dueDate"], amount: ["amount"], paidAmount: ["paidAmount"], status: ["status"], sequenceNo: ["sequenceNo"], createdAt: ["createdAt"] },
        "dueDate:asc",
      ),
    );
  }

  @Get("payments")
  @RequirePermission("real_estate.collect")
  @ApiOperation({ summary: "Posted rent payments with their receipts" })
  async payments(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    return this.collection.listPayments(
      user.companyId,
      parseListQuery(query, { paidAt: ["paidAt"], amount: ["amount"], createdAt: ["createdAt"], code: ["code"] }, "paidAt:desc"),
    );
  }

  @Post("payments")
  @RequirePermission("real_estate.collect")
  @ApiOperation({ summary: "Post a rent payment (mandatory idempotencyKey, oldest-first allocation, receipt issued)" })
  async recordPayment(@CurrentUser() user: any, @Body() dto: RecordPaymentDto) {
    return this.collection.recordPayment(user.companyId, user.userId || user.id, dto);
  }

  @Post("payments/:id/reverse")
  @RequirePermission("real_estate.collect")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Reverse a posted payment with a compensating entry (posted payments are never edited)" })
  async reversePayment(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: ReversePaymentDto) {
    return this.collection.reversePayment(user.companyId, user.userId || user.id, id, dto.reason);
  }

  @Get("deposits")
  @RequirePermission("real_estate.deposits")
  @ApiOperation({ summary: "Security deposits held per lease" })
  async deposits(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    return this.collection.listDeposits(
      user.companyId,
      parseListQuery(query, { createdAt: ["createdAt"], amount: ["amount"] }, "createdAt:desc"),
    );
  }

  @Post("deposits/:id/refund")
  @RequirePermission("real_estate.deposits")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Refund part or all of a held deposit" })
  async refund(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: DepositMovementDto) {
    return this.collection.refundDeposit(user.companyId, user.userId || user.id, id, dto);
  }

  @Post("deposits/:id/deduct")
  @RequirePermission("real_estate.deposits")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Deduct from a held deposit (damages, unpaid rent) with a reason" })
  async deduct(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: DepositMovementDto) {
    return this.collection.deductDeposit(user.companyId, user.userId || user.id, id, dto);
  }

  @Get("receipts")
  @RequirePermission("real_estate.collect")
  @ApiOperation({ summary: "Payment receipts" })
  async receipts(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    return this.collection.listReceipts(
      user.companyId,
      parseListQuery(query, { issuedAt: ["issuedAt"], amount: ["amount"] }, "issuedAt:desc"),
    );
  }

  @Get("arrears")
  @RequirePermission("real_estate.collect")
  @ApiOperation({ summary: "Arrears with aging buckets 0-30 / 31-60 / 61-90 / 90+ and the server-side late fee" })
  async arrears(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    return this.collection.arrears(
      user.companyId,
      parseListQuery(
        query,
        { overdueAmount: ["overdueAmount"], lateFeeAmount: ["lateFeeAmount"], oldestDueDate: ["oldestDueDate"], tenantName: ["tenantName"], leaseCode: ["leaseCode"] },
        "oldestDueDate:asc",
      ),
    );
  }

  @Get("leases/:id/late-fees")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Late fees for one lease, computed from the stored policy" })
  async lateFees(@CurrentUser() user: any, @Param("id") id: string, @Query("asOf") asOf?: string) {
    return this.collection.leaseLateFees(user.companyId, id, asOf);
  }

  @Get("late-fee-policies")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Late fee policies of the company" })
  async policies(@CurrentUser() user: any) {
    return this.collection.listPolicies(user.companyId);
  }

  @Post("late-fee-policies")
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Create a late fee policy (activating one deactivates the previous)" })
  async createPolicy(@CurrentUser() user: any, @Body() dto: CreateLateFeePolicyDto) {
    return this.collection.createPolicy(user.companyId, user.userId || user.id, dto);
  }

  @Patch("late-fee-policies/:id")
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Update a late fee policy" })
  async updatePolicy(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdateLateFeePolicyDto) {
    return this.collection.updatePolicy(user.companyId, user.userId || user.id, id, dto);
  }

  @Post("collection/reminders")
  @RequirePermission("real_estate.collect")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Send an overdue-rent reminder for a lease to the company admins" })
  async remind(@CurrentUser() user: any, @Body() dto: SendReminderDto) {
    return this.collection.sendReminder(user.companyId, user.userId || user.id, dto);
  }
}
