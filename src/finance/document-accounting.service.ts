import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { DocumentSequencesService } from "./fiscal-periods.service.js";
import {
  assertSaudiVatNumber,
  assertSellerRegistration,
  encodeZatcaQr,
} from "./zatca-qr.js";
import { AccountingEngineService } from "./accounting-engine.service.js";
import { Prisma, AccountType, JournalEntryStatus, PaymentMethod, PaymentType, VoucherType } from "@prisma/client";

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

  private readonly logger = new Logger(DocumentAccountingService.name);

  /**
   * Posting needs an account for each role in a document (revenue, receivable,
   * VAT, ...). Those roles were once looked up by fixed system codes, which
   * meant a company whose chart uses other codes could never post anything.
   * Each role now resolves in three steps, and only in this order:
   *   1. an exact code from the list below, for charts that follow the template;
   *   2. the only account of the right type whose name matches the role, when
   *      exactly one candidate exists;
   *   3. nothing. An ambiguous role is left unresolved on purpose - posting to a
   *      guessed account would silently misstate the books, so the caller
   *      refuses with a message that names the role and lists the chart.
   */
  private static readonly ACCOUNT_SLOTS: Array<{
    key: string;
    label: string;
    codes: string[];
    types: AccountType[];
    match: RegExp;
  }> = [
    { key: "salesRevenue", label: "sales revenue (إيراد المبيعات)", codes: ["4110", "4101", "4100"], types: [AccountType.INCOME], match: /sales|مبيعات/i },
    { key: "serviceRevenue", label: "service revenue (إيراد الخدمات)", codes: ["4120", "4102"], types: [AccountType.INCOME], match: /service|خدمات/i },
    { key: "otherIncome", label: "other income (إيرادات أخرى)", codes: ["4200"], types: [AccountType.INCOME], match: /other income|أخرى/i },
    { key: "tradeReceivables", label: "trade receivables (العملاء والمدينون)", codes: ["1210", "1201"], types: [AccountType.ASSET], match: /receiv|مدينون|العملاء|ذمم|مدينة/i },
    { key: "otherReceivables", label: "other receivables (ذمم مدينة أخرى)", codes: ["1220", "1202"], types: [AccountType.ASSET], match: /receiv/i },
    { key: "tradePayables", label: "trade payables (الموردون والدائنون)", codes: ["2110", "2101"], types: [AccountType.LIABILITY], match: /payab|دائنون|الموردون|دائنة/i },
    { key: "otherPayables", label: "other payables (ذمم دائنة أخرى)", codes: ["2120"], types: [AccountType.LIABILITY], match: /payab/i },
    { key: "vatPayable", label: "VAT payable (ضريبة القيمة المضافة)", codes: ["2300", "2102"], types: [AccountType.LIABILITY], match: /vat|ضريبة/i },
    { key: "zakatPayable", label: "zakat payable (الزكاة)", codes: ["2400"], types: [AccountType.LIABILITY], match: /zakat|زكاة/i },
    { key: "cashOnHand", label: "cash on hand (النقدية بالصندوق)", codes: ["1110", "1101"], types: [AccountType.ASSET], match: /cash|نقدية/i },
    { key: "bankAccounts", label: "bank account (البنك)", codes: ["1120", "1102"], types: [AccountType.ASSET], match: /bank|بنك/i },
    { key: "inventory", label: "inventory (المخزون)", codes: ["1300", "1301"], types: [AccountType.ASSET], match: /inventory|مخزون/i },
    { key: "cogs", label: "cost of goods sold (تكلفة المبيعات)", codes: ["5000", "5100"], types: [AccountType.EXPENSE], match: /cost of goods|cogs|تكلفة المبيعات|تكلفة البضاعة/i },
    { key: "inventoryShrinkage", label: "inventory shrinkage (عجز المخزون)", codes: ["5400"], types: [AccountType.EXPENSE], match: /shrink|عجز المخزون|تالف|فقد/i },
    { key: "cashShortage", label: "cash over/short (فروق نقدية - عجز/زيادة)", codes: ["6900"], types: [AccountType.EXPENSE], match: /cash short|cash over|عجز نقد|عجز الصندوق|نقص نقدي|فروق نقدية/i },
    { key: "openingBalances", label: "opening balances (الأرصدة الافتتاحية)", codes: ["3400"], types: [AccountType.EQUITY], match: /opening balance|افتتاحي|أرصدة/i },
    { key: "vatExpense", label: "VAT expense (ضريبة القيمة المضافة - مصروف)", codes: ["7200"], types: [AccountType.EXPENSE], match: /vat|ضريبة/i },
    { key: "operatingExpenses", label: "operating expense (مصروف تشغيلي)", codes: ["5100", "5101", "5200"], types: [AccountType.EXPENSE], match: /expense|مصروف/i },
    { key: "bankCharges", label: "bank charges (مصاريف بنكية)", codes: ["7200", "5200"], types: [AccountType.EXPENSE], match: /bank charge|مصاريف بنك|عمول|رسوم بنك/i },
    { key: "salesReturns", label: "sales returns (مرتجع المبيعات)", codes: ["4103"], types: [AccountType.INCOME], match: /returns|مرتجع|مردودات/i },
    { key: "salesDiscounts", label: "sales discounts (خصم مسموح به)", codes: ["4110"], types: [AccountType.EXPENSE, AccountType.INCOME], match: /discount|خصم/i },
    { key: "purchaseDiscounts", label: "purchase discounts (خصم مكتسب)", codes: ["5000"], types: [AccountType.INCOME, AccountType.EXPENSE], match: /discount|خصم/i },
  ];

  async getDefaultAccounts(companyId: string, client: Prisma.TransactionClient = this.prisma) {
    const accounts = await client.account.findMany({
      where: { companyId, isActive: true, deletedAt: null },
      select: { id: true, code: true, name: true, type: true, isSystemAccount: true },
    });

    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const resolved: Record<string, string | undefined> = {};

    for (const slot of DocumentAccountingService.ACCOUNT_SLOTS) {
      let hit = slot.codes.map((c) => byCode.get(c)).find(Boolean);
      if (!hit) {
        const candidates = accounts.filter(
          (a) => slot.types.includes(a.type) && slot.match.test(a.name ?? ""),
        );
        if (candidates.length === 1) {
          hit = candidates[0];
        } else if (candidates.length > 1) {
          const system = candidates.filter((a) => a.isSystemAccount);
          hit = system.length === 1 ? system[0] : undefined;
          if (!hit) {
            this.logger.warn(
              `[posting] ${slot.key} is ambiguous for company ${companyId}: ` +
                candidates.map((c) => `${c.code} ${c.name}`).join(", "),
            );
          }
        }
      }
      resolved[slot.key] = hit?.id;
    }

    return {
      ...resolved,
      // the keys the line builders read
      costOfGoodsAccountId: resolved.cogs,
      inventoryAccountId: resolved.inventory,
      expenseAccountId: resolved.cogs ?? resolved.operatingExpenses ?? resolved.vatExpense,
      receivableAccountId: resolved.tradeReceivables,
      payableAccountId: resolved.tradePayables,
      bankAccount: resolved.bankAccounts ?? resolved.cashOnHand,
    };
  }

  /** Refuses to post when a role has no account, naming the role and the chart. */
  private async assertMapping(
    companyId: string,
    mapping: Record<string, string | undefined>,
    required: string[],
    documentLabel: string,
  ) {
    const missing = required.filter((key) => !mapping[key]);
    if (missing.length === 0) return;

    const labels = missing.map((key) => {
      const slot = DocumentAccountingService.ACCOUNT_SLOTS.find((s) => s.key === key);
      return slot ? slot.label : key;
    });
    const chart = await this.prisma.account.findMany({
      where: { companyId, isActive: true, deletedAt: null },
      select: { code: true, name: true, type: true },
      orderBy: { code: "asc" },
    });
    const chartText = chart.map((a) => `${a.code} ${a.name} [${a.type}]`).join("; ");

    this.logger.error(
      `[posting] cannot post ${documentLabel} for company ${companyId}: missing ${missing.join(", ")}. ` +
        `Chart: ${chartText}`,
    );
    throw new BadRequestException(
      `Cannot post ${documentLabel}: the chart of accounts has no account for ${labels.join(", ")}. ` +
        `Add or rename the account in the chart, then post again. Chart now: ${chartText}`,
    );
  }

  private async buildInvoiceLines(invoice: any, mapping: any, client: Prisma.TransactionClient = this.prisma): Promise<any[]> {
    const lines = [];

    // Revenue lines
    if (invoice.subTotal > 0) {
      lines.push({
        accountId: mapping.salesRevenue!,
        description: `إيراد فاتورة ${invoice.invoiceNumber}`,
        debit: 0,
        credit: invoice.subTotal,
        partnerId: invoice.customerId,
      });
    }

    // Tax line
    if (invoice.totalTax > 0) {
      lines.push({
        accountId: mapping.vatPayable!,
        description: `ضريبة قيمة مضافة على ${invoice.invoiceNumber}`,
        debit: 0,
        credit: invoice.totalTax,
        partnerId: invoice.customerId,
      });
    }

    // Discount line
    if (invoice.totalDiscount > 0) {
      lines.push({
        accountId: mapping.salesDiscounts!,
        description: `خصم على ${invoice.invoiceNumber}`,
        debit: invoice.totalDiscount,
        credit: 0,
        partnerId: invoice.customerId,
      });
    }

    // A fully discounted invoice has no receivable; writing a zero journal
    // line would fail the ledger's debit/credit invariant.
    if (invoice.grandTotal > 0) {
      lines.push({
        accountId: mapping.tradeReceivables!,
        description: `العميل ${invoice.customerName} - ${invoice.invoiceNumber}`,
        debit: invoice.grandTotal,
        credit: 0,
        partnerId: invoice.customerId,
      });
    }

    // COGS and Inventory (if items have products)
    for (const item of invoice.items) {
      if (item.productId) {
        const product = await client.product.findUnique({
          where: { id: item.productId },
        });
        // Cost of goods is an accrual, not an analytic dimension: a cost centre
        // is optional on the line and must never be the condition for writing
        // the cost. Requiring one hid the cost on every tenant that does not use
        // cost centres, and their margin read as 100%.
        if (product?.trackInventory && (product.purchasePrice ?? 0) > 0) {
          // Cost of goods sold is what the goods cost, not what they sold for.
          // Using the selling price here made every margin in the ledger zero.
          const unitCost = product.purchasePrice ?? 0;
          const cogs = unitCost * item.quantity;
          if (cogs > 0) {
            lines.push({
              accountId: mapping.costOfGoodsAccountId!,
              description: `تكلفة مبيعات ${item.description}`,
              debit: cogs,
              credit: 0,
              ...(product.costCenterId ? { costCenterId: product.costCenterId } : {}),
            });
            lines.push({
              accountId: mapping.inventoryAccountId!,
              description: `تخفيض مخزون ${item.description}`,
              debit: 0,
              credit: cogs,
              ...(product.costCenterId ? { costCenterId: product.costCenterId } : {}),
            });
          }
        }
      }
    }

    return lines;
  }

  private buildBillLines(bill: any, mapping: any): any[] {
    const lines = [];

    // Expense lines carry the net of each line: the item total already includes
    // its tax, so debiting the total and crediting the tax again would count the
    // tax twice and leave the entry unbalanced.
    for (const item of bill.items) {
      const gross = item.quantity * item.unitPrice;
      const discount = (gross * (item.discount ?? 0)) / 100;
      const tax = ((gross - discount) * (item.taxRate ?? 0)) / 100;
      const net = item.total - Math.round(tax);
      lines.push({
        accountId: mapping.expenseAccountId!,
        description: item.description,
        debit: net,
        credit: 0,
        costCenterId: item.costCenterId ?? undefined,
      });
    }

    // Input VAT on a purchase is a debit: it reduces what the company owes on
    // its VAT account, the mirror of the credit a sales invoice makes.
    if (bill.totalTax > 0) {
      lines.push({
        accountId: mapping.vatPayable!,
        description: `ضريبة قيمة مضافة على ${bill.billNumber}`,
        debit: bill.totalTax,
        credit: 0,
      });
    }

    // Payable line: the grand total is what the vendor is owed, and it is the
    // only credit, so debits (net + tax) and credits meet exactly.
    lines.push({
      accountId: mapping.tradePayables!,
      description: `المورد ${bill.vendorName} - ${bill.billNumber}`,
      debit: 0,
      credit: bill.grandTotal,
    });

    return lines;
  }

  private async buildPaymentLines(payment: any, mapping: any, client: Prisma.TransactionClient): Promise<any[]> {
    const lines = [];

    if (payment.type === "RECEIPT") {
      // Customer payment - debit bank, credit receivable
      lines.push({
        accountId: mapping.bankAccount!,
        description: `تحصيل ${payment.paymentNumber} - ${payment.reference ?? ""}`,
        debit: payment.amount,
        credit: 0,
        partnerId: payment.invoiceId ? undefined : payment.reference,
      });
      lines.push({
        accountId: mapping.receivableAccountId!,
        description: `دفعة مستلمة ${payment.paymentNumber}`,
        debit: 0,
        credit: payment.amount,
      });
    } else if (payment.type === "PAYMENT") {
      // Vendor payment - debit payable, credit bank
      lines.push({
        accountId: mapping.payableAccountId!,
        description: `دفعة مدفوعة ${payment.paymentNumber} - ${payment.reference ?? ""}`,
        debit: payment.amount,
        credit: 0,
      });
      lines.push({
        accountId: mapping.bankAccount!,
        description: `دفعة مسددة ${payment.paymentNumber}`,
        debit: 0,
        credit: payment.amount,
      });
    } else if (payment.type === "TRANSFER") {
      // Internal transfer
      lines.push({
        accountId: mapping.bankAccount!,
        description: `تحويل صادر ${payment.paymentNumber}`,
        debit: 0,
        credit: payment.amount,
      });
      lines.push({
        accountId: mapping.bankAccount!,
        description: `تحويل وارد ${payment.paymentNumber}`,
        debit: payment.amount,
        credit: 0,
      });
    }

    // Bank fees
    if (payment.bankAccountId && payment.method !== "CASH") {
      const bankAccount = await client.bankAccount.findUnique({
        where: { id: payment.bankAccountId },
      });
      if (bankAccount && bankAccount.fees > 0) {
        lines.push({
          accountId: mapping.bankCharges!,
          description: `مصاريف بنكية ${payment.paymentNumber}`,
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
    return this.prisma.$transaction(async (tx) => {
      // Holds the same scoped row lock as edits, deletion and receipts. The
      // number, journal, balances, and document commit or roll back together.
      await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} AND "companyId" = ${companyId} FOR UPDATE`;
      const invoice = await tx.invoice.findFirst({
        where: { id: invoiceId, companyId, deletedAt: null },
        include: { items: true, customer: true },
      });
      if (!invoice) throw new NotFoundException("Invoice not found");
      const response = (entry: object, posting: object, issued: typeof invoice) => ({
        ...entry, posting, invoiceId: issued.id, invoiceNumber: issued.invoiceNumber,
        invoiceType: issued.invoiceType, taxProfile: issued.taxProfile, qrCode: issued.qrCode, zatcaQr: issued.qrCode,
        qr: issued.qrCode, qrIssuedAt: issued.qrIssuedAt, sellerName: issued.sellerName,
        sellerVatNumber: issued.sellerVatNumber, sellerAddress: issued.sellerAddress,
        sellerCrNumber: issued.sellerCrNumber, grandTotal: issued.grandTotal,
        totalTax: issued.totalTax, currency: issued.currency,
      });
      const include = { items: { include: { account: true } }, journal: true } as const;
      if (invoice.status === "CANCELLED") throw new BadRequestException("مينفعش ترحيل فاتورة ملغاة.");
      if (invoice.journalEntryId) {
        const existing = await tx.journalEntry.findFirst({ where: { id: invoice.journalEntryId, companyId, status: "POSTED" }, include });
        if (!existing) throw new BadRequestException("قيد الفاتورة غير موجود أو غير مرحّل. راجع الفاتورة قبل إعادة المحاولة.");
        return response(existing, { alreadyPosted: true }, invoice);
      }
      if (!["DRAFT", "PENDING", "SENT"].includes(invoice.status)) {
        throw new BadRequestException("حالة الفاتورة لا تسمح بالترحيل.");
      }

      // A posted receivable belongs to a customer. A name typed on the document
      // is not a key: the amount would sit in receivables with nobody to collect
      // it from, and it never appears on any customer statement.
      if (!invoice.customerId) {
        throw new BadRequestException({
          message: "الفاتورة مش مربوطة بعميل. اربطها بعميل قبل الترحيل.",
          code: "INVOICE_CUSTOMER_REQUIRED",
          field: "customerId",
        });
      }

      // A tax invoice without the seller's registration is not a tax invoice:
      // ZATCA reads the VAT number and the registration straight off the QR, so
      // the document is refused here rather than printed with a blank identity.
      await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${companyId} AND "deletedAt" IS NULL FOR SHARE`;
      const company = await tx.company.findFirst({
        where: { id: companyId, deletedAt: null },
        select: {
          name: true,
          nameAr: true,
          address: true,
          vatNumber: true,
          commercialRegister: true,
          taxProfile: true,
        },
      });
      if (!company) throw new NotFoundException("Company not found");
      if (!company.taxProfile) throw new BadRequestException("اختار نوع الفاتورة من إعدادات الشركة قبل الترحيل.");
      const isSaudi = company.taxProfile === "SA_ZATCA_PHASE1";
      const sellerName = (company.nameAr?.trim() || company.name?.trim() || "").trim();
      let sellerVatNumber = company.vatNumber?.trim() || null;
      let sellerCrNumber = company.commercialRegister?.trim() || null;
      const sellerAddress = company.address?.trim() || null;
      if (isSaudi) {
        try {
          sellerVatNumber = assertSaudiVatNumber(sellerVatNumber);
          sellerCrNumber = assertSellerRegistration(sellerCrNumber);
        } catch {
          throw new BadRequestException("الفاتورة الضريبية السعودية تحتاج رقم ضريبي سعودي صحيح وسجل تجاري أو رخصة بلدية قبل الترحيل.");
        }
        if (!sellerAddress) throw new BadRequestException("سجّل عنوان الشركة قبل ترحيل فاتورة ضريبية سعودية.");
      }
      const customerVatNumber = invoice.customer?.taxNumber?.trim() || "";
      const requestedType = (invoice.invoiceType ?? "").trim().toUpperCase();
      if (isSaudi && requestedType === "STANDARD" && !customerVatNumber) {
        throw new BadRequestException("الفاتورة الضريبية العادية تحتاج الرقم الضريبي للمشتري.");
      }
      const invoiceType = isSaudi ? (customerVatNumber ? "STANDARD" : "SIMPLIFIED") : null;

      const defaultAccounts = await this.getDefaultAccounts(companyId, tx);
      const mapping = { ...defaultAccounts, ...customMapping };
      const required = ["salesRevenue", "tradeReceivables"];
      if ((invoice.totalTax ?? 0) > 0) required.push("vatPayable");
      if ((invoice.totalDiscount ?? 0) > 0) required.push("salesDiscounts");
      await this.assertMapping(companyId, mapping, required, `invoice ${invoice.invoiceNumber ?? invoice.id}`);

      const lines = await this.buildInvoiceLines(invoice, mapping, tx);

      const journal = await tx.journal.findFirst({
        where: { companyId, code: "SAL" },
      });
      if (!journal) throw new BadRequestException("Sales journal not configured");

      const entry = await this.accountingEngine.createDraft(companyId, actorId, {
        journalId: journal.id,
        date: invoice.issueDate,
        reference: invoice.invoiceNumber ?? invoice.id,
        notes: `ترحيل تلقائي من فاتورة ${invoice.invoiceNumber ?? invoice.id}`,
        lines,
        currency: invoice.currency,
        sourceType: "invoice",
        sourceId: invoice.id,
      }, tx);

      // engine signature is (companyId, actorId, entryId): the actor is the user
      // who posted, and it used to be the entry id, which broke postedById
      const posting = await this.accountingEngine.post(companyId, actorId, entry.id, {}, tx);

      // The number is assigned here, at issue, not when the draft was saved, and
      // it is allocated in the same transaction that writes it: a failure rolls
      // the sequence back, so the register never shows a gap.
      const number = await DocumentSequencesService.nextNumber(tx, companyId, `invoice:${invoice.issueDate.getUTCFullYear()}`);
      // the QR is made from the stored row at the moment the invoice becomes a
      // document: the seller identity, the total with VAT and the VAT total the
      // ledger will carry, never a value a screen computed
      const qrIssuedAt = isSaudi ? new Date() : null;
      const qrCode = qrIssuedAt && sellerVatNumber ? encodeZatcaQr({
        sellerName,
        vatNumber: sellerVatNumber,
        issuedAt: qrIssuedAt,
        totalWithVat: invoice.grandTotal,
        vatTotal: invoice.totalTax ?? 0,
      }) : null;
      const issued = await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          journalEntryId: entry.id,
          status: "POSTED",
          invoiceNumber: number,
          invoiceType,
          taxProfile: company.taxProfile,
          qrCode,
          qrIssuedAt,
          sellerName,
          sellerVatNumber,
          sellerAddress,
          sellerCrNumber,
        },
        include: { items: true, customer: true },
      });

      const posted = await tx.journalEntry.findUnique({ where: { id: entry.id }, include });
      return response(posted ?? entry, posting, issued);
    }, { maxWait: 10000, timeout: 20000 });
  }

  /**
   * A credit note reduces what the customer owes, so it has to move the ledger
   * the same way the invoice moved it - in reverse: revenue down, VAT down,
   * receivables down. The entry is posted before the status changes, so a
   * failure leaves the note in DRAFT with no entry behind it.
   */
  async postCreditNote(
    companyId: string,
    actorId: string,
    creditNoteId: string,
    customMapping?: Record<string, string | undefined>,
  ) {
    const creditNote = await this.prisma.creditNote.findFirst({
      where: { id: creditNoteId, companyId, deletedAt: null },
      include: { items: true },
    });
    if (!creditNote) throw new NotFoundException("Credit note not found");
    if (creditNote.status === "CANCELLED") {
      throw new BadRequestException("Cannot post a cancelled credit note");
    }
    if (creditNote.status !== "DRAFT") {
      throw new BadRequestException("Only draft credit notes can be posted");
    }
    if (creditNote.journalEntryId) {
      throw new BadRequestException("Credit note already posted");
    }

    const defaultAccounts = await this.getDefaultAccounts(companyId);
    const mapping: Record<string, string | undefined> = { ...defaultAccounts, ...customMapping };
    // a chart with no dedicated returns account debits sales revenue directly,
    // which is how the note was described: 4101 debit / 1201 credit
    if (!mapping.salesReturns) mapping.salesReturns = mapping.salesRevenue;
    const required = ["salesReturns", "tradeReceivables"];
    if ((creditNote.totalTax ?? 0) > 0) required.push("vatPayable");
    await this.assertMapping(companyId, mapping, required, `credit note ${creditNote.creditNoteNumber}`);

    const netRevenue = creditNote.subTotal - creditNote.totalDiscount;
    const lines: any[] = [];
    if (netRevenue > 0) {
      lines.push({
        accountId: mapping.salesReturns,
        description: `إشعار دائن ${creditNote.creditNoteNumber} - مرتجع مبيعات`,
        debit: netRevenue,
        credit: 0,
      });
    }
    if ((creditNote.totalTax ?? 0) > 0) {
      lines.push({
        accountId: mapping.vatPayable,
        description: `إشعار دائن ${creditNote.creditNoteNumber} - ضريبة قيمة مضافة`,
        debit: creditNote.totalTax,
        credit: 0,
      });
    }
    lines.push({
      accountId: mapping.tradeReceivables,
      description: `إشعار دائن ${creditNote.creditNoteNumber} - العميل ${creditNote.customerName ?? ""}`.trim(),
      debit: 0,
      credit: creditNote.grandTotal,
    });

    const journal = await this.prisma.journal.findFirst({ where: { companyId, code: "SAL" } });
    if (!journal) throw new BadRequestException("Sales journal not configured");

    const entry = await this.accountingEngine.createDraft(companyId, actorId, {
      journalId: journal.id,
      date: creditNote.issueDate,
      reference: creditNote.creditNoteNumber,
      notes: `ترحيل تلقائي من إشعار دائن ${creditNote.creditNoteNumber}`,
      lines,
      currency: creditNote.currency,
      sourceType: "credit_note",
      sourceId: creditNote.id,
    });

    try {
      await this.accountingEngine.post(companyId, actorId, entry.id);
    } catch (error) {
      // the draft must not outlive the failure; the note stays DRAFT
      await this.prisma.journalEntry.delete({ where: { id: entry.id } }).catch(() => undefined);
      throw error;
    }

    await this.prisma.creditNote.update({
      where: { id: creditNoteId },
      data: { journalEntryId: entry.id, status: "ISSUED" },
    });

    const posted = await this.prisma.journalEntry.findUnique({
      where: { id: entry.id },
      include: { items: { include: { account: true } }, journal: true },
    });
    return posted ?? entry;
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

    if (!bill.items || bill.items.length === 0) {
      throw new BadRequestException(
        `Bill ${bill.billNumber} has no line items, so there is nothing to post`,
      );
    }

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
      notes: `ترحيل تلقائي من فاتورة مشتريات ${bill.billNumber}`,
      lines,
      currency: bill.currency,
      sourceType: "bill",
      sourceId: bill.id,
    });

    // engine signature is (companyId, actorId, entryId): the actor is the user
    // who posted, and it used to be the entry id, which broke postedById
    const posting = await this.accountingEngine.post(companyId, actorId, entry.id);

    await this.prisma.bill.update({
      where: { id: billId },
      data: { journalEntryId: entry.id, status: "POSTED" },
    });

    // the caller needs the state after posting: `entry` is the draft snapshot
    // taken before it, with status DRAFT and postedAt null
    const posted = await this.prisma.journalEntry.findUnique({
      where: { id: entry.id },
      include: { items: { include: { account: true } }, journal: true },
    });

    return { ...(posted ?? entry), posting };
  }

  async postPayment(
    companyId: string,
    actorId: string,
    paymentId: string,
    customMapping?: Partial<PaymentAccountingMapping>,
    client?: Prisma.TransactionClient,
  ): Promise<any> {
    if (!client) return this.prisma.$transaction((tx) => this.postPayment(companyId, actorId, paymentId, customMapping, tx), { timeout: 15000 });
    await client.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentId} AND "companyId" = ${companyId} FOR UPDATE`;
    const payment = await client.payment.findFirst({
      where: { id: paymentId, companyId },
    });
    if (!payment) throw new NotFoundException("Payment not found");
    if (payment.journalEntryId) throw new BadRequestException("Payment already posted");

    const defaultAccounts = await this.getDefaultAccounts(companyId, client);
    const mapping = { ...defaultAccounts, ...customMapping };

    const lines = await this.buildPaymentLines(payment, mapping, client);

    const journal = await client.journal.findFirst({
      where: { companyId, code: "BNK" },
    });
    if (!journal) throw new BadRequestException("Bank journal not configured");

    const entry = await this.accountingEngine.createDraft(companyId, actorId, {
      journalId: journal.id,
      date: payment.paidAt,
      reference: payment.paymentNumber,
      notes: `ترحيل تلقائي من دفعة ${payment.paymentNumber}`,
      lines,
      currency: payment.currency,
      sourceType: "payment",
      sourceId: payment.id,
    }, client);

    // engine signature is (companyId, actorId, entryId): the actor is the user
    // who posted, and it used to be the entry id, which broke postedById
    const posting = await this.accountingEngine.post(companyId, actorId, entry.id, {}, client);

    await client.payment.update({
      where: { id: paymentId },
      data: { journalEntryId: entry.id, status: "POSTED" },
    });

    // the caller needs the state after posting: `entry` is the draft snapshot
    // taken before it, with status DRAFT and postedAt null
    const posted = await client.journalEntry.findUnique({
      where: { id: entry.id },
      include: { items: { include: { account: true } }, journal: true },
    });

    return { ...(posted ?? entry), posting };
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
    if (voucher.journalEntryId) {
      // posting twice returns the entry the voucher already carries
      const existing = await this.prisma.journalEntry.findUnique({
        where: { id: voucher.journalEntryId },
        include: { items: { include: { account: true } }, journal: true },
      });
      if (existing) return { ...existing, posting: { alreadyPosted: true } };
    }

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
      notes: `ترحيل تلقائي من سند ${voucher.voucherNumber}`,
      lines,
      sourceType: "voucher",
      sourceId: voucher.id,
    });

    // engine signature is (companyId, actorId, entryId): the actor is the user
    // who posted, and it used to be the entry id, which broke postedById
    const posting = await this.accountingEngine.post(companyId, actorId, entry.id);

    await this.prisma.voucher.update({
      where: { id: voucherId },
      data: { journalEntryId: entry.id },
    });

    // the caller needs the state after posting: `entry` is the draft snapshot
    // taken before it, with status DRAFT and postedAt null
    const posted = await this.prisma.journalEntry.findUnique({
      where: { id: entry.id },
      include: { items: { include: { account: true } }, journal: true },
    });

    return { ...(posted ?? entry), posting };
  }
}