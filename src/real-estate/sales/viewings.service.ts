import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { dayBound } from "../../common/date-bounds.js";
import { conflictError, fieldError, notFound } from "./errors.js";
import { orderByOf, pageOf, pageResult, searchOf } from "./query.js";
import { VIEWING_OUTCOMES } from "./states.js";
import type { CompleteViewingBody, CreateViewingBody, ViewingListQuery } from "./dto/sales.dto.js";

const VIEWING_SORT_FIELDS = ["scheduledAt", "createdAt", "outcome"] as const;

@Injectable()
export class SalesViewingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, query: ViewingListQuery) {
    const page = pageOf(query);
    const q = searchOf(query.q);
    const from = dayBound(query.from, "start");
    const to = dayBound(query.to, "end");
    if (query.outcome && !VIEWING_OUTCOMES.includes(query.outcome as any)) {
      throw fieldError("outcome", `outcome must be one of ${VIEWING_OUTCOMES.join(", ")}`);
    }

    const where: Prisma.RemViewingWhereInput = {
      companyId,
      ...(query.leadId ? { leadId: query.leadId } : {}),
      ...(query.unitId ? { unitId: query.unitId } : {}),
      ...(query.outcome ? { outcome: query.outcome } : {}),
      ...(from || to
        ? { scheduledAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
      ...(q
        ? {
            OR: [
              { lead: { name: { contains: q, mode: "insensitive" as const } } },
              { unit: { code: { contains: q, mode: "insensitive" as const } } },
              { unit: { name: { contains: q, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.remViewing.findMany({
        where,
        orderBy: orderByOf(query.sort, VIEWING_SORT_FIELDS, ["scheduledAt", "desc"]),
        skip: page.skip,
        take: page.limit,
        include: {
          lead: { select: { id: true, code: true, name: true, phone: true } },
          unit: { select: { id: true, code: true, name: true, unitType: true } },
        },
      }),
      this.prisma.remViewing.count({ where }),
    ]);
    return pageResult(items, total, page);
  }

  async create(companyId: string, actorId: string, body: CreateViewingBody) {
    const [lead, unit] = await Promise.all([
      this.prisma.remLead.findFirst({ where: { id: body.leadId, companyId }, select: { id: true, unitId: true } }),
      this.prisma.remUnit.findFirst({ where: { id: body.unitId, companyId }, select: { id: true } }),
    ]);
    if (!lead) throw notFound("Lead");
    if (!unit) throw fieldError("unitId", "unit not found in your company");

    const scheduledAt = new Date(body.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) throw fieldError("scheduledAt", "a valid date is required");

    const created = await this.prisma.remViewing.create({
      data: {
        companyId,
        leadId: lead.id,
        unitId: unit.id,
        agentId: body.agentId ?? actorId,
        scheduledAt,
        notes: body.notes,
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_VIEWING_SCHEDULED",
      resourceType: "RemViewing",
      resourceId: created.id,
      after: { leadId: lead.id, unitId: unit.id, scheduledAt: scheduledAt.toISOString() },
    });
    return created;
  }

  /** A viewing is completed once: the outcome is the record of what happened. */
  async complete(companyId: string, actorId: string, id: string, body: CompleteViewingBody) {
    const viewing = await this.prisma.remViewing.findFirst({ where: { id, companyId } });
    if (!viewing) throw notFound("Viewing");
    if (viewing.completedAt) {
      throw conflictError(`Viewing was already completed with outcome ${viewing.outcome}`);
    }

    const updated = await this.prisma.remViewing.update({
      where: { id: viewing.id },
      data: {
        completedAt: new Date(),
        outcome: body.outcome,
        ...(body.note
          ? { notes: viewing.notes ? `${viewing.notes}\n${body.note}` : body.note }
          : {}),
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_VIEWING_COMPLETED",
      resourceType: "RemViewing",
      resourceId: viewing.id,
      after: { outcome: body.outcome },
    });
    return updated;
  }
}
