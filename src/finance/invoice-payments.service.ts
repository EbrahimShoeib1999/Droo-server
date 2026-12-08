import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { InvoicesService } from "./invoices.service.js";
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
    return this.prisma.invoicePayment.findMany({
      where: { invoiceId, companyId },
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

    // Transaction-safe with overpayment protection:
    // 1. Acquire a PostgreSQL row-level lock on the invoice (FOR UPDATE) so
    //    concurrent payment requests for the same invoice serialize.
    // 2. Compute current paid from the immutable ledger (source of truth).
    // 3. Reject if currentPaid + amount > grandTotal.
    // 4. Create payment + recompute amountPaid atomically.
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe(
        'SELECT "grandTotal" FROM "Invoice" WHERE "id" = $1 AND "companyId" = $2 AND "deletedAt" IS NULL FOR UPDATE',
        data.invoiceId,
        data.companyId,
      ) as Array<{ grandTotal: number }>;
      if (locked.length === 0) {
        throw new NotFoundException("Invoice not found");
      }
      const grandTotal = locked[0].grandTotal;

      const agg = await tx.invoicePayment.aggregate({
        where: { invoiceId: data.invoiceId },
        _sum: { amount: true },
      });
      const currentPaid = agg._sum.amount ?? 0;

      if (currentPaid + amount > grandTotal) {
        const remaining = grandTotal - currentPaid;
        throw new BadRequestException(
          `Payment of ${amount} exceeds remaining balance of ${remaining}`,
        );
      }

      const payment = await tx.invoicePayment.create({
        data: {
          invoiceId: data.invoiceId,
          companyId: data.companyId,
          amount,
          paymentMethod,
          reference: data.reference ?? null,
          notes: data.notes ?? null,
          createdBy: userId,
        },
      });
      await this.invoices.recomputeAmountPaid(data.invoiceId, tx);
      await this.audit.log({
        companyId: data.companyId,
        actorUserId: userId ?? "system",
        action: "INVOICE_PAYMENT_CREATED",
        resourceType: "InvoicePayment",
        resourceId: payment.id,
        after: { invoiceId: data.invoiceId, amount, paymentMethod },
      });
      return payment;
    });
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const payment = await this.prisma.invoicePayment.findFirst({
      where: { id, companyId },
    });
    if (!payment) {
      throw new NotFoundException("Payment not found");
    }

    // Transaction-safe: lock invoice row, delete payment + recompute atomically.
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT "id" FROM "Invoice" WHERE "id" = $1 AND "companyId" = $2 FOR UPDATE',
        payment.invoiceId,
        companyId,
      );
      await tx.invoicePayment.delete({ where: { id } });
      await this.invoices.recomputeAmountPaid(payment.invoiceId, tx);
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