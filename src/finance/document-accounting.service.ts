import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AccountingEngineService } from "./accounting-engine.service.js";
import { Prisma, JournalEntryStatus, PaymentMethod, PaymentType, VoucherType } from "@prisma/client";

export interface InvoiceAccountingMapping {
  revenueAccountId: string;
  receivableAccountId: string;
  taxAccountId?: string;
  discountAccountId?: string;
  costOfGoodsAccountId?: string;
  inventoryAccountId?: string;
}

export interface BillAccountingMapping {
  expenseAccountId: string;
  payableAccountId: string;
  taxAccountId?: string;
}

export interface PaymentAccountingMapping {
  bankAccountId: string;
  receivableAccountId?: string;
  payableAccountId?: string;
  feeAccountId?: string;
}

export interface VoucherAccountingMapping {
  debitAccountId: string;
  creditAccountId: string;
}

@Injectable()
export class DocumentAccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountingEngine: AccountingEngineService,
  ) {}

  async getDefaultAccounts(companyId: string) {
    const accounts = await this.prisma.account.findMany({
      where: { companyId, isSystemAccount: true, isActive: true, deletedAt: null },
    });

    const byCode = new Map(accounts.map((a) => [a.code, a]));

    return {
      // Revenue
      salesRevenue: byCode.get("4110")?.id,
      serviceRevenue: byCode.get("4120")?.id,
      otherIncome: byCode.get("4200")?.id,
      // Receivables
      tradeReceivables: byCode.get("1210")?.id,
      otherReceivables: byCode.get("1220")?.id,
      // Payables
      tradePayables: byCode.get("2110")?.id,
      otherPayables: byCode.get("2120")?.id,
      // Tax
      vatPayable: byCode.get("2300")?.id,
      zakatPayable: byCode.get("2400")?.id,
      // Cash/Bank
      cashOnHand: byCode.get("1110")?.id,
      bankAccounts: byCode.get("1120")?.id,
      // Inventory/COGS
      inventory: byCode.get("1300")?.id,
      cogs: byCode.get("5000")?.id,
      // Expenses
      vatExpense: byCode.get("7200")?.id,
      bankCharges: byCode.get("7200")?.id,
      // Discounts
      salesDiscounts: byCode.get("4110")?.id,
      purchaseDiscounts: byCode.get("5000")?.id,
      // Bank
      bankAccount: byCode.get("1120")?.id,
    };
  }

  private buildInvoiceLines(invoice: any, mapping: any): any[] {
    const lines = [];

    // Revenue lines
    if (invoice.subTotal > 0) {
      lines.push({
        accountId: mapping.salesRevenue!,
        description: `Revenue from ${invoice.invoiceNumber}`,
        debit: 0,
        credit: invoice.subTotal,
        partnerId: invoice.customerId,
      });
    }

    // Tax line
    if (invoice.totalTax > 0) {
      lines.push({
        accountId: mapping.vatPayable!,
        description: `VAT on ${invoice.invoiceNumber}`,
        debit: 0,
        credit: invoice.totalTax,
        partnerId: invoice.customerId,
      });
    }

    // Discount line
    if (invoice.totalDiscount > 0) {
      lines.push({
        accountId: mapping.salesDiscounts!,
        description: `Discount on ${invoice.invoiceNumber}`,
        debit: invoice.totalDiscount,
        credit: 0,
        partnerId: invoice.customerId,
      });
    }

    // Receivable line
    lines.push({
      accountId: mapping.tradeReceivables!,
      description: `Customer ${invoice.customerName} - ${invoice.invoiceNumber}`,
      debit: invoice.grandTotal,
      credit: 0,
      partnerId: invoice.customerId,
    });

    // COGS and Inventory (if items have products)
    for (const item of invoice.items) {
      if (item.productId) {
        const product = await this.prisma.product.findUnique({
          where: { id: item.productId },
        });
        if (product?.trackInventory && product.costCenterId) {
          lines.push({
            accountId: mapping.costOfGoodsAccountId!,
            description: `COGS for ${item.description}`,
            debit: item.unitPrice * item.quantity,
            credit: 0,
            costCenterId: product.costCenterId,
          });
          lines.push({
            accountId: mapping.inventoryAccountId!,
            description: `Inventory reduction for ${item.description}`,
            debit: 0,
            credit: item.unitPrice * item.quantity,
            costCenterId: product.costCenterId,
          });
        }
      }
    }

    return lines;
  }

  private buildBillLines(bill: any, mapping: any): any[] {
    const lines = [];

    // Expense lines
    for (const item of bill.items) {
      lines.push({
        accountId: mapping.expenseAccountId!,
        description: item.description,
        debit: item.total,
        credit: 0,
        costCenterId: item.costCenterId ?? undefined,
      });
    }

    // Tax line
    if (bill.totalTax > 0) {
      lines.push({
        accountId: mapping.vatPayable!,
        description: `VAT on ${bill.billNumber}`,
        debit: 0,
        credit: bill.totalTax,
      });
    }

    // Discount line
    if (bill.totalDiscount > 0) {
      lines.push({
        accountId: mapping.purchaseDiscounts!,
        description: `Discount on ${bill.billNumber}`,
        debit: 0,
        credit: bill.totalDiscount,
      });
    }

    // Payable line
    lines.push({
      accountId: mapping.tradePayables!,
      description: `Vendor ${bill.vendorName} - ${bill.billNumber}`,
      debit: 0,
      credit: bill.grandTotal,
    });

    return lines;
  }

  private async buildPaymentLines(payment: any, mapping: any): Promise<any[]> {
    const lines = [];

    if (payment.type === "RECEIPT") {
      // Customer payment - debit bank, credit receivable
      lines.push({
        accountId: mapping.bankAccount!,
        description: `Receipt ${payment.paymentNumber} - ${payment.reference ?? ""}`,
        debit: payment.amount,
        credit: 0,
        partnerId: payment.invoiceId ? undefined : payment.reference,
      });
      lines.push({
        accountId: mapping.receivableAccountId!,
        description: `Payment received ${payment.paymentNumber}`,
        debit: 0,
        credit: payment.amount,
      });
    } else if (payment.type === "PAYMENT") {
      // Vendor payment - debit payable, credit bank
      lines.push({
        accountId: mapping.payableAccountId!,
        description: `Payment made ${payment.paymentNumber} - ${payment.reference ?? ""}`,
        debit: payment.amount,
        credit: 0,
      });
      lines.push({
        accountId: mapping.bankAccount!,
        description: `Payment paid ${payment.paymentNumber}`,
        debit: 0,
        credit: payment.amount,
      });
    } else if (payment.type === "TRANSFER") {
      // Internal transfer
      lines.push({
        accountId: mapping.bankAccount!,
        description: `Transfer out ${payment.paymentNumber}`,
        debit: 0,
        credit: payment.amount,
      });
      lines.push({
        accountId: mapping.bankAccount!,
        description: `Transfer in ${payment.paymentNumber}`,
        debit: payment.amount,
        credit: 0,
      });
    }

    // Bank fees
    if (payment.bankAccountId && payment.method !== "CASH") {
      const bankAccount = await this.prisma.bankAccount.findUnique({
        where: { id: payment.bankAccountId },
      });
      if (bankAccount && bankAccount.fees > 0) {
        lines.push({
          accountId: mapping.bankCharges!,
          description: `Bank fees for ${payment.paymentNumber}`,
          debit: bankAccount.fees,
          credit: 0,
        });
        // Adjust bank line
        const bankLine = lines.find((l) => l.accountId === mapping.bankAccount);
        if (bankLine) bankLine.debit -= bankAccount.fees;
      }
    }

    return lines;
  }

  private buildVoucherLines(voucher: any): any[] {
    const lines = [];

    for (const item of voucher.items) {
      lines.push({
        accountId: item.accountId,
        description: item.description,
        debit: item.debit,
        credit: item.credit,
        partnerId: item.partyId,
      });
    }

    return lines;
  }

  async postInvoice(
    companyId: string,
    actorId: string,
    invoiceId: string,
    customMapping?: Partial<InvoiceAccountingMapping>,
  ) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, companyId },
      include: { items: true, customer: true },
    });
    if (!invoice) throw new NotFoundException("Invoice not found");
    if (invoice.status === "CANCELLED") throw new BadRequestException("Cannot post cancelled invoice");
    if (invoice.journalEntryId) throw new BadRequestException("Invoice already posted");

    const defaultAccounts = await this.getDefaultAccounts(companyId);
    const mapping = { ...defaultAccounts, ...customMapping };

    const lines = this.buildInvoiceLines(invoice, mapping);

    const journal = await this.prisma.journal.findFirst({
      where: { companyId, code: "SAL" },
    });
    if (!journal) throw new BadRequestException("Sales journal not configured");

    const entry = await this.accountingEngine.createDraft(companyId, actorId, {
      journalId: journal.id,
      date: invoice.issueDate,
      reference: invoice.invoiceNumber,
      notes: `Auto-posted from invoice ${invoice.invoiceNumber}`,
      lines,
      sourceType: "invoice",
      sourceId: invoice.id,
    });

    await this.accountingEngine.post(companyId, entry.id, entry.id);

    await this.prisma.invoice.update({
      where: { id: invoiceId },
      data: { journalEntryId: entry.id, status: "POSTED", postedAt: new Date() },
    });

    return entry;
  }

  async postBill(
    companyId: string,
    actorId: string,
    billId: string,
    customMapping?: Partial<BillAccountingMapping>,
  ) {
    const bill = await this.prisma.bill.findFirst({
      where: { id: billId, companyId },
      include: { items: true },
    });
    if (!bill) throw new NotFoundException("Bill not found");
    if (bill.status === "CANCELLED") throw new BadRequestException("Cannot post cancelled bill");
    if (bill.journalEntryId) throw new BadRequestException("Bill already posted");

    const defaultAccounts = await this.getDefaultAccounts(companyId);
    const mapping = { ...defaultAccounts, ...customMapping };

    const lines = this.buildBillLines(bill, mapping);

    const journal = await this.prisma.journal.findFirst({
      where: { companyId, code: "PUR" },
    });
    if (!journal) throw new BadRequestException("Purchase journal not configured");

    const entry = await this.accountingEngine.createDraft(companyId, actorId, {
      journalId: journal.id,
      date: bill.issueDate,
      reference: bill.billNumber,
      notes: `Auto-posted from bill ${bill.billNumber}`,
      lines,
      sourceType: "bill",
      sourceId: bill.id,
    });

    await this.accountingEngine.post(companyId, entry.id, entry.id);

    await this.prisma.bill.update({
      where: { id: billId },
      data: { journalEntryId: entry.id, status: "POSTED", postedAt: new Date() },
    });

    return entry;
  }

  async postPayment(
    companyId: string,
    actorId: string,
    paymentId: string,
    customMapping?: Partial<PaymentAccountingMapping>,
  ) {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, companyId },
    });
    if (!payment) throw new NotFoundException("Payment not found");
    if (payment.journalEntryId) throw new BadRequestException("Payment already posted");

    const defaultAccounts = await this.getDefaultAccounts(companyId);
    const mapping = { ...defaultAccounts, ...customMapping };

    const lines = await this.buildPaymentLines(payment, mapping);

    const journal = await this.prisma.journal.findFirst({
      where: { companyId, code: "BNK" },
    });
    if (!journal) throw new BadRequestException("Bank journal not configured");

    const entry = await this.accountingEngine.createDraft(companyId, actorId, {
      journalId: journal.id,
      date: payment.paidAt,
      reference: payment.paymentNumber,
      notes: `Auto-posted from payment ${payment.paymentNumber}`,
      lines,
      sourceType: "payment",
      sourceId: payment.id,
    });

    await this.accountingEngine.post(companyId, entry.id, entry.id);

    await this.prisma.payment.update({
      where: { id: paymentId },
      data: { journalEntryId: entry.id },
    });

    return entry;
  }

  async postVoucher(
    companyId: string,
    actorId: string,
    voucherId: string,
    customMapping?: Partial<VoucherAccountingMapping>,
  ) {
    const voucher = await this.prisma.voucher.findFirst({
      where: { id: voucherId, companyId },
      include: { items: true },
    });
    if (!voucher) throw new NotFoundException("Voucher not found");
    if (voucher.status !== "POSTED") throw new BadRequestException("Only posted vouchers can create journal entries");
    if (voucher.journalEntryId) throw new BadRequestException("Voucher already posted to journal");

    const lines = this.buildVoucherLines(voucher);

    const journalCode = voucher.type === "RECEIPT" ? "BNK" : voucher.type === "PAYMENT" ? "BNK" : "GEN";
    const journal = await this.prisma.journal.findFirst({
      where: { companyId, code: journalCode },
    });
    if (!journal) throw new BadRequestException(`${journalCode} journal not configured`);

    const entry = await this.accountingEngine.createDraft(companyId, actorId, {
      journalId: journal.id,
      date: voucher.date,
      reference: voucher.voucherNumber,
      notes: `Auto-posted from voucher ${voucher.voucherNumber}`,
      lines,
      sourceType: "voucher",
      sourceId: voucher.id,
    });

    await this.accountingEngine.post(companyId, entry.id, entry.id);

    await this.prisma.voucher.update({
      where: { id: voucherId },
      data: { journalEntryId: entry.id },
    });

    return entry;
  }
}