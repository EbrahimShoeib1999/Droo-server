import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { assertTenantRefs } from "../common/tenant-refs.js";
import { orderByOf, parseSort } from "../common/dto/list-query.dto.js";
import {
  decimalOf,
  money,
  pageParams,
  percent,
  searchFilter,
  toIso,
} from "./agency.util.js";

/**
 * The campaign life cycle. A campaign is money the company commits before it
 * has results, so it only moves along these edges: nothing jumps straight from
 * draft to completed, and an archived campaign never moves again.
 */
const CAMPAIGN_TRANSITIONS: Record<string, readonly string[]> = {
  draft: ["approved", "cancelled", "archived"],
  approved: ["active", "cancelled", "archived"],
  active: ["paused", "completed", "cancelled", "archived"],
  paused: ["active", "completed", "cancelled", "archived"],
  completed: ["archived"],
  cancelled: ["archived"],
  archived: [],
};

export const CAMPAIGN_STATUSES = Object.keys(CAMPAIGN_TRANSITIONS);

const CAMPAIGN_SORT_FIELDS = [
  "createdAt",
  "updatedAt",
  "name",
  "code",
  "status",
  "startDate",
  "endDate",
  "budgetAmount",
] as const;

const EXPENSE_SORT_FIELDS = ["createdAt", "expenseDate", "amount", "category"] as const;
const DELIVERABLE_SORT_FIELDS = ["createdAt", "dueDate", "title", "status"] as const;

const EXPENSE_CATEGORIES = ["media_spend", "production", "tools", "travel", "other"] as const;
const DELIVERABLE_STATUSES = [
  "pending",
  "in_progress",
  "in_review",
  "approved",
  "delivered",
  "archived",
] as const;
const RESULT_METRICS = [
  "impressions",
  "clicks",
  "leads",
  "conversions",
  "spend",
  "revenue",
] as const;

export interface CampaignListQuery {
  page?: number | string;
  limit?: number | string;
  q?: string;
  sort?: string;
  status?: string;
  clientId?: string;
  includeArchived?: boolean | string;
}

function presentCampaign(campaign: any) {
  return {
    id: campaign.id,
    code: campaign.code,
    name: campaign.name,
    objective: campaign.objective ?? null,
    clientId: campaign.clientId,
    contractId: campaign.contractId ?? null,
    channels: campaign.channels ?? [],
    ownerUserId: campaign.ownerUserId ?? null,
    startDate: toIso(campaign.startDate),
    endDate: toIso(campaign.endDate),
    status: campaign.status,
    budgetAmount: money(campaign.budgetAmount),
    currency: campaign.currency,
    budgetRevisions: campaign.budgetRevisions ?? [],
    statusHistory: campaign.statusHistory ?? [],
    notes: campaign.notes ?? null,
    createdAt: toIso(campaign.createdAt),
    updatedAt: toIso(campaign.updatedAt),
  };
}

function presentExpense(expense: any) {
  return {
    id: expense.id,
    campaignId: expense.campaignId,
    category: expense.category,
    description: expense.description,
    amount: money(expense.amount),
    currency: expense.currency,
    expenseDate: toIso(expense.expenseDate),
    status: expense.status,
    createdAt: toIso(expense.createdAt),
    updatedAt: toIso(expense.updatedAt),
  };
}

function presentDeliverable(deliverable: any) {
  return {
    id: deliverable.id,
    campaignId: deliverable.campaignId,
    title: deliverable.title,
    channel: deliverable.channel,
    status: deliverable.status,
    dueDate: toIso(deliverable.dueDate),
    assigneeId: deliverable.assigneeId ?? null,
    url: deliverable.url ?? null,
    notes: deliverable.notes ?? null,
    createdAt: toIso(deliverable.createdAt),
    updatedAt: toIso(deliverable.updatedAt),
  };
}

