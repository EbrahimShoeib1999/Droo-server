import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { calcInvoice } from "./calc.engine.js";
import { assertTenantRefs } from "../common/tenant-refs.js";

export class CreateInvoiceDto {
  companyId!: string;
  /** Absent on a draft: the number is assigned when the invoice is issued. */
  invoiceNumber?: string;
  status?: string;
  customerId?: string;
  customerName?: string;
  issueDate?: Date;
  dueDate?: Date;
  subTotal?: number;
  totalTax?: number;
  totalDiscount?: number;
  grandTotal?: number;
  currency?: string;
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
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * A draft carries no number. A placeholder a screen sends ("DRAFT", "مسودة")
   * is not a number either: it would poison search, sorting and the tax record.
   */
  private numberOrNull(value: string | undefined | null, status: string): string | null {
    const cleaned = (value ?? "").trim();
    const placeholders = new Set(["", "draft", "tbd", "n/a", "new", "مسودة"]);
    if (placeholders.has(cleaned.toLowerCase())) return null;
    if (status === "DRAFT") return cleaned.length > 0 ? cleaned : null;
    return cleaned.length > 0 ? cleaned : null;
  }

  /** Minimal, non-secret invoice snapshot recorded in audit before/after payloads. */
  private invoiceSnapshot(invoice: any) {
    return {
      invoiceNumber: invoice.invoiceNumber,
      status: invoice.status,
      grandTotal: invoice.grandTotal,
      customerId: invoice.customerId,
    };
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

    if (data.customerId) {
      const customer = await this.prisma.customer.findUnique({
        where: { id: data.customerId, companyId: data.companyId },
      });
      if (!customer || customer.deletedAt) {
        throw new NotFoundException("Customer not found");
      }
    }

    // Parse date fields that arrive as ISO strings from JSON request bodies
    const parsedIssueDate = data.issueDate ? new Date(data.issueDate) : undefined;
    const parsedDueDate = data.dueDate ? new Date(data.dueDate) : undefined;

    // Central calc engine is the single source of truth for item + invoice math.
    const calc = calcInvoice(items);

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
    await assertTenantRefs(data.companyId, [
      ...items.map((item: any, index: number) => ({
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
          invoiceNumber: this.numberOrNull(data.invoiceNumber, (data.status as any) ?? "DRAFT"),
          status: (data.status as any) ?? "DRAFT",
          customerId: data.customerId ?? null,
          customerName: data.customerName ?? null,
          issueDate: parsedIssueDate ?? new Date(),
          dueDate: parsedDueDate ?? new Date(),
          subTotal: calc.subTotal,
          totalTax: calc.totalTax,
          totalDiscount: calc.totalDiscount,
          grandTotal: calc.grandTotal,
          amountPaid: 0,
          currency: data.currency ?? "SAR",
          notes: data.notes ?? null,
          termsAndConditions: data.termsAndConditions ?? null,
          items: {
            create: items.map((item, i) => ({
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
          title: `New invoice ${invoice.invoiceNumber}`,
          message: `Invoice ${invoice.invoiceNumber} was issued for ${((invoice.grandTotal ?? 0) / 100).toFixed(2)} ${invoice.currency ?? ""}.`.trim(),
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

  async findAll(companyId: string) {
    return this.prisma.invoice.findMany({
      where: { companyId, deletedAt: null },
      include: { items: true, customer: true, payments: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async findOne(id: string, companyId: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, companyId },
      include: { items: true, customer: true, payments: true },
    });
    if (!invoice || invoice.deletedAt) {
      throw new NotFoundException("Invoice not found");
    }
    return invoice;
  }

  async update(id: string, data: Partial<CreateInvoiceDto>, companyId: string, actorId?: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!invoice || invoice.deletedAt) {
      throw new NotFoundException("Invoice not found");
    }

    // Totals are DERIVED from items via the central calc engine; client-supplied
    // subTotal/totalTax/totalDiscount/grandTotal are ignored on update.
    const calc = calcInvoice(
      invoice.items.map((it) => ({
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        taxRate: it.taxRate,
        discount: it.discount,
      })),
    );

    const before = this.invoiceSnapshot(invoice);
    const updated = await this.prisma.invoice.update({
      where: { id },
      data: {
        ...(data.invoiceNumber !== undefined && { invoiceNumber: data.invoiceNumber }),
        ...(data.status !== undefined && { status: data.status as any }),
        ...(data.customerId !== undefined && { customerId: data.customerId }),
        ...(data.customerName !== undefined && { customerName: data.customerName }),
        ...(data.issueDate !== undefined && { issueDate: new Date(data.issueDate) }),
        ...(data.dueDate !== undefined && { dueDate: new Date(data.dueDate) }),
        subTotal: calc.subTotal,
        totalTax: calc.totalTax,
        totalDiscount: calc.totalDiscount,
        grandTotal: calc.grandTotal,
        ...(data.currency !== undefined && { currency: data.currency }),
        ...(data.notes !== undefined && { notes: data.notes }),
        ...(data.termsAndConditions !== undefined && { termsAndConditions: data.termsAndConditions }),
      },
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

    const removed = await this.prisma.invoice.update({
      where: { id },
      data: { deletedAt: new Date() },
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
