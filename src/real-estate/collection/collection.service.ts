import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../../audit/audit.service.js";
import { PrismaService } from "../../common/prisma.service.js";
import { NotificationsService } from "../../notifications/notifications.service.js";
import {
  D,
  ListQuery,
  Money,
  badField,
  conflictForm,
  dayStart,
  daysBetween,
  money,
  orderByFor,
  paginated,
  toMoney,
} from "../leasing/support/query.js";
import {
  CreateLateFeePolicyDto,
  DepositMovementDto,
  RecordPaymentDto,
  SendReminderDto,
  UpdateLateFeePolicyDto,
} from "./dto/collection.dto.js";

export type AgingBucket = "0-30" | "31-60" | "61-90" | "90+";

export function agingBucket(daysOverdue: number): AgingBucket {
  if (daysOverdue <= 30) return "0-30";
  if (daysOverdue <= 60) return "31-60";
  if (daysOverdue <= 90) return "61-90";
  return "90+";
}

export interface LateFeePolicyLike {
  graceDays: number;
  feeType: string;
  feeValue: Prisma.Decimal;
  maxFee: Prisma.Decimal | null;
  appliesTo: string;
}

/** The late fee is always computed here, on the server, from the stored policy. */
export function lateFeeFor(
  policy: LateFeePolicyLike | null,
  remaining: Prisma.Decimal,
  daysOverdue: number,
): Prisma.Decimal {
  if (!policy) return new D(0);
  if (daysOverdue <= policy.graceDays) return new D(0);
  if (remaining.lessThanOrEqualTo(0)) return new D(0);
  let fee =
    policy.feeType === "fixed"
      ? new D(policy.feeValue)
      : remaining.times(policy.feeValue).div(100).toDecimalPlaces(2, D.ROUND_HALF_UP);
  if (policy.maxFee !== null && policy.maxFee !== undefined && fee.greaterThan(policy.maxFee)) {
    fee = new D(policy.maxFee);
  }
  return fee;
}

const INSTALLMENT_SORT: Record<string, string[]> = {
  dueDate: ["dueDate"],
  amount: ["amount"],
  paidAmount: ["paidAmount"],
  status: ["status"],
  sequenceNo: ["sequenceNo"],
  createdAt: ["createdAt"],
};

const PAYMENT_SORT: Record<string, string[]> = {
  paidAt: ["paidAt"],
  amount: ["amount"],
  createdAt: ["createdAt"],
  code: ["code"],
};