function presentResult(result: any) {
  return {
    id: result.id,
    campaignId: result.campaignId,
    metric: result.metric,
    value: money(result.value),
    currency: result.currency,
    periodStart: toIso(result.periodStart),
    periodEnd: toIso(result.periodEnd),
    source: result.source,
    notes: result.notes ?? null,
    recordedById: result.recordedById ?? null,
    createdAt: toIso(result.createdAt),
    updatedAt: toIso(result.updatedAt),
  };
}

@Injectable()
export class AgencyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- campaigns ----

  async listCampaigns(companyId: string, query: CampaignListQuery = {}) {
    const { page, limit, skip, take } = pageParams(query);
    const includeArchived = query.includeArchived === true || query.includeArchived === "true";
    const where: Prisma.MktCampaignWhereInput = {
      companyId,
      ...(query.status
        ? { status: query.status }
        : includeArchived
          ? {}
          : { status: { not: "archived" } }),
      ...(query.clientId ? { clientId: query.clientId } : {}),
    };
    const search = searchFilter(query.q, ["name", "code", "objective"]);
    if (search) where.OR = search as Prisma.MktCampaignWhereInput[];

    const orderBy = orderByOf(parseSort(query.sort, CAMPAIGN_SORT_FIELDS, "createdAt:desc"));
    const [rows, total] = await Promise.all([
      this.prisma.mktCampaign.findMany({ where, orderBy, skip, take }),
      this.prisma.mktCampaign.count({ where }),
    ]);

    const spend = await this.spendByCampaign(
      companyId,
      rows.map((row) => row.id),
    );
    const items = rows.map((campaign) => {
      const spent = spend.get(campaign.id) ?? decimalOf(0);
      return {
        ...presentCampaign(campaign),
        spend: money(spent),
        remaining: money(decimalOf(campaign.budgetAmount).minus(spent)),
      };
    });
    return { items, total, page, limit };
  }

  async getCampaign(companyId: string, id: string) {
    const campaign = await this.prisma.mktCampaign.findFirst({
      where: { id, companyId },
      include: { deliverables: true, expenses: true, results: true },
    });
    if (!campaign) throw new NotFoundException("Campaign not found");

    const spent = decimalOf(
      campaign.expenses
        .filter((expense) => expense.status !== "void")
        .reduce((sum, expense) => sum.plus(decimalOf(expense.amount)), decimalOf(0)),
    );
    const budget = decimalOf(campaign.budgetAmount);
    const metrics = this.metricsFrom(campaign.results);

    return {
      ...presentCampaign(campaign),
      spend: money(spent),
      remaining: money(budget.minus(spent)),
      budgetUsedPercent: percent(spent, budget),
      expenses: campaign.expenses.map(presentExpense),
      deliverables: campaign.deliverables.map(presentDeliverable),
      results: campaign.results.map(presentResult),
      metrics,
      performance: this.performanceOf(budget, spent, metrics),
    };
  }

  async createCampaign(companyId: string, actorId: string, dto: Record<string, any>) {
    if (!dto?.name || String(dto.name).trim() === "") {
      throw new BadRequestException({
        message: "Campaign name is required",
        errors: { name: ["name is required"] },
      });
    }
    if (!dto?.clientId) {
      throw new BadRequestException({
        message: "Campaign client is required",
        errors: { clientId: ["clientId is required"] },
      });
    }
    await assertTenantRefs(companyId, [
      { value: dto.clientId, model: this.prisma.customer, label: "client", softDelete: true },
      { value: dto.contractId, model: this.prisma.crmContract, label: "contract" },
    ]);
    const budget = decimalOf(dto.budgetAmount ?? 0);
    if (budget.isNegative()) {
      throw new BadRequestException({
        message: "Budget cannot be negative",
        errors: { budgetAmount: ["budgetAmount must be zero or more"] },
      });
    }

    const created = await this.createWithCode(companyId, async (tx, code) =>
      tx.mktCampaign.create({
        data: {
          companyId,
          code,
          name: String(dto.name).trim(),
          objective: dto.objective ?? null,
          clientId: dto.clientId,
          contractId: dto.contractId ?? null,
          channels: Array.isArray(dto.channels) ? dto.channels : [],
          ownerUserId: dto.ownerUserId ?? actorId,
          startDate: dto.startDate ? new Date(dto.startDate) : null,
          endDate: dto.endDate ? new Date(dto.endDate) : null,
          status: "draft",
          budgetAmount: budget.toFixed(2),
          currency: dto.currency ?? "SAR",
          notes: dto.notes ?? null,
          statusHistory: [
            { from: "none", to: "draft", at: new Date().toISOString(), by: actorId },
          ] as Prisma.InputJsonValue,
        },
      }),
    );

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CAMPAIGN_CREATED",
      resourceType: "MktCampaign",
      resourceId: created.id,
      after: { code: created.code, name: created.name, budgetAmount: money(budget) },
    });
    return presentCampaign(created);
  }

  /**
   * Campaign codes are `CMP-0001` and unique per company. Two campaigns created
   * in the same second would both read the same count, so the loser of that
   * race retries with the next number instead of failing the request.
   */
  private async createWithCode<T>(
    companyId: string,
    create: (tx: Prisma.TransactionClient, code: string) => Promise<T>,
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const count = await tx.mktCampaign.count({ where: { companyId } });
          const code = `CMP-${String(count + 1 + attempt).padStart(4, "0")}`;
          return create(tx, code);
        });
      } catch (error: any) {
        if (error?.code !== "P2002") throw error;
        lastError = error;
      }
    }
    throw new ConflictException(
      lastError ? "Could not allocate a campaign code" : "Could not create the campaign",
    );
  }

  async updateCampaign(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    const existing = await this.prisma.mktCampaign.findFirst({ where: { id, companyId } });
    if (!existing) throw new NotFoundException("Campaign not found");
    if (dto.status !== undefined && dto.status !== existing.status) {
      throw new BadRequestException({
        message: "Use the transition endpoint to change a campaign status",
        errors: { status: ["status is changed by POST /agency/campaigns/:id/transition"] },
      });
    }
    if (dto.budgetAmount !== undefined) {
      throw new BadRequestException({
        message: "Use the budget revision endpoint to change a budget",
        errors: {
          budgetAmount: ["budget changes go through POST /agency/campaigns/:id/budget-revisions"],
        },
      });
    }
    await assertTenantRefs(companyId, [
      { value: dto.clientId, model: this.prisma.customer, label: "client", softDelete: true },
      { value: dto.contractId, model: this.prisma.crmContract, label: "contract" },
    ]);

    const updated = await this.prisma.mktCampaign.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: String(dto.name).trim() }),
        ...(dto.objective !== undefined && { objective: dto.objective }),
        ...(dto.clientId !== undefined && { clientId: dto.clientId }),
        ...(dto.contractId !== undefined && { contractId: dto.contractId }),
        ...(dto.channels !== undefined && { channels: dto.channels }),
        ...(dto.ownerUserId !== undefined && { ownerUserId: dto.ownerUserId }),
        ...(dto.startDate !== undefined && {
          startDate: dto.startDate ? new Date(dto.startDate) : null,
        }),
        ...(dto.endDate !== undefined && { endDate: dto.endDate ? new Date(dto.endDate) : null }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CAMPAIGN_UPDATED",
      resourceType: "MktCampaign",
      resourceId: id,
    });
    return presentCampaign(updated);
  }

  async transitionCampaign(
    companyId: string,
    actorId: string,
    id: string,
    nextStatus: string,
    note?: string,
  ) {
    const campaign = await this.prisma.mktCampaign.findFirst({ where: { id, companyId } });
    if (!campaign) throw new NotFoundException("Campaign not found");
    const allowed = CAMPAIGN_TRANSITIONS[campaign.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException({
        message: `Invalid transition from ${campaign.status} to ${nextStatus}`,
        errors: {
          status: [
            allowed.length
              ? `allowed from ${campaign.status}: ${allowed.join(", ")}`
              : `${campaign.status} is final`,
          ],
        },
      });
    }
    const history = Array.isArray(campaign.statusHistory)
      ? [...(campaign.statusHistory as unknown[])]
      : [];
    history.push({
      from: campaign.status,
      to: nextStatus,
      at: new Date().toISOString(),
      by: actorId,
      ...(note ? { note } : {}),
    });
    const updated = await this.prisma.mktCampaign.update({
      where: { id: campaign.id },
      data: { status: nextStatus, statusHistory: history as Prisma.InputJsonValue },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CAMPAIGN_STATUS_CHANGED",
      resourceType: "MktCampaign",
      resourceId: campaign.id,
      after: { from: campaign.status, to: nextStatus },
    });
    return presentCampaign(updated);
  }

  /** DELETE archives: the history of what was spent stays readable. */
  async archiveCampaign(companyId: string, actorId: string, id: string, note?: string) {
    return this.transitionCampaign(companyId, actorId, id, "archived", note ?? "archived");
  }

  // ---- budget revisions ----

  /**
   * A budget change is proposed and then decided: the amount only moves when a
   * decision lands, so the campaign never carries a number nobody approved.
   */
  async proposeBudgetRevision(
    companyId: string,
    actorId: string,
    id: string,
    newAmount: number,
    reason: string,
  ) {
    const campaign = await this.prisma.mktCampaign.findFirst({ where: { id, companyId } });
    if (!campaign) throw new NotFoundException("Campaign not found");
    if (campaign.status === "archived") {
      throw new BadRequestException({
        message: "An archived campaign cannot take a budget revision",
        errors: { status: ["campaign is archived"] },
      });
    }
    const requested = decimalOf(newAmount);
    if (requested.isNegative()) {
      throw new BadRequestException({
        message: "Budget cannot be negative",
        errors: { newAmount: ["newAmount must be zero or more"] },
      });
    }
    if (!reason || String(reason).trim() === "") {
      throw new BadRequestException({
        message: "A budget revision needs a reason",
        errors: { reason: ["reason is required"] },
      });
    }

    const revisions = Array.isArray(campaign.budgetRevisions)
      ? [...(campaign.budgetRevisions as Record<string, unknown>[])]
      : [];
    const revision = {
      id: uuidv4(),
      previousAmount: money(campaign.budgetAmount),
      newAmount: money(requested),
      reason: String(reason).trim(),
      state: "pending",
      proposedBy: actorId,
      proposedAt: new Date().toISOString(),
    };
    revisions.push(revision);

    const updated = await this.prisma.mktCampaign.update({
      where: { id: campaign.id },
      data: { budgetRevisions: revisions as Prisma.InputJsonValue },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_BUDGET_REVISION_PROPOSED",
      resourceType: "MktCampaign",
      resourceId: campaign.id,
      after: { revisionId: revision.id, newAmount: revision.newAmount },
    });
    return { campaign: presentCampaign(updated), revision };
  }

  async decideBudgetRevision(
    companyId: string,
    actorId: string,
    id: string,
    revisionId: string,
    decision: "approved" | "rejected",
    note?: string,
  ) {
    const campaign = await this.prisma.mktCampaign.findFirst({ where: { id, companyId } });
    if (!campaign) throw new NotFoundException("Campaign not found");

    const revisions = Array.isArray(campaign.budgetRevisions)
      ? [...(campaign.budgetRevisions as Record<string, unknown>[])]
      : [];
    const index = revisions.findIndex((revision) => revision.id === revisionId);
    if (index < 0) throw new NotFoundException("Budget revision not found");
    const revision = revisions[index];
    if (revision.state !== "pending") {
      throw new ConflictException(`Budget revision is already ${String(revision.state)}`);
    }

    revisions[index] = {
      ...revision,
      state: decision,
      decidedBy: actorId,
      decidedAt: new Date().toISOString(),
      // the same person may propose and decide in a small agency; the record
      // says so instead of hiding it
      selfApproved: decision === "approved" && revision.proposedBy === actorId,
      ...(note ? { decisionNote: note } : {}),
    };

    const updated = await this.prisma.mktCampaign.update({
      where: { id: campaign.id },
      data: {
        budgetRevisions: revisions as Prisma.InputJsonValue,
        ...(decision === "approved" && { budgetAmount: String(revision.newAmount) }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action:
        decision === "approved"
          ? "MKT_BUDGET_REVISION_APPROVED"
          : "MKT_BUDGET_REVISION_REJECTED",
      resourceType: "MktCampaign",
      resourceId: campaign.id,
      after: {
        revisionId,
        from: revision.previousAmount,
        to: revision.newAmount,
        decision,
      },
    });
    return { campaign: presentCampaign(updated), revision: revisions[index] };
  }

  // ---- expenses ----

  async listExpenses(
    companyId: string,
    campaignId: string,
    query: { page?: number | string; limit?: number | string; sort?: string; status?: string } = {},
  ) {
    await this.assertCampaign(companyId, campaignId);
    const { page, limit, skip, take } = pageParams(query);
    const where: Prisma.MktExpenseWhereInput = {
      companyId,
      campaignId,
      ...(query.status ? { status: query.status } : {}),
    };
    const orderBy = orderByOf(parseSort(query.sort, EXPENSE_SORT_FIELDS, "expenseDate:desc"));
    const [rows, total] = await Promise.all([
      this.prisma.mktExpense.findMany({ where, orderBy, skip, take }),
      this.prisma.mktExpense.count({ where }),
    ]);
    return { items: rows.map(presentExpense), total, page, limit };
  }

  async addExpense(companyId: string, actorId: string, campaignId: string, dto: Record<string, any>) {
    const campaign = await this.assertCampaign(companyId, campaignId);
    const amount = decimalOf(dto?.amount);
    if (amount.lte(0)) {
      throw new BadRequestException({
        message: "Expense amount must be greater than zero",
        errors: { amount: ["amount must be greater than zero"] },
      });
    }
    const category = dto?.category ?? "media_spend";
    if (!EXPENSE_CATEGORIES.includes(category)) {
      throw new BadRequestException({
        message: "Unknown expense category",
        errors: { category: [`category must be one of: ${EXPENSE_CATEGORIES.join(", ")}`] },
      });
    }
    const created = await this.prisma.mktExpense.create({
      data: {
        companyId,
        campaignId: campaign.id,
        category,
        description: String(dto?.description ?? "").trim() || category,
        amount: amount.toFixed(2),
        currency: dto?.currency ?? campaign.currency,
        expenseDate: dto?.expenseDate ? new Date(dto.expenseDate) : new Date(),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_EXPENSE_CREATED",
      resourceType: "MktExpense",
      resourceId: created.id,
      after: { campaignId: campaign.id, amount: money(created.amount) },
    });
    return presentExpense(created);
  }

  /** DELETE voids an expense: the row stays, the totals stop counting it. */
  async voidExpense(
    companyId: string,
    actorId: string,
    campaignId: string,
    expenseId: string,
    reason?: string,
  ) {
    const expense = await this.prisma.mktExpense.findFirst({
      where: { id: expenseId, companyId, campaignId },
    });
    if (!expense) throw new NotFoundException("Expense not found");
    if (expense.status === "void") return presentExpense(expense);
    const updated = await this.prisma.mktExpense.update({
      where: { id: expense.id },
      data: { status: "void" },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_EXPENSE_VOIDED",
      resourceType: "MktExpense",
      resourceId: expense.id,
      after: { amount: money(expense.amount), reason: reason ?? null },
    });
    return presentExpense(updated);
  }

  // ---- deliverables ----

  async listDeliverables(
    companyId: string,
    campaignId: string,
    query: { page?: number | string; limit?: number | string; sort?: string; status?: string } = {},
  ) {
    await this.assertCampaign(companyId, campaignId);
    const { page, limit, skip, take } = pageParams(query);
    const where: Prisma.MktDeliverableWhereInput = {
      companyId,
      campaignId,
      ...(query.status ? { status: query.status } : {}),
    };
    const orderBy = orderByOf(parseSort(query.sort, DELIVERABLE_SORT_FIELDS, "dueDate:asc"));
    const [rows, total] = await Promise.all([
      this.prisma.mktDeliverable.findMany({ where, orderBy, skip, take }),
      this.prisma.mktDeliverable.count({ where }),
    ]);
    return { items: rows.map(presentDeliverable), total, page, limit };
  }

  async addDeliverable(companyId: string, campaignId: string, dto: Record<string, any>) {
    const campaign = await this.assertCampaign(companyId, campaignId);
    const status = dto?.status ?? "pending";
    if (!DELIVERABLE_STATUSES.includes(status)) {
      throw new BadRequestException({
        message: "Unknown deliverable status",
        errors: { status: [`status must be one of: ${DELIVERABLE_STATUSES.join(", ")}`] },
      });
    }
    const created = await this.prisma.mktDeliverable.create({
      data: {
        companyId,
        campaignId: campaign.id,
        title: String(dto?.title ?? "").trim(),
        channel: dto?.channel ?? "social",
        status,
        dueDate: dto?.dueDate ? new Date(dto.dueDate) : null,
        assigneeId: dto?.assigneeId ?? null,
        url: dto?.url ?? null,
        notes: dto?.notes ?? null,
      },
    });
    return presentDeliverable(created);
  }

  async updateDeliverable(
    companyId: string,
    campaignId: string,
    deliverableId: string,
    dto: Record<string, any>,
  ) {
    const deliverable = await this.prisma.mktDeliverable.findFirst({
      where: { id: deliverableId, companyId, campaignId },
    });
    if (!deliverable) throw new NotFoundException("Deliverable not found");
    if (dto.status !== undefined && !DELIVERABLE_STATUSES.includes(dto.status)) {
      throw new BadRequestException({
        message: "Unknown deliverable status",
        errors: { status: [`status must be one of: ${DELIVERABLE_STATUSES.join(", ")}`] },
      });
    }
    const updated = await this.prisma.mktDeliverable.update({
      where: { id: deliverable.id },
      data: {
        ...(dto.title !== undefined && { title: String(dto.title).trim() }),
        ...(dto.channel !== undefined && { channel: dto.channel }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(dto.dueDate !== undefined && { dueDate: dto.dueDate ? new Date(dto.dueDate) : null }),
        ...(dto.assigneeId !== undefined && { assigneeId: dto.assigneeId }),
        ...(dto.url !== undefined && { url: dto.url }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
    return presentDeliverable(updated);
  }

  async archiveDeliverable(companyId: string, campaignId: string, deliverableId: string) {
    return this.updateDeliverable(companyId, campaignId, deliverableId, { status: "archived" });
  }

  // ---- manual campaign results ----

  async listResults(
    companyId: string,
    campaignId: string,
    query: { from?: string; to?: string } = {},
  ) {
    await this.assertCampaign(companyId, campaignId);
    const rows = await this.prisma.mktCampaignResult.findMany({
      where: {
        companyId,
        campaignId,
        ...(query.from || query.to
          ? {
              periodStart: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ periodStart: "desc" }, { metric: "asc" }],
    });
    return { items: rows.map(presentResult), total: rows.length };
  }

  /**
   * Ad platforms are out of scope for this module: the numbers arrive from the
   * team that reads them off the platform, and the source says so. The unique
   * key is (campaign, metric, period) so a corrected figure replaces the old
   * one instead of being counted twice.
   */
  async recordResult(companyId: string, actorId: string, campaignId: string, dto: Record<string, any>) {
    const campaign = await this.assertCampaign(companyId, campaignId);
    const metric = String(dto?.metric ?? "").trim().toLowerCase();
    if (!RESULT_METRICS.includes(metric as (typeof RESULT_METRICS)[number])) {
      throw new BadRequestException({
        message: "Unknown metric",
        errors: { metric: [`metric must be one of: ${RESULT_METRICS.join(", ")}`] },
      });
    }
    const periodStart = dto?.periodStart ? new Date(dto.periodStart) : null;
    const periodEnd = dto?.periodEnd ? new Date(dto.periodEnd) : null;
    if (!periodStart || Number.isNaN(periodStart.getTime())) {
      throw new BadRequestException({
        message: "A result needs the period it covers",
        errors: { periodStart: ["periodStart is required"] },
      });
    }
    if (!periodEnd || Number.isNaN(periodEnd.getTime()) || periodEnd < periodStart) {
      throw new BadRequestException({
        message: "The period end must not be before its start",
        errors: { periodEnd: ["periodEnd must be on or after periodStart"] },
      });
    }
    const value = decimalOf(dto?.value);
    if (value.isNegative()) {
      throw new BadRequestException({
        message: "A metric value cannot be negative",
        errors: { value: ["value must be zero or more"] },
      });
    }

    const saved = await this.prisma.mktCampaignResult.upsert({
      where: {
        campaignId_metric_periodStart: {
          campaignId: campaign.id,
          metric,
          periodStart,
        },
      },
      create: {
        companyId,
        campaignId: campaign.id,
        metric,
        value: value.toFixed(2),
        currency: dto?.currency ?? campaign.currency,
        periodStart,
        periodEnd,
        source: dto?.source ?? "manual",
        notes: dto?.notes ?? null,
        recordedById: actorId,
      },
      update: {
        value: value.toFixed(2),
        periodEnd,
        currency: dto?.currency ?? campaign.currency,
        source: dto?.source ?? "manual",
        notes: dto?.notes ?? null,
        recordedById: actorId,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CAMPAIGN_RESULT_RECORDED",
      resourceType: "MktCampaignResult",
      resourceId: saved.id,
      after: { campaignId: campaign.id, metric, value: money(saved.value) },
    });
    return presentResult(saved);
  }

  private async spendByCampaign(companyId: string, campaignIds: string[]) {
    const spend = new Map<string, Prisma.Decimal>();
    if (campaignIds.length === 0) return spend;
    const grouped = await this.prisma.mktExpense.groupBy({
      by: ["campaignId"],
      where: { companyId, campaignId: { in: campaignIds }, status: { not: "void" } },
      _sum: { amount: true },
    });
    for (const row of grouped) {
      spend.set(row.campaignId, decimalOf(row._sum?.amount ?? 0));
    }
    return spend;
  }

  private metricsFrom(results: Array<{ metric: string; value: unknown }>) {
    const totals = new Map<string, Prisma.Decimal>();
    for (const result of results) {
      totals.set(result.metric, (totals.get(result.metric) ?? decimalOf(0)).plus(decimalOf(result.value)));
    }
    const metrics: Record<string, string> = {};
    for (const metric of RESULT_METRICS) {
      metrics[metric] = money(totals.get(metric) ?? 0);
    }
    return metrics;
  }

  /**
   * The ratios a client asks about, computed from the numbers the team entered.
   * Where the denominator is zero the ratio is null, not zero: "no leads yet"
   * and "a lead for free" are different answers.
   */
  private performanceOf(
    budget: Prisma.Decimal,
    spent: Prisma.Decimal,
    metrics: Record<string, string>,
  ) {
    const impressions = decimalOf(metrics.impressions);
    const clicks = decimalOf(metrics.clicks);
    const leads = decimalOf(metrics.leads);
    const conversions = decimalOf(metrics.conversions);
    const revenue = decimalOf(metrics.revenue);
    const ratio = (numerator: Prisma.Decimal, denominator: Prisma.Decimal) =>
      denominator.isZero() ? null : numerator.div(denominator).toFixed(2);

    return {
      budget: money(budget),
      spend: money(spent),
      budgetUsedPercent: percent(spent, budget),
      ctrPercent: impressions.isZero() ? null : percent(clicks, impressions),
      costPerClick: ratio(spent, clicks),
      costPerLead: ratio(spent, leads),
      costPerAcquisition: ratio(spent, conversions),
      roas: ratio(revenue, spent),
    };
  }

  private async assertCampaign(companyId: string, campaignId: string) {
    const campaign = await this.prisma.mktCampaign.findFirst({
      where: { id: campaignId, companyId },
    });
    if (!campaign) throw new NotFoundException("Campaign not found");
    return campaign;
  }
}
