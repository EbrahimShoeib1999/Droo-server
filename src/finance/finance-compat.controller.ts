import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { PaymentsService } from "./payments.service.js";
import { InvoicePaymentsService } from "./invoice-payments.service.js";
import { DocumentAccountingService } from "./document-accounting.service.js";

/**
 * Routes the accounting screens call that are mounted elsewhere in the finance
 * module: payments recorded against an invoice without the invoice in the path,
 * a payment created without naming its type in the URL, and the two read-only
 * helpers the reconciliation and document screens use.
 */
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@ApiTags("Finance")
@ApiBearerAuth("bearer")
@Controller("finance")
export class FinanceCompatController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly invoicePayments: InvoicePaymentsService,
    private readonly documentAccounting: DocumentAccountingService,
  ) {}

  @Get("invoices/payments")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Invoice Payments (invoices/payments)", description: "invoices/payments" })
@ApiOperation({ summary: "عرض list Invoice Payments (invoices/payments)", description: "invoices/payments" })

  @RequirePermission("finance.payments.view")
  @ResponseMessage("Invoice payments listed")
  async listInvoicePayments(
    @CurrentUser() user: any,
    @Query("invoiceId") invoiceId?: string,
  ) {
    // receipts live in Payment since the two money paths were unified; legacy
    // InvoicePayment rows are still listed so old data stays visible
    const where: any = { companyId: user.companyId };
    if (invoiceId) where.invoiceId = invoiceId;
    const [legacy, receipts] = await Promise.all([
      this.prisma.invoicePayment.findMany({ where, orderBy: { paidAt: "desc" }, take: 200 }),
      this.prisma.payment.findMany({
        where: {
          companyId: user.companyId,
          type: "RECEIPT",
          deletedAt: null,
          status: { not: "CANCELLED" },
          ...(invoiceId ? { invoiceId } : {}),
        },
        orderBy: { paidAt: "desc" },
        take: 200,
      }),
    ]);
    const rows = [
      ...legacy.map((r: any) => ({ ...r, source: "invoicePayment" })),
      ...receipts.map((r: any) => ({
        id: r.id,
        companyId: r.companyId,
        invoiceId: r.invoiceId,
        amount: r.amount,
        paymentMethod: r.method,
        reference: r.reference,
        notes: r.notes,
        paidAt: r.paidAt,
        journalEntryId: r.journalEntryId,
        paymentNumber: r.paymentNumber,
        status: r.status,
        source: "payment",
      })),
    ].sort((a: any, b: any) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());
    return rows.slice(0, 200);
  }

  @Post("invoices/payments")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Invoice Payment (invoices/payments)", description: "invoices/payments" })
@ApiOperation({ summary: "إنشاء create Invoice Payment (invoices/payments)", description: "invoices/payments" })

  @RequirePermission("finance.payments.manage")
  @ResponseMessage("Invoice payment recorded")
  async createInvoicePayment(@Body() body: any, @CurrentUser() user: any) {
    return this.invoicePayments.create(body, user.companyId, user.id ?? user.userId);
  }

  @Post("payments")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Payment (payments)", description: "payments" })
@ApiOperation({ summary: "إنشاء create Payment (payments)", description: "payments" })

  @RequirePermission("finance.payments.manage")
  @ResponseMessage("Payment recorded")
  async createPayment(@Body() body: any, @CurrentUser() user: any) {
    const actorId = user.id ?? user.userId;
    if (String(body?.type ?? "").toUpperCase() === "PAYMENT") {
      return this.payments.createVendorPayment(body, user.companyId, actorId);
    }
    return this.payments.createCustomerPayment(body, user.companyId, actorId);
  }

  @Get("bank-reconciliations/unmatched")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض unmatched (bank-reconciliations/unmatched)", description: "bank-reconciliations/unmatched" })
@ApiOperation({ summary: "عرض unmatched (bank-reconciliations/unmatched)", description: "bank-reconciliations/unmatched" })

  @RequirePermission("finance.bank.view")
  @ResponseMessage("Unmatched statement lines listed")
  async unmatched(
    @CurrentUser() user: any,
    @Query("bankAccountId") bankAccountId?: string,
    @Query("statementDate") statementDate?: string,
  ) {
    // reconciliations that are still open: the screen lists what is left to match
    const where: any = { companyId: user.companyId };
    if (bankAccountId) where.bankAccountId = bankAccountId;
    if (statementDate) {
      const day = new Date(statementDate);
      if (!Number.isNaN(day.getTime())) {
        const next = new Date(day.getTime() + 86400000);
        where.statementDate = { gte: day, lt: next };
      }
    }
    return this.prisma.bankReconciliation.findMany({ where, take: 200 });
  }

  @Get("documents/default-accounts")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض default Accounts (documents/default-accounts)", description: "documents/default-accounts" })
@ApiOperation({ summary: "عرض default Accounts (documents/default-accounts)", description: "documents/default-accounts" })

  @RequirePermission("finance.reports.view")
  @ResponseMessage("Default accounts")
  async defaultAccounts(@CurrentUser() user: any) {
    // The document screens prefill from this, so it has to answer with the same
    // accounts the posting engine books to. Picking the first account of each
    // type returned cash as "receivable" and VAT as "payable", which would have
    // posted every document against the wrong accounts.
    const defaults = (await this.documentAccounting.getDefaultAccounts(user.companyId)) as Record<
      string,
      string | undefined
    >;
    const ids = [...new Set(Object.values(defaults).filter((v): v is string => typeof v === "string"))];
    const accounts = ids.length
      ? await this.prisma.account.findMany({
          where: { id: { in: ids }, companyId: user.companyId },
          select: { id: true, code: true, name: true, type: true },
        })
      : [];
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const pick = (slot: string) => {
      const id = defaults[slot];
      return id ? byId.get(id) ?? null : null;
    };
    return {
      receivable: pick("tradeReceivables"),
      payable: pick("tradePayables"),
      revenue: pick("salesRevenue"),
      expense: pick("expenseAccountId"),
      tax: pick("vatPayable"),
    };
  }
}
