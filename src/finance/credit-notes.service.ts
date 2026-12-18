import { resolveCompanyCurrency } from "./company-currency.js";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { DocumentAccountingService } from "./document-accounting.service.js";
import { Prisma, CreditNoteStatus } from "@prisma/client";
import { assertTenantRefs } from "../common/tenant-refs.js";

export class CreateCreditNoteDto {
  companyId!: string;
  creditNoteNumber!: string;
  status?: string;
  customerId?: string;
  customerName?: string;
  invoiceId?: string;
  issueDate?: Date;
  reason?: string;
  subTotal?: number;
  totalTax?: number;
  totalDiscount?: number;
  grandTotal?: number;
  currency?: string;
  notes?: string;
}

export class CreateCreditNoteItemDto {
  description!: string;
  quantity!: number;
  unitPrice!: number;
  taxRate?: number;
  discount?: number;
}

@Injectable()
export class CreditNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly documentAccounting: DocumentAccountingService,
  ) {}

  private creditNoteSnapshot(cn: any) {
    return {
      creditNoteNumber: cn.creditNoteNumber,
      status: cn.status,
      grandTotal: cn.grandTotal,
      amountApplied: cn.amountApplied,
      journalEntryId: cn.journalEntryId ?? null,
      customerId: cn.customerId,
      invoiceId: cn.invoiceId,
    };
  }

  async create(data: CreateCreditNoteDto, items: CreateCreditNoteItemDto[], requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a credit note in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    await assertTenantRefs(data.companyId, [
      { value: data.invoiceId, model: this.prisma.invoice, label: "invoice" },
    ]);

    if (data.customerId) {
      const customer = await this.prisma.customer.findUnique({
        where: { id: data.customerId, companyId: data.companyId },
      });
      if (!customer || customer.deletedAt) {
        throw new NotFoundException("Customer not found");
      }
    }

    if (data.invoiceId) {
      const invoice = await this.prisma.invoice.findUnique({
        where: { id: data.invoiceId, companyId: data.companyId },
      });
      if (!invoice) {
        throw new NotFoundException("Original invoice not found");
      }
    }

    const parsedIssueDate = data.issueDate ? new Date(data.issueDate) : new Date();

    const calc = calcCreditNote(items);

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
    const clientGrandTotal = data.grandTotal ?? calc.grandTotal;
    if (clientGrandTotal !== calc.grandTotal) {
      throw new BadRequestException(
        `grandTotal (${clientGrandTotal}) does not match calculated grand total (${calc.grandTotal})`,
      );
    }

    const creditNote = await this.prisma.creditNote.create({
      data: {
        companyId: data.companyId,
        creditNoteNumber: data.creditNoteNumber,
        status: (data.status as CreditNoteStatus) ?? "DRAFT",
        customerId: data.customerId ?? null,
        customerName: data.customerName ?? null,
        invoiceId: data.invoiceId ?? null,
        issueDate: parsedIssueDate,
        reason: data.reason ?? null,
        subTotal: calc.subTotal,
        totalTax: calc.totalTax,
        totalDiscount: calc.totalDiscount,
        grandTotal: calc.grandTotal,
        amountApplied: 0,
        currency: data.currency ?? (await resolveCompanyCurrency(this.prisma, data.companyId)),
        notes: data.notes ?? null,
        items: {
          create: items.map((item, index) => ({
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            taxRate: item.taxRate ?? 0,
            discount: item.discount ?? 0,
            total: item.quantity * item.unitPrice * (1 - (item.discount ?? 0) / 100) * (1 + (item.taxRate ?? 0) / 100),
          })),
        },
      },
      include: { items: true },
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "CREDIT_NOTE_CREATED",
      resourceType: "CreditNote",
      resourceId: creditNote.id,
      after: this.creditNoteSnapshot(creditNote),
    });

    return creditNote;
  }

  async findAll(companyId: string, filters: {
    status?: string;
    customerId?: string;
    invoiceId?: string;
    fromDate?: Date;
    toDate?: Date;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId, deletedAt: null };
    if (filters.status) where.status = filters.status;
    if (filters.customerId) where.customerId = filters.customerId;
    if (filters.invoiceId) where.invoiceId = filters.invoiceId;
    if (filters.fromDate || filters.toDate) {
      where.issueDate = {};
      if (filters.fromDate) where.issueDate.gte = filters.fromDate;
      if (filters.toDate) where.issueDate.lte = filters.toDate;
    }

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.creditNote.findMany({
        where,
        include: { items: true },
        orderBy: { issueDate: "desc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.creditNote.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async findOne(id: string, companyId: string) {
    const creditNote = await this.prisma.creditNote.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!creditNote || creditNote.deletedAt) {
      throw new NotFoundException("Credit note not found");
    }
    return creditNote;
  }

  async update(id: string, data: Partial<CreateCreditNoteDto>, companyId: string, actorId?: string) {
    const creditNote = await this.prisma.creditNote.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!creditNote || creditNote.deletedAt) {
      throw new NotFoundException("Credit note not found");
    }

    if (creditNote.status === "ISSUED" || creditNote.status === "APPLIED") {
      throw new BadRequestException("Cannot modify an issued or applied credit note");
    }

    const updateData: any = {};
    if (data.status !== undefined) updateData.status = data.status;
    if (data.customerId !== undefined) updateData.customerId = data.customerId;
    if (data.customerName !== undefined) updateData.customerName = data.customerName;
    if (data.issueDate !== undefined) updateData.issueDate = data.issueDate ? new Date(data.issueDate) : null;
    if (data.reason !== undefined) updateData.reason = data.reason;
    if (data.currency !== undefined) updateData.currency = data.currency;
    if (data.notes !== undefined) updateData.notes = data.notes;

    const updated = await this.prisma.creditNote.update({
      where: { id },
      data: updateData,
      include: { items: true },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "CREDIT_NOTE_UPDATED",
      resourceType: "CreditNote",
      resourceId: id,
      before: this.creditNoteSnapshot(creditNote),
      after: this.creditNoteSnapshot(updated),
    });

    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const creditNote = await this.prisma.creditNote.findFirst({
      where: { id, companyId },
    });
    if (!creditNote || creditNote.deletedAt) {
      throw new NotFoundException("Credit note not found");
    }

    if (creditNote.status === "ISSUED" || creditNote.status === "APPLIED") {
      throw new BadRequestException("Cannot delete an issued or applied credit note");
    }

    await this.prisma.creditNote.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "CREDIT_NOTE_DELETED",
      resourceType: "CreditNote",
      resourceId: id,
      before: this.creditNoteSnapshot(creditNote),
    });

    return { removed: true };
  }

  async postCreditNote(id: string, companyId: string, actorId: string) {
    const creditNote = await this.findOne(id, companyId);
    if (creditNote.status !== "DRAFT") {
      throw new BadRequestException("Only draft credit notes can be posted");
    }

    // posting moves revenue, VAT and receivables, so it goes through the same
    // engine the invoice used; a failure leaves the note in DRAFT
    const entry = await this.documentAccounting.postCreditNote(companyId, actorId, id);
    const posted = await this.prisma.creditNote.findFirst({ where: { id, companyId } });

    await this.audit.record(companyId, actorId, {
      action: "CREDIT_NOTE_POSTED",
      resourceType: "CreditNote",
      resourceId: id,
      before: this.creditNoteSnapshot(creditNote),
      after: {
        ...this.creditNoteSnapshot({ ...creditNote, status: "ISSUED" }),
        journalEntryId: entry?.id ?? null,
        journalNumber: entry?.journalNumber ?? null,
      },
    });

    return posted;
  }

  async applyCreditNote(id: string, companyId: string, actorId: string, invoiceId: string, amount: number) {
    const creditNote = await this.findOne(id, companyId);
    if (creditNote.status !== "ISSUED") {
      throw new BadRequestException("Only issued credit notes can be applied");
    }

    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, companyId },
    });
    if (!invoice) {
      throw new NotFoundException("Invoice not found");
    }

    const available = creditNote.grandTotal - creditNote.amountApplied;
    if (amount > available) {
      throw new BadRequestException(`Cannot apply ${amount}, only ${available} available`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedCn = await tx.creditNote.update({
        where: { id },
        data: { amountApplied: { increment: amount }, status: "APPLIED" },
      });

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          amountPaid: { increment: amount },
          status: invoice.amountPaid + amount >= invoice.grandTotal ? "PAID" : "SENT",
        },
      });

      return updatedCn;
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "CREDIT_NOTE_APPLIED",
      resourceType: "CreditNote",
      resourceId: id,
      after: { amountApplied: creditNote.amountApplied + amount },
    });

    return updated;
  }

  async cancel(id: string, companyId: string, actorId: string) {
    const creditNote = await this.findOne(id, companyId);
    if (creditNote.status === "APPLIED") {
      throw new BadRequestException("Cannot cancel an applied credit note");
    }
    if (creditNote.journalEntryId) {
      throw new BadRequestException(
        "This credit note is posted to the ledger; reverse its journal entry instead of cancelling it",
      );
    }

    const cancelled = await this.prisma.creditNote.update({
      where: { id },
      data: { status: "CANCELLED" },
    });

    await this.audit.record(companyId, actorId, {
      action: "CREDIT_NOTE_CANCELLED",
      resourceType: "CreditNote",
      resourceId: id,
      before: this.creditNoteSnapshot(creditNote),
      after: { status: "CANCELLED" },
    });

    return cancelled;
  }
}

function calcCreditNote(items: CreateCreditNoteItemDto[]) {
  let subTotal = 0;
  let totalTax = 0;
  let totalDiscount = 0;

  for (const item of items) {
    const lineSubTotal = item.quantity * item.unitPrice;
    const discountAmount = lineSubTotal * (item.discount ?? 0) / 100;
    const afterDiscount = lineSubTotal - discountAmount;
    const taxAmount = afterDiscount * (item.taxRate ?? 0) / 100;
    const lineTotal = afterDiscount + taxAmount;

    subTotal += lineSubTotal;
    totalTax += taxAmount;
    totalDiscount += discountAmount;
  }

  return {
    subTotal: Math.round(subTotal * 100) / 100,
    totalTax: Math.round(totalTax * 100) / 100,
    totalDiscount: Math.round(totalDiscount * 100) / 100,
    grandTotal: Math.round((subTotal - totalDiscount + totalTax) * 100) / 100,
  };
}