@Injectable()
export class CollectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private async nextCode(companyId: string, prefix: string, table: "payment" | "receipt"): Promise<string> {
    const count =
      table === "payment"
        ? await this.prisma.remPayment.count({ where: { companyId } })
        : await this.prisma.remReceipt.count({ where: { companyId } });
    return `${prefix}-${String(count + 1).padStart(5, "0")}`;
  }

  private paymentView(payment: any, receiptCode?: string | null) {
    return {
      ...payment,
      amount: money(payment.amount),
      receiptCode: receiptCode ?? null,
      allocations: Array.isArray(payment.allocations) ? payment.allocations : [],
    };
  }

  // ------------------------------------------------------------ installments

  async listInstallments(companyId: string, query: ListQuery) {
    const where: Prisma.RemInstallmentWhereInput = { companyId };
    if (query.raw?.leaseId) where.leaseId = String(query.raw.leaseId);
    // "overdue" is a fact about the money, not only a stored word. An installment
    // past its due date is overdue whether a writer flipped its status or not, so
    // asking for overdue also returns pending and partially paid rows whose date
    // has passed. The filter used to look for pending/partial alone, which hid
    // every row the seed had already marked "overdue" and made the arrears read
    // as zero while 244,000 was outstanding.
    const overdueAsOf = new Date();
    const overdueClause: Prisma.RemInstallmentWhereInput = {
      OR: [
        { status: "overdue" },
        { status: { in: ["pending", "partial"] }, dueDate: { lt: overdueAsOf } },
      ],
    };
    const requested = query.raw?.status
      ? String(query.raw.status).split(",").map((value) => value.trim()).filter(Boolean)
      : [];
    const wantsOverdue = requested.includes("overdue") || String(query.raw?.overdueOnly ?? "false") === "true";
    const otherStatuses = requested.filter((status) => status !== "overdue");
    if (wantsOverdue) {
      const parts: Prisma.RemInstallmentWhereInput[] = [overdueClause];
      if (otherStatuses.length) parts.push({ status: { in: otherStatuses } });
      where.AND = parts;
    } else if (otherStatuses.length) {
      where.status = otherStatuses.length > 1 ? { in: otherStatuses } : otherStatuses[0];
    }
    const dueFrom = dayStart(query.raw?.dueFrom, "dueFrom");
    const dueTo = dayStart(query.raw?.dueTo, "dueTo");
    if (dueFrom || dueTo) where.dueDate = { ...(dueFrom ? { gte: dueFrom } : {}), ...(dueTo ? { lte: dueTo } : {}) };
    if (String(query.raw?.overdueOnly ?? "false") === "true" && !dueTo) {
      where.dueDate = { ...(where.dueDate as object), lt: overdueAsOf };
    }
    if (query.q) {
      where.lease = {
        OR: [
          { tenantName: { contains: query.q, mode: "insensitive" } },
          { code: { contains: query.q, mode: "insensitive" } },
        ],
      };
    }

    const [rows, total] = await Promise.all([
      this.prisma.remInstallment.findMany({
        where,
        include: {
          lease: {
            select: {
              id: true,
              code: true,
              tenantName: true,
              currency: true,
              unit: { select: { id: true, code: true, name: true } },
            },
          },
        },
        orderBy: orderByFor(query.sort, INSTALLMENT_SORT),
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.remInstallment.count({ where }),
    ]);

    const now = new Date();
    return paginated(
      rows.map((row) => ({
        ...row,
        amount: money(row.amount),
        paidAmount: money(row.paidAmount),
        remainingAmount: money(row.amount.minus(row.paidAmount)),
        daysOverdue:
          row.status !== "paid" && row.status !== "void" && row.dueDate < now
            ? daysBetween(row.dueDate, now)
            : 0,
      })),
      total,
      query,
    );
  }

  // ---------------------------------------------------------------- payments

  async listPayments(companyId: string, query: ListQuery) {
    const where: Prisma.RemPaymentWhereInput = { companyId };
    if (query.raw?.leaseId) where.leaseId = String(query.raw.leaseId);
    if (query.raw?.method) where.method = String(query.raw.method);
    if (query.raw?.status) where.status = String(query.raw.status);
    const from = dayStart(query.raw?.from, "from");
    const to = dayStart(query.raw?.to, "to");
    if (from || to) where.paidAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    if (query.q) where.code = { contains: query.q, mode: "insensitive" };

    const [rows, total] = await Promise.all([
      this.prisma.remPayment.findMany({
        where,
        include: {
          lease: { select: { id: true, code: true, tenantName: true, unit: { select: { code: true } } } },
        },
        orderBy: orderByFor(query.sort, PAYMENT_SORT),
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.remPayment.count({ where }),
    ]);

    const receipts = await this.prisma.remReceipt.findMany({
      where: { companyId, paymentId: { in: rows.map((row) => row.id) } },
      select: { paymentId: true, code: true },
    });
    const receiptByPayment = new Map(receipts.map((row) => [row.paymentId as string, row.code]));
    return paginated(
      rows.map((row) => this.paymentView(row, receiptByPayment.get(row.id))),
      total,
      query,
    );
  }

  /**
   * Posting a payment:
   *  - `idempotencyKey` is mandatory and unique per company, so a double submit or a
   *    retried request returns the payment that already exists instead of posting twice;
   *  - installment rows are locked (`FOR UPDATE`) inside the transaction, so two
   *    concurrent payments cannot both spend the same outstanding balance;
   *  - a receipt is issued in the same transaction.
   */
  async recordPayment(companyId: string, actorId: string, dto: RecordPaymentDto, attempt = 0): Promise<any> {
    const existing = await this.prisma.remPayment.findFirst({
      where: { companyId, idempotencyKey: dto.idempotencyKey },
      include: { lease: { select: { code: true, tenantName: true } } },
    });
    if (existing) {
      const receipt = await this.prisma.remReceipt.findUnique({ where: { paymentId: existing.id } });
      return { ...this.paymentView(existing, receipt?.code), idempotentReplay: true };
    }

    const lease = await this.prisma.remLease.findFirst({
      where: { id: dto.leaseId, companyId },
      select: { id: true, code: true, tenantName: true, status: true, currency: true },
    });
    if (!lease) badField("leaseId", "lease not found in this company");
    if (!["active", "terminated", "expired"].includes(lease!.status)) {
      conflictForm(`Payments can only be posted against an activated lease (current status: ${lease!.status})`);
    }

    const amount = toMoney(dto.amount, "amount");
    if (amount.lessThanOrEqualTo(0)) badField("amount", "must be greater than zero");

    try {
      const posted = await this.prisma.$transaction(async (tx) => {
        // Serialize concurrent posts for this lease on the installment rows.
        await tx.$queryRaw`SELECT id FROM "RemInstallment" WHERE "leaseId" = ${lease!.id} FOR UPDATE`;

        const installments = await tx.remInstallment.findMany({
          where: { companyId, leaseId: lease!.id },
          orderBy: { sequenceNo: "asc" },
        });
        const outstanding = installments
          .filter((row) => row.status !== "paid" && row.status !== "void")
          .reduce((sum, row) => sum.plus(row.amount.minus(row.paidAmount)), new D(0));
        if (amount.greaterThan(outstanding)) {
          badField("amount", `exceeds the outstanding balance (${outstanding.toFixed(2)})`);
        }

        let remaining: Money = amount;
        const allocations: Array<{ installmentId: string; sequenceNo: number; amount: string }> = [];
        for (const installment of installments) {
          if (remaining.lessThanOrEqualTo(0)) break;
          if (installment.status === "paid" || installment.status === "void") continue;
          const due = installment.amount.minus(installment.paidAmount);
          if (due.lessThanOrEqualTo(0)) continue;
          const applied = remaining.lessThan(due) ? remaining : due;
          const newPaid = installment.paidAmount.plus(applied).toDecimalPlaces(2, D.ROUND_HALF_UP);
          await tx.remInstallment.update({
            where: { id: installment.id },
            data: {
              paidAmount: newPaid,
              status: newPaid.greaterThanOrEqualTo(installment.amount) ? "paid" : "partial",
            },
          });
          allocations.push({ installmentId: installment.id, sequenceNo: installment.sequenceNo, amount: applied.toFixed(2) });
          remaining = remaining.minus(applied);
        }

        const code = await this.nextCode(companyId, "PAY", "payment");
        const payment = await tx.remPayment.create({
          data: {
            companyId,
            leaseId: lease!.id,
            code,
            amount,
            method: dto.method ?? "bank_transfer",
            reference: dto.reference,
            paidAt: dto.paidAt ? new Date(dto.paidAt) : new Date(),
            allocations: allocations as unknown as Prisma.InputJsonValue,
            idempotencyKey: dto.idempotencyKey,
            recordedById: actorId,
            status: "posted",
          },
        });

        const receipt = await tx.remReceipt.create({
          data: {
            companyId,
            code: await this.nextCode(companyId, "RCP", "receipt"),
            paymentId: payment.id,
            amount,
            currency: lease!.currency,
            issuedById: actorId,
            partyName: lease!.tenantName,
            notes: `Rent payment ${payment.code} for lease ${lease!.code}`,
          },
        });
        return { payment, receipt, outstandingAfter: outstanding.minus(amount) };
      });

      await this.audit.log({
        companyId,
        actorUserId: actorId,
        action: "REM_PAYMENT_POSTED",
        resourceType: "RemPayment",
        resourceId: posted.payment.id,
        after: {
          code: posted.payment.code,
          amount: money(amount),
          leaseId: lease!.id,
          receipt: posted.receipt.code,
          outstandingAfter: posted.outstandingAfter.toFixed(2),
        },
      });
      return {
        ...this.paymentView(posted.payment, posted.receipt.code),
        receipt: { ...posted.receipt, amount: money(posted.receipt.amount) },
        outstandingAfter: posted.outstandingAfter.toFixed(2),
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const replay = await this.prisma.remPayment.findFirst({
          where: { companyId, idempotencyKey: dto.idempotencyKey },
        });
        if (replay) return { ...this.paymentView(replay), idempotentReplay: true };
        // Two posts raced for the same display code: the transaction rolled back,
        // so re-running it allocates the next code.
        if (attempt < 3) return this.recordPayment(companyId, actorId, dto, attempt + 1);
      }
      throw error;
    }
  }

  /**
   * A posted payment is never edited or deleted. Reversing it posts a compensating
   * entry that restores the installments it had settled, and marks the original.
   */
  async reversePayment(companyId: string, actorId: string, paymentId: string, reason: string) {
    const payment = await this.prisma.remPayment.findFirst({ where: { id: paymentId, companyId } });
    if (!payment) throw new NotFoundException("Payment not found");
    if (payment.status !== "posted") conflictForm(`Only a posted payment can be reversed (current status: ${payment.status})`);
    if (!payment.leaseId) conflictForm("This payment is not attached to a lease");

    const allocations = Array.isArray(payment.allocations)
      ? (payment.allocations as Array<{ installmentId: string; amount: string }>)
      : [];

    const reversal = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "RemInstallment" WHERE "leaseId" = ${payment.leaseId} FOR UPDATE`;

      for (const allocation of allocations) {
        const installment = await tx.remInstallment.findUnique({ where: { id: allocation.installmentId } });
        if (!installment) continue;
        const restored = installment.paidAmount.minus(new D(allocation.amount));
        const paidAmount = restored.lessThan(0) ? new D(0) : restored;
        await tx.remInstallment.update({
          where: { id: installment.id },
          data: {
            paidAmount,
            status: paidAmount.lessThanOrEqualTo(0) ? "pending" : paidAmount.greaterThanOrEqualTo(installment.amount) ? "paid" : "partial",
          },
        });
      }

      await tx.remPayment.update({ where: { id: payment.id }, data: { status: "reversed" } });
      return tx.remPayment.create({
        data: {
          companyId,
          leaseId: payment.leaseId,
          code: await this.nextCode(companyId, "REV", "payment"),
          amount: payment.amount.negated(),
          method: payment.method,
          reference: `Reversal of ${payment.code}: ${reason}`,
          paidAt: new Date(),
          allocations: allocations.map((allocation) => ({ ...allocation, amount: `-${allocation.amount}` })) as unknown as Prisma.InputJsonValue,
          recordedById: actorId,
          status: "reversal",
        },
      });
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PAYMENT_REVERSED",
      resourceType: "RemPayment",
      resourceId: payment.id,
      after: { reversalId: reversal.id, reason, amount: money(payment.amount) },
    });
    return { original: this.paymentView(payment), reversal: this.paymentView(reversal) };
  }

  // ---------------------------------------------------------------- deposits

  async listDeposits(companyId: string, query: ListQuery) {
    const where: Prisma.RemDepositWhereInput = { companyId };
    if (query.raw?.leaseId) where.leaseId = String(query.raw.leaseId);
    if (query.raw?.status) where.status = String(query.raw.status);
    if (query.q) where.lease = { tenantName: { contains: query.q, mode: "insensitive" } };

    const [rows, total] = await Promise.all([
      this.prisma.remDeposit.findMany({
        where,
        include: { lease: { select: { id: true, code: true, tenantName: true, unit: { select: { code: true } } } } },
        orderBy: { createdAt: "desc" },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.remDeposit.count({ where }),
    ]);
    return paginated(
      rows.map((row) => ({ ...row, amount: money(row.amount), heldAmount: money(row.heldAmount) })),
      total,
      query,
    );
  }

  private async depositMovement(companyId: string, actorId: string, id: string, dto: DepositMovementDto, kind: "refund" | "deduct") {
    const deposit = await this.prisma.remDeposit.findFirst({ where: { id, companyId } });
    if (!deposit) throw new NotFoundException("Deposit not found");
    if (deposit.status === "settled" || deposit.status === "refunded") {
      conflictForm(`Deposit is already ${deposit.status}`);
    }
    const amount = toMoney(dto.amount, "amount");
    if (amount.lessThanOrEqualTo(0)) badField("amount", "must be greater than zero");
    if (amount.greaterThan(deposit.heldAmount)) {
      badField("amount", `exceeds the held amount (${deposit.heldAmount.toFixed(2)})`);
    }

    const heldAmount = deposit.heldAmount.minus(amount);
    const deductions = Array.isArray(deposit.deductions) ? [...(deposit.deductions as any[])] : [];
    deductions.push({ type: kind, amount: amount.toFixed(2), reason: dto.reason, at: new Date().toISOString(), by: actorId });

    const updated = await this.prisma.remDeposit.update({
      where: { id },
      data: {
        heldAmount,
        deductions: deductions as unknown as Prisma.InputJsonValue,
        status: heldAmount.equals(0) ? (kind === "refund" ? "refunded" : "settled") : deposit.status,
        refundedAt: kind === "refund" && heldAmount.equals(0) ? new Date() : deposit.refundedAt,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: kind === "refund" ? "REM_DEPOSIT_REFUNDED" : "REM_DEPOSIT_DEDUCTED",
      resourceType: "RemDeposit",
      resourceId: id,
      after: { amount: money(amount), reason: dto.reason, heldAfter: heldAmount.toFixed(2) },
    });
    return { ...updated, amount: money(updated.amount), heldAmount: money(updated.heldAmount) };
  }

  refundDeposit(companyId: string, actorId: string, id: string, dto: DepositMovementDto) {
    return this.depositMovement(companyId, actorId, id, dto, "refund");
  }

  deductDeposit(companyId: string, actorId: string, id: string, dto: DepositMovementDto) {
    return this.depositMovement(companyId, actorId, id, dto, "deduct");
  }

  async listReceipts(companyId: string, query: ListQuery) {
    const where: Prisma.RemReceiptWhereInput = { companyId };
    if (query.q) {
      where.OR = [
        { code: { contains: query.q, mode: "insensitive" } },
        { partyName: { contains: query.q, mode: "insensitive" } },
      ];
    }
    const from = dayStart(query.raw?.from, "from");
    const to = dayStart(query.raw?.to, "to");
    if (from || to) where.issuedAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };

    const [rows, total] = await Promise.all([
      this.prisma.remReceipt.findMany({
        where,
        orderBy: { issuedAt: "desc" },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.remReceipt.count({ where }),
    ]);
    return paginated(rows.map((row) => ({ ...row, amount: money(row.amount) })), total, query);
  }

  // ----------------------------------------------------------------- arrears

  private async activePolicy(companyId: string): Promise<LateFeePolicyLike | null> {
    const policy = await this.prisma.remLateFeePolicy.findFirst({
      where: { companyId, active: true },
      orderBy: { createdAt: "desc" },
    });
    if (!policy) return null;
    return {
      graceDays: policy.graceDays,
      feeType: policy.feeType,
      feeValue: policy.feeValue,
      maxFee: policy.maxFee,
      appliesTo: policy.appliesTo,
    };
  }

  /**
   * Aging of every unpaid installment into 0-30 / 31-60 / 61-90 / 90+ days,
   * aggregated per lease, with the late fee computed server-side from the policy.
   * This endpoint belongs to S4 and is the one the collection screen reads.
   */
  async arrears(companyId: string, query: ListQuery) {
    const asOf = dayStart(query.raw?.asOf, "asOf") ?? new Date();
    const policy = await this.activePolicy(companyId);

    const installments = await this.prisma.remInstallment.findMany({
      where: {
        companyId,
        // "overdue" is a stored word AND a fact about the money. Rows a writer
        // already flipped to overdue are the oldest arrears there are, so leaving
        // them out made the arrears report say zero while 218,000 was outstanding.
        status: { in: ["pending", "partial", "overdue"] },
        dueDate: { lt: asOf },
        lease: { status: { in: ["active", "expired", "terminated"] } },
      },
      include: {
        lease: {
          select: {
            id: true,
            code: true,
            tenantName: true,
            tenantPhone: true,
            currency: true,
            unit: { select: { code: true, name: true } },
          },
        },
      },
    });

    const byLease = new Map<string, any>();
    for (const installment of installments) {
      const key = installment.leaseId;
      const days = daysBetween(installment.dueDate, asOf);
      const remaining = installment.amount.minus(installment.paidAmount);
      if (remaining.lessThanOrEqualTo(0)) continue;
      const entry =
        byLease.get(key) ??
        {
          leaseId: key,
          leaseCode: installment.lease.code,
          tenantName: installment.lease.tenantName,
          tenantPhone: installment.lease.tenantPhone,
          unitCode: installment.lease.unit?.code ?? null,
          unitName: installment.lease.unit?.name ?? null,
          currency: installment.lease.currency,
          dueAmount: new D(0),
          paidAmount: new D(0),
          overdueAmount: new D(0),
          lateFeeAmount: new D(0),
          oldestDueDate: installment.dueDate as Date,
          buckets: { "0-30": new D(0), "31-60": new D(0), "61-90": new D(0), "90+": new D(0) },
        };
      entry.dueAmount = entry.dueAmount.plus(installment.amount);
      entry.paidAmount = entry.paidAmount.plus(installment.paidAmount);
      entry.overdueAmount = entry.overdueAmount.plus(remaining);
      const bucket = agingBucket(days);
      entry.buckets[bucket] = entry.buckets[bucket].plus(remaining);
      if (installment.dueDate < entry.oldestDueDate) entry.oldestDueDate = installment.dueDate;
      if (policy && policy.appliesTo !== "total") {
        entry.lateFeeAmount = entry.lateFeeAmount.plus(lateFeeFor(policy, remaining, days));
      }
      byLease.set(key, entry);
    }

    let items = Array.from(byLease.values()).map((entry) => {
      const worst = (Object.keys(entry.buckets) as AgingBucket[])
        .filter((bucket) => entry.buckets[bucket].greaterThan(0))
        .pop() as AgingBucket | undefined;
      const lateFeeAmount =
        policy && policy.appliesTo === "total"
          ? lateFeeFor(policy, entry.overdueAmount, daysBetween(entry.oldestDueDate, asOf))
          : entry.lateFeeAmount;
      return {
        ...entry,
        bucket: worst ?? "0-30",
        dueAmount: money(entry.dueAmount),
        paidAmount: money(entry.paidAmount),
        overdueAmount: money(entry.overdueAmount),
        lateFeeAmount: money(lateFeeAmount),
        buckets: {
          "0-30": money(entry.buckets["0-30"]),
          "31-60": money(entry.buckets["31-60"]),
          "61-90": money(entry.buckets["61-90"]),
          "90+": money(entry.buckets["90+"]),
        },
      };
    });

    const totals = items.reduce(
      (sum, item) => ({
        overdueAmount: sum.overdueAmount.plus(new D(item.overdueAmount ?? 0)),
        lateFeeAmount: sum.lateFeeAmount.plus(new D(item.lateFeeAmount ?? 0)),
        leases: sum.leases + 1,
      }),
      { overdueAmount: new D(0), lateFeeAmount: new D(0), leases: 0 },
    );

    if (query.raw?.bucket) {
      const bucket = String(query.raw.bucket);
      if (!["0-30", "31-60", "61-90", "90+"].includes(bucket)) badField("bucket", "must be one of 0-30, 31-60, 61-90, 90+");
      items = items.filter((item) => new D(item.buckets[bucket as AgingBucket] ?? "0").greaterThan(0));
    }
    if (query.q) {
      const needle = query.q.toLowerCase();
      items = items.filter(
        (item) =>
          String(item.tenantName ?? "").toLowerCase().includes(needle) ||
          String(item.leaseCode ?? "").toLowerCase().includes(needle) ||
          String(item.unitCode ?? "").toLowerCase().includes(needle),
      );
    }

    const dir = query.sort.dir === "asc" ? 1 : -1;
    const field = query.sort.field;
    items.sort((left: any, right: any) => {
      const a = field === "overdueAmount" || field === "lateFeeAmount" ? new D(left[field]) : left[field];
      const b = field === "overdueAmount" || field === "lateFeeAmount" ? new D(right[field]) : right[field];
      if (a === b) return 0;
      return (a > b ? 1 : -1) * dir;
    });

    return {
      items: items.slice(query.skip, query.skip + query.limit),
      total: items.length,
      page: query.page,
      limit: query.limit,
      asOf,
      totals: {
        leases: totals.leases,
        overdueAmount: money(totals.overdueAmount),
        lateFeeAmount: money(totals.lateFeeAmount),
        buckets: {
          "0-30": money(items.reduce((sum, item) => sum.plus(new D(String(item.buckets["0-30"] ?? "0"))), new D(0))),
          "31-60": money(items.reduce((sum, item) => sum.plus(new D(String(item.buckets["31-60"] ?? "0"))), new D(0))),
          "61-90": money(items.reduce((sum, item) => sum.plus(new D(String(item.buckets["61-90"] ?? "0"))), new D(0))),
          "90+": money(items.reduce((sum, item) => sum.plus(new D(String(item.buckets["90+"] ?? "0"))), new D(0))),
        },
      },
    };
  }

  /** Late fees for one lease, computed from the stored policy — never from the client. */
  async leaseLateFees(companyId: string, leaseId: string, asOfRaw?: string) {
    const lease = await this.prisma.remLease.findFirst({ where: { id: leaseId, companyId } });
    if (!lease) throw new NotFoundException("Lease not found");
    const asOf = dayStart(asOfRaw, "asOf") ?? new Date();
    const policy = await this.activePolicy(companyId);
    const installments = await this.prisma.remInstallment.findMany({
      where: { companyId, leaseId, status: { in: ["pending", "partial"] } },
      orderBy: { sequenceNo: "asc" },
    });

    const rows = installments
      .filter((row) => row.dueDate < asOf)
      .map((row) => {
        const remaining = row.amount.minus(row.paidAmount);
        const daysOverdue = daysBetween(row.dueDate, asOf);
        return {
          installmentId: row.id,
          sequenceNo: row.sequenceNo,
          dueDate: row.dueDate,
          amount: money(row.amount),
          paidAmount: money(row.paidAmount),
          remainingAmount: money(remaining),
          daysOverdue,
          lateFeeAmount: money(lateFeeFor(policy, remaining, daysOverdue)),
        };
      });

    const totalOverdue = rows.reduce((sum, row) => sum.plus(new D(row.remainingAmount ?? 0)), new D(0));
    const totalLateFee = rows.reduce((sum, row) => sum.plus(new D(row.lateFeeAmount ?? 0)), new D(0));
    return {
      leaseId,
      asOf,
      policy: policy
        ? {
            graceDays: policy.graceDays,
            feeType: policy.feeType,
            feeValue: money(policy.feeValue),
            maxFee: money(policy.maxFee),
            appliesTo: policy.appliesTo,
          }
        : null,
      items: rows,
      totals: { overdueAmount: money(totalOverdue), lateFeeAmount: money(totalLateFee) },
    };
  }

  // ------------------------------------------------------- late fee policies

  async listPolicies(companyId: string) {
    const rows = await this.prisma.remLateFeePolicy.findMany({
      where: { companyId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((row) => ({
      ...row,
      feeValue: money(row.feeValue),
      maxFee: money(row.maxFee),
    }));
  }

  private policyData(dto: CreateLateFeePolicyDto | UpdateLateFeePolicyDto) {
    const feeValue = dto.feeValue !== undefined ? toMoney(dto.feeValue, "feeValue") : undefined;
    if (feeValue && feeValue.lessThan(0)) badField("feeValue", "must be zero or greater");
    if (dto.feeType === "percent" && feeValue && feeValue.greaterThan(100)) {
      badField("feeValue", "a percent fee cannot exceed 100");
    }
    const maxFee = dto.maxFee !== undefined ? toMoney(dto.maxFee, "maxFee") : undefined;
    return {
      ...(dto.graceDays !== undefined && { graceDays: dto.graceDays }),
      ...(dto.feeType !== undefined && { feeType: dto.feeType }),
      ...(feeValue !== undefined && { feeValue }),
      ...(maxFee !== undefined && { maxFee }),
      ...(dto.appliesTo !== undefined && { appliesTo: dto.appliesTo }),
      ...(dto.active !== undefined && { active: dto.active }),
    };
  }

  async createPolicy(companyId: string, actorId: string, dto: CreateLateFeePolicyDto) {
    const data = this.policyData(dto);
    const created = await this.prisma.$transaction(async (tx) => {
      if (data.active !== false) {
        await tx.remLateFeePolicy.updateMany({ where: { companyId, active: true }, data: { active: false } });
      }
      return tx.remLateFeePolicy.create({
        data: {
          companyId,
          graceDays: data.graceDays ?? 0,
          feeType: data.feeType ?? "percent",
          feeValue: data.feeValue ?? new D(0),
          maxFee: data.maxFee ?? null,
          appliesTo: data.appliesTo ?? "both",
          active: data.active ?? true,
        },
      });
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LATE_FEE_POLICY_CREATED",
      resourceType: "RemLateFeePolicy",
      resourceId: created.id,
      after: { feeType: created.feeType, feeValue: money(created.feeValue), graceDays: created.graceDays },
    });
    return { ...created, feeValue: money(created.feeValue), maxFee: money(created.maxFee) };
  }

  async updatePolicy(companyId: string, actorId: string, id: string, dto: UpdateLateFeePolicyDto) {
    const policy = await this.prisma.remLateFeePolicy.findFirst({ where: { id, companyId } });
    if (!policy) throw new NotFoundException("Late fee policy not found");
    const data = this.policyData(dto);
    const updated = await this.prisma.$transaction(async (tx) => {
      if (data.active === true) {
        await tx.remLateFeePolicy.updateMany({
          where: { companyId, active: true, id: { not: id } },
          data: { active: false },
        });
      }
      return tx.remLateFeePolicy.update({ where: { id }, data });
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LATE_FEE_POLICY_UPDATED",
      resourceType: "RemLateFeePolicy",
      resourceId: id,
    });
    return { ...updated, feeValue: money(updated.feeValue), maxFee: money(updated.maxFee) };
  }

  // --------------------------------------------------------------- reminders

  /** A reminder is a recorded notification to the people who run the company. */
  async sendReminder(companyId: string, actorId: string, dto: SendReminderDto) {
    const lease = await this.prisma.remLease.findFirst({
      where: { id: dto.leaseId, companyId },
      select: { id: true, code: true, tenantName: true },
    });
    if (!lease) badField("leaseId", "lease not found in this company");

    const fees = await this.leaseLateFees(companyId, dto.leaseId);
    if (new D(fees.totals.overdueAmount ?? "0").lessThanOrEqualTo(0)) {
      conflictForm("This lease has no overdue installments to remind about");
    }

    const adminIds = await this.notifications.companyAdminIds(companyId, actorId);
    const title = `Overdue rent reminder — ${lease!.code}`;
    const message =
      `${lease!.tenantName}: ${fees.totals.overdueAmount} overdue, late fee ${fees.totals.lateFeeAmount}.` +
      (dto.note ? ` ${dto.note}` : "");
    for (const userId of adminIds) {
      await this.notifications.create({
        companyId,
        userId,
        title,
        message,
        type: "rem_rent_overdue",
        link: `/real-estate/leases/${lease!.id}`,
        params: {
          leaseId: lease!.id,
          overdueAmount: fees.totals.overdueAmount,
          lateFeeAmount: fees.totals.lateFeeAmount,
        },
      });
    }

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_RENT_REMINDER_SENT",
      resourceType: "RemLease",
      resourceId: lease!.id,
      after: { notified: adminIds.length, overdueAmount: fees.totals.overdueAmount, note: dto.note },
    });
    return {
      leaseId: lease!.id,
      leaseCode: lease!.code,
      overdueAmount: fees.totals.overdueAmount,
      lateFeeAmount: fees.totals.lateFeeAmount,
      notifiedUserIds: adminIds,
    };
  }
}
