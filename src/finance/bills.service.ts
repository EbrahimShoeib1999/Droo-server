import { resolveCompanyCurrency } from "./company-currency.js";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { DocumentAccountingService } from "./document-accounting.service.js";
import { Prisma, BillStatus } from "@prisma/client";
import { assertTenantRefs } from "../common/tenant-refs.js";

export class CreateBillDto {
  companyId!: string;
  billNumber!: string;
  status?: string;
  vendorId?: string;
  vendorName?: string;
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

export class CreateBillItemDto {
  description!: string;
  quantity!: number;
  unitPrice!: number;
  taxRate?: number;
  discount?: number;
  costCenterId?: string;
}

@Injectable()
export class BillsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly documentAccounting: DocumentAccountingService,
    private readonly notifications: NotificationsService,
  ) {}

  /** A bill in PENDING is waiting on a person: say so, in a form the screen can translate. */
  private async notifyApprovalNeeded(bill: any, actorId?: string) {
    await this.notifications
      .notifyCompanyAdmins({
        companyId: bill.companyId,
        type: "bill_needs_approval",
        titleKey: "notifications.bill_needs_approval.title",
        bodyKey: "notifications.bill_needs_approval.body",
        title: `Bill needs approval: ${bill.billNumber}`,
        message: `Bill ${bill.billNumber}${bill.vendorName ? ` from ${bill.vendorName}` : ""} is waiting for approval (${((bill.grandTotal ?? 0) / 100).toFixed(2)} ${bill.currency ?? ""}).`.trim(),
        params: {
          billId: bill.id,
          number: bill.billNumber,
          amount: bill.grandTotal,
          currency: bill.currency ?? null,
          vendorName: bill.vendorName ?? null,
        },
        link: `/finance/bills/${bill.id}`,
        excludeUserId: actorId,
      })
      .catch(() => undefined);
  }

  private billSnapshot(bill: any) {
    return {
      billNumber: bill.billNumber,
      status: bill.status,
      grandTotal: bill.grandTotal,
      vendorId: bill.vendorId,
      vendorName: bill.vendorName,
    };
  }

  async create(data: CreateBillDto, items: CreateBillItemDto[], requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a bill in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    // every reference the client sends has to live in this company
    await assertTenantRefs(data.companyId, [
      { value: data.vendorId, model: this.prisma.fmVendor, label: "vendor" },
      ...items.map((item: any, index: number) => ({
        value: item.productId,
        model: this.prisma.product,
        label: `product on line ${index + 1}`,
      })),
      ...items.map((item: any, index: number) => ({
        value: item.costCenterId,
        model: this.prisma.costCenter,
        label: `cost center on line ${index + 1}`,
      })),
    ]);

    // the vendor's own name is the name on the bill: retyping it per document is
    // how the same supplier ends up spelled three ways in the reports
    let vendorName = data.vendorName ?? null;
    if (data.vendorId) {
      const vendor = await this.prisma.fmVendor.findFirst({
        where: { id: data.vendorId, companyId: data.companyId },
        select: { name: true },
      });
      if (!vendor) throw new BadRequestException("Vendor not found in your company");
      vendorName = data.vendorName ?? vendor.name;
    }

    const parsedIssueDate = data.issueDate ? new Date(data.issueDate) : undefined;
    const parsedDueDate = data.dueDate ? new Date(data.dueDate) : undefined;

    const calc = calcBill(items);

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

    const bill = await this.prisma.bill.create({
      data: {
        companyId: data.companyId,
        billNumber: data.billNumber,
        status: (data.status as BillStatus) ?? "DRAFT",
        vendorId: data.vendorId ?? null,
        vendorName,
        issueDate: parsedIssueDate ?? new Date(),
        dueDate: parsedDueDate ?? parsedIssueDate ?? new Date(),
        subTotal: calc.subTotal,
        totalTax: calc.totalTax,
        totalDiscount: calc.totalDiscount,
        grandTotal: calc.grandTotal,
        amountPaid: 0,
        currency: data.currency ?? (await resolveCompanyCurrency(this.prisma, data.companyId)),
        notes: data.notes ?? null,
        termsAndConditions: data.termsAndConditions ?? null,
        items: {
          create: items.map((item, index) => ({
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            taxRate: item.taxRate ?? 0,
            discount: item.discount ?? 0,
            total: item.quantity * item.unitPrice * (1 - (item.discount ?? 0) / 100) * (1 + (item.taxRate ?? 0) / 100),
            costCenterId: item.costCenterId ?? null,
          })),
        },
      },
      include: { items: true },
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "BILL_CREATED",
      resourceType: "Bill",
      resourceId: bill.id,
      after: this.billSnapshot(bill),
    });

    if (bill.status === "PENDING") {
      await this.notifyApprovalNeeded(bill, actorId ?? undefined);
    }

    return bill;
  }

  async findAll(companyId: string, filters: {
    status?: BillStatus;
    vendorId?: string;
    fromDate?: Date;
    toDate?: Date;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId, deletedAt: null };
    if (filters.status) where.status = filters.status;
    if (filters.vendorId) where.vendorId = filters.vendorId;
    if (filters.fromDate || filters.toDate) {
      where.issueDate = {};
      if (filters.fromDate) where.issueDate.gte = filters.fromDate;
      if (filters.toDate) where.issueDate.lte = filters.toDate;
    }

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.bill.findMany({
        where,
        include: { items: true },
        orderBy: { issueDate: "desc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.bill.count({ where }),
    ]);
    return { records: await this.withVendors(companyId, records), total, limit, offset };
  }

  /** Bill rows carry their vendor record, not just the id the client has to resolve. */
  private async withVendors(companyId: string, bills: any[]) {
    const ids = [...new Set(bills.map((b) => b.vendorId).filter(Boolean))] as string[];
    if (ids.length === 0) return bills;
    const vendors = await this.prisma.fmVendor.findMany({
      where: { companyId, id: { in: ids } },
    });
    const byId = new Map(vendors.map((v) => [v.id, v]));
    return bills.map((bill) => ({ ...bill, vendor: bill.vendorId ? byId.get(bill.vendorId) ?? null : null }));
  }

  async findOne(id: string, companyId: string) {
    const bill = await this.prisma.bill.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!bill || bill.deletedAt) {
      throw new NotFoundException("Bill not found");
    }
    const [withVendor] = await this.withVendors(companyId, [bill]);
    return withVendor;
  }

  async update(id: string, data: Partial<CreateBillDto>, companyId: string, actorId?: string) {
    const bill = await this.prisma.bill.findFirst({
      where: { id, companyId },
      include: { items: true },
    });
    if (!bill || bill.deletedAt) {
      throw new NotFoundException("Bill not found");
    }

    if (bill.status === "POSTED" || bill.status === "PAID") {
      throw new BadRequestException("Cannot modify a posted or paid bill");
    }

    const updateData: any = {};
    if (data.status !== undefined) updateData.status = data.status;
    if (data.vendorId !== undefined) updateData.vendorId = data.vendorId;
    if (data.vendorName !== undefined) updateData.vendorName = data.vendorName;
    if (data.issueDate !== undefined) updateData.issueDate = data.issueDate ? new Date(data.issueDate) : null;
    if (data.dueDate !== undefined) updateData.dueDate = data.dueDate ? new Date(data.dueDate) : null;
    if (data.currency !== undefined) updateData.currency = data.currency;
    if (data.notes !== undefined) updateData.notes = data.notes;
    if (data.termsAndConditions !== undefined) updateData.termsAndConditions = data.termsAndConditions;

    const updated = await this.prisma.bill.update({
      where: { id },
      data: updateData,
      include: { items: true },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BILL_UPDATED",
      resourceType: "Bill",
      resourceId: id,
      before: this.billSnapshot(bill),
      after: this.billSnapshot(updated),
    });

    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const bill = await this.prisma.bill.findFirst({
      where: { id, companyId },
    });
    if (!bill || bill.deletedAt) {
      throw new NotFoundException("Bill not found");
    }

    if (bill.status === "POSTED" || bill.status === "PAID") {
      throw new BadRequestException("Cannot delete a posted or paid bill");
    }

    await this.prisma.bill.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "BILL_DELETED",
      resourceType: "Bill",
      resourceId: id,
      before: this.billSnapshot(bill),
    });

    return { removed: true };
  }

  async postBill(id: string, companyId: string, actorId: string) {
    return this.documentAccounting.postBill(companyId, actorId, id);
  }

  async cancelBill(id: string, companyId: string, actorId: string) {
    const bill = await this.findOne(id, companyId);
    if (bill.status !== "POSTED" && bill.status !== "PAID") {
      throw new BadRequestException("Only posted or paid bills can be cancelled");
    }

    const cancelled = await this.prisma.bill.update({
      where: { id },
      data: { status: "CANCELLED" },
    });

    await this.audit.record(companyId, actorId, {
      action: "BILL_CANCELLED",
      resourceType: "Bill",
      resourceId: id,
      before: this.billSnapshot(bill),
      after: this.billSnapshot(cancelled),
    });

    return cancelled;
  }
}

function calcBill(items: CreateBillItemDto[]) {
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