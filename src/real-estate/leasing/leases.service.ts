import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../../audit/audit.service.js";
import { PrismaService } from "../../common/prisma.service.js";
import {
  D,
  ListQuery,
  badField,
  conflictForm,
  dayStart,
  money,
  moneyOf,
  orderByFor,
  paginated,
  toMoney,
} from "./support/query.js";
import { buildSchedule } from "./schedule.js";
import {
  CreateLeaseDto,
  CreateLeaseInspectionDto,
  RenewLeaseDto,
  TerminateLeaseDto,
  UpdateLeaseDto,
} from "./dto/leasing.dto.js";

const SORTABLE: Record<string, string[]> = {
  startDate: ["startDate"],
  endDate: ["endDate"],
  annualRent: ["annualRent"],
  createdAt: ["createdAt"],
  code: ["code"],
  tenantName: ["tenantName"],
  status: ["status"],
};

const LEASE_INCLUDE = {
  unit: {
    select: { id: true, code: true, name: true, propertyId: true, buildingId: true, currency: true },
  },
  installments: {
    orderBy: { sequenceNo: "asc" as const },
    select: { id: true, sequenceNo: true, dueDate: true, amount: true, paidAmount: true, status: true },
  },
  deposits: true,
};

@Injectable()
export class LeasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- helpers

  private async nextCode(companyId: string, prefix: string, table: "lease" | "inspection"): Promise<string> {
    const count =
      table === "lease"
        ? await this.prisma.remLease.count({ where: { companyId } })
        : await this.prisma.remInspection.count({ where: { companyId } });
    return `${prefix}-${String(count + 1).padStart(4, "0")}`;
  }

  private async nextLeaseCode(companyId: string): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = await this.nextCode(companyId, "LSE", "lease");
      const taken = await this.prisma.remLease.findFirst({ where: { companyId, code }, select: { id: true } });
      if (!taken) return code;
    }
    conflictForm("Could not allocate a lease code, retry the request");
  }

  private async getUnitOrThrow(companyId: string, unitId: string) {
    const unit = await this.prisma.remUnit.findFirst({
      where: { id: unitId, companyId },
      select: {
        id: true,
        code: true,
        name: true,
        propertyId: true,
        buildingId: true,
        projectId: true,
        phaseId: true,
        currency: true,
        archived: true,
      },
    });
    if (!unit) badField("unitId", "unit not found in this company");
    if (unit!.archived) badField("unitId", "unit is archived");
    return unit!;
  }

  private presentation(lease: any) {
    const installments = lease.installments ?? [];
    const outstanding = installments
      .filter((row: any) => row.status !== "paid" && row.status !== "void")
      .reduce((sum: Prisma.Decimal, row: any) => sum.plus(row.amount.minus(row.paidAmount)), new D(0));
    const paid = installments.reduce((sum: Prisma.Decimal, row: any) => sum.plus(row.paidAmount), new D(0));
    const now = new Date();
    const overdue = installments
      .filter((row: any) => row.status !== "paid" && row.status !== "void" && row.dueDate < now)
      .reduce((sum: Prisma.Decimal, row: any) => sum.plus(row.amount.minus(row.paidAmount)), new D(0));
    const next = installments.find((row: any) => row.status !== "paid" && row.status !== "void");
    return {
      ...lease,
      annualRent: money(lease.annualRent),
      depositAmount: money(lease.depositAmount),
      scheduledTotal: money(installments.reduce((sum: Prisma.Decimal, row: any) => sum.plus(row.amount), new D(0))),
      paidTotal: money(paid),
      outstandingAmount: money(outstanding),
      overdueAmount: money(overdue),
      nextDueDate: next ? next.dueDate : null,
      installments: installments.map((row: any) => ({
        ...row,
        amount: money(row.amount),
        paidAmount: money(row.paidAmount),
        remainingAmount: money(row.amount.minus(row.paidAmount)),
      })),
      deposits: (lease.deposits ?? []).map((deposit: any) => ({
        ...deposit,
        amount: money(deposit.amount),
        heldAmount: money(deposit.heldAmount),
      })),
    };
  }

  // ------------------------------------------------------------------ reads

  async list(companyId: string, query: ListQuery) {
    const where: Prisma.RemLeaseWhereInput = { companyId };
    const status = query.raw?.status;
    if (status) {
      const statuses = String(status).split(",").map((value) => value.trim()).filter(Boolean);
      where.status = statuses.length > 1 ? { in: statuses } : statuses[0];
    }
    if (query.raw?.propertyId) where.propertyId = String(query.raw.propertyId);
    if (query.raw?.unitId) where.unitId = String(query.raw.unitId);
    if (query.raw?.buildingId) where.unit = { buildingId: String(query.raw.buildingId) };
    const from = dayStart(query.raw?.from, "from");
    const to = dayStart(query.raw?.to, "to");
    if (from || to) where.startDate = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    if (query.q) {
      where.OR = [
        { tenantName: { contains: query.q, mode: "insensitive" } },
        { code: { contains: query.q, mode: "insensitive" } },
        { tenantPhone: { contains: query.q } },
        { unit: { code: { contains: query.q, mode: "insensitive" } } },
        { unit: { name: { contains: query.q, mode: "insensitive" } } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.remLease.findMany({
        where,
        include: LEASE_INCLUDE,
        orderBy: orderByFor(query.sort, SORTABLE),
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.remLease.count({ where }),
    ]);
    return paginated(rows.map((row) => this.presentation(row)), total, query);
  }

  async get(companyId: string, id: string) {
    const lease = await this.prisma.remLease.findFirst({
      where: { id, companyId },
      include: {
        ...LEASE_INCLUDE,
        property: { select: { id: true, code: true, nameEn: true } },
        payments: { orderBy: { paidAt: "desc" } },
      },
    });
    if (!lease) throw new NotFoundException("Lease not found");
    const inspections = await this.prisma.remInspection.findMany({
      where: { companyId, leaseId: id },
      orderBy: { inspectedAt: "desc" },
    });
    return { ...this.presentation(lease), inspections };
  }

  /** Tenants are the lease counterparties: one row per tenant, with their exposure. */
  async tenants(companyId: string, query: ListQuery) {
    const leases = await this.prisma.remLease.findMany({
      where: {
        companyId,
        ...(query.q
          ? {
              OR: [
                { tenantName: { contains: query.q, mode: "insensitive" } },
                { tenantPhone: { contains: query.q } },
                { tenantEmail: { contains: query.q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: LEASE_INCLUDE,
    });

    const now = new Date();
    const byTenant = new Map<string, any>();
    for (const lease of leases) {
      const key = (lease.tenantPhone || lease.tenantEmail || lease.tenantName).toLowerCase();
      const entry =
        byTenant.get(key) ??
        {
          tenantName: lease.tenantName,
          tenantPhone: lease.tenantPhone,
          tenantEmail: lease.tenantEmail,
          tenantCustomerId: lease.tenantCustomerId,
          activeLeases: 0,
          totalLeases: 0,
          outstandingAmount: new D(0),
          overdueAmount: new D(0),
          oldestDueDate: null as Date | null,
          currency: lease.currency,
        };
      entry.totalLeases += 1;
      if (lease.status === "active") entry.activeLeases += 1;
      for (const installment of lease.installments) {
        if (installment.status === "paid" || installment.status === "void") continue;
        const remaining = installment.amount.minus(installment.paidAmount);
        entry.outstandingAmount = entry.outstandingAmount.plus(remaining);
        if (installment.dueDate < now) {
          entry.overdueAmount = entry.overdueAmount.plus(remaining);
          if (!entry.oldestDueDate || installment.dueDate < entry.oldestDueDate) {
            entry.oldestDueDate = installment.dueDate;
          }
        }
      }
      byTenant.set(key, entry);
    }

    let items = Array.from(byTenant.values()).map((entry) => ({
      ...entry,
      outstandingAmount: money(entry.outstandingAmount),
      overdueAmount: money(entry.overdueAmount),
    }));

    const dir = query.sort.dir === "asc" ? 1 : -1;
    const field = query.sort.field;
    items = items.sort((a: any, b: any) => {
      const left = a[field] instanceof Date ? a[field].getTime() : a[field];
      const right = b[field] instanceof Date ? b[field].getTime() : b[field];
      if (left === right) return 0;
      if (left === null || left === undefined) return 1;
      if (right === null || right === undefined) return -1;
      return (left > right ? 1 : -1) * dir;
    });
    return paginated(items.slice(query.skip, query.skip + query.limit), items.length, query);
  }

  // ----------------------------------------------------------------- writes

  async create(companyId: string, actorId: string, dto: CreateLeaseDto) {
    const unit = await this.getUnitOrThrow(companyId, dto.unitId);
    const startDate = new Date(dto.startDate);
    const endDate = new Date(dto.endDate);
    if (endDate <= startDate) badField("endDate", "must be after startDate");
    const annualRent = toMoney(dto.annualRent, "annualRent");
    if (annualRent.lessThanOrEqualTo(0)) badField("annualRent", "must be greater than zero");
    const depositAmount = dto.depositAmount ? toMoney(dto.depositAmount, "depositAmount") : new D(0);
    if (depositAmount.lessThan(0)) badField("depositAmount", "must be zero or greater");

    const code = await this.nextLeaseCode(companyId);
    // A unit cannot carry two live leases. The partial unique index guarantees
    // it under concurrency; this turns the violation into a sentence a person
    // can read instead of a database error.
    const openLease = await this.prisma.remLease.findFirst({
      where: { companyId, unitId: unit.id, status: { notIn: ["terminated", "expired", "cancelled", "rejected"] } },
      select: { code: true },
    });
    if (openLease) {
      throw new ConflictException(`الوحدة عليها عقد مفتوح بالفعل (${openLease.code}). اقفل العقد ده قبل ما تعمل عقد جديد`);
    }
    let lease;
    try {
      lease = await this.prisma.remLease.create({
        data: {
          companyId,
          propertyId: unit.propertyId ?? null,
          unitId: unit.id,
          code,
          tenantName: dto.tenantName,
          tenantPhone: dto.tenantPhone,
          tenantEmail: dto.tenantEmail,
          tenantCustomerId: dto.tenantCustomerId,
          status: "draft",
          startDate,
          endDate,
          annualRent,
          currency: dto.currency ?? unit.currency ?? "SAR",
          paymentFrequency: dto.paymentFrequency ?? "monthly",
          depositAmount,
          terms: dto.terms,
        },
        include: LEASE_INCLUDE,
      });
    } catch (error) {
      // Two people taking the same unit at the same moment both pass the check
      // above; the database's partial unique index is what actually decides. The
      // loser gets the same Arabic sentence, not "This value already exists".
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const rival = await this.prisma.remLease.findFirst({
          where: {
            companyId,
            unitId: unit.id,
            status: { notIn: ["terminated", "expired", "cancelled", "rejected"] },
          },
          select: { code: true },
        });
        if (rival) {
          throw new ConflictException(
            `الوحدة عليها عقد مفتوح بالفعل (${rival.code}). اقفل العقد ده قبل ما تعمل عقد جديد`,
          );
        }
        throw new ConflictException("تعذّر حجز كود عقد جديد دلوقتي، جرّب تاني");
      }
      throw error;
    }

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEASE_CREATED",
      resourceType: "RemLease",
      resourceId: lease.id,
      after: { code: lease.code, unitId: lease.unitId, annualRent: money(annualRent) },
    });
    return this.presentation(lease);
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateLeaseDto) {
    const lease = await this.prisma.remLease.findFirst({ where: { id, companyId } });
    if (!lease) throw new NotFoundException("Lease not found");
    if (lease.status !== "draft") conflictForm(`Only a draft lease can be edited (current status: ${lease.status})`);

    const startDate = dto.startDate ? new Date(dto.startDate) : lease.startDate;
    const endDate = dto.endDate ? new Date(dto.endDate) : lease.endDate;
    if (endDate <= startDate) badField("endDate", "must be after startDate");
    const annualRent = dto.annualRent !== undefined ? toMoney(dto.annualRent, "annualRent") : undefined;
    if (annualRent && annualRent.lessThanOrEqualTo(0)) badField("annualRent", "must be greater than zero");

    const updated = await this.prisma.remLease.update({
      where: { id },
      data: {
        ...(dto.tenantName !== undefined && { tenantName: dto.tenantName }),
        ...(dto.tenantPhone !== undefined && { tenantPhone: dto.tenantPhone }),
        ...(dto.tenantEmail !== undefined && { tenantEmail: dto.tenantEmail }),
        ...(dto.tenantCustomerId !== undefined && { tenantCustomerId: dto.tenantCustomerId }),
        ...(dto.startDate !== undefined && { startDate }),
        ...(dto.endDate !== undefined && { endDate }),
        ...(annualRent !== undefined && { annualRent }),
        ...(dto.paymentFrequency !== undefined && { paymentFrequency: dto.paymentFrequency }),
        ...(dto.depositAmount !== undefined && { depositAmount: toMoney(dto.depositAmount, "depositAmount") }),
        ...(dto.terms !== undefined && { terms: dto.terms }),
      },
      include: LEASE_INCLUDE,
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEASE_UPDATED",
      resourceType: "RemLease",
      resourceId: id,
    });
    return this.presentation(updated);
  }

  /** DELETE = archive where the model has a flag; a draft lease has nothing to archive, so it is removed. */
  async remove(companyId: string, actorId: string, id: string) {
    const lease = await this.prisma.remLease.findFirst({
      where: { id, companyId },
      include: { payments: { select: { id: true }, take: 1 } },
    });
    if (!lease) throw new NotFoundException("Lease not found");
    if (lease.status !== "draft" || lease.payments.length > 0) {
      conflictForm("Only a draft lease with no payments can be deleted; terminate an active lease instead");
    }
    await this.prisma.remLease.delete({ where: { id } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEASE_DELETED",
      resourceType: "RemLease",
      resourceId: id,
      before: { code: lease.code, status: lease.status },
    });
    return { id, deleted: true };
  }

  /**
   * Activation is the moment a unit becomes committed:
   *  - one active lease per unit is enforced by the database (partial unique index),
   *    so parallel activations cannot both win;
   *  - the schedule is generated to the fils, the deposit is created, the unit is
   *    marked occupied;
   *  - an already-ended predecessor on the same unit is closed as `expired` first,
   *    because the index counts `renewed` as still occupying the unit.
   */
  async activate(companyId: string, actorId: string, id: string) {
    const lease = await this.prisma.remLease.findFirst({ where: { id, companyId } });
    if (!lease) throw new NotFoundException("Lease not found");
    if (lease.status !== "draft") conflictForm(`Cannot activate a lease in status ${lease.status}`);

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        // One active lease per unit has to survive two people pressing "activate"
        // at the same moment. The rival lookup alone races: both transactions
        // read "no rival" and both activate. Locking the unit row first makes the
        // second activation wait, then see the first one.
        await tx.$executeRaw`SELECT id FROM "RemUnit" WHERE id = ${lease.unitId} FOR UPDATE`;
        const rival = await tx.remLease.findFirst({
          where: { companyId, unitId: lease.unitId, id: { not: lease.id }, status: { in: ["active", "renewed"] } },
        });
        if (rival) {
          if (rival.endDate <= lease.startDate) {
            await tx.remLease.update({ where: { id: rival.id }, data: { status: "expired" } });
          } else {
            conflictForm(`الوحدة عليها عقد شغّال (${rival.code}) لحد ${rival.endDate.toISOString().slice(0, 10)}. اقفله أو استنى ينتهي`);
          }
        }

        const schedule = buildSchedule(lease.annualRent, lease.startDate, lease.endDate, lease.paymentFrequency);
        await tx.remInstallment.deleteMany({ where: { leaseId: lease.id } });
        await tx.remInstallment.createMany({
          data: schedule.map((row) => ({
            companyId,
            leaseId: lease.id,
            sequenceNo: row.sequenceNo,
            dueDate: row.dueDate,
            amount: row.amount,
            paidAmount: new D(0),
            status: "pending",
          })),
        });

        const existingDeposit = await tx.remDeposit.findFirst({ where: { leaseId: lease.id } });
        if (Number(lease.depositAmount) > 0 && !existingDeposit) {
          await tx.remDeposit.create({
            data: {
              companyId,
              leaseId: lease.id,
              amount: lease.depositAmount,
              heldAmount: lease.depositAmount,
              status: "held",
            },
          });
        }

        await tx.remUnit.update({ where: { id: lease.unitId }, data: { occupancyStatus: "occupied" } });

        return tx.remLease.update({
          where: { id: lease.id },
          data: { status: "active", activatedAt: new Date() },
          include: LEASE_INCLUDE,
        });
      });

      await this.audit.log({
        companyId,
        actorUserId: actorId,
        action: "REM_LEASE_ACTIVATED",
        resourceType: "RemLease",
        resourceId: lease.id,
        after: { code: lease.code, installments: result.installments.length },
      });
      return this.presentation(result);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        conflictForm("الوحدة عليها عقد شغّال بالفعل. اقفله قبل ما تفعّل عقد جديد");
      }
      throw error;
    }
  }

  async terminate(companyId: string, actorId: string, id: string, dto: TerminateLeaseDto) {
    const lease = await this.prisma.remLease.findFirst({ where: { id, companyId } });
    if (!lease) throw new NotFoundException("Lease not found");
    if (lease.status !== "active") conflictForm(`Only an active lease can be terminated (current status: ${lease.status})`);
    const terminatedAt = new Date(dto.terminatedAt);

    const result = await this.prisma.$transaction(async (tx) => {
      // Unpaid periods after termination are voided, never deleted: the record of
      // what was scheduled stays visible, and posted payments are untouched.
      await tx.remInstallment.updateMany({
        where: { leaseId: id, status: { in: ["pending", "partial"] }, dueDate: { gt: terminatedAt } },
        data: { status: "void" },
      });
      await tx.remUnit.update({ where: { id: lease.unitId }, data: { occupancyStatus: "vacant" } });
      return tx.remLease.update({
        where: { id },
        data: { status: "terminated", terminatedAt },
        include: LEASE_INCLUDE,
      });
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEASE_TERMINATED",
      resourceType: "RemLease",
      resourceId: id,
      after: { terminatedAt, reason: dto.reason },
    });
    return this.presentation(result);
  }

  /** Renewal creates the successor contract as a draft; nothing is overwritten. */
  async renew(companyId: string, actorId: string, id: string, dto: RenewLeaseDto) {
    const lease = await this.prisma.remLease.findFirst({ where: { id, companyId } });
    if (!lease) throw new NotFoundException("Lease not found");
    if (!["active", "expired", "terminated"].includes(lease.status)) {
      conflictForm(`Cannot renew a lease in status ${lease.status}`);
    }

    const startDate = dto.startDate
      ? new Date(dto.startDate)
      : new Date(lease.endDate.getTime() + 24 * 60 * 60 * 1000);
    const endDate = dto.endDate ? new Date(dto.endDate) : new Date(startDate.getTime());
    if (!dto.endDate) endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);
    if (endDate <= startDate) badField("endDate", "must be after startDate");

    const escalation = dto.escalationPercent ?? 0;
    if (escalation < -100) badField("escalationPercent", "must be greater than -100");
    const annualRent = dto.annualRent
      ? toMoney(dto.annualRent, "annualRent")
      : lease.annualRent.times(new D(100).plus(escalation)).div(100).toDecimalPlaces(2, D.ROUND_HALF_UP);
    if (annualRent.lessThanOrEqualTo(0)) badField("annualRent", "must be greater than zero");

    const code = await this.nextLeaseCode(companyId);
    const successor = await this.prisma.remLease.create({
      data: {
        companyId,
        propertyId: lease.propertyId,
        unitId: lease.unitId,
        code,
        tenantName: lease.tenantName,
        tenantPhone: lease.tenantPhone,
        tenantEmail: lease.tenantEmail,
        tenantCustomerId: lease.tenantCustomerId,
        status: "draft",
        startDate,
        endDate,
        annualRent,
        currency: lease.currency,
        paymentFrequency: lease.paymentFrequency,
        depositAmount: dto.depositAmount ? toMoney(dto.depositAmount, "depositAmount") : lease.depositAmount,
        terms: dto.terms ?? lease.terms,
      },
      include: LEASE_INCLUDE,
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEASE_RENEWED",
      resourceType: "RemLease",
      resourceId: successor.id,
      after: { renewedFrom: lease.id, previousCode: lease.code, code: successor.code, annualRent: money(annualRent) },
    });
    return { ...this.presentation(successor), renewedFromId: lease.id };
  }

  // ------------------------------------------------------------ inspections

  async listInspections(companyId: string, query: ListQuery) {
    const where: Prisma.RemInspectionWhereInput = { companyId };
    if (query.raw?.unitId) where.unitId = String(query.raw.unitId);
    if (query.raw?.leaseId) where.leaseId = String(query.raw.leaseId);
    if (query.raw?.inspectionType) where.inspectionType = String(query.raw.inspectionType);
    const from = dayStart(query.raw?.from, "from");
    const to = dayStart(query.raw?.to, "to");
    if (from || to) where.inspectedAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };

    const [rows, total] = await Promise.all([
      this.prisma.remInspection.findMany({
        where,
        include: { unit: { select: { id: true, code: true, name: true } } },
        orderBy: orderByFor(query.sort, { inspectedAt: ["inspectedAt"], createdAt: ["createdAt"], inspectionType: ["inspectionType"] }),
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.remInspection.count({ where }),
    ]);
    return paginated(rows, total, query);
  }

  async createInspection(companyId: string, actorId: string, dto: CreateLeaseInspectionDto) {
    const unit = await this.getUnitOrThrow(companyId, dto.unitId);
    let leaseId = dto.leaseId ?? null;
    if (leaseId) {
      const lease = await this.prisma.remLease.findFirst({ where: { id: leaseId, companyId }, select: { unitId: true } });
      if (!lease) badField("leaseId", "lease not found in this company");
      if (lease!.unitId !== unit.id) badField("leaseId", "lease does not belong to this unit");
    } else {
      const active = await this.prisma.remLease.findFirst({
        where: { companyId, unitId: unit.id, status: "active" },
        select: { id: true },
      });
      leaseId = active?.id ?? null;
    }

    const inspection = await this.prisma.remInspection.create({
      data: {
        companyId,
        propertyId: unit.propertyId ?? null,
        unitId: unit.id,
        leaseId,
        inspectionType: dto.inspectionType,
        inspectedAt: dto.inspectedAt ? new Date(dto.inspectedAt) : new Date(),
        inspectorId: dto.inspectorId ?? actorId,
        checklist: (dto.checklist ?? []) as Prisma.InputJsonValue,
        meterReadings: (dto.meterReadings ?? []) as Prisma.InputJsonValue,
        issues: (dto.issues ?? []) as Prisma.InputJsonValue,
        notes: dto.notes,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: dto.inspectionType === "move_out" ? "REM_MOVE_OUT_INSPECTION" : "REM_MOVE_IN_INSPECTION",
      resourceType: "RemInspection",
      resourceId: inspection.id,
      after: { unitId: unit.id, leaseId, issues: (dto.issues ?? []).length },
    });
    return inspection;
  }

  /** Outstanding per lease, used by the collection screens and the arrears report. */
  async exposure(companyId: string, leaseId: string) {
    const installments = await this.prisma.remInstallment.findMany({ where: { companyId, leaseId } });
    const outstanding = installments
      .filter((row) => row.status !== "paid" && row.status !== "void")
      .reduce((sum, row) => sum.plus(row.amount.minus(row.paidAmount)), new D(0));
    return { outstandingAmount: moneyOf(outstanding) };
  }
}
