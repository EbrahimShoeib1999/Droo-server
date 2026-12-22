import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementService } from "./entitlement.service.js";

export type SubscriptionRequestKind = "RENEW" | "UPGRADE" | "DOWNGRADE" | "ADD_MODULE";
export type SubscriptionRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export interface CreateSubscriptionRequestInput {
  kind: SubscriptionRequestKind;
  planId?: string;
  planCode?: string;
  moduleKey?: string;
  periods?: number;
  note?: string;
}

export interface DecisionInput {
  actorId: string;
  actorEmail?: string;
  note?: string;
  ip?: string | null;
  ua?: string | null;
}

/**
 * The tenant's only path to a change it may not make itself.
 *
 * A plan, a period and a price are the platform's decisions: the tenant used to
 * be able to extend its own paid period and to move itself down a plan, which
 * made both the price list and the expiry decorative. A request records what was
 * asked, the platform approves or rejects it, and approval runs the same
 * lifecycle code the platform console uses — so there is one implementation of
 * "renew" and one of "change plan", never a second one behind a request form.
 */
@Injectable()
export class SubscriptionRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
  ) {}

  async create(companyId: string, requestedByUserId: string | null, input: CreateSubscriptionRequestInput) {
    if (!input?.kind) throw new BadRequestException("kind is required");
    const kind = input.kind;

    let targetPlanId: string | null = null;
    let moduleKey: string | null = null;

    if (kind === "UPGRADE" || kind === "DOWNGRADE") {
      if (!input.planId && !input.planCode) throw new BadRequestException("planId or planCode is required");
      const plan = await this.prisma.subscriptionPlan.findFirst({
        where: {
          isActive: true,
          ...(input.planId ? { id: input.planId } : { code: (input.planCode as string).toUpperCase() }),
        },
        select: { id: true },
      });
      if (!plan) throw new NotFoundException("Plan not found or not active");
      targetPlanId = plan.id;
    }

    if (kind === "ADD_MODULE") {
      if (!input.moduleKey) throw new BadRequestException("moduleKey is required");
      const module = await this.prisma.moduleCatalog.findUnique({
        where: { key: input.moduleKey },
        select: { key: true },
      });
      if (!module) throw new NotFoundException("Module not found in catalog");
      moduleKey = module.key;
    }

    const open = await this.prisma.subscriptionRequest.findFirst({
      where: {
        companyId,
        status: "PENDING",
        kind,
        ...(targetPlanId ? { targetPlanId } : {}),
        ...(moduleKey ? { moduleKey } : {}),
      },
      select: { id: true },
    });
    // One open request per thing asked for: a person tapping twice does not
    // queue two upgrades the platform then applies twice.
    if (open) {
      throw new ConflictException({
        message: "فيه طلب مفتوح بنفس التفاصيل. استنى رد إدارة المنصة",
        code: "SUBSCRIPTION_REQUEST_ALREADY_OPEN",
        requestId: open.id,
      });
    }

    const request = await this.prisma.subscriptionRequest.create({
      data: {
        companyId,
        kind,
        targetPlanId,
        moduleKey,
        periods: input.periods ? Math.max(1, Math.min(12, Math.trunc(input.periods))) : null,
        note: input.note ?? "",
        requestedByUserId,
      },
    });

    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { name: true },
    });
    await this.prisma.platformNotification.create({
      data: {
        title: `طلب ${labelOf(kind)} — ${company?.name ?? companyId}`,
        message: input.note?.trim()
          ? input.note.trim()
          : `الشركة ${company?.name ?? companyId} طلبت ${labelOf(kind)}`,
        severity: "info",
        category: "SUBSCRIPTION_REQUEST",
        link: `/platform/subscription-requests`,
      },
    });

    return request;
  }

  listForCompany(companyId: string) {
    return this.prisma.subscriptionRequest.findMany({
      where: { companyId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  async listForPlatform(status?: SubscriptionRequestStatus, page = 1, limit = 20) {
    const take = Math.min(100, Math.max(1, limit));
    const skip = (Math.max(1, page) - 1) * take;
    const where = status ? { status } : {};
    const [items, total] = await Promise.all([
      this.prisma.subscriptionRequest.findMany({
        where,
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        skip,
        take,
        include: { company: { select: { id: true, name: true, status: true } } },
      }),
      this.prisma.subscriptionRequest.count({ where }),
    ]);
    return { items, total, page: Math.max(1, page), limit: take };
  }

  async cancel(requestId: string, companyId: string, userId: string | null) {
    const request = await this.prisma.subscriptionRequest.findFirst({
      where: { id: requestId, companyId },
    });
    if (!request) throw new NotFoundException("Request not found");
    if (request.status !== "PENDING") {
      throw new ConflictException("Only a pending request can be cancelled");
    }
    return this.prisma.subscriptionRequest.update({
      where: { id: requestId },
      data: { status: "CANCELLED", decisionNote: "Cancelled by the company", decidedByUserId: userId, decidedAt: new Date() },
    });
  }

  /**
   * Approving runs the real lifecycle: renew extends the paid period, a plan
   * change goes through changePlan, and an add-on becomes a platform GRANT so
   * the module stays on after the request is closed.
   */
  async approve(requestId: string, decision: DecisionInput) {
    const request = await this.prisma.subscriptionRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new NotFoundException("Request not found");
    if (request.status !== "PENDING") {
      throw new ConflictException(`Request is already ${request.status}`);
    }

    let applied: Record<string, unknown> = {};
    if (request.kind === "RENEW") {
      applied = await this.entitlements.renewSubscription(
        request.companyId,
        { periods: request.periods ?? 1, reason: `Approved renewal request ${request.id}` },
        decision.actorId,
      );
    } else if (request.kind === "UPGRADE" || request.kind === "DOWNGRADE") {
      if (!request.targetPlanId) throw new BadRequestException("Request has no target plan");
      applied = await this.entitlements.changePlan(
        request.companyId,
        {
          planId: request.targetPlanId,
          reason: `Approved ${request.kind.toLowerCase()} request ${request.id}`,
        },
        decision.actorId,
      );
    } else if (request.kind === "ADD_MODULE") {
      if (!request.moduleKey) throw new BadRequestException("Request has no module");
      // The platform is granting a module the plan does not carry: that is a
      // GRANT override, not a change to the plan every other tenant shares.
      await this.prisma.platformModuleOverride.upsert({
        where: { companyId_moduleKey: { companyId: request.companyId, moduleKey: request.moduleKey } },
        create: {
          companyId: request.companyId,
          moduleKey: request.moduleKey,
          overrideType: "GRANT",
          reason: `Approved module request ${request.id}`,
          actorUserId: decision.actorId,
        },
        update: {
          overrideType: "GRANT",
          reason: `Approved module request ${request.id}`,
          actorUserId: decision.actorId,
          expiresAt: null,
        },
      });
      await this.entitlements.activateModule(request.companyId, request.moduleKey, decision.actorId);
      applied = { moduleKey: request.moduleKey, override: "GRANT" };
    }

    const updated = await this.prisma.subscriptionRequest.update({
      where: { id: requestId },
      data: {
        status: "APPROVED",
        decidedByUserId: decision.actorId,
        decidedAt: new Date(),
        decisionNote: decision.note ?? "",
      },
    });


    return { request: updated, applied };
  }

  async reject(requestId: string, decision: DecisionInput) {
    const request = await this.prisma.subscriptionRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new NotFoundException("Request not found");
    if (request.status !== "PENDING") throw new ConflictException(`Request is already ${request.status}`);

    const updated = await this.prisma.subscriptionRequest.update({
      where: { id: requestId },
      data: {
        status: "REJECTED",
        decidedByUserId: decision.actorId,
        decidedAt: new Date(),
        decisionNote: decision.note ?? "",
      },
    });


    return updated;
  }
}

function labelOf(kind: SubscriptionRequestKind): string {
  switch (kind) {
    case "RENEW":
      return "تجديد";
    case "UPGRADE":
      return "ترقية";
    case "DOWNGRADE":
      return "تخفيض";
    case "ADD_MODULE":
      return "موديول إضافي";
    default:
      return String(kind);
  }
}
