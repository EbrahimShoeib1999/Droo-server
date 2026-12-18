import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { dayBound } from "../../common/date-bounds.js";
import { conflictError, fieldError, notFound } from "./errors.js";
import { formatCode, isUniqueViolation } from "./codes.js";
import { formatMoney, moneyOf, parseMoney, sumMinor } from "./money.js";
import { orderByOf, pageOf, pageResult } from "./query.js";
import type { CollectSalePaymentBody, PaymentListQuery, ReversePaymentBody } from "./dto/sales.dto.js";

const PAYMENT_SORT_FIELDS = ["createdAt", "paidAt", "amount"] as const;
const MAX_ALLOCATION_ATTEMPTS = 3;

function statusFor(amountMinor: number, paidMinor: number): "pending" | "partial" | "paid" {
  if (paidMinor >= amountMinor) return "paid";
  if (paidMinor > 0) return "partial";
  return "pending";
}

class ConcurrentAllocation extends Error {}

/**
 * Sale collections.
 *
 * A posted payment is a ledger entry, not a form: it is never edited and never
 * deleted. A mistake is corrected by posting a reversal next to it, so the
 * history of what was collected - and when - stays readable.
 *
 * `idempotencyKey` is required, and the unique index on
 * (companyId, idempotencyKey) is what actually stops a double charge when the
 * same request arrives twice at the same instant.
 */
@Injectable()
export class SalePaymentsService {
  private readonly logger = new Logger("SalePayments");

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private mapPayment(row: any) {
    return { ...row, amount: moneyOf(row.amount) };
  }

  private async requireContract(companyId: string, contractId: string) {
    const contract = await this.prisma.remSaleContract.findFirst({ where: { id: contractId, companyId } });
    if (!contract) throw notFound("Sale contract");
    return contract;
  }

