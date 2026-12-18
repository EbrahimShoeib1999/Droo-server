import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AccountingEngineService } from "./accounting-engine.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { calcInvoice } from "./calc.engine.js";
import { assertTenantRefs } from "../common/tenant-refs.js";
import { decodeZatcaQr, verifyZatcaQr, type ZatcaQrInput, type ZatcaQrTag } from "./zatca-qr.js";
import { resolveCompanyCurrency } from "./company-currency.js";

export class CreateInvoiceDto {
  companyId!: string;
  requestApproval?: boolean;
  status?: "DRAFT" | "PENDING" | "CANCELLED";
  customerId?: string;
  customerName?: string;
  issueDate?: Date;
  dueDate?: Date;
  subTotal?: number;
  totalTax?: number;
  totalDiscount?: number;
  invoiceDiscount?: number;
  items?: CreateInvoiceItemDto[];
  grandTotal?: number;
  currency?: string;
  /** STANDARD (buyer has a VAT number) or SIMPLIFIED (buyer does not). */
  invoiceType?: string;
  notes?: string;
  termsAndConditions?: string;
}

export class CreateInvoiceItemDto {
  description!: string;
  quantity!: number;
  unitPrice!: number;
  taxRate?: number;
  discount?: number;
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountingEngine: AccountingEngineService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Minimal, non-secret invoice snapshot recorded in audit before/after payloads. */
  private invoiceSnapshot(invoice: any) {
    return {
      invoiceNumber: invoice.invoiceNumber,
      status: invoice.status,
      grandTotal: invoice.grandTotal,
      customerId: invoice.customerId,
    };
  }

  private calculate(items: CreateInvoiceItemDto[], discount: number) {
    const cap = 2147483647;
    if (!Number.isInteger(discount) || discount < 0 || discount > cap) {
      throw new BadRequestException("خصم الفاتورة خارج النطاق المسموح.");
    }
    for (const [index, item] of items.entries()) {
      const rate = item?.taxRate ?? 0;
      if (!item || typeof item.description !== "string" || !item.description.trim() ||
          !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > cap ||
          !Number.isInteger(item.unitPrice) || item.unitPrice < 0 || item.unitPrice > cap ||
          !Number.isInteger(item.discount ?? 0) || (item.discount ?? 0) < 0 || (item.discount ?? 0) > cap ||
          !Number.isInteger(rate) || rate < 0 || rate > 100 || item.quantity * item.unitPrice > cap) {
        throw new BadRequestException(`راجع الوصف والكمية والسعر والخصم والضريبة في البند ${index + 1}.`);
      }
    }
    const result = calcInvoice(items, discount);
    if ([result.subTotal, result.totalTax, result.totalDiscount, result.grandTotal].some((n) => n > cap)) {
      throw new BadRequestException("إجمالي الفاتورة يتجاوز الحد المسموح.");
    }
    return result;
  }

