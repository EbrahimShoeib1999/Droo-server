import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { assertTenantRefs } from "../../common/tenant-refs.js";
import { dayBound } from "../../common/date-bounds.js";
import { conflictError, fieldError, fieldsError, notFound } from "./errors.js";
import { formatCode, isUniqueViolation, withCodeRetry } from "./codes.js";
import { formatMoney, moneyOf, parseMoney, sumMinor } from "./money.js";
import { buildSchedule, FREQUENCIES, type Frequency } from "./installments.js";
import { orderByOf, pageOf, pageResult, searchOf } from "./query.js";
import { CONTRACT_STATUSES } from "./states.js";
import { SalesReservationsService } from "./reservations.service.js";
import type {
  CancelSaleContractBody,
  ConvertReservationBody,
  CreateSaleContractBody,
  InstallmentPlanBody,
  SaleContractListQuery,
  SaleInstallmentListQuery,
  UpdateSaleContractBody,
} from "./dto/sales.dto.js";

const CONTRACT_SORT_FIELDS = ["createdAt", "updatedAt", "totalAmount", "status", "signedAt"] as const;

interface PlanShape {
  frequency: string;
  installmentsCount: number | null;
  startDate: Date;
  customRows: { dueDate: string | Date; amount: string | number }[] | null;
}