  async list(companyId: string, contractId: string, query: PaymentListQuery) {
    await this.requireContract(companyId, contractId);
    const page = pageOf(query);
    const from = dayBound(query.from, "start");
    const to = dayBound(query.to, "end");
    const where: Prisma.RemPaymentWhereInput = {
      companyId,
      saleContractId: contractId,
      ...(query.method ? { method: query.method } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(from || to
        ? { paidAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.remPayment.findMany({
        where,
        orderBy: orderByOf(query.sort, PAYMENT_SORT_FIELDS, ["createdAt", "asc"]),
        skip: page.skip,
        take: page.limit,
      }),
      this.prisma.remPayment.count({ where }),
    ]);
    return pageResult(items.map((row) => this.mapPayment(row)), total, page);
  }

  /**
   * Record a collection and spread it over the oldest open installments.
   * Overpaying is refused rather than parked in an unallocated balance: the
   * schedule and the money collected have to agree at all times.
   */
  async collect(companyId: string, actorId: string, contractId: string, body: CollectSalePaymentBody) {
    const contract = await this.requireContract(companyId, contractId);
    if (contract.status !== "active") {
      throw conflictError(`Payments are collected on an active contract; this one is ${contract.status}`);
    }

    const amountMinor = parseMoney(body.amount, "amount");
    if (amountMinor <= 0) throw fieldError("amount", "the payment must be greater than zero");

    const replay = await this.prisma.remPayment.findFirst({
      where: { companyId, idempotencyKey: body.idempotencyKey },
    });
    if (replay) {
      if (replay.saleContractId !== contract.id) {
        throw conflictError("This idempotency key was already used for another contract");
      }
      return { ...this.mapPayment(replay), replayed: true };
    }

    const installments = await this.prisma.remSaleInstallment.findMany({
      where: { contractId: contract.id, status: { not: "void" } },
      orderBy: [{ dueDate: "asc" }, { sequenceNo: "asc" }],
    });
    const outstandingMinor = sumMinor(
      installments.map(
        (row) =>
          parseMoney(String(row.amount), "amount", { required: false }) -
          parseMoney(String(row.paidAmount), "paidAmount", { required: false }),
      ),
    );
    if (amountMinor > outstandingMinor) {
      throw fieldError(
        "amount",
        `the payment is more than the ${formatMoney(outstandingMinor)} still outstanding on this contract`,
      );
    }

    for (let attempt = 1; attempt <= MAX_ALLOCATION_ATTEMPTS; attempt++) {
      try {
        const payment = await this.allocate(companyId, actorId, contract, amountMinor, body);
        await this.audit.log({
          companyId,
          actorUserId: actorId,
          action: "REM_SALE_PAYMENT_COLLECTED",
          resourceType: "RemPayment",
          resourceId: payment.id,
          after: {
            code: payment.code,
            amount: formatMoney(amountMinor),
            contractId: contract.id,
            allocations: payment.allocations,
          },
        });
        return { ...this.mapPayment(payment), replayed: false };
      } catch (error) {
        if (error instanceof ConcurrentAllocation && attempt < MAX_ALLOCATION_ATTEMPTS) {
          continue;
        }
        // Two collectors can pick the same next number for PAY-S-nnnn; the
        // unique index on the code rejects one of them, and the retry re-reads
        // the count so it takes the next free number.
        if (isUniqueViolation(error, "code") && attempt < MAX_ALLOCATION_ATTEMPTS) {
          continue;
        }
        if (isUniqueViolation(error, "idempotencyKey")) {
          const winner = await this.prisma.remPayment.findFirst({
            where: { companyId, idempotencyKey: body.idempotencyKey },
          });
          if (winner) return { ...this.mapPayment(winner), replayed: true };
        }
        if (error instanceof ConcurrentAllocation) {
          throw conflictError("Another payment landed on this contract at the same moment; retry");
        }
        throw error;
      }
    }
    throw conflictError("Could not allocate the payment; retry");
  }

  private async allocate(
    companyId: string,
    actorId: string,
    contract: { id: string; code: string; buyerName: string; currency: string },
    amountMinor: number,
    body: CollectSalePaymentBody,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const open = await tx.remSaleInstallment.findMany({
        where: { contractId: contract.id, status: { not: "void" } },
        orderBy: [{ dueDate: "asc" }, { sequenceNo: "asc" }],
      });

      let remaining = amountMinor;
      const allocations: { installmentId: string; amount: string }[] = [];

      for (const row of open) {
        if (remaining <= 0) break;
        const amountRow = parseMoney(String(row.amount), "amount", { required: false });
        const paidRow = parseMoney(String(row.paidAmount), "paidAmount", { required: false });
        const due = amountRow - paidRow;
        if (due <= 0) continue;

        const applied = Math.min(remaining, due);
        const nextPaid = paidRow + applied;
        // Optimistic guard: the row only moves if nobody else touched it since
        // we read it. A concurrent collector loses here instead of overpaying.
        const updated = await tx.remSaleInstallment.updateMany({
          where: { id: row.id, paidAmount: row.paidAmount },
          data: { paidAmount: formatMoney(nextPaid), status: statusFor(amountRow, nextPaid) },
        });
        if (updated.count === 0) throw new ConcurrentAllocation();

        allocations.push({ installmentId: row.id, amount: formatMoney(applied) });
        remaining -= applied;
      }

      if (remaining > 0) {
        // The outstanding check ran outside this transaction; if the schedule
        // moved underneath it, refuse rather than park money in limbo.
        throw new ConcurrentAllocation();
      }

      const sequence = (await tx.remPayment.count({ where: { companyId } })) + 1;
      const payment = await tx.remPayment.create({
        data: {
          companyId,
          saleContractId: contract.id,
          code: formatCode("PAY-S", sequence),
          amount: formatMoney(amountMinor),
          method: body.method ?? "bank_transfer",
          reference: body.reference,
          paidAt: body.paidAt ? new Date(body.paidAt) : new Date(),
          allocations: allocations as unknown as Prisma.InputJsonValue,
          status: "posted",
          idempotencyKey: body.idempotencyKey,
          recordedById: actorId,
        },
      });

      const receiptSequence = (await tx.remReceipt.count({ where: { companyId } })) + 1;
      await tx.remReceipt.create({
        data: {
          companyId,
          code: formatCode("RCP", receiptSequence),
          paymentId: payment.id,
          amount: formatMoney(amountMinor),
          currency: contract.currency,
          partyName: contract.buyerName,
          issuedById: actorId,
          notes: `Receipt for ${payment.code} on sale contract ${contract.code}`,
        },
      });

      return payment;
    });
  }

