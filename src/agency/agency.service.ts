import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { assertTenantRefs } from "../common/tenant-refs.js";

const VALID_CAMPAIGN_TRANSITIONS: Record<string, string[]> = {
  draft: ["approved", "cancelled"],
  approved: ["active", "cancelled"],
  active: ["paused", "completed", "cancelled"],
  paused: ["active", "completed", "cancelled"],
  completed: [],
  cancelled: [],
};

@Injectable()
export class AgencyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listCampaigns(companyId: string, status?: string) {
    return this.prisma.mktCampaign.findMany({
      where: { companyId, ...(status ? { status } : {}) },
      include: { expenses: true, deliverables: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async createCampaign(companyId: string, actorId: string, dto: Record<string, any>) {
    await assertTenantRefs(companyId, [
      { value: dto.clientId, model: this.prisma.customer, label: "client", softDelete: true },
      { value: dto.contractId, model: this.prisma.crmContract, label: "contract" },
    ]);
    const created = await this.prisma.$transaction(async (tx) => {
      const count = await tx.mktCampaign.count({ where: { companyId } });
      const code = `CMP-${String(count + 1).padStart(4, "0")}`;
      return tx.mktCampaign.create({
        data: {
          companyId,
          code,
          name: dto.name,
          objective: dto.objective,
          clientId: dto.clientId,
          contractId: dto.contractId,
          channels: dto.channels ?? [],
          ownerUserId: dto.ownerUserId ?? actorId,
          startDate: dto.startDate ? new Date(dto.startDate) : undefined,
          endDate: dto.endDate ? new Date(dto.endDate) : undefined,
          status: "draft",
          budgetAmount: dto.budgetAmount ?? 0,
          currency: dto.currency ?? "SAR",
          notes: dto.notes,
          statusHistory: [
            { from: "none", to: "draft", at: new Date().toISOString(), by: actorId },
          ] as Prisma.InputJsonValue,
        },
      });
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CAMPAIGN_CREATED",
      resourceType: "MktCampaign",
      resourceId: created.id,
    });
    return created;
  }

  async transitionCampaign(
    companyId: string,
    actorId: string,
    id: string,
    nextStatus: string,
    note?: string,
  ) {
    const c = await this.prisma.mktCampaign.findFirst({ where: { id, companyId } });
    if (!c) throw new NotFoundException("Campaign not found");
    const allowed = VALID_CAMPAIGN_TRANSITIONS[c.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException(`Invalid transition from ${c.status} to ${nextStatus}`);
    }
    const history = Array.isArray(c.statusHistory) ? [...(c.statusHistory as any[])] : [];
    history.push({
      from: c.status,
      to: nextStatus,
      at: new Date().toISOString(),
      by: actorId,
      ...(note ? { note } : {}),
    });
    const updated = await this.prisma.mktCampaign.update({
      where: { id: c.id },
      data: { status: nextStatus, statusHistory: history as Prisma.InputJsonValue },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CAMPAIGN_STATUS_CHANGED",
      resourceType: "MktCampaign",
      resourceId: c.id,
      after: { from: c.status, to: nextStatus },
    });
    return updated;
  }

  async proposeBudgetRevision(
    companyId: string,
    actorId: string,
    id: string,
    newAmount: number,
    reason: string,
  ) {
    const c = await this.prisma.mktCampaign.findFirst({ where: { id, companyId } });
    if (!c) throw new NotFoundException("Campaign not found");
    const revisions = Array.isArray(c.budgetRevisions) ? [...(c.budgetRevisions as any[])] : [];
    revisions.push({
      id: uuidv4(),
      previousAmount: Number(c.budgetAmount),
      newAmount,
      reason,
      state: "approved",
      proposedBy: actorId,
      proposedAt: new Date().toISOString(),
      decidedBy: actorId,
      decidedAt: new Date().toISOString(),
    });
    return this.prisma.mktCampaign.update({
      where: { id: c.id },
      data: { budgetAmount: newAmount, budgetRevisions: revisions as Prisma.InputJsonValue },
    });
  }

  async addExpense(companyId: string, actorId: string, campaignId: string, dto: Record<string, any>) {
    const c = await this.prisma.mktCampaign.findFirst({ where: { id: campaignId, companyId } });
    if (!c) throw new NotFoundException("Campaign not found");
    const created = await this.prisma.mktExpense.create({
      data: {
        companyId,
        campaignId: c.id,
        category: dto.category ?? "media_spend",
        description: dto.description,
        amount: dto.amount,
        currency: dto.currency ?? c.currency,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_EXPENSE_CREATED",
      resourceType: "MktExpense",
      resourceId: created.id,
    });
    return created;
  }

  async addDeliverable(companyId: string, campaignId: string, dto: Record<string, any>) {
    const c = await this.prisma.mktCampaign.findFirst({ where: { id: campaignId, companyId } });
    if (!c) throw new NotFoundException("Campaign not found");
    return this.prisma.mktDeliverable.create({
      data: {
        companyId,
        campaignId: c.id,
        title: dto.title,
        channel: dto.channel ?? "social",
        status: dto.status ?? "pending",
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        assigneeId: dto.assigneeId,
        url: dto.url,
        notes: dto.notes,
      },
    });
  }
}
