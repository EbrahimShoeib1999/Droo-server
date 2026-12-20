import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, RetailMovementKind } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { DocumentSequencesService } from "../finance/fiscal-periods.service.js";
import { encodeZatcaQr } from "../finance/zatca-qr.js";
import { RetailStockService } from "./retail-stock.service.js";
import { RetailAccountingService } from "./retail-accounting.service.js";
import { allocateDiscount, lineTax, money, positiveQuantity } from "./retail-shared.js";

interface SaleLineInput {
  variantId: string;
  quantity: number;
  unitPrice?: number;
}

export interface SellInput {
  lines: SaleLineInput[];
  discount?: number;
  cashPaid?: number;
  cardPaid?: number;
  customerName?: string;
}

/**
 * The till: a shift with a counted opening drawer, sales that take stock and
 * post an entry, returns that give the piece back, and a close that has to
 * explain any difference between what should be in the drawer and what is.
 */
@Injectable()
export class RetailPosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly stock: RetailStockService,
    private readonly accounting: RetailAccountingService,
  ) {}

  // ---- Shifts ----

  async openShift(companyId: string, actorId: string, input: { warehouseId: string; openingCash: number; note?: string }) {
    const warehouse = await this.prisma.retailWarehouse.findFirst({
      where: { id: input.warehouseId, companyId, isActive: true },
    });
    if (!warehouse) throw new NotFoundException("المستودع غير موجود");

    const opening = money(input.openingCash ?? 0);
    if (opening < 0) throw new BadRequestException("الكاش الافتتاحي لازم يكون صفرًا أو أكثر");

    // the drawer and the cash account open together: a shift that starts with
    // 1,000.00 in the till and no entry leaves the books short of the drawer
    return this.prisma.$transaction(
      async (tx) => {
        const already = await tx.retailShift.findFirst({
          where: { companyId, cashierId: actorId, status: "OPEN" },
        });
        if (already) {
          throw new BadRequestException("عندك وردية مفتوحة بالفعل. اقفلها الأول قبل ما تفتح غيرها");
        }

        const shift = await tx.retailShift.create({
          data: { companyId, warehouseId: warehouse.id, cashierId: actorId, openingCash: opening, note: input.note ?? null },
        });

        const openingJournalEntryId = await this.accounting.postShiftOpening(tx, {
          companyId,
          actorId,
          shiftId: shift.id,
          reference: shift.id,
          date: shift.openedAt,
          amount: opening,
        });
        const saved = openingJournalEntryId
          ? await tx.retailShift.update({ where: { id: shift.id }, data: { openingJournalEntryId } })
          : shift;

        await this.audit.record(companyId, actorId, {
          action: "RETAIL_SHIFT_OPENED",
          resourceType: "RetailShift",
          resourceId: shift.id,
          after: { openingCash: opening, warehouseId: warehouse.id },
        });
        return saved;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async currentShift(companyId: string, actorId: string) {
    const shift = await this.prisma.retailShift.findFirst({
      where: { companyId, cashierId: actorId, status: "OPEN" },
    });
    if (!shift) return null;
    return this.shiftSummary(companyId, shift.id);
  }

  async listShifts(companyId: string) {
    return this.prisma.retailShift.findMany({
      where: { companyId },
      orderBy: { openedAt: "desc" },
      take: 50,
    });
  }

  /** What the drawer should hold, and what is actually in it. */
  async shiftSummary(companyId: string, shiftId: string) {
    const shift = await this.prisma.retailShift.findFirst({ where: { id: shiftId, companyId } });
    if (!shift) throw new NotFoundException("الوردية غير موجودة");

    const [sales, returns] = await Promise.all([
      this.prisma.retailSale.findMany({
        where: { companyId, shiftId, status: { not: "RETURNED" } },
        select: { cashPaid: true, changeDue: true, cardPaid: true, total: true },
      }),
      this.prisma.retailReturn.aggregate({ where: { companyId, shiftId }, _sum: { cashRefund: true, cardRefund: true } }),
    ]);

    const cashSales = sales.reduce((sum, sale) => sum + (sale.cashPaid - sale.changeDue), 0);
    const cardSales = sales.reduce((sum, sale) => sum + sale.cardPaid, 0);
    const cashRefunds = returns._sum.cashRefund ?? 0;
    const cardRefunds = returns._sum.cardRefund ?? 0;

    return {
      shift,
      cashSales,
      cardSales,
      cashRefunds,
      cardRefunds,
      salesCount: sales.length,
      expectedCash: shift.openingCash + cashSales - cashRefunds,
    };
  }

  async closeShift(companyId: string, actorId: string, shiftId: string, input: { closingCash: number; note?: string }) {
    return this.prisma.$transaction(
      async (tx) => {
        const shift = await tx.retailShift.findFirst({ where: { id: shiftId, companyId } });
        if (!shift) throw new NotFoundException("الوردية غير موجودة");
        if (shift.status !== "OPEN") throw new BadRequestException("الوردية مقفولة بالفعل");

        const [sales, returns] = await Promise.all([
          tx.retailSale.findMany({
            where: { companyId, shiftId, status: { not: "RETURNED" } },
            select: { cashPaid: true, changeDue: true },
          }),
          tx.retailReturn.aggregate({ where: { companyId, shiftId }, _sum: { cashRefund: true } }),
        ]);

        const cashSales = sales.reduce((sum, sale) => sum + (sale.cashPaid - sale.changeDue), 0);
        const cashRefunds = returns._sum.cashRefund ?? 0;
        const expected = shift.openingCash + cashSales - cashRefunds;
        const closing = money(input.closingCash ?? 0);
        if (closing < 0) throw new BadRequestException("الكاش الختامي لازم يكون صفرًا أو أكثر");

        const difference = closing - expected;
        const note = (input.note ?? "").trim();
        if (difference !== 0 && !note) {
          throw new BadRequestException(
            `في فرق ${difference > 0 ? "زيادة" : "عجز"} ${Math.abs(difference) / 100} لازم تكتب سببه قبل الإغلاق`,
          );
        }

        const closed = await tx.retailShift.update({
          where: { id: shift.id },
          data: { status: "CLOSED", closingCash: closing, expectedCash: expected, difference, note: note || null, closedAt: new Date() },
        });

        // the drawer's over/short reaches the books with the same number the
        // cashier had to explain, so cash on the balance sheet equals the till
        const differenceJournalEntryId = await this.accounting.postShiftDifference(tx, {
          companyId,
          actorId,
          shiftId: shift.id,
          reference: shift.id,
          date: closed.closedAt ?? new Date(),
          difference,
        });
        const saved = differenceJournalEntryId
          ? await tx.retailShift.update({ where: { id: shift.id }, data: { differenceJournalEntryId } })
          : closed;

        await this.audit.record(companyId, actorId, {
          action: "RETAIL_SHIFT_CLOSED",
          resourceType: "RetailShift",
          resourceId: shift.id,
          after: { expected, closing, difference },
        });
        return saved;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  // ---- Sales ----

  private async resolveTaxRates(
    tx: Prisma.TransactionClient,
    companyId: string,
    taxRateIds: string[],
  ): Promise<{ byId: Map<string, number>; defaultRate: number }> {
    const ids = [...new Set(taxRateIds.filter(Boolean))];
    const rates = ids.length > 0
      ? await tx.taxRate.findMany({ where: { companyId, id: { in: ids } }, select: { id: true, rate: true, isActive: true } })
      : [];
    const fallback = await tx.taxRate.findFirst({
      where: { companyId, isDefault: true, isActive: true },
      select: { rate: true },
    });
    return {
      byId: new Map(rates.filter((row) => row.isActive).map((row) => [row.id, row.rate])),
      defaultRate: fallback?.rate ?? 0,
    };
  }

  async sell(companyId: string, actorId: string, input: SellInput) {
    const lines = (input.lines ?? []).map((line) => ({
      variantId: line.variantId,
      quantity: positiveQuantity(line.quantity, "كمية البيع"),
      unitPrice: line.unitPrice === undefined ? undefined : money(line.unitPrice),
    }));
    if (lines.length === 0) throw new BadRequestException("السلة فاضية، أضف صنفًا واحدًا على الأقل");

    return this.prisma.$transaction(
      async (tx) => {
        const shift = await tx.retailShift.findFirst({
          where: { companyId, cashierId: actorId, status: "OPEN" },
        });
        if (!shift) throw new BadRequestException("افتح وردية الأول عشان تقدر تبيع");

        const variantIds = [...new Set(lines.map((line) => line.variantId))];
        const variants = await tx.retailVariant.findMany({
          where: { id: { in: variantIds }, companyId },
          include: { product: true },
        });
        if (variants.length !== variantIds.length) throw new BadRequestException("بعض الأصناف غير موجودة");

        for (const variant of variants) {
          if (!variant.isActive || !variant.product.isActive) {
            throw new BadRequestException(`الصنف ${variant.product.name} موقوف، شيله من السلة`);
          }
        }

        const { byId, defaultRate } = await this.resolveTaxRates(
          tx,
          companyId,
          variants.map((variant) => variant.product.taxRateId ?? ""),
        );

        const priced = lines.map((line) => {
          const variant = variants.find((row) => row.id === line.variantId)!;
          const unitPrice = line.unitPrice ?? variant.salePrice;
          if (unitPrice < 0) throw new BadRequestException("سعر البيع لا يكون سالبًا");
          const rate = variant.product.taxRateId ? byId.get(variant.product.taxRateId) ?? defaultRate : defaultRate;
          return {
            variant,
            quantity: line.quantity,
            unitPrice,
            lineTotal: unitPrice * line.quantity,
            rate,
          };
        });

        const subtotal = priced.reduce((sum, line) => sum + line.lineTotal, 0);
        const discount = money(input.discount ?? 0);
        if (discount < 0) throw new BadRequestException("الخصم لا يكون سالبًا");
        if (discount > subtotal) throw new BadRequestException("الخصم أكبر من إجمالي الأصناف");

        const discountParts = allocateDiscount(discount, priced.map((line) => line.lineTotal));
        const computed = priced.map((line, index) => {
          const base = line.lineTotal - discountParts[index];
          const tax = lineTax(base, line.rate);
          return { ...line, lineDiscount: discountParts[index], base, tax };
        });

        const netRevenue = computed.reduce((sum, line) => sum + line.base, 0);
        const tax = computed.reduce((sum, line) => sum + line.tax, 0);
        const total = netRevenue + tax;
        const costOfGoods = computed.reduce((sum, line) => sum + line.variant.purchasePrice * line.quantity, 0);

        const cashPaid = money(input.cashPaid ?? 0);
        const cardPaid = money(input.cardPaid ?? 0);
        if (cashPaid < 0 || cardPaid < 0) throw new BadRequestException("المبلغ المدفوع لا يكون سالبًا");
        const paid = cashPaid + cardPaid;
        if (paid < total) {
          throw new BadRequestException(`المدفوع ${paid / 100} أقل من الإجمالي ${total / 100}`);
        }
        const change = paid - total;
        if (change > cashPaid) {
          throw new BadRequestException("الباقي أكبر من المدفوع نقدًا، راجع المبالغ");
        }

        const number = await DocumentSequencesService.nextNumber(tx, companyId, "retail_sale");

        const sale = await tx.retailSale.create({
          data: {
            companyId,
            shiftId: shift.id,
            warehouseId: shift.warehouseId,
            number,
            customerName: input.customerName?.trim() || null,
            subtotal,
            discount,
            tax,
            total,
            cashPaid,
            cardPaid,
            changeDue: change,
            createdById: actorId,
            lines: {
              create: computed.map((line) => ({
                companyId,
                variantId: line.variant.id,
                name: line.variant.product.name,
                size: line.variant.size,
                color: line.variant.color,
                barcode: line.variant.barcode,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                lineTotal: line.lineTotal,
                unitCost: line.variant.purchasePrice,
                taxRate: line.rate,
                lineTax: line.tax,
              })),
            },
          },
          include: { lines: true },
        });

        // stock leaves the shelf under a row lock, per variant, in one order so
        // two concurrent baskets cannot deadlock each other
        for (const line of [...computed].sort((a, b) => a.variant.id.localeCompare(b.variant.id))) {
          await this.stock.applyMovement(tx, {
            companyId,
            warehouseId: shift.warehouseId,
            variantId: line.variant.id,
            kind: RetailMovementKind.SALE,
            quantity: -line.quantity,
            unitCost: line.variant.purchasePrice,
            refType: "sale",
            refId: sale.id,
            createdById: actorId,
          });
        }

        const journalEntryId = await this.accounting.postSale(tx, {
          companyId,
          actorId,
          saleId: sale.id,
          number,
          date: sale.soldAt,
          netRevenue,
          tax,
          cashAmount: cashPaid - change,
          cardAmount: cardPaid,
          costOfGoods,
        });

        const saved = await tx.retailSale.update({
          where: { id: sale.id },
          data: { journalEntryId },
          include: { lines: true },
        });

        await this.audit.record(companyId, actorId, {
          action: "RETAIL_SALE_COMPLETED",
          resourceType: "RetailSale",
          resourceId: sale.id,
          after: { number, total, lines: computed.length },
        });

        return saved;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listSales(companyId: string, options: { shiftId?: string; limit?: number } = {}) {
    return this.prisma.retailSale.findMany({
      where: { companyId, ...(options.shiftId ? { shiftId: options.shiftId } : {}) },
      include: { lines: true },
      orderBy: { soldAt: "desc" },
      take: Math.min(Math.max(options.limit ?? 50, 1), 200),
    });
  }

  async getSale(companyId: string, id: string) {
    const sale = await this.prisma.retailSale.findFirst({
      where: { id, companyId },
      include: { lines: true, returns: { include: { lines: true } }, shift: true },
    });
    if (!sale) throw new NotFoundException("الفاتورة غير موجودة");
    return sale;
  }

  /**
   * What the 80 mm slip prints: the shop's identity, the lines, the money and
   * the change — built on the server so the paper and the ledger cannot disagree.
   */
  async receipt(companyId: string, saleId: string) {
    const sale = await this.getSale(companyId, saleId);
    const [company, warehouse, cashier] = await Promise.all([
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { name: true, nameAr: true, vatNumber: true, address: true, phone: true },
      }),
      this.prisma.retailWarehouse.findFirst({ where: { id: sale.warehouseId, companyId }, select: { name: true } }),
      this.prisma.user.findUnique({ where: { id: sale.createdById }, select: { name: true, nameAr: true } }),
    ]);

    const returned = sale.returns.reduce(
      (acc, row) => ({
        total: acc.total + row.total,
        quantity: acc.quantity + row.lines.reduce((sum, line) => sum + line.quantity, 0),
      }),
      { total: 0, quantity: 0 },
    );

    return {
      sale: {
        id: sale.id,
        number: sale.number,
        soldAt: sale.soldAt,
        status: sale.status,
        customerName: sale.customerName,
        subtotal: sale.subtotal,
        discount: sale.discount,
        tax: sale.tax,
        total: sale.total,
        cashPaid: sale.cashPaid,
        cardPaid: sale.cardPaid,
        changeDue: sale.changeDue,
      },
      lines: sale.lines.map((line) => ({
        name: line.name,
        size: line.size,
        color: line.color,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
      })),
      returned,
      seller: {
        name: company?.nameAr || company?.name || "",
        vatNumber: company?.vatNumber ?? null,
        address: company?.address ?? null,
        phone: company?.phone ?? null,
      },
      warehouse: warehouse?.name ?? "",
      cashier: cashier?.nameAr || cashier?.name || "",
      qr: company?.vatNumber
        ? encodeZatcaQr({
            sellerName: company.nameAr || company.name,
            vatNumber: company.vatNumber,
            issuedAt: sale.soldAt,
            totalWithVat: sale.total,
            vatTotal: sale.tax,
          })
        : null,
    };
  }

  // ---- Returns ----

  async createReturn(
    companyId: string,
    actorId: string,
    saleId: string,
    input: { lines: Array<{ saleLineId: string; quantity: number }>; reason?: string; refundMethod?: "cash" | "card" },
  ) {
    const wanted = (input.lines ?? []).map((line) => ({
      saleLineId: line.saleLineId,
      quantity: positiveQuantity(line.quantity, "كمية المرتجع"),
    }));
    if (wanted.length === 0) throw new BadRequestException("اختر صنفًا واحدًا على الأقل للارتجاع");

    return this.prisma.$transaction(
      async (tx) => {
        const sale = await tx.retailSale.findFirst({
          where: { id: saleId, companyId },
          include: { lines: true, returns: { include: { lines: true } } },
        });
        if (!sale) throw new NotFoundException("الفاتورة غير موجودة");
        if (sale.status === "RETURNED") throw new BadRequestException("الفاتورة مرتجعة بالكامل");

        const returnedByLine = new Map<string, number>();
        for (const row of sale.returns) {
          for (const line of row.lines) {
            const saleLine = sale.lines.find((candidate) => candidate.variantId === line.variantId);
            if (!saleLine) continue;
            returnedByLine.set(saleLine.id, (returnedByLine.get(saleLine.id) ?? 0) + line.quantity);
          }
        }

        let netRevenue = 0;
        let tax = 0;
        let costOfGoods = 0;
        const prepared: Array<{ saleLine: (typeof sale.lines)[number]; quantity: number; lineTotal: number; lineTax: number }> = [];

        for (const line of wanted) {
          const saleLine = sale.lines.find((candidate) => candidate.id === line.saleLineId);
          if (!saleLine) throw new BadRequestException("الصنف المختار مش في الفاتورة دي");
          const already = returnedByLine.get(saleLine.id) ?? 0;
          const remaining = saleLine.quantity - already;
          if (line.quantity > remaining) {
            throw new BadRequestException(`المتبقي من ${saleLine.name} ${remaining} فقط، مش ${line.quantity}`);
          }
          const lineTotal = saleLine.unitPrice * line.quantity;
          const lineTaxAmount = Math.round((saleLine.lineTax * line.quantity) / saleLine.quantity);
          netRevenue += lineTotal;
          tax += lineTaxAmount;
          costOfGoods += saleLine.unitCost * line.quantity;
          prepared.push({ saleLine, quantity: line.quantity, lineTotal, lineTax: lineTaxAmount });
        }

        const total = netRevenue + tax;
        const method = input.refundMethod ?? "cash";
        const cashRefund = method === "cash" ? total : 0;
        const cardRefund = method === "card" ? total : 0;

        const shift = await tx.retailShift.findFirst({
          where: { companyId, cashierId: actorId, status: "OPEN" },
        });

        const number = await DocumentSequencesService.nextNumber(tx, companyId, "retail_return");

        const created = await tx.retailReturn.create({
          data: {
            companyId,
            saleId: sale.id,
            shiftId: shift?.id ?? null,
            number,
            subtotal: netRevenue,
            tax,
            total,
            cashRefund,
            cardRefund,
            reason: input.reason?.trim() || null,
            createdById: actorId,
            lines: {
              create: prepared.map((line) => ({
                companyId,
                variantId: line.saleLine.variantId,
                quantity: line.quantity,
                unitPrice: line.saleLine.unitPrice,
                lineTotal: line.lineTotal,
                unitCost: line.saleLine.unitCost,
                lineTax: line.lineTax,
              })),
            },
          },
          include: { lines: true },
        });

        for (const line of [...prepared].sort((a, b) => a.saleLine.variantId.localeCompare(b.saleLine.variantId))) {
          await this.stock.applyMovement(tx, {
            companyId,
            warehouseId: sale.warehouseId,
            variantId: line.saleLine.variantId,
            kind: RetailMovementKind.RETURN,
            quantity: line.quantity,
            unitCost: line.saleLine.unitCost,
            refType: "return",
            refId: created.id,
            createdById: actorId,
          });
        }

        const journalEntryId = await this.accounting.postReturn(tx, {
          companyId,
          actorId,
          returnId: created.id,
          number,
          date: created.returnedAt,
          netRevenue,
          tax,
          cashRefund,
          cardRefund,
          costOfGoods,
        });

        const alreadyReturned = [...returnedByLine.values()].reduce((sum, qty) => sum + qty, 0);
        const totalReturned = alreadyReturned + wanted.reduce((sum, line) => sum + line.quantity, 0);
        const soldQuantity = sale.lines.reduce((sum, line) => sum + line.quantity, 0);
        await tx.retailSale.update({
          where: { id: sale.id },
          data: { status: totalReturned >= soldQuantity ? "RETURNED" : "PARTIALLY_RETURNED" },
        });

        const saved = await tx.retailReturn.update({
          where: { id: created.id },
          data: { journalEntryId },
          include: { lines: true },
        });

        await this.audit.record(companyId, actorId, {
          action: "RETAIL_RETURN_COMPLETED",
          resourceType: "RetailReturn",
          resourceId: created.id,
          after: { number, total, method },
        });

        return saved;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listReturns(companyId: string) {
    return this.prisma.retailReturn.findMany({
      where: { companyId },
      include: { lines: true },
      orderBy: { returnedAt: "desc" },
      take: 50,
    });
  }
}