  async create(data: CreateInvoiceDto, items: CreateInvoiceItemDto[], requestingUserCompanyId: string, actorId?: string) {
    // The user can only create invoices in their own company
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create an invoice in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const currency = company.defaultCurrency?.trim().toUpperCase() || await resolveCompanyCurrency(this.prisma, company.id);
    if (data.currency && data.currency.trim().toUpperCase() !== currency) {
      throw new BadRequestException("عملة الفاتورة لازم تطابق عملة الشركة. الفواتير بالعملة الأجنبية غير متاحة حاليًا.");
    }

    let customerTaxNumber: string | null = null;
    if (data.customerId) {
      const customer = await this.prisma.customer.findUnique({
        where: { id: data.customerId, companyId: data.companyId },
      });
      if (!customer || customer.deletedAt) {
        throw new NotFoundException("Customer not found");
      }
      customerTaxNumber = (customer.taxNumber ?? "").trim() || null;
    }

    // A standard tax invoice carries the buyer's VAT number. Asking for one for
    // a buyer who has none is refused at the door, so the mistake is caught
    // before a number is spent and a journal entry is written.
    const requestedType = (data.invoiceType ?? "").trim().toUpperCase() || null;
    if (company.taxProfile === "SA_ZATCA_PHASE1" && requestedType === "STANDARD" && !customerTaxNumber) {
      throw new BadRequestException(
        "A standard tax invoice needs the buyer's VAT number; issue a simplified tax invoice instead",
      );
    }

    // A company that has set a default VAT rate gets it on a line that does not
    // name one: the buyer's screen sends the rate it showed, not the tax law.
    const defaultTaxRate = await this.prisma.taxRate.findFirst({
      where: { companyId: data.companyId, isDefault: true, isActive: true },
      select: { rate: true },
    });
    const defaultRatePercent = defaultTaxRate ? defaultTaxRate.rate / 10000 : 0;
    // productId rides along so the line keeps its product: posting computes cost
    // of goods from it, and dropping it here made every margin zero.
    const pricedItems = items.map((item) => ({
      ...item,
      productId: (item as { productId?: string | null }).productId ?? null,
      taxRate: item.taxRate ?? defaultRatePercent,
    }));

    // Parse date fields that arrive as ISO strings from JSON request bodies
    const parsedIssueDate = data.issueDate ? new Date(data.issueDate) : undefined;
    const parsedDueDate = data.dueDate ? new Date(data.dueDate) : undefined;

    // Central calc engine is the single source of truth for item + invoice math.
    const calc = this.calculate(pricedItems, data.invoiceDiscount ?? 0);

    // Enforce financial invariants: client-supplied totals must match the
    // engine's computed values (no silent acceptance of arbitrary totals).
    const clientSubTotal = data.subTotal ?? calc.subTotal;
    if (clientSubTotal !== calc.subTotal) {
      throw new BadRequestException(
        `subTotal (${clientSubTotal}) does not match calculated subtotal (${calc.subTotal})`,
      );
    }
    if (data.totalTax !== undefined && data.totalTax !== calc.totalTax) {
      throw new BadRequestException(
        `totalTax (${data.totalTax}) does not match calculated tax (${calc.totalTax})`,
      );
    }
    if (data.totalDiscount !== undefined && data.totalDiscount !== calc.totalDiscount) {
      throw new BadRequestException(
        `totalDiscount (${data.totalDiscount}) does not match calculated discount (${calc.totalDiscount})`,
      );
    }
    // A receivable without a customer is money nobody can collect: it never
    // shows on a statement, and it inflates receivables with no owner. A typed
    // name is not a key.
    if (!data.customerId) {
      throw new BadRequestException({
        message: "الفاتورة لازم تكون مربوطة بعميل. اختار عميل قبل الحفظ.",
        code: "INVOICE_CUSTOMER_REQUIRED",
        field: "customerId",
      });
    }

    await assertTenantRefs(data.companyId, [
      ...pricedItems.map((item: any, index: number) => ({
        value: item.productId,
        model: this.prisma.product,
        label: `product on line ${index + 1}`,
      })),
    ]);

    const clientGrandTotal = data.grandTotal ?? calc.grandTotal;
    if (clientGrandTotal !== calc.grandTotal) {
      throw new BadRequestException(
        `grandTotal (${clientGrandTotal}) does not match calculated grand total (${calc.grandTotal})`,
      );
    }

    try {
      const invoice = await this.prisma.invoice.create({
        data: {
          companyId: data.companyId,
          invoiceNumber: null,
          status: data.requestApproval ? "PENDING" : "DRAFT",
          customerId: data.customerId ?? null,
          customerName: data.customerName ?? null,
          issueDate: parsedIssueDate ?? new Date(),
          dueDate: parsedDueDate ?? new Date(),
          subTotal: calc.subTotal,
          totalTax: calc.totalTax,
          totalDiscount: calc.totalDiscount,
          invoiceDiscount: calc.invoiceDiscount,
          grandTotal: calc.grandTotal,
          amountPaid: 0,
          currency,
          invoiceType: company.taxProfile === "SA_ZATCA_PHASE1" ? requestedType ?? (customerTaxNumber ? "STANDARD" : "SIMPLIFIED") : null,
          notes: data.notes ?? null,
          termsAndConditions: data.termsAndConditions ?? null,
          items: {
            create: pricedItems.map((item, i) => ({
              // The line's product travels with the line: cost of goods is
              // computed from it at posting, so dropping it here silently turned
              // every margin into zero.
              productId: item.productId ?? null,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              taxRate: item.taxRate ?? 0,
              discount: calc.items[i].lineDiscount,
              total: calc.items[i].lineTotal,
            })),
          },
        },
        include: { items: true, customer: true, payments: true },
      });
      await this.audit.log({
        companyId: data.companyId,
        actorUserId: actorId ?? "system",
        action: "INVOICE_CREATED",
        resourceType: "Invoice",
        resourceId: invoice.id,
        after: {
          invoiceNumber: invoice.invoiceNumber,
          status: invoice.status,
          grandTotal: invoice.grandTotal,
          customerId: invoice.customerId,
        },
      });
      // a real event the company's admins hear about: the invoice exists
      await this.notifications
        .notifyCompanyAdmins({
          companyId: invoice.companyId,
          // the screen translates from type + params; the text is the fallback
          type: "invoice_created",
          titleKey: "notifications.invoice_created.title",
          bodyKey: "notifications.invoice_created.body",
          title: "تم حفظ فاتورة جديدة",
          message: "تم حفظ فاتورة جديدة ولم تُرحّل بعد.",
          params: {
            invoiceId: invoice.id,
            number: invoice.invoiceNumber,
            amount: invoice.grandTotal,
            currency: invoice.currency ?? null,
            customerName: invoice.customerName ?? null,
          },
          link: `/finance/invoices/${invoice.id}`,
          excludeUserId: actorId,
        })
        .catch(() => undefined);
      return invoice;
    } catch (error: any) {
      if (error?.code === "P2002" || error?.message?.includes("Unique constraint")) {
        throw new BadRequestException("Invoice number already exists");
      }
      throw error;
    }
  }

