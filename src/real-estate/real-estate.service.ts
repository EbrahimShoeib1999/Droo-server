import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { assertTenantRefs } from "../common/tenant-refs.js";

@Injectable()
export class RealEstateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async nextCode(
    tx: Prisma.TransactionClient,
    companyId: string,
    prefix: string,
    table: "remProperty" | "remBuilding" | "remUnit" | "remLease" | "remPayment",
  ): Promise<string> {
    let count = 0;
    if (table === "remProperty") count = await tx.remProperty.count({ where: { companyId } });
    if (table === "remBuilding") count = await tx.remBuilding.count({ where: { companyId } });
    if (table === "remUnit") count = await tx.remUnit.count({ where: { companyId } });
    if (table === "remLease") count = await tx.remLease.count({ where: { companyId } });
    if (table === "remPayment") count = await tx.remPayment.count({ where: { companyId } });
    return `${prefix}-${String(count + 1).padStart(4, "0")}`;
  }

  // ---- Properties ----

  async listProperties(companyId: string, opts: { archived?: boolean; status?: string } = {}) {
    return this.prisma.remProperty.findMany({
      where: {
        companyId,
        archived: opts.archived ?? false,
        ...(opts.status ? { status: opts.status } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async getProperty(companyId: string, id: string) {
    const p = await this.prisma.remProperty.findFirst({
      where: { id, companyId },
      include: { buildings: true, units: true, ownerships: true },
    });
    if (!p) throw new NotFoundException("Property not found");
    return p;
  }

  async createProperty(companyId: string, actorId: string, dto: Record<string, any>) {
    const created = await this.prisma.$transaction(async (tx) => {
      const code = await this.nextCode(tx, companyId, "PRP", "remProperty");
      return tx.remProperty.create({
        data: {
          companyId,
          code,
          nameEn: dto.nameEn,
          nameAr: dto.nameAr,
          propertyType: dto.propertyType ?? "residential",
          status: dto.status ?? "active",
          country: dto.country,
          city: dto.city,
          district: dto.district,
          street: dto.street,
          buildingAddress: dto.buildingAddress,
          postalCode: dto.postalCode,
          lat: dto.lat,
          lng: dto.lng,
          currency: dto.currency ?? "SAR",
          totalArea: dto.totalArea,
          commonArea: dto.commonArea,
          areaUnit: dto.areaUnit ?? "m2",
          managerId: dto.managerId,
          notes: dto.notes,
        },
      });
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PROPERTY_CREATED",
      resourceType: "RemProperty",
      resourceId: created.id,
      after: { code: created.code, nameEn: created.nameEn },
    });
    return created;
  }

  async updateProperty(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    await this.getProperty(companyId, id);
    const updated = await this.prisma.remProperty.update({
      where: { id },
      data: {
        ...(dto.nameEn !== undefined && { nameEn: dto.nameEn }),
        ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
        ...(dto.propertyType !== undefined && { propertyType: dto.propertyType }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(dto.city !== undefined && { city: dto.city }),
        ...(dto.district !== undefined && { district: dto.district }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
        ...(dto.archived !== undefined && { archived: dto.archived }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PROPERTY_UPDATED",
      resourceType: "RemProperty",
      resourceId: id,
    });
    return updated;
  }

  // ---- Buildings ----

  async listBuildings(companyId: string, propertyId?: string) {
    return this.prisma.remBuilding.findMany({
      where: { companyId, archived: false, ...(propertyId ? { propertyId } : {}) },
      orderBy: { createdAt: "desc" },
    });
  }

  async createBuilding(companyId: string, actorId: string, dto: Record<string, any>) {
    await this.getProperty(companyId, dto.propertyId);
    const created = await this.prisma.$transaction(async (tx) => {
      const code = await this.nextCode(tx, companyId, "BLD", "remBuilding");
      return tx.remBuilding.create({
        data: {
          companyId,
          propertyId: dto.propertyId,
          code,
          nameEn: dto.nameEn,
          nameAr: dto.nameAr,
          locationNote: dto.locationNote,
          floors: (dto.floors ?? []) as Prisma.InputJsonValue,
          sharedFacilities: dto.sharedFacilities,
          notes: dto.notes,
        },
      });
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_BUILDING_CREATED",
      resourceType: "RemBuilding",
      resourceId: created.id,
    });
    return created;
  }

  // ---- Units ----

  async listUnits(companyId: string, opts: { propertyId?: string; occupancyStatus?: string } = {}) {
    return this.prisma.remUnit.findMany({
      where: {
        companyId,
        archived: false,
        ...(opts.propertyId ? { propertyId: opts.propertyId } : {}),
        ...(opts.occupancyStatus ? { occupancyStatus: opts.occupancyStatus } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async createUnit(companyId: string, actorId: string, dto: Record<string, any>) {
    await this.getProperty(companyId, dto.propertyId);
    await assertTenantRefs(companyId, [
      { value: dto.buildingId, model: this.prisma.remBuilding, label: "building" },
      // floorId is a free-form label: there is no floor table to check against
    ]);
    const created = await this.prisma.$transaction(async (tx) => {
      const code = dto.code ?? (await this.nextCode(tx, companyId, "UNT", "remUnit"));
      return tx.remUnit.create({
        data: {
          companyId,
          propertyId: dto.propertyId,
          buildingId: dto.buildingId,
          floorId: dto.floorId,
          code,
          name: dto.name,
          nameAr: dto.nameAr,
          unitType: dto.unitType ?? "apartment",
          area: dto.area,
          areaUnit: dto.areaUnit ?? "m2",
          bedrooms: dto.bedrooms,
          bathrooms: dto.bathrooms,
          furnished: dto.furnished ?? false,
          amenities: dto.amenities ?? [],
          askingRent: dto.askingRent,
          currency: dto.currency ?? "SAR",
        },
      });
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_UNIT_CREATED",
      resourceType: "RemUnit",
      resourceId: created.id,
    });
    return created;
  }

  // ---- Ownerships ----

  async listOwnerships(companyId: string, propertyId?: string) {
    return this.prisma.remOwnership.findMany({
      where: { companyId, ...(propertyId ? { propertyId } : {}) },
      orderBy: { createdAt: "desc" },
    });
  }

  async createOwnership(companyId: string, actorId: string, dto: Record<string, any>) {
    await this.getProperty(companyId, dto.propertyId);
    const created = await this.prisma.remOwnership.create({
      data: {
        companyId,
        propertyId: dto.propertyId,
        ownerName: dto.ownerName,
        ownerType: dto.ownerType ?? "individual",
        sharePercent: dto.sharePercent ?? 100,
        nationalIdOrCr: dto.nationalIdOrCr,
        phone: dto.phone,
        email: dto.email,
        bankAccount: dto.bankAccount,
        notes: dto.notes,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_OWNERSHIP_CREATED",
      resourceType: "RemOwnership",
      resourceId: created.id,
    });
    return created;
  }

  // ---- Leases & Installments ----

  async listLeases(companyId: string, opts: { unitId?: string; status?: string } = {}) {
    return this.prisma.remLease.findMany({
      where: {
        companyId,
        ...(opts.unitId ? { unitId: opts.unitId } : {}),
        ...(opts.status ? { status: opts.status } : {}),
      },
      include: { installments: { orderBy: { sequenceNo: "asc" } }, deposits: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async createLease(companyId: string, actorId: string, dto: Record<string, any>) {
    const unit = await this.prisma.remUnit.findFirst({
      where: { id: dto.unitId, companyId, archived: false },
    });
    if (!unit) throw new NotFoundException("Unit not found");

    const startDate = new Date(dto.startDate);
    const endDate = new Date(dto.endDate);
    if (endDate <= startDate) {
      throw new BadRequestException("Lease endDate must be after startDate");
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const code = await this.nextCode(tx, companyId, "LSE", "remLease");
      return tx.remLease.create({
        data: {
          companyId,
          propertyId: unit.propertyId,
          unitId: unit.id,
          code,
          tenantName: dto.tenantName,
          tenantCustomerId: dto.tenantCustomerId,
          tenantPhone: dto.tenantPhone,
          tenantEmail: dto.tenantEmail,
          status: "draft",
          startDate,
          endDate,
          annualRent: dto.annualRent,
          currency: dto.currency ?? unit.currency ?? "SAR",
          paymentFrequency: dto.paymentFrequency ?? "monthly",
          depositAmount: dto.depositAmount ?? 0,
          terms: dto.terms,
        },
      });
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEASE_CREATED",
      resourceType: "RemLease",
      resourceId: created.id,
    });
    return created;
  }

  async activateLease(companyId: string, actorId: string, leaseId: string) {
    const lease = await this.prisma.remLease.findFirst({
      where: { id: leaseId, companyId },
    });
    if (!lease) throw new NotFoundException("Lease not found");
    if (lease.status !== "draft") {
      throw new BadRequestException(`Cannot activate lease in status ${lease.status}`);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      // Reject overlapping active leases on the same unit.
      const overlap = await tx.remLease.findFirst({
        where: {
          companyId,
          unitId: lease.unitId,
          status: "active",
          id: { not: lease.id },
          startDate: { lt: lease.endDate },
          endDate: { gt: lease.startDate },
        },
      });
      if (overlap) {
        throw new ConflictException(`Unit already has overlapping active lease ${overlap.code}`);
      }

      const countMap: Record<string, number> = {
        monthly: 12,
        quarterly: 4,
        semi_annual: 2,
        annual: 1,
      };
      const numInstallments = countMap[lease.paymentFrequency] ?? 12;
      const total = Number(lease.annualRent);
      const perInstallment = Math.round((total / numInstallments) * 100) / 100;

      for (let i = 0; i < numInstallments; i++) {
        const dueDate = new Date(lease.startDate);
        dueDate.setMonth(dueDate.getMonth() + i * (12 / numInstallments));
        const amt =
          i === numInstallments - 1
            ? Math.round((total - perInstallment * (numInstallments - 1)) * 100) / 100
            : perInstallment;
        await tx.remInstallment.create({
          data: {
            companyId,
            leaseId: lease.id,
            sequenceNo: i + 1,
            dueDate,
            amount: amt,
            status: "pending",
          },
        });
      }

      if (Number(lease.depositAmount) > 0) {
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

      await tx.remUnit.update({
        where: { id: lease.unitId },
        data: { occupancyStatus: "occupied" },
      });

      return tx.remLease.update({
        where: { id: lease.id },
        data: { status: "active", activatedAt: new Date() },
        include: { installments: { orderBy: { sequenceNo: "asc" } }, deposits: true },
      });
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEASE_ACTIVATED",
      resourceType: "RemLease",
      resourceId: lease.id,
    });
    return result;
  }

  // ---- Rent Payments (idempotent & transactional) ----

  async recordPayment(companyId: string, actorId: string, dto: Record<string, any>) {
    if (dto.idempotencyKey) {
      const existing = await this.prisma.remPayment.findFirst({
        where: { companyId, idempotencyKey: dto.idempotencyKey },
      });
      if (existing) return existing;
    }

    const lease = await this.prisma.remLease.findFirst({
      where: { id: dto.leaseId, companyId },
      include: { installments: { orderBy: { sequenceNo: "asc" } } },
    });
    if (!lease) throw new NotFoundException("Lease not found");
    if (lease.status !== "active") {
      throw new BadRequestException("Payments can only be recorded on active leases");
    }

    const paymentAmount = Number(dto.amount);
    if (!(paymentAmount > 0)) {
      throw new BadRequestException("Payment amount must be greater than zero");
    }

    const payment = await this.prisma.$transaction(async (tx) => {
      let remaining = paymentAmount;
      const allocations: Array<{ installmentId: string; amount: number }> = [];

      for (const inst of lease.installments) {
        if (remaining <= 0) break;
        if (inst.status === "paid" || inst.status === "void") continue;
        const due = Number(inst.amount) - Number(inst.paidAmount);
        if (due <= 0) continue;

        const applied = Math.min(remaining, due);
        const newPaid = Math.round((Number(inst.paidAmount) + applied) * 100) / 100;
        const newStatus = newPaid >= Number(inst.amount) ? "paid" : "partial";

        await tx.remInstallment.update({
          where: { id: inst.id },
          data: { paidAmount: newPaid, status: newStatus },
        });
        allocations.push({ installmentId: inst.id, amount: applied });
        remaining = Math.round((remaining - applied) * 100) / 100;
      }

      const code = await this.nextCode(tx, companyId, "PAY", "remPayment");
      return tx.remPayment.create({
        data: {
          companyId,
          leaseId: lease.id,
          code,
          amount: paymentAmount,
          method: dto.method ?? "bank_transfer",
          reference: dto.reference,
          allocations: allocations as Prisma.InputJsonValue,
          idempotencyKey: dto.idempotencyKey,
          recordedById: actorId,
        },
      });
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PAYMENT_RECORDED",
      resourceType: "RemPayment",
      resourceId: payment.id,
      after: { code: payment.code, amount: paymentAmount, leaseId: lease.id },
    });
    return payment;
  }

  // ---- Deposits ----

  async listDeposits(companyId: string, leaseId?: string) {
    return this.prisma.remDeposit.findMany({
      where: { companyId, ...(leaseId ? { leaseId } : {}) },
      orderBy: { createdAt: "desc" },
    });
  }

  // ---- Expenses & Inspections ----

  async listExpenses(companyId: string, propertyId?: string) {
    return this.prisma.remExpense.findMany({
      where: { companyId, ...(propertyId ? { propertyId } : {}) },
      orderBy: { expenseDate: "desc" },
    });
  }

  async createExpense(companyId: string, actorId: string, dto: Record<string, any>) {
    await this.getProperty(companyId, dto.propertyId);
    const created = await this.prisma.remExpense.create({
      data: {
        companyId,
        propertyId: dto.propertyId,
        unitId: dto.unitId,
        category: dto.category ?? "maintenance",
        description: dto.description,
        amount: dto.amount,
        currency: dto.currency ?? "SAR",
        expenseDate: dto.expenseDate ? new Date(dto.expenseDate) : new Date(),
        status: "pending",
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_EXPENSE_CREATED",
      resourceType: "RemExpense",
      resourceId: created.id,
    });
    return created;
  }

  async approveExpense(companyId: string, actorId: string, id: string) {
    const exp = await this.prisma.remExpense.findFirst({ where: { id, companyId } });
    if (!exp) throw new NotFoundException("Expense not found");
    const updated = await this.prisma.remExpense.update({
      where: { id },
      data: { status: "approved", approvedBy: actorId },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_EXPENSE_APPROVED",
      resourceType: "RemExpense",
      resourceId: id,
    });
    return updated;
  }

  async listInspections(companyId: string, unitId?: string) {
    return this.prisma.remInspection.findMany({
      where: { companyId, ...(unitId ? { unitId } : {}) },
      orderBy: { inspectedAt: "desc" },
    });
  }

  async createInspection(companyId: string, actorId: string, dto: Record<string, any>) {
    const unit = await this.prisma.remUnit.findFirst({ where: { id: dto.unitId, companyId } });
    if (!unit) throw new NotFoundException("Unit not found");
    return this.prisma.remInspection.create({
      data: {
        companyId,
        propertyId: unit.propertyId,
        unitId: unit.id,
        leaseId: dto.leaseId,
        inspectionType: dto.inspectionType ?? "move_in",
        inspectorId: actorId,
        checklist: (dto.checklist ?? []) as Prisma.InputJsonValue,
        meterReadings: (dto.meterReadings ?? []) as Prisma.InputJsonValue,
        issues: (dto.issues ?? []) as Prisma.InputJsonValue,
        notes: dto.notes,
      },
    });
  }
}