@Injectable()
export class SaleContractsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly reservations: SalesReservationsService,
  ) {}

  /* ------------------------------------------------------------- mapping */

  private mapInstallment(row: any) {
    return {
      ...row,
      amount: moneyOf(row.amount),
      paidAmount: moneyOf(row.paidAmount),
      outstanding: formatMoney(
        parseMoney(String(row.amount), "amount", { required: false }) -
          parseMoney(String(row.paidAmount), "paidAmount", { required: false }),
      ),
    };
  }

  private mapPayment(row: any) {
    return { ...row, amount: moneyOf(row.amount) };
  }

  private mapContract(contract: any, extras: Record<string, unknown> = {}) {
    if (!contract) return contract;
    return {
      ...contract,
      totalAmount: moneyOf(contract.totalAmount),
      downPayment: moneyOf(contract.downPayment),
      commissionAmount: moneyOf(contract.commissionAmount),
      ...extras,
    };
  }

  private async require(companyId: string, id: string) {
    const contract = await this.prisma.remSaleContract.findFirst({ where: { id, companyId } });
    if (!contract) throw notFound("Sale contract");
    return contract;
  }

  /* ---------------------------------------------------------------- reads */

  async list(companyId: string, query: SaleContractListQuery) {
    const page = pageOf(query);
    const q = searchOf(query.q);
    if (query.status && !CONTRACT_STATUSES.includes(query.status as any)) {
      throw fieldError("status", `status must be one of ${CONTRACT_STATUSES.join(", ")}`);
    }
    const from = dayBound(query.from, "start");
    const to = dayBound(query.to, "end");

    const where: Prisma.RemSaleContractWhereInput = {
      companyId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.unitId ? { unitId: query.unitId } : {}),
      ...(query.buyerId ? { customerId: query.buyerId } : {}),
      ...(query.propertyId ? { unit: { propertyId: query.propertyId } } : {}),
      ...(from || to
        ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q, mode: "insensitive" as const } },
              { buyerName: { contains: q, mode: "insensitive" as const } },
              { buyerPhone: { contains: q } },
              { unit: { code: { contains: q, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.remSaleContract.findMany({
        where,
        orderBy: orderByOf(query.sort, CONTRACT_SORT_FIELDS),
        skip: page.skip,
        take: page.limit,
        include: {
          unit: { select: { id: true, code: true, name: true, unitType: true, occupancyStatus: true } },
          plan: { select: { frequency: true, installmentsCount: true, startDate: true, downPayment: true } },
        },
      }),
      this.prisma.remSaleContract.count({ where }),
    ]);

    return pageResult(
      rows.map((row) =>
        this.mapContract(row, {
          plan: row.plan
            ? { ...row.plan, downPayment: moneyOf(row.plan.downPayment) }
            : null,
        }),
      ),
      total,
      page,
    );
  }

  async get(companyId: string, id: string) {
    const contract = await this.prisma.remSaleContract.findFirst({
      where: { id, companyId },
      include: {
        unit: { select: { id: true, code: true, name: true, unitType: true, occupancyStatus: true } },
        plan: true,
        installments: { orderBy: { sequenceNo: "asc" } },
        payments: { orderBy: { createdAt: "asc" } },
        reservation: { select: { id: true, code: true, status: true, expiresAt: true } },
      },
    });
    if (!contract) throw notFound("Sale contract");

    const commission = await this.prisma.remCommission.findFirst({
      where: { companyId, contractId: contract.id },
      orderBy: { createdAt: "desc" },
    });

    const installments = contract.installments.map((row) => this.mapInstallment(row));
    const payments = contract.payments.map((row) => this.mapPayment(row));

    const outstandingMinor = contract.installments
      .filter((row) => row.status !== "void")
      .reduce(
        (total, row) =>
          total +
          (parseMoney(String(row.amount), "amount", { required: false }) -
            parseMoney(String(row.paidAmount), "paidAmount", { required: false })),
        0,
      );
    // Reversed rows stay in the ledger (their mirror entry offsets them), so the
    // net collected is the sum over both posted and reversed entries.
    const collectedMinor = contract.payments
      .filter((row) => row.status === "posted" || row.status === "reversed")
      .reduce((total, row) => total + parseMoney(String(row.amount), "amount", { required: false }), 0);
    const nextDue = contract.installments.find(
      (row) =>
        row.status !== "void" &&
        row.status !== "paid" &&
        parseMoney(String(row.paidAmount), "paidAmount", { required: false }) <
          parseMoney(String(row.amount), "amount", { required: false }),
    );

    return this.mapContract(contract, {
      plan: contract.plan
        ? {
            ...contract.plan,
            downPayment: moneyOf(contract.plan.downPayment),
            totalAmount: moneyOf(contract.plan.totalAmount),
          }
        : null,
      installments,
      payments,
      commission: commission ? { ...commission, amount: moneyOf(commission.amount) } : null,
      collected: formatMoney(collectedMinor),
      outstanding: formatMoney(outstandingMinor),
      nextDueDate: nextDue ? nextDue.dueDate : null,
    });
  }

  /* --------------------------------------------------------------- writes */

  private planShape(plan: InstallmentPlanBody): PlanShape {
    if (!FREQUENCIES.includes(plan.frequency as Frequency)) {
      throw fieldError("plan.frequency", `frequency must be one of ${FREQUENCIES.join(", ")}`);
    }
    const startDate = new Date(plan.startDate);
    if (Number.isNaN(startDate.getTime())) throw fieldError("plan.startDate", "a valid date is required");
    return {
      frequency: plan.frequency,
      installmentsCount: plan.installmentsCount ?? null,
      startDate,
      customRows: plan.installments ?? null,
    };
  }

  /**
   * Write (or replace) the schedule for a contract. Every row is rebuilt from
   * the contract total, so the schedule can never drift from what the contract
   * says: it is regenerated, not patched row by row.
   */
  private async writePlan(
    tx: Prisma.TransactionClient,
    companyId: string,
    contractId: string,
    totalMinor: number,
    downMinor: number,
    shape: PlanShape,
    currency: string,
  ) {
    const rows = buildSchedule({
      totalMinor,
      downPaymentMinor: downMinor,
      frequency: shape.frequency as Frequency,
      installmentsCount: shape.installmentsCount,
      startDate: shape.startDate,
      customRows: shape.customRows,
    });

    await tx.remSaleInstallment.deleteMany({ where: { contractId } });
    await tx.remInstallmentPlan.deleteMany({ where: { contractId } });
    const periodic = shape.frequency === "custom" ? rows.length - (downMinor > 0 ? 1 : 0) : (shape.installmentsCount ?? rows.length);
    await tx.remInstallmentPlan.create({
      data: {
        companyId,
        contractId,
        frequency: shape.frequency,
        installmentsCount: periodic,
        downPayment: formatMoney(downMinor),
        startDate: shape.startDate,
        totalAmount: formatMoney(totalMinor),
        currency,
      },
    });
    await tx.remSaleInstallment.createMany({
      data: rows.map((row) => ({
        companyId,
        contractId,
        sequenceNo: row.sequenceNo,
        dueDate: row.dueDate,
        amount: formatMoney(row.amountMinor),
        paidAmount: "0.00",
        status: "pending",
      })),
    });
    return rows;
  }

  async create(companyId: string, actorId: string, body: CreateSaleContractBody) {
    const unit = await this.prisma.remUnit.findFirst({
      where: { id: body.unitId, companyId },
      select: {
        id: true,
        code: true,
        archived: true,
        maintenanceHold: true,
        occupancyStatus: true,
        currency: true,
        propertyId: true,
      },
    });
    if (!unit) throw fieldError("unitId", "unit not found in your company");
    if (unit.archived) throw conflictError(`Unit ${unit.code} is archived`);
    if (unit.maintenanceHold) throw conflictError(`Unit ${unit.code} is under a maintenance hold`);

    await assertTenantRefs(companyId, [
      { value: body.customerId, model: this.prisma.customer, label: "customer" },
    ]);

    const totalMinor = parseMoney(body.totalAmount, "totalAmount");
    if (totalMinor <= 0) throw fieldError("totalAmount", "the contract total must be greater than zero");
    const downMinor = parseMoney(body.downPayment, "downPayment", { required: false });
    const commissionMinor = parseMoney(body.commissionAmount, "commissionAmount", { required: false });
    if (downMinor < 0) throw fieldError("downPayment", "the down payment cannot be negative");
    if (downMinor > totalMinor) throw fieldError("downPayment", "the down payment cannot exceed the contract total");
    if (commissionMinor < 0) throw fieldError("commissionAmount", "the commission cannot be negative");

    const shape = body.plan ? this.planShape(body.plan) : null;

    let reservation: { id: string; unitId: string; status: string } | null = null;
    if (body.reservationId) {
      const found = await this.prisma.remReservation.findFirst({
        where: { id: body.reservationId, companyId },
        select: { id: true, unitId: true, status: true },
      });
      if (!found) throw fieldError("reservationId", "reservation not found in your company");
      if (found.unitId !== unit.id) throw fieldError("reservationId", "the reservation holds a different unit");
      if (found.status !== "active") throw conflictError(`Reservation is ${found.status}`);
      reservation = found;
    } else {
      // No reservation to inherit: the unit itself has to be free.
      await this.reservations.assertUnitFree(companyId, unit);
    }

    const created = await withCodeRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const sequence = (await tx.remSaleContract.count({ where: { companyId } })) + 1;
        const contract = await tx.remSaleContract.create({
          data: {
            companyId,
            code: body.code?.trim() || formatCode("SAL", sequence),
            unitId: unit.id,
            reservationId: reservation?.id,
            buyerName: body.buyerName,
            buyerPhone: body.buyerPhone,
            buyerEmail: body.buyerEmail,
            buyerNationalId: body.buyerNationalId,
            customerId: body.customerId,
            totalAmount: formatMoney(totalMinor),
            downPayment: formatMoney(downMinor),
            currency: body.currency ?? unit.currency ?? "SAR",
            status: "draft",
            signedAt: body.signedAt ? new Date(body.signedAt) : null,
            commissionAmount: formatMoney(commissionMinor),
            commissionAgentId: body.commissionAgentId,
            createdById: actorId,
            notes: body.notes,
          },
        });

        if (shape) {
          await this.writePlan(
            tx,
            companyId,
            contract.id,
            totalMinor,
            downMinor,
            shape,
            body.currency ?? unit.currency ?? "SAR",
          );
        }
        if (reservation) {
          await tx.remReservation.update({
            where: { id: reservation.id },
            data: { status: "converted", convertedContractId: contract.id },
          });
        }
        return contract;
      }),
    ).catch((error: unknown) => {
      if (isUniqueViolation(error, "RemSaleContract_one_live_per_unit", "unitId")) {
        throw conflictError(`Unit ${unit.code} already has a live sale contract`);
      }
      throw error;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_SALE_CONTRACT_CREATED",
      resourceType: "RemSaleContract",
      resourceId: created.id,
      after: { code: created.code, unitId: unit.id, total: formatMoney(totalMinor) },
    });
    return this.get(companyId, created.id);
  }

  async update(companyId: string, actorId: string, id: string, body: UpdateSaleContractBody) {
    const contract = await this.require(companyId, id);
    if (contract.status !== "draft") {
      throw conflictError(`Only a draft contract can be edited; this one is ${contract.status}`);
    }

    const previousTotal = parseMoney(String(contract.totalAmount), "totalAmount", { required: false });
    const previousDown = parseMoney(String(contract.downPayment), "downPayment", { required: false });
    const totalMinor =
      body.totalAmount === undefined ? previousTotal : parseMoney(body.totalAmount, "totalAmount");
    if (totalMinor <= 0) throw fieldError("totalAmount", "the contract total must be greater than zero");
    const downMinor =
      body.downPayment === undefined ? previousDown : parseMoney(body.downPayment, "downPayment", { required: false });
    if (downMinor < 0) throw fieldError("downPayment", "the down payment cannot be negative");
    if (downMinor > totalMinor) throw fieldError("downPayment", "the down payment cannot exceed the contract total");

    const existingPlan = await this.prisma.remInstallmentPlan.findUnique({ where: { contractId: contract.id } });
    const shape = body.plan ? this.planShape(body.plan) : null;
    const amountsChanged = totalMinor !== previousTotal || downMinor !== previousDown;

    // The amounts moved under an existing schedule: rebuild it from the same
    // plan parameters so the rows still add up to the new total.
    let rebuildShape: PlanShape | null = shape;
    let rebuildCurrency = contract.currency;
    if (!shape && amountsChanged && existingPlan) {
      if (existingPlan.frequency === "custom") {
        throw fieldError("plan", "this contract has a custom schedule; send the new rows with the new total");
      }
      rebuildShape = {
        frequency: existingPlan.frequency,
        installmentsCount: existingPlan.installmentsCount,
        startDate: existingPlan.startDate,
        customRows: null,
      };
      rebuildCurrency = existingPlan.currency;
    }

    const data: Prisma.RemSaleContractUncheckedUpdateInput = {};
    if (body.buyerName !== undefined) data.buyerName = body.buyerName;
    if (body.buyerPhone !== undefined) data.buyerPhone = body.buyerPhone;
    if (body.buyerEmail !== undefined) data.buyerEmail = body.buyerEmail;
    if (body.buyerNationalId !== undefined) data.buyerNationalId = body.buyerNationalId;
    if (body.customerId !== undefined) data.customerId = body.customerId;
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.signedAt !== undefined) data.signedAt = body.signedAt ? new Date(body.signedAt) : null;
    if (body.totalAmount !== undefined) data.totalAmount = formatMoney(totalMinor);
    if (body.downPayment !== undefined) data.downPayment = formatMoney(downMinor);
    if (body.commissionAmount !== undefined) {
      const commission = parseMoney(body.commissionAmount, "commissionAmount", { required: false });
      if (commission < 0) throw fieldError("commissionAmount", "the commission cannot be negative");
      data.commissionAmount = formatMoney(commission);
    }
    if (body.commissionAgentId !== undefined) data.commissionAgentId = body.commissionAgentId;

    // One transaction: the contract fields and its schedule move together or
    // not at all, so a failure can never leave a total without matching rows.
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.remSaleContract.update({ where: { id: contract.id }, data });
      if (rebuildShape) {
        await this.writePlan(tx, companyId, contract.id, totalMinor, downMinor, rebuildShape, rebuildCurrency);
      }
      return result;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_SALE_CONTRACT_UPDATED",
      resourceType: "RemSaleContract",
      resourceId: contract.id,
      before: { totalAmount: formatMoney(previousTotal), downPayment: formatMoney(previousDown) },
      after: { totalAmount: formatMoney(totalMinor), downPayment: formatMoney(downMinor) },
    });
    return this.get(companyId, contract.id);
  }

  /**
   * Activate: the contract becomes binding, the unit is sold, the reservation
   * is consumed and the agent's commission is raised. The database refuses a
   * second live contract on the same unit, so a concurrent activation cannot
   * sell one unit twice.
   */
  async activate(companyId: string, actorId: string, id: string) {
    const contract = await this.require(companyId, id);
    if (contract.status !== "draft") {
      throw conflictError(`Only a draft contract can be activated; this one is ${contract.status}`);
    }
    const plan = await this.prisma.remInstallmentPlan.findUnique({ where: { contractId: contract.id } });
    if (!plan) {
      throw fieldsError({ plan: ["an installment plan is required before activation"] });
    }

    const unit = await this.prisma.remUnit.findFirst({
      where: { id: contract.unitId, companyId },
      select: { id: true, code: true, archived: true, occupancyStatus: true },
    });
    if (!unit) throw fieldError("unitId", "unit not found in your company");
    if (unit.archived) throw conflictError(`Unit ${unit.code} is archived`);

    const activeLease = await this.prisma.remLease.findFirst({
      where: { companyId, unitId: unit.id, status: { in: ["active", "renewed"] } },
      select: { code: true },
    });
    if (activeLease) {
      throw conflictError(`Unit ${unit.code} has an active lease (${activeLease.code}); end it before selling`);
    }
    const otherLive = await this.prisma.remSaleContract.findFirst({
      where: { companyId, unitId: unit.id, status: { in: ["draft", "active"] }, id: { not: contract.id } },
      select: { code: true },
    });
    if (otherLive) {
      throw conflictError(`Unit ${unit.code} already has sale contract ${otherLive.code}`);
    }

    const activated = await this.prisma
      .$transaction(async (tx) => {
        const result = await tx.remSaleContract.update({
          where: { id: contract.id },
          data: {
            status: "active",
            activatedAt: new Date(),
            ...(contract.signedAt ? {} : { signedAt: new Date() }),
          },
        });
        await tx.remUnit.update({ where: { id: unit.id }, data: { occupancyStatus: "sold" } });

        const commissionMinor = parseMoney(String(contract.commissionAmount), "commissionAmount", { required: false });
        if (commissionMinor > 0) {
          const existing = await tx.remCommission.findFirst({ where: { companyId, contractId: contract.id } });
          if (!existing) {
            await tx.remCommission.create({
              data: {
                companyId,
                contractId: contract.id,
                agentId: contract.commissionAgentId,
                amount: formatMoney(commissionMinor),
                currency: contract.currency,
                status: "pending",
                notes: `Commission on sale contract ${contract.code}`,
              },
            });
          }
        }
        return result;
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error, "RemSaleContract_one_live_per_unit", "unitId")) {
          throw conflictError(`Unit ${unit.code} already has a live sale contract`);
        }
        throw error;
      });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_SALE_CONTRACT_ACTIVATED",
      resourceType: "RemSaleContract",
      resourceId: contract.id,
      before: { status: contract.status },
      after: { status: activated.status, unitId: unit.id },
    });
    return this.get(companyId, contract.id);
  }

  /**
   * Cancel a contract. Money that was collected does not disappear: the caller
   * has to say `refund: true`, which writes a refund entry to the ledger and
   * voids the schedule. Posted payments themselves are never edited.
   */
  async cancel(companyId: string, actorId: string, id: string, body: CancelSaleContractBody) {
    const contract = await this.require(companyId, id);
    if (contract.status !== "draft" && contract.status !== "active") {
      throw conflictError(`A contract in status ${contract.status} cannot be cancelled`);
    }

    const posted = await this.prisma.remPayment.findMany({
      where: { companyId, saleContractId: contract.id, status: "posted" },
      select: { amount: true },
    });
    const collectedMinor = sumMinor(
      posted.map((row) => parseMoney(String(row.amount), "amount", { required: false })),
    );
    if (collectedMinor > 0 && !body.refund) {
      throw conflictError(
        `Contract has ${formatMoney(collectedMinor)} collected; pass refund: true to return it to the buyer`,
        { _form: [`${formatMoney(collectedMinor)} was collected on this contract`], refund: ["required to cancel with money collected"] },
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.remSaleContract.update({
        where: { id: contract.id },
        data: {
          status: "cancelled",
          cancelledAt: new Date(),
          cancellationReason: body.reason,
        },
      });

      if (collectedMinor > 0) {
        const sequence = (await tx.remPayment.count({ where: { companyId } })) + 1;
        await tx.remPayment.create({
          data: {
            companyId,
            saleContractId: contract.id,
            code: formatCode("PAY-S", sequence),
            amount: formatMoney(-collectedMinor),
            method: "refund",
            reference: `REFUND:${contract.code}`,
            allocations: [],
            status: "posted",
            recordedById: actorId,
          },
        });
        // The schedule is void; the ledger above keeps what was paid and returned.
        await tx.remSaleInstallment.updateMany({
          where: { contractId: contract.id },
          data: { status: "void", paidAmount: "0.00" },
        });
      } else {
        await tx.remSaleInstallment.updateMany({
          where: { contractId: contract.id, status: { not: "paid" } },
          data: { status: "void" },
        });
      }

      await tx.remCommission.updateMany({
        where: { companyId, contractId: contract.id, status: { in: ["pending", "approved"] } },
        data: { status: "cancelled" },
      });

      const otherLive = await tx.remSaleContract.count({
        where: { companyId, unitId: contract.unitId, status: { in: ["draft", "active"] } },
      });
      if (otherLive === 0) {
        await tx.remUnit.updateMany({
          where: { id: contract.unitId, occupancyStatus: { in: ["sold", "reserved"] } },
          data: { occupancyStatus: "vacant" },
        });
      }
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_SALE_CONTRACT_CANCELLED",
      resourceType: "RemSaleContract",
      resourceId: contract.id,
      before: { status: contract.status },
      after: { status: "cancelled", reason: body.reason, refunded: formatMoney(collectedMinor) },
    });
    return this.get(companyId, contract.id);
  }

  /** Turn an active reservation into a draft contract in one step. */
  async convertReservation(companyId: string, actorId: string, reservationId: string, body: ConvertReservationBody) {
    const reservation = await this.prisma.remReservation.findFirst({
      where: { id: reservationId, companyId },
      include: { unit: { select: { id: true, code: true } } },
    });
    if (!reservation) throw notFound("Reservation");
    if (reservation.status !== "active") {
      throw conflictError(`Reservation is ${reservation.status}, only an active hold can be converted`);
    }
    if (reservation.expiresAt.getTime() <= Date.now()) {
      throw conflictError("Reservation expired before it was converted");
    }

    return this.create(companyId, actorId, {
      unitId: reservation.unitId,
      reservationId: reservation.id,
      buyerName: body.buyerName ?? reservation.customerName,
      buyerPhone: body.buyerPhone ?? reservation.customerPhone ?? undefined,
      buyerEmail: body.buyerEmail,
      buyerNationalId: body.buyerNationalId,
      totalAmount: body.totalAmount,
      downPayment: body.downPayment,
      commissionAmount: body.commissionAmount,
      commissionAgentId: body.commissionAgentId,
      notes: body.notes,
      plan: body.plan,
    });
  }


  /* ----------------------------------------------------------- installment reads */

  async installmentsOf(companyId: string, contractId: string) {
    const contract = await this.require(companyId, contractId);
    const rows = await this.prisma.remSaleInstallment.findMany({
      where: { companyId, contractId: contract.id },
      orderBy: { sequenceNo: "asc" },
    });
    const plan = await this.prisma.remInstallmentPlan.findUnique({ where: { contractId: contract.id } });
    return {
      contractId: contract.id,
      code: contract.code,
      status: contract.status,
      totalAmount: moneyOf(contract.totalAmount),
      downPayment: moneyOf(contract.downPayment),
      plan: plan
        ? { ...plan, downPayment: moneyOf(plan.downPayment), totalAmount: moneyOf(plan.totalAmount) }
        : null,
      items: rows.map((row) => this.mapInstallment(row)),
    };
  }

  async listInstallments(companyId: string, query: SaleInstallmentListQuery) {
    const page = pageOf(query);
    const dueFrom = dayBound(query.dueFrom, "start");
    const dueTo = dayBound(query.dueTo, "end");
    const overdueOnly = query.overdueOnly === "true" || query.overdueOnly === "1";
    const where: Prisma.RemSaleInstallmentWhereInput = {
      companyId,
      ...(query.contractId ? { contractId: query.contractId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(overdueOnly
        ? {
            dueDate: { lt: new Date() },
            status: query.status ? query.status : { in: ["pending", "partial"] },
          }
        : dueFrom || dueTo
          ? { dueDate: { ...(dueFrom ? { gte: dueFrom } : {}), ...(dueTo ? { lte: dueTo } : {}) } }
          : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.remSaleInstallment.findMany({
        where,
        orderBy: orderByOf(query.sort, ["dueDate", "amount", "status", "sequenceNo"] as const, ["dueDate", "asc"]),
        skip: page.skip,
        take: page.limit,
        include: {
          contract: {
            select: {
              id: true,
              code: true,
              buyerName: true,
              status: true,
              unit: { select: { id: true, code: true, name: true } },
            },
          },
        },
      }),
      this.prisma.remSaleInstallment.count({ where }),
    ]);
    return pageResult(rows.map((row) => this.mapInstallment(row)), total, page);
  }
}
