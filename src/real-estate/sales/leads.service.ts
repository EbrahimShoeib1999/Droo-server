import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { assertTenantRefs } from "../../common/tenant-refs.js";
import { dayBound } from "../../common/date-bounds.js";
import { conflictError, fieldError, notFound } from "./errors.js";
import { formatCode, withCodeRetry } from "./codes.js";
import { formatMoney, moneyOf, parseMoney } from "./money.js";
import { orderByOf, pageOf, pageResult, searchOf } from "./query.js";
import { canMoveLead, LEAD_STAGES, type LeadStage } from "./states.js";
import type { CreateLeadBody, LeadListQuery, LeadStatusBody, UpdateLeadBody } from "./dto/sales.dto.js";

const LEAD_SORT_FIELDS = ["createdAt", "updatedAt", "name", "stage"] as const;

@Injectable()
export class SalesLeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private mapLead(lead: any) {
    if (!lead) return lead;
    return {
      ...lead,
      budgetMin: lead.budgetMin === null ? null : moneyOf(lead.budgetMin),
      budgetMax: lead.budgetMax === null ? null : moneyOf(lead.budgetMax),
    };
  }

  private async require(companyId: string, id: string) {
    const lead = await this.prisma.remLead.findFirst({ where: { id, companyId } });
    if (!lead) throw notFound("Lead");
    return lead;
  }

  async list(companyId: string, query: LeadListQuery) {
    const page = pageOf(query);
    const q = searchOf(query.q);
    const stage = query.stage ?? query.status;
    if (stage && !LEAD_STAGES.includes(stage as LeadStage)) {
      throw fieldError("stage", `stage must be one of ${LEAD_STAGES.join(", ")}`);
    }
    const from = dayBound(query.from, "start");
    const to = dayBound(query.to, "end");

    const where: Prisma.RemLeadWhereInput = {
      companyId,
      archived: false,
      ...(stage ? { stage } : {}),
      ...(query.source ? { source: query.source } : {}),
      ...(query.assignedToId ? { assignedToId: query.assignedToId } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.unitId ? { unitId: query.unitId } : {}),
      ...(from || to
        ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { nameAr: { contains: q, mode: "insensitive" as const } },
              { code: { contains: q, mode: "insensitive" as const } },
              { phone: { contains: q } },
              { email: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.remLead.findMany({
        where,
        orderBy: orderByOf(query.sort, LEAD_SORT_FIELDS),
        skip: page.skip,
        take: page.limit,
      }),
      this.prisma.remLead.count({ where }),
    ]);

    return pageResult(rows.map((row) => this.mapLead(row)), total, page);
  }

  async get(companyId: string, id: string) {
    const lead = await this.prisma.remLead.findFirst({
      where: { id, companyId },
      include: {
        viewings: { orderBy: { scheduledAt: "desc" }, take: 50 },
        offers: { orderBy: { createdAt: "desc" }, take: 50 },
        reservations: { orderBy: { createdAt: "desc" }, take: 20 },
      },
    });
    if (!lead) throw notFound("Lead");
    return this.mapLead(lead);
  }

  async create(companyId: string, actorId: string, body: CreateLeadBody) {
    await assertTenantRefs(companyId, [
      { value: body.projectId, model: this.prisma.remProject, label: "project" },
      { value: body.unitId, model: this.prisma.remUnit, label: "unit" },
      { value: body.customerId, model: this.prisma.customer, label: "customer" },
    ]);

    const budgetMin = body.budgetMin === undefined ? null : parseMoney(body.budgetMin, "budgetMin");
    const budgetMax = body.budgetMax === undefined ? null : parseMoney(body.budgetMax, "budgetMax");
    if (budgetMin !== null && budgetMax !== null && budgetMin > budgetMax) {
      throw fieldError("budgetMax", "the maximum budget cannot be below the minimum");
    }

    const created = await withCodeRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const sequence = (await tx.remLead.count({ where: { companyId } })) + 1;
        return tx.remLead.create({
          data: {
            companyId,
            code: body.code?.trim() || formatCode("LED", sequence),
            name: body.name,
            nameAr: body.nameAr,
            phone: body.phone,
            email: body.email,
            source: body.source,
            stage: body.stage ?? "new",
            assignedToId: body.assignedToId,
            budgetMin: budgetMin === null ? null : formatMoney(budgetMin),
            budgetMax: budgetMax === null ? null : formatMoney(budgetMax),
            currency: body.currency ?? "SAR",
            projectId: body.projectId,
            unitId: body.unitId,
            customerId: body.customerId,
            notes: body.notes,
          },
        });
      }),
    );

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEAD_CREATED",
      resourceType: "RemLead",
      resourceId: created.id,
      after: { code: created.code, name: created.name, stage: created.stage },
    });
    return this.mapLead(created);
  }

  async update(companyId: string, actorId: string, id: string, body: UpdateLeadBody) {
    const lead = await this.require(companyId, id);
    await assertTenantRefs(companyId, [
      { value: body.projectId, model: this.prisma.remProject, label: "project" },
      { value: body.unitId, model: this.prisma.remUnit, label: "unit" },
      { value: body.customerId, model: this.prisma.customer, label: "customer" },
    ]);

    const data: Prisma.RemLeadUncheckedUpdateInput = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.nameAr !== undefined) data.nameAr = body.nameAr;
    if (body.phone !== undefined) data.phone = body.phone;
    if (body.email !== undefined) data.email = body.email;
    if (body.source !== undefined) data.source = body.source;
    if (body.assignedToId !== undefined) data.assignedToId = body.assignedToId;
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.currency !== undefined) data.currency = body.currency;
    if (body.projectId !== undefined) data.projectId = body.projectId;
    if (body.unitId !== undefined) data.unitId = body.unitId;
    if (body.customerId !== undefined) data.customerId = body.customerId;
    if (body.budgetMin !== undefined) {
      data.budgetMin = body.budgetMin === null ? null : formatMoney(parseMoney(body.budgetMin, "budgetMin"));
    }
    if (body.budgetMax !== undefined) {
      data.budgetMax = body.budgetMax === null ? null : formatMoney(parseMoney(body.budgetMax, "budgetMax"));
    }
    const min = body.budgetMin !== undefined ? parseMoney(body.budgetMin, "budgetMin", { required: false }) : undefined;
    const max = body.budgetMax !== undefined ? parseMoney(body.budgetMax, "budgetMax", { required: false }) : undefined;
    const effectiveMin = min ?? (lead.budgetMin === null ? null : parseMoney(String(lead.budgetMin), "budgetMin"));
    const effectiveMax = max ?? (lead.budgetMax === null ? null : parseMoney(String(lead.budgetMax), "budgetMax"));
    if (effectiveMin !== null && effectiveMax !== null && effectiveMin > effectiveMax) {
      throw fieldError("budgetMax", "the maximum budget cannot be below the minimum");
    }

    const updated = await this.prisma.remLead.update({ where: { id: lead.id }, data });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEAD_UPDATED",
      resourceType: "RemLead",
      resourceId: lead.id,
      before: { stage: lead.stage, assignedToId: lead.assignedToId },
      after: { stage: updated.stage, assignedToId: updated.assignedToId },
    });
    return this.mapLead(updated);
  }

  /**
   * Stage changes are a state machine, not a free-text field: a lead cannot
   * jump from "new" to "won" and skip every step that produced the sale.
   */
  async changeStage(companyId: string, actorId: string, id: string, body: LeadStatusBody) {
    const lead = await this.require(companyId, id);
    if (lead.stage === body.status) return this.mapLead(lead);
    if (!canMoveLead(lead.stage, body.status)) {
      throw fieldError(
        "status",
        `a lead cannot move from ${lead.stage} to ${body.status}`,
      );
    }
    if (body.status === "lost" && !body.lostReason && !body.note && !lead.lostReason) {
      throw fieldError("lostReason", "a reason is required when a lead is marked lost");
    }

    const updated = await this.prisma.remLead.update({
      where: { id: lead.id },
      data: {
        stage: body.status,
        ...(body.status === "lost" ? { lostReason: body.lostReason ?? body.note } : {}),
        ...(body.status !== "lost" && lead.lostReason ? { lostReason: null } : {}),
        ...(body.note ? { notes: lead.notes ? `${lead.notes}\n${body.note}` : body.note } : {}),
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEAD_STAGE_CHANGED",
      resourceType: "RemLead",
      resourceId: lead.id,
      before: { stage: lead.stage },
      after: { stage: updated.stage, note: body.note ?? null },
    });
    return this.mapLead(updated);
  }

  /**
   * DELETE is an archive (API contract §0.7), and a lead that still holds a
   * live reservation or a live contract is not archivable: the sale would lose
   * the person it belongs to.
   */
  async archive(companyId: string, actorId: string, id: string) {
    const lead = await this.require(companyId, id);
    const [liveReservation, liveContract] = await Promise.all([
      this.prisma.remReservation.findFirst({
        where: { companyId, leadId: lead.id, status: "active" },
        select: { code: true },
      }),
      this.prisma.remSaleContract.findFirst({
        where: { companyId, status: { in: ["draft", "active"] }, unitId: lead.unitId ?? "__none__" },
        select: { code: true },
      }),
    ]);
    if (liveReservation) {
      throw conflictError(`This lead holds reservation ${liveReservation.code}; cancel or convert it first`);
    }
    if (lead.unitId && liveContract) {
      throw conflictError(`This lead's unit is tied to live sale contract ${liveContract.code}`);
    }

    const updated = await this.prisma.remLead.update({
      where: { id: lead.id },
      data: { archived: true },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_LEAD_ARCHIVED",
      resourceType: "RemLead",
      resourceId: lead.id,
    });
    return this.mapLead(updated);
  }
}
