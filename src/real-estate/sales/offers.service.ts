import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { conflictError, fieldError, notFound } from "./errors.js";
import { formatMoney, moneyOf, parseMoney } from "./money.js";
import { orderByOf, pageOf, pageResult, searchOf } from "./query.js";
import { OFFER_STATUSES } from "./states.js";
import type { CreateOfferBody, OfferListQuery } from "./dto/sales.dto.js";

const OFFER_SORT_FIELDS = ["createdAt", "amount", "status", "validUntil"] as const;

@Injectable()
export class SalesOffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private mapOffer(offer: any) {
    if (!offer) return offer;
    return { ...offer, amount: moneyOf(offer.amount) };
  }

  private async require(companyId: string, id: string) {
    const offer = await this.prisma.remOffer.findFirst({ where: { id, companyId } });
    if (!offer) throw notFound("Offer");
    return offer;
  }

  async list(companyId: string, query: OfferListQuery) {
    const page = pageOf(query);
    const q = searchOf(query.q);
    if (query.status && !OFFER_STATUSES.includes(query.status as any)) {
      throw fieldError("status", `status must be one of ${OFFER_STATUSES.join(", ")}`);
    }
    const where: Prisma.RemOfferWhereInput = {
      companyId,
      ...(query.leadId ? { leadId: query.leadId } : {}),
      ...(query.unitId ? { unitId: query.unitId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { lead: { name: { contains: q, mode: "insensitive" as const } } },
              { unit: { code: { contains: q, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.remOffer.findMany({
        where,
        orderBy: orderByOf(query.sort, OFFER_SORT_FIELDS),
        skip: page.skip,
        take: page.limit,
        include: {
          lead: { select: { id: true, code: true, name: true, phone: true } },
          unit: { select: { id: true, code: true, name: true, unitType: true } },
        },
      }),
      this.prisma.remOffer.count({ where }),
    ]);
    return pageResult(items.map((row) => this.mapOffer(row)), total, page);
  }

  async create(companyId: string, actorId: string, body: CreateOfferBody) {
    const amountMinor = parseMoney(body.amount, "amount");
    if (amountMinor <= 0) throw fieldError("amount", "the offer amount must be greater than zero");

    const [lead, unit] = await Promise.all([
      this.prisma.remLead.findFirst({ where: { id: body.leadId, companyId }, select: { id: true } }),
      this.prisma.remUnit.findFirst({ where: { id: body.unitId, companyId }, select: { id: true, currency: true } }),
    ]);
    if (!lead) throw notFound("Lead");
    if (!unit) throw fieldError("unitId", "unit not found in your company");

    let validUntil: Date | null = null;
    if (body.validUntil) {
      validUntil = new Date(body.validUntil);
      if (Number.isNaN(validUntil.getTime())) throw fieldError("validUntil", "a valid date is required");
      if (validUntil.getTime() <= Date.now()) {
        throw fieldError("validUntil", "an offer has to stay valid for at least a moment");
      }
    }

    const created = await this.prisma.remOffer.create({
      data: {
        companyId,
        leadId: lead.id,
        unitId: unit.id,
        amount: formatMoney(amountMinor),
        currency: body.currency ?? unit.currency ?? "SAR",
        status: "pending",
        validUntil,
        terms: body.terms,
        createdById: actorId,
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_OFFER_CREATED",
      resourceType: "RemOffer",
      resourceId: created.id,
      after: { amount: created.amount, leadId: lead.id, unitId: unit.id },
    });
    return this.mapOffer(created);
  }

  private async decide(
    companyId: string,
    actorId: string,
    id: string,
    next: "accepted" | "rejected" | "withdrawn",
    note?: string,
  ) {
    const offer = await this.require(companyId, id);
    if (offer.status !== "pending") {
      throw conflictError(`Offer is already ${offer.status}`);
    }
    if (offer.validUntil && offer.validUntil.getTime() < Date.now()) {
      await this.prisma.remOffer.update({ where: { id: offer.id }, data: { status: "expired" } });
      throw conflictError("Offer expired before it was decided");
    }

    const updated = await this.prisma.remOffer.update({
      where: { id: offer.id },
      data: {
        status: next,
        decidedAt: new Date(),
        ...(note ? { terms: offer.terms ? `${offer.terms}\n${note}` : note } : {}),
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: `REM_OFFER_${next.toUpperCase()}`,
      resourceType: "RemOffer",
      resourceId: offer.id,
      before: { status: offer.status },
      after: { status: next },
    });
    return this.mapOffer(updated);
  }

  accept(companyId: string, actorId: string, id: string, note?: string) {
    return this.decide(companyId, actorId, id, "accepted", note);
  }

  reject(companyId: string, actorId: string, id: string, note?: string) {
    return this.decide(companyId, actorId, id, "rejected", note);
  }

  withdraw(companyId: string, actorId: string, id: string, note?: string) {
    return this.decide(companyId, actorId, id, "withdrawn", note);
  }
}
