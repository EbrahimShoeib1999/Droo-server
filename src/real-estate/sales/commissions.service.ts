import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { dayBound } from "../../common/date-bounds.js";
import { conflictError, fieldError, notFound } from "./errors.js";
import { moneyOf } from "./money.js";
import { orderByOf, pageOf, pageResult } from "./query.js";
import { COMMISSION_STATUSES } from "./states.js";
import type { CommissionListQuery } from "./dto/sales.dto.js";

const COMMISSION_SORT_FIELDS = ["createdAt", "amount", "status"] as const;

@Injectable()
export class SalesCommissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, query: CommissionListQuery) {
    const page = pageOf(query);
    if (query.status && !COMMISSION_STATUSES.includes(query.status as any)) {
      throw fieldError("status", `status must be one of ${COMMISSION_STATUSES.join(", ")}`);
    }
    const from = dayBound(query.from, "start");
    const to = dayBound(query.to, "end");
    const where: Prisma.RemCommissionWhereInput = {
      companyId,
      ...(query.agentId ? { agentId: query.agentId } : {}),
      ...(query.contractId ? { contractId: query.contractId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(from || to
        ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.remCommission.findMany({
        where,
        orderBy: orderByOf(query.sort, COMMISSION_SORT_FIELDS),
        skip: page.skip,
        take: page.limit,
      }),
      this.prisma.remCommission.count({ where }),
    ]);

    // RemCommission carries contractId as a plain column (no relation), so the
    // contract context for the page is one extra query, not N.
    const contractIds = rows.map((row) => row.contractId).filter((id): id is string => !!id);
    const contracts = contractIds.length
      ? await this.prisma.remSaleContract.findMany({
          where: { companyId, id: { in: contractIds } },
          select: { id: true, code: true, buyerName: true, unitId: true, status: true },
        })
      : [];
    const byId = new Map(contracts.map((contract) => [contract.id, contract]));

    return pageResult(
      rows.map((row) => ({
        ...row,
        amount: moneyOf(row.amount),
        contract: row.contractId ? byId.get(row.contractId) ?? null : null,
      })),
      total,
      page,
    );
  }

  /** Commission is approved once; a cancelled contract's commission cannot be approved. */
  async approve(companyId: string, actorId: string, id: string, note?: string) {
    const commission = await this.prisma.remCommission.findFirst({ where: { id, companyId } });
    if (!commission) throw notFound("Commission");
    if (commission.status !== "pending") {
      throw conflictError(`Commission is ${commission.status}, only a pending commission can be approved`);
    }

    const updated = await this.prisma.remCommission.update({
      where: { id: commission.id },
      data: {
        status: "approved",
        ...(note ? { notes: commission.notes ? `${commission.notes}\n${note}` : note } : {}),
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_COMMISSION_APPROVED",
      resourceType: "RemCommission",
      resourceId: commission.id,
      before: { status: commission.status },
      after: { status: updated.status, amount: String(commission.amount) },
    });
    return { ...updated, amount: moneyOf(updated.amount) };
  }
}
