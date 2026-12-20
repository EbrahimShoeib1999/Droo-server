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

interface StockMovementPostingInput {
  companyId: string;
  actorId: string;
  movementId: string;
  kind: "RECEIPT" | "SALE" | "RETURN" | "TRANSFER_IN" | "TRANSFER_OUT" | "ADJUSTMENT" | "COUNT";
  quantity: number;
  unitCost: number | null;
  reference: string;
  date: Date;
}

interface ShiftOpeningPostingInput {
  companyId: string;
  actorId: string;
  shiftId: string;
  reference: string;
  date: Date;
  /** what was counted into the drawer when the shift opened, in minor units */
  amount: number;
}

interface ShiftDifferencePostingInput {
  companyId: string;
  actorId: string;
  shiftId: string;
  reference: string;
  date: Date;
  /** closing − expected: negative is short, positive is over */
  difference: number;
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

  private async stockJournal(companyId: string, tx: Prisma.TransactionClient) {
    // Stock has no journal of its own in the chart: purchases and shrinkage go to
    // the general journal, which is where an accountant expects to find them.
    const journal =
      (await tx.journal.findFirst({ where: { companyId, code: "GEN" } })) ??
      (await tx.journal.findFirst({ where: { companyId, code: "GJ" } })) ??
      (await tx.journal.findFirst({ where: { companyId }, orderBy: { code: "asc" } }));
    if (!journal) {
      throw new BadRequestException("مفيش دفتر يومية في دليل الحسابات، راجع إعدادات المالية");
    }
    return journal;
  }

  private missing(label: string) {
    return new BadRequestException(
      `مش قادر أسجل القيد: دليل الحسابات مفيهوش حساب لـ${label}. أضفه في دليل الحسابات وبعدين حاول تاني`,
    );
  }

  /**
   * A stock movement that changes what the stock is worth.
   *
   * The balance sheet has to agree with the shelf: a receipt brings value in
   * against the supplier, a count or adjustment in either direction books the
   * difference against shrinkage, and a transfer between warehouses changes no
   * value at all - it is the same goods in a different place.
   *
   * A sale and a return are NOT posted here: the till already posts them with
   * revenue, VAT and cost of goods, and posting the movement as well would count
   * the same cost twice.
   */
  async postStockMovement(
    tx: Prisma.TransactionClient,
    input: StockMovementPostingInput,
  ): Promise<string | null> {
    if (input.kind === "TRANSFER_IN" || input.kind === "TRANSFER_OUT") return null;
    if (input.kind === "SALE" || input.kind === "RETURN") return null;

    const unitCost = input.unitCost ?? 0;
    // A receipt or a count at no cost would move the shelf and leave the books
    // behind, which is the exact drift this posting exists to stop. There is no
    // safe value to invent, so the movement is refused by name instead.
    if (unitCost <= 0) {
      throw new BadRequestException(
        `مش قادر أسجل القيد: حركة ${input.reference} من غير تكلفة. سجّل سعر شراء الصنف الأول وبعدين كرر الحركة`,
      );
    }
    const value = Math.abs(input.quantity) * unitCost;

    const accounts = await this.accounts(input.companyId, tx);
    if (!accounts["inventory"]) throw this.missing("المخزون");
    const lines: JournalLineInput[] = [];

    if (input.kind === "RECEIPT") {
      if (!accounts["tradePayables"]) throw this.missing("الموردون والدائنون");
      lines.push({
        accountId: accounts["inventory"],
        description: `استلام مخزون ${input.reference}`,
        debit: value,
        credit: 0,
      });
      lines.push({
        accountId: accounts["tradePayables"],
        description: `مستحق لمورد عن استلام ${input.reference}`,
        debit: 0,
        credit: value,
      });
    } else {
      // ADJUSTMENT and COUNT: the shelf says something the books do not.
      if (!accounts["inventoryShrinkage"] && !accounts["operatingExpenses"]) {
        throw this.missing("عجز المخزون");
      }
      const shrinkage = (accounts["inventoryShrinkage"] ?? accounts["operatingExpenses"])!;
      if (input.quantity < 0) {
        lines.push({
          accountId: shrinkage,
          description: `عجز مخزون ${input.reference}`,
          debit: value,
          credit: 0,
        });
        lines.push({
          accountId: accounts["inventory"],
          description: `تخفيض مخزون ${input.reference}`,
          debit: 0,
          credit: value,
        });
      } else {
        lines.push({
          accountId: accounts["inventory"],
          description: `زيادة مخزون ${input.reference}`,
          debit: value,
          credit: 0,
        });
        lines.push({
          accountId: shrinkage,
          description: `عكس عجز مخزون ${input.reference}`,
          debit: 0,
          credit: value,
        });
      }
    }

    const journal = await this.stockJournal(input.companyId, tx);
    const entry = await this.engine.createDraft(
      input.companyId,
      input.actorId,
      {
        journalId: journal.id,
        date: input.date,
        reference: input.reference,
        notes: `ترحيل تلقائي من حركة مخزون ${input.kind}`,
        lines,
        sourceType: "retail_stock",
        sourceId: input.movementId,
      },
      tx,
    );
    await this.engine.post(input.companyId, input.actorId, entry.id, {}, tx);
    return entry.id;
  }

