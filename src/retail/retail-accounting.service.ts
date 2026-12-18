import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AccountingEngineService, type JournalLineInput } from "../finance/accounting-engine.service.js";
import { DocumentAccountingService } from "../finance/document-accounting.service.js";

interface SalePostingInput {
  companyId: string;
  actorId: string;
  saleId: string;
  number: string;
  date: Date;
  netRevenue: number;
  tax: number;
  cashAmount: number;
  cardAmount: number;
  costOfGoods: number;
}

interface ReturnPostingInput {
  companyId: string;
  actorId: string;
  returnId: string;
  number: string;
  date: Date;
  netRevenue: number;
  tax: number;
  cashRefund: number;
  cardRefund: number;
  costOfGoods: number;
}

/**
 * The books behind the till.
 *
 * A sale is one posted entry: the money that reached the drawer and the bank,
 * the revenue net of discount, the VAT the shop now owes, and the cost of the
 * pieces that left the shelf against inventory. A return is the mirror, posted
 * as its own entry so the register keeps both documents.
 *
 * Accounts are resolved through the finance module's own mapping (exact code,
 * then a single name match, then nothing), so a tenant whose chart uses other
 * codes still posts — and one with a missing role gets a message naming it
 * instead of a silent guess.
 */
@Injectable()
export class RetailAccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: AccountingEngineService,
    private readonly mapping: DocumentAccountingService,
  ) {}

  private async accounts(companyId: string, tx: Prisma.TransactionClient) {
    // the mapping answers role → account id, and a role with no account comes
    // back undefined: that is the case the posting refuses, by name
    const resolved = await this.mapping.getDefaultAccounts(companyId, tx);
    return resolved as unknown as Record<string, string | undefined>;
  }

  private async salesJournal(companyId: string, tx: Prisma.TransactionClient) {
    const journal = await tx.journal.findFirst({ where: { companyId, code: "SAL" } });
    if (!journal) {
      throw new BadRequestException("دفتر يومية المبيعات غير مهيأ في دليل الحسابات، راجع إعدادات المالية");
    }
    return journal;
  }

  private missing(label: string) {
    return new BadRequestException(
      `مش قادر أسجل القيد: دليل الحسابات مفيهوش حساب لـ${label}. أضفه في دليل الحسابات وبعدين حاول تاني`,
    );
  }

  async postSale(tx: Prisma.TransactionClient, input: SalePostingInput): Promise<string | null> {
    const accounts = await this.accounts(input.companyId, tx);
    const journal = await this.salesJournal(input.companyId, tx);
    const lines: JournalLineInput[] = [];

    if (input.cashAmount > 0) {
      if (!accounts["cashOnHand"]) throw this.missing("النقدية بالصندوق");
      lines.push({
        accountId: accounts["cashOnHand"],
        description: `تحصيل نقدي من بيع ${input.number}`,
        debit: input.cashAmount,
        credit: 0,
      });
    }

    if (input.cardAmount > 0) {
      if (!accounts["bankAccounts"]) throw this.missing("البنك (مدفوعات الشبكة)");
      lines.push({
        accountId: accounts["bankAccounts"],
        description: `تحصيل شبكة من بيع ${input.number}`,
        debit: input.cardAmount,
        credit: 0,
      });
    }

    if (input.netRevenue > 0) {
      if (!accounts["salesRevenue"]) throw this.missing("إيراد المبيعات");
      lines.push({
        accountId: accounts["salesRevenue"],
        description: `إيراد بيع ${input.number}`,
        debit: 0,
        credit: input.netRevenue,
      });
    }

    if (input.tax > 0) {
      if (!accounts["vatPayable"]) throw this.missing("ضريبة القيمة المضافة");
      lines.push({
        accountId: accounts["vatPayable"],
        description: `ضريبة قيمة مضافة على ${input.number}`,
        debit: 0,
        credit: input.tax,
      });
    }

    if (input.costOfGoods > 0) {
      if (!accounts["costOfGoodsAccountId"]) throw this.missing("تكلفة المبيعات");
      if (!accounts["inventoryAccountId"]) throw this.missing("المخزون");
      lines.push({
        accountId: accounts["costOfGoodsAccountId"],
        description: `تكلفة مبيعات ${input.number}`,
        debit: input.costOfGoods,
        credit: 0,
      });
      lines.push({
        accountId: accounts["inventoryAccountId"],
        description: `تخفيض مخزون بيع ${input.number}`,
        debit: 0,
        credit: input.costOfGoods,
      });
    }

    if (lines.length === 0) return null;

    const entry = await this.engine.createDraft(
      input.companyId,
      input.actorId,
      {
        journalId: journal.id,
        date: input.date,
        reference: input.number,
        notes: `ترحيل تلقائي من فاتورة كاشير ${input.number}`,
        lines,
        sourceType: "retail_sale",
        sourceId: input.saleId,
      },
      tx,
    );
    await this.engine.post(input.companyId, input.actorId, entry.id, {}, tx);
    return entry.id;
  }

  async postReturn(tx: Prisma.TransactionClient, input: ReturnPostingInput): Promise<string | null> {
    const accounts = await this.accounts(input.companyId, tx);
    const journal = await this.salesJournal(input.companyId, tx);
    const lines: JournalLineInput[] = [];

    if (input.netRevenue > 0) {
      if (!accounts["salesReturns"]) throw this.missing("مرتجع المبيعات");
      lines.push({
        accountId: accounts["salesReturns"],
        description: `مرتجع مبيعات ${input.number}`,
        debit: input.netRevenue,
        credit: 0,
      });
    }

    if (input.tax > 0) {
      if (!accounts["vatPayable"]) throw this.missing("ضريبة القيمة المضافة");
      lines.push({
        accountId: accounts["vatPayable"],
        description: `تخفيض ضريبة على مرتجع ${input.number}`,
        debit: input.tax,
        credit: 0,
      });
    }

    if (input.cashRefund > 0) {
      if (!accounts["cashOnHand"]) throw this.missing("النقدية بالصندوق");
      lines.push({
        accountId: accounts["cashOnHand"],
        description: `رد نقدي مرتجع ${input.number}`,
        debit: 0,
        credit: input.cashRefund,
      });
    }

    if (input.cardRefund > 0) {
      if (!accounts["bankAccounts"]) throw this.missing("البنك (مدفوعات الشبكة)");
      lines.push({
        accountId: accounts["bankAccounts"],
        description: `رد شبكة مرتجع ${input.number}`,
        debit: 0,
        credit: input.cardRefund,
      });
    }

    if (input.costOfGoods > 0) {
      if (!accounts["costOfGoodsAccountId"]) throw this.missing("تكلفة المبيعات");
      if (!accounts["inventoryAccountId"]) throw this.missing("المخزون");
      lines.push({
        accountId: accounts["inventoryAccountId"],
        description: `إرجاع مخزون مرتجع ${input.number}`,
        debit: input.costOfGoods,
        credit: 0,
      });
      lines.push({
        accountId: accounts["costOfGoodsAccountId"],
        description: `عكس تكلفة مبيعات مرتجع ${input.number}`,
        debit: 0,
        credit: input.costOfGoods,
      });
    }

    if (lines.length === 0) return null;

    const entry = await this.engine.createDraft(
      input.companyId,
      input.actorId,
      {
        journalId: journal.id,
        date: input.date,
        reference: input.number,
        notes: `ترحيل تلقائي من مرتجع كاشير ${input.number}`,
        lines,
        sourceType: "retail_return",
        sourceId: input.returnId,
      },
      tx,
    );
    await this.engine.post(input.companyId, input.actorId, entry.id, {}, tx);
    return entry.id;
  }
}