  /**
   * Reverse a posted payment. The original row keeps its amount and its
   * allocations untouched - only its status becomes `reversed` - and a mirror
   * entry is posted next to it. The installments it had covered go back to
   * open so the money can be collected again properly.
   */
  async reverse(companyId: string, actorId: string, contractId: string, paymentId: string, body: ReversePaymentBody) {
    const contract = await this.requireContract(companyId, contractId);
    if (contract.status !== "active") {
      throw conflictError(`A payment can only be reversed on an active contract; this one is ${contract.status}`);
    }

    const payment = await this.prisma.remPayment.findFirst({
      where: { id: paymentId, companyId, saleContractId: contract.id },
    });
    if (!payment) throw notFound("Payment");
    if (payment.status !== "posted") {
      throw conflictError(`This payment is already ${payment.status}`);
    }
    const amountMinor = parseMoney(String(payment.amount), "amount", { required: false });
    if (amountMinor <= 0) {
      throw conflictError("A reversal or refund entry cannot itself be reversed");
    }

    const allocations = Array.isArray(payment.allocations)
      ? (payment.allocations as { installmentId: string; amount: string }[])
      : [];

    const reversal = await this.prisma.$transaction(async (tx) => {
      const mirrored: { installmentId: string; amount: string }[] = [];
      for (const allocation of allocations) {
        const row = await tx.remSaleInstallment.findFirst({
          where: { id: allocation.installmentId, contractId: contract.id },
        });
        if (!row) continue;
        const amountRow = parseMoney(String(row.amount), "amount", { required: false });
        const paidRow = parseMoney(String(row.paidAmount), "paidAmount", { required: false });
        const applied = parseMoney(allocation.amount, "amount", { required: false });
        const nextPaid = Math.max(0, paidRow - applied);
        await tx.remSaleInstallment.update({
          where: { id: row.id },
          data: { paidAmount: formatMoney(nextPaid), status: statusFor(amountRow, nextPaid) },
        });
        mirrored.push({ installmentId: row.id, amount: formatMoney(-applied) });
      }

      const sequence = (await tx.remPayment.count({ where: { companyId } })) + 1;
      const created = await tx.remPayment.create({
        data: {
          companyId,
          saleContractId: contract.id,
          code: formatCode("PAY-S", sequence),
          amount: formatMoney(-amountMinor),
          method: "reversal",
          reference: `REVERSAL:${payment.code}`,
          allocations: mirrored as unknown as Prisma.InputJsonValue,
          status: "posted",
          recordedById: actorId,
        },
      });
      await tx.remPayment.update({ where: { id: payment.id }, data: { status: "reversed" } });
      await tx.remReceipt.updateMany({
        where: { paymentId: payment.id },
        data: { notes: `Reversed by ${created.code}: ${body.reason}` },
      });
      return created;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_SALE_PAYMENT_REVERSED",
      resourceType: "RemPayment",
      resourceId: payment.id,
      before: { status: payment.status, amount: String(payment.amount) },
      after: { status: "reversed", reversalCode: reversal.code, reason: body.reason },
    });
    return { reversal: this.mapPayment(reversal), original: this.mapPayment({ ...payment, status: "reversed" }) };
  }
}