  /**
   * Cancelling an invoice is an accounting event, not a status edit.
   *
   * A draft that was never issued is simply cancelled. An issued invoice has a
   * posted entry behind it, so cancelling writes the reversing entry in the same
   * transaction and only then flips the status: the ledger can never hold an
   * invoice's revenue with no way back, and a failure leaves the invoice exactly
   * as it was. An invoice that already received money is refused - the receipts
   * have to be reversed first, because cancelling it would strand the cash.
   */
  async cancel(
    id: string,
    companyId: string,
    actorId: string,
    reason: string,
    reversalDate?: Date,
  ) {
    const cleanReason = (reason ?? "").trim();
    if (cleanReason.length < 3) {
      throw new BadRequestException("اكتب سبب الإلغاء (٣ أحرف على الأقل).");
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
      const invoice = await tx.invoice.findFirst({
        where: { id, companyId, deletedAt: null },
        include: { items: true },
      });
      if (!invoice) throw new NotFoundException("Invoice not found");
      if (invoice.status === "CANCELLED") {
        throw new BadRequestException("الفاتورة ملغاة بالفعل.");
      }

      const receipts = await tx.payment.aggregate({
        where: { invoiceId: id, type: "RECEIPT", status: { not: "CANCELLED" } },
        _sum: { amount: true },
      });
      const legacy = await tx.invoicePayment.aggregate({
        where: { invoiceId: id },
        _sum: { amount: true },
      });
      const paid = (receipts._sum.amount ?? 0) + (legacy._sum.amount ?? 0);
      if (paid > 0 || invoice.amountPaid > 0) {
        throw new BadRequestException(
          "الفاتورة عليها تحصيل. اعكس الدفعات الأول، وبعدين الغِ الفاتورة.",
        );
      }

      let reversalId: string | null = null;
      if (invoice.journalEntryId) {
        const reversal = await this.accountingEngine.reverse(
          companyId,
          actorId,
          invoice.journalEntryId,
          `إلغاء الفاتورة ${invoice.invoiceNumber ?? invoice.id}: ${cleanReason}`,
          reversalDate ?? new Date(),
          tx,
        );
        reversalId = reversal.id;
      }

      const cancelled = await tx.invoice.update({
        where: { id },
        data: {
          status: "CANCELLED",
          reversedAt: new Date(),
          reversalJournalEntryId: reversalId,
          cancelReason: cleanReason,
        },
        include: { items: true },
      });

      await this.audit.record(companyId, actorId, {
        action: "INVOICE_CANCELLED",
        resourceType: "Invoice",
        resourceId: id,
        before: { status: invoice.status, grandTotal: invoice.grandTotal },
        after: {
          status: cancelled.status,
          reason: cleanReason,
          reversalJournalEntryId: reversalId,
        },
      }, tx);

      return cancelled;
    }, { maxWait: 10000, timeout: 20000 });
  }

  /**
   * Recompute an invoice's amountPaid as SUM(payments.amount). Never accept a
   * client-provided amountPaid. Runs on the supplied tx client when given so
   * it participates in the caller's transaction.
   */
  async recomputeAmountPaid(invoiceId: string, tx?: any): Promise<number> {
    const client = tx ?? this.prisma;
    // receipts are Payment rows since the two money paths were unified; legacy
    // InvoicePayment rows still count so old databases keep their totals
    const [legacy, receipts] = await Promise.all([
      client.invoicePayment.aggregate({ where: { invoiceId }, _sum: { amount: true } }),
      client.payment.aggregate({ where: { invoiceId, type: "RECEIPT" }, _sum: { amount: true } }),
    ]);
    const amountPaid = (legacy._sum.amount ?? 0) + (receipts._sum.amount ?? 0);
    await client.invoice.update({
      where: { id: invoiceId },
      data: { amountPaid },
    });
    return amountPaid;
  }

  /**
   * What the QR on an issued invoice says, decoded, next to the invoice it was
   * made from. `verified` re-generates the code from the stored row: true means
   * the paper and the record still agree.
   */
  async qr(id: string, companyId: string): Promise<{
    invoiceId: string;
    invoiceNumber: string | null;
    invoiceType: string | null;
    taxProfile: string | null;
    status: string;
    qrCode: string;
    qrIssuedAt: string | null;
    sellerName: string | null;
    sellerVatNumber: string | null;
    sellerAddress: string | null;
    sellerCrNumber: string | null;
    tags: (ZatcaQrTag & { name: string })[];
    verified: boolean;
  }> {
    const invoice = await this.prisma.invoice.findFirst({ where: { id, companyId } });
    if (!invoice || invoice.deletedAt) {
      throw new NotFoundException("Invoice not found");
    }
    if (invoice.taxProfile === "GENERIC") throw new NotFoundException("الفاتورة التجارية الداخلية لا تحمل رمز ضريبي.");
    if (!invoice.qrCode || !invoice.qrIssuedAt || !invoice.sellerName || !invoice.sellerVatNumber) {
      throw new BadRequestException("This invoice has no QR yet: it is issued when the invoice is posted");
    }
    const input: ZatcaQrInput = {
      sellerName: invoice.sellerName,
      vatNumber: invoice.sellerVatNumber,
      issuedAt: invoice.qrIssuedAt,
      totalWithVat: invoice.grandTotal,
      vatTotal: invoice.totalTax ?? 0,
    };
    const names: Record<number, string> = {
      1: "sellerName",
      2: "vatNumber",
      3: "timestamp",
      4: "totalWithVat",
      5: "vatTotal",
    };
    const { valid, tags } = verifyZatcaQr(invoice.qrCode, input);
    return {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      invoiceType: invoice.invoiceType,
      taxProfile: invoice.taxProfile,
      status: invoice.status,
      qrCode: invoice.qrCode,
      qrIssuedAt: invoice.qrIssuedAt.toISOString(),
      sellerName: invoice.sellerName,
      sellerVatNumber: invoice.sellerVatNumber,
      sellerAddress: invoice.sellerAddress,
      sellerCrNumber: invoice.sellerCrNumber,
      tags: tags.map((t) => ({ ...t, name: names[t.tag] ?? `tag${t.tag}` })),
      verified: valid,
    };
  }

  async findAll(companyId: string) {
    return this.prisma.invoice.findMany({
      where: { companyId, deletedAt: null },
      include: { items: true, customer: true, payments: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async findOne(id: string, companyId: string) {
    // A link to an invoice may carry either the row id or the number printed on
    // the paper; both resolve to the same invoice inside the company.
    const invoice = await this.prisma.invoice.findFirst({
      where: { companyId, OR: [{ id }, { invoiceNumber: id }] },
      include: { items: true, customer: true, payments: true },
    });
    if (!invoice || invoice.deletedAt) {
      throw new NotFoundException("Invoice not found");
    }
    // An issued invoice carries the seller identity it was made from; a draft
    // shows the company's current one so the screen can render the document it
    // is about to issue. Either way the seller fields come from the company row,
    // never from the screen, so the paper and the QR cannot disagree.
    if (invoice.journalEntryId || invoice.qrCode) return invoice;
    const company = await this.prisma.company.findFirst({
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
    if (!company) return invoice;
    return {
      ...invoice,
      taxProfile: company.taxProfile,
      sellerName: invoice.sellerName ?? (company.nameAr?.trim() || company.name),
      sellerVatNumber: invoice.sellerVatNumber ?? company.vatNumber,
      sellerAddress: invoice.sellerAddress ?? company.address,
      sellerCrNumber: invoice.sellerCrNumber ?? company.commercialRegister,
    };
  }

  async update(
    id: string,
    data: Partial<CreateInvoiceDto> & { shareToken?: string; pdfUrl?: string },
    companyId: string,
    actorId?: string,
  ) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!invoice || invoice.deletedAt) {
      throw new NotFoundException("Invoice not found");
    }

    // Sharing a document is not editing it. The screen mints a public token for
    // the QR and stores the rendered PDF url; both are metadata about how the
    // invoice is handed over, so a posted invoice may receive them. Every other
    // field stays frozen once the invoice carries a journal entry.
    const shareFields = ["shareToken", "pdfUrl"];
    const touched = Object.keys(data ?? {}).filter((key) => (data as any)[key] !== undefined);
    const shareOnly = touched.length > 0 && touched.every((key) => shareFields.includes(key));
    if (shareOnly) {
      return this.prisma.invoice.update({
        where: { id, companyId },
        data: {
          ...(data.shareToken !== undefined && { shareToken: data.shareToken }),
          ...(data.pdfUrl !== undefined && { pdfUrl: data.pdfUrl }),
        },
      });
    }

    if (invoice.journalEntryId || !["DRAFT", "PENDING", "SENT"].includes(invoice.status)) {
      throw new BadRequestException("لا يمكن تعديل فاتورة مُرحّلة أو ملغاة.");
    }
    if (data.currency && data.currency.trim().toUpperCase() !== invoice.currency) {
      throw new BadRequestException("لا يمكن تغيير عملة الفاتورة.");
    }
    if (data.status !== undefined && !["DRAFT", "PENDING", "CANCELLED"].includes(data.status)) {
      throw new BadRequestException("الترحيل والسداد لهما إجراءات مستقلة.");
    }
    const items = data.items ?? invoice.items;
    const calc = this.calculate(items, data.invoiceDiscount ?? invoice.invoiceDiscount);

    const before = this.invoiceSnapshot(invoice);
    const updated = await this.prisma.invoice.update({
      where: { id, companyId, journalEntryId: null, deletedAt: null, status: { in: ["DRAFT", "PENDING", "SENT"] } },
      data: {
        ...(data.status !== undefined && { status: data.status }),
        ...(data.customerId !== undefined && { customerId: data.customerId }),
        ...(data.customerName !== undefined && { customerName: data.customerName }),
        ...(data.issueDate !== undefined && { issueDate: new Date(data.issueDate) }),
        ...(data.dueDate !== undefined && { dueDate: new Date(data.dueDate) }),
        subTotal: calc.subTotal,
        totalTax: calc.totalTax,
        totalDiscount: calc.totalDiscount,
        invoiceDiscount: calc.invoiceDiscount,
        grandTotal: calc.grandTotal,
        ...(data.notes !== undefined && { notes: data.notes }),
        ...(data.termsAndConditions !== undefined && { termsAndConditions: data.termsAndConditions }),
        ...(data.items ? { items: {
          deleteMany: {},
          create: items.map((item, index) => ({
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            taxRate: item.taxRate ?? 0,
            discount: calc.items[index].lineDiscount,
            total: calc.items[index].lineTotal,
          })),
        } } : { items: { update: invoice.items.map((item, index) => ({
          where: { id: item.id }, data: { total: calc.items[index].lineTotal },
        })) } }),
      },
      include: { items: true },
    }).catch((error: { code?: string }) => {
      if (error.code === "P2025") throw new ConflictException("اتغيّرت حالة الفاتورة. افتحها من جديد قبل التعديل.");
      throw error;
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId ?? "system",
      action: "INVOICE_UPDATED",
      resourceType: "Invoice",
      resourceId: id,
      before,
      after: this.invoiceSnapshot(updated),
    });
    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, companyId },
    });
    if (!invoice || invoice.deletedAt) {
      throw new NotFoundException("Invoice not found");
    }

    if (invoice.journalEntryId || !["DRAFT", "PENDING", "SENT"].includes(invoice.status)) {
      throw new BadRequestException("لا يمكن حذف فاتورة مُرحّلة؛ استخدم إجراء الإلغاء المحاسبي.");
    }

    const removed = await this.prisma.invoice.update({
      where: { id, companyId, journalEntryId: null, deletedAt: null, status: { in: ["DRAFT", "PENDING", "SENT"] } },
      data: { deletedAt: new Date() },
    }).catch((error: { code?: string }) => {
      if (error.code === "P2025") throw new ConflictException("اتغيّرت حالة الفاتورة. افتحها من جديد قبل الحذف.");
      throw error;
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId ?? "system",
      action: "INVOICE_DELETED",
      resourceType: "Invoice",
      resourceId: id,
      before: this.invoiceSnapshot(invoice),
    });
    return removed;
  }
}
