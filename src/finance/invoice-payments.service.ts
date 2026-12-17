import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { InvoicesService } from "./invoices.service.js";
import { PaymentsService } from "./payments.service.js";
import { AuditService } from "../audit/audit.service.js";
import { PaymentMethod } from "@prisma/client";

export class CreateInvoicePaymentDto {
  invoiceId!: string;
  companyId!: string;
  amount!: number; // minor units, must be > 0
  paymentMethod!: string;
  reference?: string;
  notes?: string;
}

@Injectable()
export class InvoicePaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly invoices: InvoicesService,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
  ) {}

  async list(invoiceId: string, companyId: string) {
    // Ensure the invoice belongs to the company (tenant isolation).
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, companyId, deletedAt: null },
      select: { id: true },
    });
    if (!invoice) {
      throw new NotFoundException("Invoice not found");
    }
    // receipts live in Payment (the one path that posts a journal entry), so the
    // invoice's payments are read from there
    return this.prisma.payment.findMany({
      where: { invoiceId, companyId, type: "RECEIPT" },
      orderBy: { paidAt: "desc" },
    });
  }

  async create(data: CreateInvoicePaymentDto, requestingCompanyId: string, userId: string) {
    if (data.companyId !== requestingCompanyId) {
      throw new ForbiddenException("Cannot record a payment for another company");
    }
    if (!Number.isFinite(data.amount) || data.amount <= 0) {
      throw new BadRequestException("Payment amount must be greater than zero");
    }
    const paymentMethod = data.paymentMethod as PaymentMethod;
    if (!Object.values(PaymentMethod).includes(paymentMethod)) {
      throw new BadRequestException("Invalid payment method");
    }

    const invoice = await this.prisma.invoice.findFirst({
      where: { id: data.invoiceId, companyId: data.companyId, deletedAt: null },
    });
    if (!invoice) {
      throw new NotFoundException("Invoice not found");
    }

    const amount = Math.trunc(data.amount);

    // One money path: this route records the receipt through the same service the
    // payments screen uses, so the journal entry, the amountPaid update and the
    // rollback on a ledger failure all happen in one place.
    const payment = await this.payments.createCustomerPayment(
      {
        companyId: data.companyId,
        type: "RECEIPT" as any,
        paymentMethod,
        amount,
        reference: data.reference,
        notes: data.notes,
        invoiceId: data.invoiceId,
      },
      requestingCompanyId,
      userId,
    );

    await this.audit.log({
      companyId: data.companyId,
      actorUserId: userId ?? "system",
      action: "INVOICE_PAYMENT_CREATED",
      resourceType: "Payment",
      resourceId: payment.id,
      after: { invoiceId: data.invoiceId, amount, paymentMethod },
    });

    return payment;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, companyId, type: "RECEIPT" },
    });
    if (!payment) {
      throw new NotFoundException("Payment not found");
    }
    if (!payment.invoiceId) {
      throw new BadRequestException("This receipt is not attached to an invoice");
    }
    const invoiceId: string = payment.invoiceId;
    if (payment.journalEntryId) {
      throw new BadRequestException(
        "This receipt is posted to the ledger; reverse its journal entry instead of deleting it",
      );
    }

    // Transaction-safe: lock invoice row, delete payment + recompute atomically.
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT "id" FROM "Invoice" WHERE "id" = $1 AND "companyId" = $2 FOR UPDATE',
        invoiceId,
        companyId,
      );
      await tx.payment.delete({ where: { id } });
      await this.invoices.recomputeAmountPaid(invoiceId, tx);
      await this.audit.log({
        companyId,
        actorUserId: actorId ?? "system",
        action: "INVOICE_PAYMENT_DELETED",
        resourceType: "InvoicePayment",
        resourceId: id,
        before: { invoiceId: payment.invoiceId, amount: payment.amount },
      });
      return { removed: true };
    });
  }
}