  /**
   * The drawer a shift starts with.
   *
   * The cashier counts what is already in the till before the first sale. That
   * money is real: it sits in the drawer and it belongs to the shop, so the cash
   * account has to show it and the other side is opening balances, not revenue.
   */
  async postShiftOpening(
    tx: Prisma.TransactionClient,
    input: ShiftOpeningPostingInput,
  ): Promise<string | null> {
    const amount = Math.abs(Math.round(input.amount || 0));
    if (amount === 0) return null;

    const accounts = await this.accounts(input.companyId, tx);
    if (!accounts["cashOnHand"]) throw this.missing("النقدية بالصندوق");
    if (!accounts["openingBalances"]) throw this.missing("الأرصدة الافتتاحية");

    const journal = await this.stockJournal(input.companyId, tx);
    const entry = await this.engine.createDraft(
      input.companyId,
      input.actorId,
      {
        journalId: journal.id,
        date: input.date,
        reference: input.reference,
        notes: `ترحيل تلقائي: نقد افتتاحي للوردية ${input.reference}`,
        lines: [
          {
            accountId: accounts["cashOnHand"],
            description: `نقد افتتاحي للوردية ${input.reference}`,
            debit: amount,
            credit: 0,
          },
          {
            accountId: accounts["openingBalances"],
            description: `مقابل النقد الافتتاحي للوردية ${input.reference}`,
            debit: 0,
            credit: amount,
          },
        ],
        sourceType: "retail_shift_opening",
        sourceId: input.shiftId,
      },
      tx,
    );
    await this.engine.post(input.companyId, input.actorId, entry.id, {}, tx);
    return entry.id;
  }

  /**
   * The difference between what the drawer should hold and what it does.
   *
   * A short drawer is a real expense and a real loss of cash; an over is the
   * same entry reversed. The shift record already carries the number, and this
   * puts it where the money is, so the cash account equals the drawer.
   */
  async postShiftDifference(
    tx: Prisma.TransactionClient,
    input: ShiftDifferencePostingInput,
  ): Promise<string | null> {
    const difference = Math.round(input.difference || 0);
    if (difference === 0) return null;

    const accounts = await this.accounts(input.companyId, tx);
    if (!accounts["cashOnHand"]) throw this.missing("النقدية بالصندوق");
    if (!accounts["cashShortage"]) throw this.missing("فروق نقدية (عجز/زيادة)");

    const short = difference < 0;
    const amount = Math.abs(difference);
    const journal = await this.stockJournal(input.companyId, tx);
    const entry = await this.engine.createDraft(
      input.companyId,
      input.actorId,
      {
        journalId: journal.id,
        date: input.date,
        reference: input.reference,
        notes: `ترحيل تلقائي: ${short ? "عجز" : "زيادة"} نقدية عند إغلاق الوردية ${input.reference}`,
        lines: short
          ? [
              {
                accountId: accounts["cashShortage"],
                description: `عجز نقدي عند إغلاق الوردية ${input.reference}`,
                debit: amount,
                credit: 0,
              },
              {
                accountId: accounts["cashOnHand"],
                description: `نقص نقدية الصندوق ${input.reference}`,
                debit: 0,
                credit: amount,
              },
            ]
          : [
              {
                accountId: accounts["cashOnHand"],
                description: `زيادة نقدية الصندوق ${input.reference}`,
                debit: amount,
                credit: 0,
              },
              {
                accountId: accounts["cashShortage"],
                description: `عكس عجز نقدي عند إغلاق الوردية ${input.reference}`,
                debit: 0,
                credit: amount,
              },
            ],
        sourceType: "retail_shift_difference",
        sourceId: input.shiftId,
      },
      tx,
    );
    await this.engine.post(input.companyId, input.actorId, entry.id, {}, tx);
    return entry.id;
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
