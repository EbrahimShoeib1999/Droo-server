import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, RetailMovementKind } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { RetailAccountingService } from "./retail-accounting.service.js";
import { DocumentSequencesService } from "../finance/fiscal-periods.service.js";
import { money, positiveQuantity } from "./retail-shared.js";

interface MovementInput {
  companyId: string;
  warehouseId: string;
  variantId: string;
  kind: RetailMovementKind;
  quantity: number;
  unitCost?: number | null;
  refType?: string | null;
  refId?: string | null;
  note?: string | null;
  createdById: string;
}

interface ReceiptLine {
  variantId: string;
  quantity: number;
  unitCost?: number;
}

/**
 * Stock, kept as a ledger of movements.
 *
 * The number a screen shows is the sum of what happened, never a field someone
 * typed. Every write goes through `applyMovement`, which locks the balance row
 * of that variant in that warehouse (`SELECT … FOR UPDATE`) before it reads the
 * quantity and writes the new one, so two cashiers selling the last piece at
 * the same moment cannot both succeed: the second one waits, then sees zero.
 */
@Injectable()
export class RetailStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounting: RetailAccountingService,
  ) {}

  /**
   * Takes the row lock on one balance, creating the row at zero when the
   * variant was never stocked in that warehouse.
   *
   * The insert is `ON CONFLICT DO NOTHING` because two first sales of the same
   * new variant would otherwise race on the insert itself; the lock is taken
   * after it, and the loser of that race simply waits for the winner.
   */
  private async lockBalance(
    tx: Prisma.TransactionClient,
    companyId: string,
    warehouseId: string,
    variantId: string,
  ): Promise<number> {
    await tx.$executeRaw`
      INSERT INTO "RetailStockBalance" (id, "companyId", "warehouseId", "variantId", quantity, "updatedAt")
      VALUES (concat('rsb-', md5(random()::text || clock_timestamp()::text)), ${companyId}, ${warehouseId}, ${variantId}, 0, now())
      ON CONFLICT ("warehouseId", "variantId") DO NOTHING
    `;
    const rows = await tx.$queryRaw<Array<{ quantity: number }>>`
      SELECT quantity FROM "RetailStockBalance"
      WHERE "warehouseId" = ${warehouseId} AND "variantId" = ${variantId}
      FOR UPDATE
    `;
    return Number(rows[0]?.quantity ?? 0);
  }

  /**
   * Writes one movement and moves the balance by the same amount.
   *
   * `quantity` is signed: a receipt is +3, a sale is −3. A movement that would
   * leave the warehouse below zero is refused here, under the lock, with the
   * available number in the message.
   */
  async applyMovement(tx: Prisma.TransactionClient, input: MovementInput): Promise<number> {
    if (!Number.isInteger(input.quantity) || input.quantity === 0) {
      throw new BadRequestException("الحركة لازم تكون كمية صحيحة لا تساوي صفرًا");
    }

    const current = await this.lockBalance(tx, input.companyId, input.warehouseId, input.variantId);
    const next = current + input.quantity;
    if (next < 0) {
      const variant = await tx.retailVariant.findUnique({
        where: { id: input.variantId },
        include: { product: true },
      });
      const label = variant ? `${variant.product.name}${variant.size ? ` / ${variant.size}` : ""}${variant.color ? ` / ${variant.color}` : ""}` : "الصنف";
      throw new BadRequestException(
        `الكمية المتاحة من ${label} في المستودع ${current} فقط، والمطلوب ${Math.abs(input.quantity)}`,
      );
    }

    const movement = await tx.retailStockMovement.create({
      data: {
        companyId: input.companyId,
        warehouseId: input.warehouseId,
        variantId: input.variantId,
        kind: input.kind,
        quantity: input.quantity,
        unitCost: input.unitCost === undefined || input.unitCost === null ? null : money(input.unitCost),
        refType: input.refType ?? null,
        refId: input.refId ?? null,
        note: input.note ?? null,
        createdById: input.createdById,
      },
    });

    await tx.retailStockBalance.update({
      where: { warehouseId_variantId: { warehouseId: input.warehouseId, variantId: input.variantId } },
      data: { quantity: next },
    });

    // The books follow the shelf, in the same transaction: a receipt or a count
    // difference that moved stock but not value would put the balance sheet out
    // of step from the first day. A sale is posted by the till, not here.
    const journalEntryId = await this.accounting.postStockMovement(tx, {
      companyId: input.companyId,
      actorId: input.createdById,
      movementId: movement.id,
      kind: input.kind as any,
      quantity: input.quantity,
      unitCost: input.unitCost ?? null,
      reference: input.refId ?? input.refType ?? movement.id,
      date: new Date(),
    });
    if (journalEntryId) {
      await tx.retailStockMovement.update({ where: { id: movement.id }, data: { journalEntryId } });
    }

    return next;
  }

  /**
   * Pieces that left one warehouse on a transfer and have not been received in
   * the other yet.
   *
   * Without this the shop's total looks like it fell by whatever is on the road:
   * the source is down, the destination is not up, and nobody can see the goods
   * that are physically in a van. The goods are still the shop's, so they are
   * counted here and shown beside the on-hand number.
   */
  async inTransitByVariant(companyId: string): Promise<Map<string, number>> {
    const transfers = await this.prisma.retailTransfer.findMany({
      where: { companyId, status: "SENT" },
      select: { lines: { select: { variantId: true, quantity: true } } },
    });
    const totals = new Map<string, number>();
    for (const transfer of transfers) {
      for (const line of transfer.lines) {
        totals.set(line.variantId, (totals.get(line.variantId) ?? 0) + line.quantity);
      }
    }
    return totals;
  }

  /** The same goods in transit, one row per transfer line, for the screen. */
  async inTransit(companyId: string) {
    const transfers = await this.prisma.retailTransfer.findMany({
      where: { companyId, status: "SENT" },
      select: {
        id: true,
        code: true,
        fromWarehouseId: true,
        toWarehouseId: true,
        sentAt: true,
        lines: { select: { variantId: true, quantity: true } },
      },
      orderBy: { sentAt: "asc" },
    });

    // a transfer line carries the variant id, not the variant: the screen needs
    // the name, so the pieces are read once for the whole list
    const variantIds = [...new Set(transfers.flatMap((transfer) => transfer.lines.map((line) => line.variantId)))];
    const variants = variantIds.length
      ? await this.prisma.retailVariant.findMany({
          where: { id: { in: variantIds }, companyId },
          include: { product: true },
        })
      : [];

    return transfers.flatMap((transfer) =>
      transfer.lines.map((line) => ({
        transferId: transfer.id,
        code: transfer.code,
        fromWarehouseId: transfer.fromWarehouseId,
        toWarehouseId: transfer.toWarehouseId,
        sentAt: transfer.sentAt,
        variantId: line.variantId,
        quantity: line.quantity,
        variant: variants.find((row) => row.id === line.variantId) ?? null,
      })),
    );
  }

  /** Balances per warehouse, joined with the variant and its product. */
  async balances(companyId: string, options: { warehouseId?: string; query?: string } = {}) {
    const search = (options.query ?? "").trim();
    const rows = await this.prisma.retailStockBalance.findMany({
      where: {
        companyId,
        ...(options.warehouseId ? { warehouseId: options.warehouseId } : {}),
        ...(search
          ? {
              variant: {
                OR: [
                  { barcode: { contains: search, mode: "insensitive" as const } },
                  { size: { contains: search, mode: "insensitive" as const } },
                  { color: { contains: search, mode: "insensitive" as const } },
                  { product: { name: { contains: search, mode: "insensitive" as const } } },
                  { product: { nameAr: { contains: search, mode: "insensitive" as const } } },
                ],
              },
            }
          : {}),
      },
      include: { variant: { include: { product: true } }, warehouse: true },
      orderBy: [{ warehouseId: "asc" }, { variantId: "asc" }],
      take: 500,
    });
    // in transit is a property of the variant, not of one warehouse: the goods
    // are between two of them, so every row of that variant reports the same
    // number and the shop's total stays whole while they travel
    const inTransit = await this.inTransitByVariant(companyId);
    // total is stated rather than left to the screen to add up: the on-hand and
    // in-transit numbers come from different places, and a client that adds them
    // itself can quietly disagree with the ledger.
    return rows.map((row) => {
      const travelling = inTransit.get(row.variantId) ?? 0;
      return { ...row, inTransit: travelling, total: Number(row.quantity ?? 0) + travelling };
    });
  }

  /** The movement register: the audit trail behind every number on screen. */
  async movements(
    companyId: string,
    options: { warehouseId?: string; variantId?: string; limit?: number } = {},
  ) {
    return this.prisma.retailStockMovement.findMany({
      where: {
        companyId,
        ...(options.warehouseId ? { warehouseId: options.warehouseId } : {}),
        ...(options.variantId ? { variantId: options.variantId } : {}),
      },
      include: { variant: { include: { product: true } }, warehouse: true },
      orderBy: { occurredAt: "desc" },
      take: Math.min(Math.max(options.limit ?? 100, 1), 500),
    });
  }

  /** Receipt from a supplier: the only place a purchase price enters stock. */
  async receive(
    companyId: string,
    actorId: string,
    input: { warehouseId: string; lines: ReceiptLine[]; note?: string },
  ) {
    const warehouse = await this.prisma.retailWarehouse.findFirst({
      where: { id: input.warehouseId, companyId },
    });
    if (!warehouse) throw new NotFoundException("المستودع غير موجود");

    const lines = (input.lines ?? []).map((line) => ({
      variantId: line.variantId,
      quantity: positiveQuantity(line.quantity, "الكمية المستلمة"),
      unitCost: money(line.unitCost ?? 0),
    }));
    if (lines.length === 0) throw new BadRequestException("أضف صنفًا واحدًا على الأقل");

    const variantIds = [...new Set(lines.map((line) => line.variantId))];
    const variants = await this.prisma.retailVariant.findMany({
      where: { id: { in: variantIds }, companyId },
      select: { id: true, purchasePrice: true },
    });
    if (variants.length !== variantIds.length) throw new BadRequestException("بعض الأصناف غير موجودة");

    return this.prisma.$transaction(
      async (tx) => {
        for (const line of [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
          const variant = variants.find((row) => row.id === line.variantId)!;
          await this.applyMovement(tx, {
            companyId,
            warehouseId: warehouse.id,
            variantId: line.variantId,
            kind: RetailMovementKind.RECEIPT,
            quantity: line.quantity,
            // a receipt without a typed cost keeps the variant's own cost, so
            // the value of stock never silently drops to zero
            unitCost: line.unitCost > 0 ? line.unitCost : variant.purchasePrice,
            refType: "receipt",
            note: input.note ?? null,
            createdById: actorId,
          });

          // the supplier's price becomes the cost the sale will post
          if (line.unitCost > 0 && line.unitCost !== variant.purchasePrice) {
            await tx.retailVariant.update({
              where: { id: line.variantId },
              data: { purchasePrice: line.unitCost },
            });
          }
        }

        await this.audit.record(companyId, actorId, {
          action: "RETAIL_STOCK_RECEIVED",
          resourceType: "RetailWarehouse",
          resourceId: warehouse.id,
          after: { lines: lines.length },
        });

        return this.balancesFor(tx, companyId, warehouse.id, variantIds);
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  /** Sets a counted quantity; the difference is booked as an adjustment. */
  async adjustTo(
    companyId: string,
    actorId: string,
    input: { warehouseId: string; variantId: string; countedQty: number; reason?: string },
  ) {
    const warehouse = await this.prisma.retailWarehouse.findFirst({
      where: { id: input.warehouseId, companyId },
    });
    if (!warehouse) throw new NotFoundException("المستودع غير موجود");

    const counted = Number(input.countedQty);
    if (!Number.isInteger(counted) || counted < 0) {
      throw new BadRequestException("الكمية المعدودة لازم تكون رقمًا صحيحًا غير سالب");
    }

    return this.prisma.$transaction(
      async (tx) => {
        const current = await this.lockBalance(tx, companyId, warehouse.id, input.variantId);
        const delta = counted - current;
        if (delta === 0) {
          return { quantity: current, delta: 0 };
        }
        const variant = await tx.retailVariant.findFirst({
          where: { id: input.variantId, companyId },
          select: { purchasePrice: true },
        });
        if (!variant) throw new NotFoundException("الصنف غير موجود");
        await this.applyMovement(tx, {
          companyId,
          warehouseId: warehouse.id,
          variantId: input.variantId,
          kind: RetailMovementKind.ADJUSTMENT,
          quantity: delta,
          // the pieces are worth what they cost: a difference booked at zero
          // would leave the inventory account above the shelf forever
          unitCost: variant.purchasePrice,
          refType: "adjustment",
          note: input.reason ?? null,
          createdById: actorId,
        });
        await this.audit.record(companyId, actorId, {
          action: "RETAIL_STOCK_ADJUSTED",
          resourceType: "RetailVariant",
          resourceId: input.variantId,
          after: { from: current, to: counted, reason: input.reason ?? null },
        });
        return { quantity: counted, delta };
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  // ---- Transfers ----

  async listTransfers(companyId: string) {
    return this.prisma.retailTransfer.findMany({
      where: { companyId },
      include: { lines: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  async createTransfer(
    companyId: string,
    actorId: string,
    input: { fromWarehouseId: string; toWarehouseId: string; lines: Array<{ variantId: string; quantity: number }>; note?: string },
  ) {
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new BadRequestException("التحويل لازم يكون بين مستودعين مختلفين");
    }
    const warehouses = await this.prisma.retailWarehouse.findMany({
      where: { companyId, id: { in: [input.fromWarehouseId, input.toWarehouseId] } },
      select: { id: true },
    });
    if (warehouses.length !== 2) throw new NotFoundException("أحد المستودعين غير موجود");

    const lines = (input.lines ?? []).map((line) => ({
      companyId,
      variantId: line.variantId,
      quantity: positiveQuantity(line.quantity, "كمية التحويل"),
    }));
    if (lines.length === 0) throw new BadRequestException("أضف صنفًا واحدًا على الأقل للتحويل");

    const code = await DocumentSequencesService.nextNumber(this.prisma, companyId, "retail_transfer");

    const transfer = await this.prisma.retailTransfer.create({
      data: {
        companyId,
        code,
        fromWarehouseId: input.fromWarehouseId,
        toWarehouseId: input.toWarehouseId,
        note: input.note ?? null,
        createdById: actorId,
        lines: { create: lines },
      },
      include: { lines: true },
    });

    await this.audit.record(companyId, actorId, {
      action: "RETAIL_TRANSFER_CREATED",
      resourceType: "RetailTransfer",
      resourceId: transfer.id,
      after: { code, lines: lines.length },
    });
    return transfer;
  }

  /** Sending takes the goods out of the source warehouse, under its locks. */
  async sendTransfer(companyId: string, actorId: string, transferId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const transfer = await tx.retailTransfer.findFirst({
          where: { id: transferId, companyId },
          include: { lines: true },
        });
        if (!transfer) throw new NotFoundException("التحويل غير موجود");
        if (transfer.status !== "DRAFT") throw new BadRequestException("التحويل اتبعت خلاص أو ملغي");

        for (const line of [...transfer.lines].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
          await this.applyMovement(tx, {
            companyId,
            warehouseId: transfer.fromWarehouseId,
            variantId: line.variantId,
            kind: RetailMovementKind.TRANSFER_OUT,
            quantity: -line.quantity,
            refType: "transfer",
            refId: transfer.id,
            createdById: actorId,
          });
        }

        const updated = await tx.retailTransfer.update({
          where: { id: transfer.id },
          data: { status: "SENT", sentAt: new Date() },
          include: { lines: true },
        });
        await this.audit.record(companyId, actorId, {
          action: "RETAIL_TRANSFER_SENT",
          resourceType: "RetailTransfer",
          resourceId: transfer.id,
        });
        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  /** Receiving puts them into the destination warehouse, under its locks. */
  async receiveTransfer(companyId: string, actorId: string, transferId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const transfer = await tx.retailTransfer.findFirst({
          where: { id: transferId, companyId },
          include: { lines: true },
        });
        if (!transfer) throw new NotFoundException("التحويل غير موجود");
        if (transfer.status !== "SENT") {
          throw new BadRequestException("لازم تبعته الأول قبل ما تستلمه");
        }

        const variants = await tx.retailVariant.findMany({
          where: { id: { in: transfer.lines.map((line) => line.variantId) }, companyId },
          select: { id: true, purchasePrice: true },
        });

        for (const line of [...transfer.lines].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
          const variant = variants.find((row) => row.id === line.variantId);
          await this.applyMovement(tx, {
            companyId,
            warehouseId: transfer.toWarehouseId,
            variantId: line.variantId,
            kind: RetailMovementKind.TRANSFER_IN,
            quantity: line.quantity,
            unitCost: variant?.purchasePrice ?? 0,
            refType: "transfer",
            refId: transfer.id,
            createdById: actorId,
          });
        }

        const updated = await tx.retailTransfer.update({
          where: { id: transfer.id },
          data: { status: "RECEIVED", receivedAt: new Date() },
          include: { lines: true },
        });
        await this.audit.record(companyId, actorId, {
          action: "RETAIL_TRANSFER_RECEIVED",
          resourceType: "RetailTransfer",
          resourceId: transfer.id,
        });
        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  // ---- Stock counts ----

  async listCounts(companyId: string) {
    return this.prisma.retailStockCount.findMany({
      where: { companyId },
      include: { lines: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  async getCount(companyId: string, id: string) {
    const count = await this.prisma.retailStockCount.findFirst({
      where: { id, companyId },
      include: { lines: true },
    });
    if (!count) throw new NotFoundException("الجرد غير موجود");
    return count;
  }

  /** Opens a count sheet pre-filled with what the system believes. */
  async createCount(companyId: string, actorId: string, input: { warehouseId: string; note?: string }) {
    const warehouse = await this.prisma.retailWarehouse.findFirst({
      where: { id: input.warehouseId, companyId },
    });
    if (!warehouse) throw new NotFoundException("المستودع غير موجود");

    const balances = await this.prisma.retailStockBalance.findMany({
      where: { companyId, warehouseId: warehouse.id },
      select: { variantId: true, quantity: true },
    });
    const code = await DocumentSequencesService.nextNumber(this.prisma, companyId, "retail_count");

    const count = await this.prisma.retailStockCount.create({
      data: {
        companyId,
        warehouseId: warehouse.id,
        code,
        note: input.note ?? null,
        createdById: actorId,
        lines: {
          create: balances.map((row) => ({
            companyId,
            variantId: row.variantId,
            systemQty: row.quantity,
            countedQty: row.quantity,
          })),
        },
      },
      include: { lines: true },
    });

    await this.audit.record(companyId, actorId, {
      action: "RETAIL_COUNT_CREATED",
      resourceType: "RetailStockCount",
      resourceId: count.id,
      after: { code, lines: balances.length },
    });
    return count;
  }

  async setCountLines(
    companyId: string,
    actorId: string,
    countId: string,
    lines: Array<{ variantId: string; countedQty: number }>,
  ) {
    const count = await this.getCount(companyId, countId);
    if (count.status !== "DRAFT") throw new BadRequestException("الجرد اتعمل عليه تطبيق خلاص");

    for (const line of lines) {
      const counted = Number(line.countedQty);
      if (!Number.isInteger(counted) || counted < 0) {
        throw new BadRequestException("الكمية المعدودة لازم تكون رقمًا صحيحًا غير سالب");
      }
      await this.prisma.retailStockCountLine.updateMany({
        where: { countId: count.id, variantId: line.variantId, companyId },
        data: { countedQty: counted },
      });
    }
    return this.getCount(companyId, countId);
  }

  /** Applies the sheet: the difference of every line becomes a COUNT movement. */
  async applyCount(companyId: string, actorId: string, countId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const count = await tx.retailStockCount.findFirst({
          where: { id: countId, companyId },
          include: { lines: true },
        });
        if (!count) throw new NotFoundException("الجرد غير موجود");
        if (count.status !== "DRAFT") throw new BadRequestException("الجرد اتعمل عليه تطبيق خلاص");

        const variants = await tx.retailVariant.findMany({
          where: { id: { in: count.lines.map((line) => line.variantId) }, companyId },
          select: { id: true, purchasePrice: true },
        });

        const lines = [...count.lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
        for (const line of lines) {
          // the truth is the balance under the lock, not the snapshot taken when
          // the sheet was opened: goods may have moved while the counter walked
          const current = await this.lockBalance(tx, companyId, count.warehouseId, line.variantId);
          const delta = line.countedQty - current;
          if (delta === 0) continue;
          await this.applyMovement(tx, {
            companyId,
            warehouseId: count.warehouseId,
            variantId: line.variantId,
            kind: RetailMovementKind.COUNT,
            quantity: delta,
            // what the missing pieces cost, so the count books a real loss
            unitCost: variants.find((row) => row.id === line.variantId)?.purchasePrice ?? 0,
            refType: "count",
            refId: count.id,
            note: count.note ?? null,
            createdById: actorId,
          });
        }

        const applied = await tx.retailStockCount.update({
          where: { id: count.id },
          data: { status: "APPLIED", appliedAt: new Date() },
          include: { lines: true },
        });
        await this.audit.record(companyId, actorId, {
          action: "RETAIL_COUNT_APPLIED",
          resourceType: "RetailStockCount",
          resourceId: count.id,
        });
        return applied;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  private async balancesFor(
    tx: Prisma.TransactionClient,
    companyId: string,
    warehouseId: string,
    variantIds: string[],
  ) {
    return tx.retailStockBalance.findMany({
      where: { companyId, warehouseId, variantId: { in: variantIds } },
      include: { variant: { include: { product: true } } },
    });
  }
}
