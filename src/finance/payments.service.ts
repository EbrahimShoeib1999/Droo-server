import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { AccountingEngineService } from "./accounting-engine.service.js";
import { DocumentAccountingService } from "./document-accounting.service.js";
import { Prisma, PaymentMethod, PaymentType } from "@prisma/client";
import { resolveCompanyCurrency } from "./company-currency.js";
import { assertTenantRefs } from "../common/tenant-refs.js";

export class CreatePaymentDto {
  companyId!: string;
  type!: PaymentType;
  paymentMethod!: PaymentMethod;
  amount!: number;
  currency?: string;
  reference?: string;
  notes?: string;
  paidAt?: Date;
  invoiceId?: string;
  billId?: string;
  bankAccountId?: string;
  voucherId?: string;
  idempotencyKey?: string;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accountingEngine: AccountingEngineService,
    private readonly documentAccounting: DocumentAccountingService,
  ) {}

  private paymentSnapshot(payment: any) {
    return {
      paymentNumber: payment.paymentNumber,
      type: payment.type,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
    };
  }

  async list(companyId: string, filters: {
    type?: string;
    invoiceId?: string;
    billId?: string;
    fromDate?: Date;
    toDate?: Date;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId, deletedAt: null };
    if (filters.type) where.type = filters.type;
    if (filters.invoiceId) where.invoiceId = filters.invoiceId;
    if (filters.billId) where.billId = filters.billId;
    if (filters.fromDate || filters.toDate) {
      where.paidAt = {};
      if (filters.fromDate) where.paidAt.gte = filters.fromDate;
      if (filters.toDate) where.paidAt.lte = filters.toDate;
    }

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        include: { invoice: true, bill: true, bankAccount: true, voucher: true },
        orderBy: { paidAt: "desc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.payment.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async findOne(id: string, companyId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, companyId },
      include: { invoice: true, bill: true, bankAccount: true, voucher: true },
    });
    if (!payment || payment.deletedAt) {
      throw new NotFoundException("Payment not found");
    }
    // the billing screens read paymentMethod; the column is method
    return { ...payment, paymentMethod: payment.method };
  }

  async createCustomerPayment(data: CreatePaymentDto, requestingUserCompanyId: string, actorId: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a payment for another company");
    }
    if (data.type !== "RECEIPT") {
      throw new BadRequestException("Customer payments must be of type RECEIPT");
    }
    if (!data.invoiceId) {
      throw new BadRequestException("Customer payment requires an invoiceId");
    }
    if (!Number.isInteger(data.amount) || data.amount <= 0 || data.amount > 2147483647) {
      throw new BadRequestException("Payment amount must be greater than zero");
    }

    await assertTenantRefs(data.companyId, [
      { value: (data as any).bankAccountId, model: this.prisma.bankAccount, label: "bank account" },
      { value: (data as any).voucherId, model: this.prisma.voucher, label: "voucher" },
    ]);

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${data.invoiceId!} AND "companyId" = ${data.companyId} FOR UPDATE`;
      const invoice = await tx.invoice.findFirst({
        where: { id: data.invoiceId, companyId: data.companyId, deletedAt: null },
      });
      if (!invoice) {
        throw new NotFoundException("Invoice not found");
      }

      if (invoice.status !== "POSTED" || !invoice.journalEntryId) {
        throw new BadRequestException("مينفعش تسجيل دفعة إلا على فاتورة مُرحّلة وغير مسددة بالكامل.");
      }
      if (data.currency && data.currency.toUpperCase() !== invoice.currency) {
        throw new BadRequestException("عملة الدفعة لازم تطابق عملة الفاتورة.");
      }
      const amount = data.amount;
      const grandTotal = invoice.grandTotal;
      const [legacyPaid, receiptPaid] = await Promise.all([
        tx.invoicePayment.aggregate({ where: { invoiceId: data.invoiceId }, _sum: { amount: true } }),
        tx.payment.aggregate({
          where: { invoiceId: data.invoiceId, type: "RECEIPT", status: { not: "CANCELLED" } },
          _sum: { amount: true },
        }),
      ]);
      const currentPaid = (legacyPaid._sum.amount ?? 0) + (receiptPaid._sum.amount ?? 0);

      if (currentPaid + amount > grandTotal) {
        const remaining = grandTotal - currentPaid;
        throw new BadRequestException(
          `Payment of ${amount} exceeds remaining balance of ${remaining}`,
        );
      }

      const payment = await tx.payment.create({
        data: {
          companyId: data.companyId,
          type: "RECEIPT",
          paymentNumber: `PAY-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1e6).toString(36).toUpperCase()}`,
          method: data.paymentMethod,
          amount,
          currency: invoice.currency,
          reference: data.reference ?? null,
          notes: data.notes ?? null,
          paidAt: data.paidAt ? new Date(data.paidAt) : new Date(),
          invoiceId: data.invoiceId,
          bankAccountId: data.bankAccountId ?? null,
          createdById: actorId,
        },
        include: { invoice: true },
      });

      await tx.invoice.update({
        where: { id: data.invoiceId },
        data: {
          amountPaid: currentPaid + amount,
          status: currentPaid + amount >= invoice.grandTotal ? "PAID" : invoice.status,
        },
      });

      const posting = await this.documentAccounting.postPayment(data.companyId, actorId, payment.id, undefined, tx);
      await this.audit.record(data.companyId, actorId, {
        action: "CUSTOMER_PAYMENT_CREATED",
        resourceType: "Payment",
        resourceId: payment.id,
        after: this.paymentSnapshot({ ...payment, status: "POSTED" }),
      }, tx);
      return { ...payment, status: "POSTED", journalEntryId: posting.id, journalEntry: posting };
    }, { timeout: 15000 });
  }

  async createVendorPayment(data: CreatePaymentDto, requestingUserCompanyId: string, actorId: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a payment for another company");
    }
    if (data.type !== "PAYMENT") {
      throw new BadRequestException("Vendor payments must be of type PAYMENT");
    }
    if (!data.billId) {
      throw new BadRequestException("Vendor payment requires a billId");
    }
    if (!data.amount || data.amount <= 0) {
      throw new BadRequestException("Payment amount must be greater than zero");
    }

    let previousBillStatus: any = null;
    const payment = await this.prisma.$transaction(async (tx) => {
      const bill = await tx.bill.findFirst({
        where: { id: data.billId, companyId: data.companyId, deletedAt: null },
      });
      if (!bill) {
        throw new NotFoundException("Bill not found");
      }
      previousBillStatus = bill.status;

      const amount = Math.trunc(data.amount);
      if (data.currency && data.currency.toUpperCase() !== bill.currency) {
        throw new BadRequestException("عملة الدفعة لازم تطابق عملة فاتورة المورد.");
      }
      const grandTotal = bill.grandTotal;
      const agg = await tx.payment.aggregate({
        where: { billId: data.billId, type: "PAYMENT" },
        _sum: { amount: true },
      });
      const currentPaid = agg._sum.amount ?? 0;

      if (currentPaid + amount > grandTotal) {
        const remaining = grandTotal - currentPaid;
        throw new BadRequestException(
          `Payment of ${amount} exceeds remaining balance of ${remaining}`,
        );
      }

      const payment = await tx.payment.create({
        data: {
          companyId: data.companyId,
          type: "PAYMENT",
          paymentNumber: `PAY-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1e6).toString(36).toUpperCase()}`,
          method: data.paymentMethod,
          amount,
          currency: bill.currency,
          reference: data.reference ?? null,
          notes: data.notes ?? null,
          paidAt: data.paidAt ? new Date(data.paidAt) : new Date(),
          billId: data.billId,
          bankAccountId: data.bankAccountId ?? null,
          createdById: actorId,
        },
        include: { bill: true },
      });

      await tx.bill.update({
        where: { id: data.billId },
        data: {
          amountPaid: { increment: amount },
          status: bill.amountPaid + amount >= bill.grandTotal ? "PAID" : bill.status,
        },
      });

      await this.audit.record(data.companyId, actorId, {
        action: "VENDOR_PAYMENT_CREATED",
        resourceType: "Payment",
        resourceId: payment.id,
        after: this.paymentSnapshot(payment),
      });

      return payment;
    });

    // The money moved, so the books have to move with it: debit the payable,
    // credit the bank/cash account. If the ledger refuses, the payment is undone
    // rather than left as a record the accounts never saw.
    try {
      const posting = await this.documentAccounting.postPayment(data.companyId, actorId, payment.id);
      return { ...payment, journalEntryId: posting.id, journalEntry: posting };
    } catch (error) {
      await this.prisma.$transaction(async (tx) => {
        await tx.bill.update({
          where: { id: data.billId! },
          data: { amountPaid: { decrement: payment.amount }, status: previousBillStatus ?? undefined },
        });
        await tx.payment.delete({ where: { id: payment.id } });
      });
      throw error;
    }
  }

  async createGeneralPayment(data: CreatePaymentDto, requestingUserCompanyId: string, actorId: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a payment for another company");
    }
    if (data.type === "RECEIPT" && data.invoiceId) return this.createCustomerPayment(data, requestingUserCompanyId, actorId);
    if (data.type === "PAYMENT" && data.billId) return this.createVendorPayment(data, requestingUserCompanyId, actorId);
    if (data.type !== "TRANSFER" || data.invoiceId || data.billId) {
      throw new BadRequestException("General payment requires either invoiceId, billId, or type TRANSFER");
    }

    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          companyId: data.companyId,
          type: data.type,
          paymentNumber: `PAY-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1e6).toString(36).toUpperCase()}`,
          method: data.paymentMethod,
          amount: Math.trunc(data.amount),
          currency: await resolveCompanyCurrency(tx, data.companyId),
          reference: data.reference ?? null,
          notes: data.notes ?? null,
          paidAt: data.paidAt ? new Date(data.paidAt) : new Date(),
          invoiceId: data.invoiceId ?? null,
          billId: data.billId ?? null,
          bankAccountId: data.bankAccountId ?? null,
          voucherId: data.voucherId ?? null,
          createdById: actorId,
        },
      });

      await this.audit.record(data.companyId, actorId, {
        action: "PAYMENT_CREATED",
        resourceType: "Payment",
        resourceId: payment.id,
        after: this.paymentSnapshot(payment),
      });

      return payment;
    });
  }

  async postPayment(id: string, companyId: string, actorId: string) {
    const payment = await this.findOne(id, companyId);
    if (payment.status === "POSTED") {
      throw new BadRequestException("Payment already posted");
    }

    if (payment.invoiceId) {
      return this.documentAccounting.postPayment(companyId, actorId, id);
    } else if (payment.billId) {
      return this.documentAccounting.postPayment(companyId, actorId, id);
    } else if (payment.voucherId) {
      return this.documentAccounting.postVoucher(companyId, actorId, id);
    } else {
      throw new BadRequestException("Cannot post payment without associated document");
    }
  }

  async cancelPayment(id: string, companyId: string, actorId: string) {
    const payment = await this.findOne(id, companyId);
    if (payment.status === "CANCELLED") {
      throw new BadRequestException("Payment already cancelled");
    }
    if (payment.journalEntryId) {
      throw new BadRequestException(
        "This payment is posted to the ledger; reverse its journal entry instead of cancelling it",
      );
    }

    if (payment.invoiceId) {
      const invoice = await this.prisma.invoice.findUnique({
        where: { id: payment.invoiceId },
      });
      if (invoice) {
        await this.prisma.invoice.update({
          where: { id: payment.invoiceId },
          data: { amountPaid: { decrement: payment.amount } },
        });
      }
    } else if (payment.billId) {
      const bill = await this.prisma.bill.findUnique({
        where: { id: payment.billId },
      });
      if (bill) {
        await this.prisma.bill.update({
          where: { id: payment.billId },
          data: { amountPaid: { decrement: payment.amount } },
        });
      }
    }

    const cancelled = await this.prisma.payment.update({
      where: { id },
      data: { status: "CANCELLED", deletedAt: new Date() },
    });

    await this.audit.record(companyId, actorId, {
      action: "PAYMENT_CANCELLED",
      resourceType: "Payment",
      resourceId: id,
      before: this.paymentSnapshot(payment),
      after: this.paymentSnapshot(cancelled),
    });

    return cancelled;
  }
}