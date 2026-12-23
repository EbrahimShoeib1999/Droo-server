import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { assertStateValues } from "../common/state-values.js";
import { assertTenantRefs } from "../common/tenant-refs.js";

const VALID_WO_TRANSITIONS: Record<string, string[]> = {
  requested: ["assigned", "in_progress", "cancelled"],
  assigned: ["in_progress", "on_hold", "cancelled"],
  in_progress: ["on_hold", "completed", "cancelled"],
  on_hold: ["in_progress", "cancelled"],
  completed: [],
  cancelled: [],
};

@Injectable()
export class FacilitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- Facilities ----

  async listFacilities(companyId: string) {
    return this.prisma.fmFacility.findMany({ where: { companyId }, orderBy: { createdAt: "desc" } });
  }

  async getFacility(companyId: string, id: string) {
    const existing = await this.prisma.fmFacility.findFirst({ where: { id, companyId } });
    if (!existing) throw new NotFoundException("Facility not found");
    return existing;
  }

  async createFacility(companyId: string, actorId: string, dto: Record<string, any>) {
    const created = await this.prisma.fmFacility.create({
      data: {
        companyId,
        name: dto.name,
        kind: dto.kind ?? "building",
        location: dto.location,
        area: dto.area,
        status: dto.status ?? "operational",
        notes: dto.notes,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "FM_FACILITY_CREATED",
      resourceType: "FmFacility",
      resourceId: created.id,
    });
    return created;
  }

  async updateFacility(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    const existing = await this.prisma.fmFacility.findFirst({ where: { id, companyId } });
    if (!existing) throw new NotFoundException("Facility not found");
    const updated = await this.prisma.fmFacility.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(dto.location !== undefined && { location: dto.location }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "FM_FACILITY_UPDATED",
      resourceType: "FmFacility",
      resourceId: id,
    });
    return updated;
  }

  // ---- Assets ----

  async listAssets(companyId: string, facilityId?: string) {
    return this.prisma.fmAsset.findMany({
      where: { companyId, ...(facilityId ? { facilityId } : {}) },
      orderBy: { createdAt: "desc" },
    });
  }

  async createAsset(companyId: string, actorId: string, dto: Record<string, any>) {
    await assertTenantRefs(companyId, [
      { value: dto.facilityId, model: this.prisma.fmFacility, label: "facility" },
    ]);
    const created = await this.prisma.fmAsset.create({
      data: {
        companyId,
        tag: dto.tag,
        name: dto.name,
        category: dto.category ?? "other",
        facilityId: dto.facilityId,
        location: dto.location,
        condition: dto.condition ?? "good",
        lifecycle: dto.lifecycle ?? "active",
        purchaseCost: dto.purchaseCost,
        currency: dto.currency ?? "SAR",
        notes: dto.notes,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "FM_ASSET_CREATED",
      resourceType: "FmAsset",
      resourceId: created.id,
    });
    return created;
  }

  // ---- Vendors ----

  async listVendors(companyId: string) {
    return this.prisma.fmVendor.findMany({ where: { companyId }, orderBy: { name: "asc" } });
  }

  async createVendor(companyId: string, dto: Record<string, any>) {
    return this.prisma.fmVendor.create({
      data: {
        companyId,
        name: dto.name,
        specialty: dto.specialty,
        phone: dto.phone,
        email: dto.email,
        notes: dto.notes,
      },
    });
  }

  // ---- PM Schedules ----

  async listPmSchedules(companyId: string) {
    return this.prisma.fmPmSchedule.findMany({
      where: { companyId },
      orderBy: { nextDueDate: "asc" },
    });
  }

  async createPmSchedule(companyId: string, dto: Record<string, any>) {
    await assertTenantRefs(companyId, [
      { value: dto.assigneeId, model: this.prisma.companyMembership, label: "assignee" },
    ]);
    await assertTenantRefs(companyId, [
      { value: dto.assetId, model: this.prisma.fmAsset, label: "asset" },
      { value: dto.facilityId, model: this.prisma.fmFacility, label: "facility" },
    ]);
    const intervalDays = Math.max(1, Number(dto.intervalDays ?? 30));
    const nextDueDate = dto.nextDueDate
      ? new Date(dto.nextDueDate)
      : new Date(Date.now() + intervalDays * 86400000);
    return this.prisma.fmPmSchedule.create({
      data: {
        companyId,
        title: dto.title,
        assetId: dto.assetId,
        facilityId: dto.facilityId,
        intervalDays,
        nextDueDate,
        assigneeId: dto.assigneeId,
      },
    });
  }

  // ---- Work Orders ----

  async listWorkOrders(companyId: string, status?: string) {
    return this.prisma.fmWorkOrder.findMany({
      where: { companyId, ...(status ? { status } : {}) },
      orderBy: { createdAt: "desc" },
    });
  }

  async createWorkOrder(companyId: string, actorId: string, dto: Record<string, any>) {
    assertStateValues("FmWorkOrder", dto);
    await assertTenantRefs(companyId, [
      { value: dto.facilityId, model: this.prisma.fmFacility, label: "facility" },
      { value: dto.assetId, model: this.prisma.fmAsset, label: "asset" },
      { value: dto.vendorId, model: this.prisma.fmVendor, label: "vendor" },
      { value: dto.scheduleId, model: this.prisma.fmPmSchedule, label: "schedule" },
      ...(dto.assigneeId ? [{ value: dto.assigneeId, model: this.prisma.companyMembership, label: "assignee" }] : []),
    ]);
    const created = await this.prisma.$transaction(async (tx) => {
      const count = await tx.fmWorkOrder.count({ where: { companyId } });
      const code = `WO-${String(count + 1).padStart(4, "0")}`;
      return tx.fmWorkOrder.create({
        data: {
          companyId,
          code,
          title: dto.title,
          description: dto.description,
          facilityId: dto.facilityId,
          assetId: dto.assetId,
          vendorId: dto.vendorId,
          assigneeId: dto.assigneeId,
          scheduleId: dto.scheduleId,
          priority: dto.priority ?? "medium",
          status: dto.assigneeId ? "assigned" : "requested",
          dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
          requestedBy: actorId,
          partsCost: dto.partsCost ?? 0,
          laborCost: dto.laborCost ?? 0,
          currency: dto.currency ?? "SAR",
          statusHistory: [
            {
              from: "none",
              to: dto.assigneeId ? "assigned" : "requested",
              at: new Date().toISOString(),
              by: actorId,
            },
          ] as Prisma.InputJsonValue,
        },
      });
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "FM_WORK_ORDER_CREATED",
      resourceType: "FmWorkOrder",
      resourceId: created.id,
    });
    return created;
  }

  async transitionWorkOrder(
    companyId: string,
    actorId: string,
    id: string,
    nextStatus: string,
    note?: string,
  ) {
    const wo = await this.prisma.fmWorkOrder.findFirst({ where: { id, companyId } });
    if (!wo) throw new NotFoundException("Work order not found");

    const allowed = VALID_WO_TRANSITIONS[wo.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException(`Invalid transition from ${wo.status} to ${nextStatus}`);
    }

    const history = Array.isArray(wo.statusHistory) ? [...(wo.statusHistory as any[])] : [];
    history.push({
      from: wo.status,
      to: nextStatus,
      at: new Date().toISOString(),
      by: actorId,
      ...(note ? { note } : {}),
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.fmWorkOrder.update({
        where: { id: wo.id },
        data: {
          status: nextStatus,
          completedAt: nextStatus === "completed" ? new Date() : wo.completedAt,
          completionNote: nextStatus === "completed" && note ? note : wo.completionNote,
          statusHistory: history as Prisma.InputJsonValue,
        },
      });

      // Roll over preventive-maintenance schedule when a scheduled work order completes.
      if (nextStatus === "completed" && wo.scheduleId) {
        const sched = await tx.fmPmSchedule.findFirst({ where: { id: wo.scheduleId, companyId } });
        if (sched) {
          const now = new Date();
          const nextDue = new Date(now.getTime() + sched.intervalDays * 86400000);
          await tx.fmPmSchedule.update({
            where: { id: sched.id },
            data: { lastDoneDate: now, nextDueDate: nextDue },
          });
        }
      }

      return saved;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "FM_WORK_ORDER_STATUS_CHANGED",
      resourceType: "FmWorkOrder",
      resourceId: wo.id,
      after: { from: wo.status, to: nextStatus },
    });
    return updated;
  }
}
