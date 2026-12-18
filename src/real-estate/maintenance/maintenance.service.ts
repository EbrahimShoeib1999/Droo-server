import { Injectable, NotFoundException } from "@nestjs/common";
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
  orderByFor,
  paginated,
  toMoney,
} from "../leasing/support/query.js";
import {
  CreateMaintenanceRequestDto,
  MaintenanceStatusDto,
  UpdateMaintenanceRequestDto,
} from "./dto/maintenance.dto.js";

/** Allowed status moves. Anything else is a 409, decided by the server. */
const TRANSITIONS: Record<string, string[]> = {
  new: ["assigned", "in_progress", "cancelled"],
  assigned: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const SORTABLE: Record<string, string[]> = {
  createdAt: ["createdAt"],
  scheduledAt: ["scheduledAt"],
  completedAt: ["completedAt"],
  priority: ["priority"],
  status: ["status"],
  code: ["code"],
};

const INCLUDE = {
  unit: { select: { id: true, code: true, name: true, propertyId: true } },
};

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private view(row: any) {
    return { ...row, costAmount: money(row.costAmount) };
  }

  private async nextCode(companyId: string): Promise<string> {
    const count = await this.prisma.remMaintenanceRequest.count({ where: { companyId } });
    return `MNT-${String(count + 1).padStart(5, "0")}`;
  }

  async list(companyId: string, query: ListQuery) {
    const where: Prisma.RemMaintenanceRequestWhereInput = { companyId };
    if (query.raw?.status) where.status = String(query.raw.status);
    if (query.raw?.priority) where.priority = String(query.raw.priority);
    if (query.raw?.category) where.category = String(query.raw.category);
    if (query.raw?.propertyId) where.propertyId = String(query.raw.propertyId);
    if (query.raw?.unitId) where.unitId = String(query.raw.unitId);
    if (query.raw?.assignedToId) where.assignedToId = String(query.raw.assignedToId);
    const from = dayStart(query.raw?.from, "from");
    const to = dayStart(query.raw?.to, "to");
    if (from || to) where.createdAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    if (query.q) {
      where.OR = [
        { title: { contains: query.q, mode: "insensitive" } },
        { code: { contains: query.q, mode: "insensitive" } },
        { description: { contains: query.q, mode: "insensitive" } },
        { reportedByName: { contains: query.q, mode: "insensitive" } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.remMaintenanceRequest.findMany({
        where,
        include: INCLUDE,
        orderBy: orderByFor(query.sort, SORTABLE),
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.remMaintenanceRequest.count({ where }),
    ]);
    return paginated(rows.map((row) => this.view(row)), total, query);
  }

  async get(companyId: string, id: string) {
    const row = await this.prisma.remMaintenanceRequest.findFirst({ where: { id, companyId }, include: INCLUDE });
    if (!row) throw new NotFoundException("Maintenance request not found");
    return this.view(row);
  }

  private async resolveUnit(companyId: string, unitId?: string) {
    if (!unitId) return null;
    const unit = await this.prisma.remUnit.findFirst({
      where: { id: unitId, companyId },
      select: { id: true, propertyId: true },
    });
    if (!unit) badField("unitId", "unit not found in this company");
    return unit!;
  }

  async create(companyId: string, actorId: string, dto: CreateMaintenanceRequestDto) {
    const unit = await this.resolveUnit(companyId, dto.unitId);
    const propertyId = dto.propertyId ?? unit?.propertyId ?? null;
    if (propertyId) {
      const property = await this.prisma.remProperty.findFirst({ where: { id: propertyId, companyId }, select: { id: true } });
      if (!property) badField("propertyId", "property not found in this company");
    }
    const costAmount = dto.costAmount ? toMoney(dto.costAmount, "costAmount") : new D(0);
    if (costAmount.lessThan(0)) badField("costAmount", "must be zero or greater");

    const created = await this.prisma.remMaintenanceRequest.create({
      data: {
        companyId,
        code: await this.nextCode(companyId),
        unitId: unit?.id ?? null,
        propertyId,
        title: dto.title,
        description: dto.description,
        category: dto.category ?? "general",
        priority: dto.priority ?? "normal",
        status: dto.assignedToId ? "assigned" : "new",
        reportedByName: dto.reportedByName,
        reportedByPhone: dto.reportedByPhone,
        reportedByType: dto.reportedByType ?? "tenant",
        assignedToId: dto.assignedToId,
        costAmount,
        paidBy: dto.paidBy ?? "owner",
        scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
      },
      include: INCLUDE,
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MAINTENANCE_CREATED",
      resourceType: "RemMaintenanceRequest",
      resourceId: created.id,
      after: { code: created.code, priority: created.priority, unitId: created.unitId },
    });
    return this.view(created);
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateMaintenanceRequestDto) {
    const existing = await this.prisma.remMaintenanceRequest.findFirst({ where: { id, companyId } });
    if (!existing) throw new NotFoundException("Maintenance request not found");
    if (["completed", "cancelled"].includes(existing.status)) {
      conflictForm(`A ${existing.status} request can no longer be edited`);
    }
    const unit = dto.unitId ? await this.resolveUnit(companyId, dto.unitId) : null;
    const costAmount = dto.costAmount !== undefined ? toMoney(dto.costAmount, "costAmount") : undefined;
    if (costAmount && costAmount.lessThan(0)) badField("costAmount", "must be zero or greater");

    const updated = await this.prisma.remMaintenanceRequest.update({
      where: { id },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.category !== undefined && { category: dto.category }),
        ...(dto.priority !== undefined && { priority: dto.priority }),
        ...(dto.assignedToId !== undefined && { assignedToId: dto.assignedToId }),
        ...(unit !== null && { unitId: unit.id, propertyId: unit.propertyId ?? existing.propertyId }),
        ...(dto.propertyId !== undefined && { propertyId: dto.propertyId }),
        ...(costAmount !== undefined && { costAmount }),
        ...(dto.paidBy !== undefined && { paidBy: dto.paidBy }),
        ...(dto.scheduledAt !== undefined && { scheduledAt: new Date(dto.scheduledAt) }),
        ...(dto.resolution !== undefined && { resolution: dto.resolution }),
        ...(dto.assignedToId !== undefined && existing.status === "new" && { status: "assigned" }),
      },
      include: INCLUDE,
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MAINTENANCE_UPDATED",
      resourceType: "RemMaintenanceRequest",
      resourceId: id,
    });
    return this.view(updated);
  }

  /**
   * Status moves are governed here: an illegal jump is a 409, completing a job with
   * a cost records the expense (owner/company paid) so it reaches the owner statement.
   */
  async setStatus(companyId: string, actorId: string, id: string, dto: MaintenanceStatusDto) {
    const request = await this.prisma.remMaintenanceRequest.findFirst({ where: { id, companyId } });
    if (!request) throw new NotFoundException("Maintenance request not found");
    const allowed = TRANSITIONS[request.status] ?? [];
    if (!allowed.includes(dto.status)) {
      conflictForm(`Cannot move a maintenance request from ${request.status} to ${dto.status}`);
    }
    const costAmount = dto.costAmount !== undefined ? toMoney(dto.costAmount, "costAmount") : undefined;
    if (costAmount && costAmount.lessThan(0)) badField("costAmount", "must be zero or greater");

    const finalCost = costAmount ?? request.costAmount;
    const resolution = dto.note
      ? [request.resolution, dto.note].filter(Boolean).join("\n")
      : request.resolution;

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.remMaintenanceRequest.update({
        where: { id },
        data: {
          status: dto.status,
          ...(costAmount !== undefined && { costAmount }),
          ...(resolution !== undefined && { resolution }),
          ...(dto.status === "completed" && { completedAt: new Date() }),
          ...(dto.status === "assigned" && !request.assignedToId && { assignedToId: actorId }),
        },
        include: INCLUDE,
      });

      if (dto.status === "completed" && finalCost.greaterThan(0) && ["owner", "company"].includes(next.paidBy)) {
        const propertyId = next.propertyId ?? next.unit?.propertyId ?? null;
        if (!propertyId) {
          conflictForm("Cannot book the maintenance cost: the request has no property");
        }
        await tx.remExpense.create({
          data: {
            companyId,
            propertyId: propertyId as string,
            unitId: next.unitId,
            category: "maintenance",
            description: `Maintenance ${next.code}: ${next.title}`,
            amount: finalCost,
            currency: next.currency,
            expenseDate: new Date(),
            status: "approved",
            approvedBy: actorId,
          },
        });
      }
      return next;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MAINTENANCE_STATUS_CHANGED",
      resourceType: "RemMaintenanceRequest",
      resourceId: id,
      before: { status: request.status },
      after: { status: updated.status, costAmount: money(finalCost) },
    });
    return this.view(updated);
  }

  async remove(companyId: string, actorId: string, id: string) {
    const request = await this.prisma.remMaintenanceRequest.findFirst({ where: { id, companyId } });
    if (!request) throw new NotFoundException("Maintenance request not found");
    if (!["new", "cancelled"].includes(request.status)) {
      conflictForm("Only a new or cancelled request can be deleted; complete or cancel it first");
    }
    await this.prisma.remMaintenanceRequest.delete({ where: { id } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MAINTENANCE_DELETED",
      resourceType: "RemMaintenanceRequest",
      resourceId: id,
      before: { code: request.code, status: request.status },
    });
    return { id, deleted: true };
  }
}
