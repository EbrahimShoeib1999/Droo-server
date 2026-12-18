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
import { orderByOf, parseSort } from "../common/dto/list-query.dto.js";
import { pageParams, searchFilter, toIso } from "./agency.util.js";

/** The content life cycle, from idea to published. */
const CONTENT_TRANSITIONS: Record<string, readonly string[]> = {
  idea: ["drafting", "rejected"],
  drafting: ["review", "rejected"],
  review: ["approved", "rejected"],
  approved: ["scheduled", "published"],
  scheduled: ["published", "rejected"],
  published: [],
  rejected: ["drafting"],
};

export const CONTENT_STATUSES = Object.keys(CONTENT_TRANSITIONS);
export const CONTENT_KINDS = ["post", "reel", "story", "article", "video", "email"] as const;

const CONTENT_SORT_FIELDS = [
  "createdAt",
  "updatedAt",
  "code",
  "title",
  "status",
  "dueAt",
  "scheduledAt",
  "publishedAt",
] as const;

const APPROVAL_STATUSES = ["pending", "approved", "changes_requested", "rejected"] as const;

export interface ContentListQuery {
  page?: number | string;
  limit?: number | string;
  q?: string;
  sort?: string;
  status?: string;
  clientId?: string;
  campaignId?: string;
  projectId?: string;
  from?: string;
  to?: string;
  includeArchived?: boolean | string;
}

function presentContentItem(item: any) {
  return {
    id: item.id,
    code: item.code,
    title: item.title,
    titleAr: item.titleAr ?? null,
    clientId: item.clientId ?? null,
    campaignId: item.campaignId ?? null,
    projectId: item.projectId ?? null,
    kind: item.kind,
    channel: item.channel,
    status: item.status,
    brief: item.brief ?? null,
    assigneeId: item.assigneeId ?? null,
    dueAt: toIso(item.dueAt),
    scheduledAt: toIso(item.scheduledAt),
    publishedAt: toIso(item.publishedAt),
    archived: Boolean(item.archived),
    createdAt: toIso(item.createdAt),
    updatedAt: toIso(item.updatedAt),
  };
}

function presentVersion(version: any) {
  return {
    id: version.id,
    contentItemId: version.contentItemId,
    version: version.version,
    body: version.body ?? null,
    mediaUrls: version.mediaUrls ?? [],
    notes: version.notes ?? null,
    createdById: version.createdById ?? null,
    createdAt: toIso(version.createdAt),
  };
}

function presentApproval(approval: any) {
  return {
    id: approval.id,
    contentItemId: approval.contentItemId,
    versionId: approval.versionId ?? null,
    status: approval.status,
    requestedById: approval.requestedById ?? null,
    decidedById: approval.decidedById ?? null,
    decidedAt: toIso(approval.decidedAt),
    dueAt: toIso(approval.dueAt),
    note: approval.note ?? null,
    createdAt: toIso(approval.createdAt),
    updatedAt: toIso(approval.updatedAt),
    ...(approval.comments ? { comments: approval.comments.map(presentComment) } : {}),
  };
}

function presentComment(comment: any) {
  return {
    id: comment.id,
    approvalId: comment.approvalId,
    authorId: comment.authorId ?? null,
    authorName: comment.authorName ?? null,
    body: comment.body,
    createdAt: toIso(comment.createdAt),
  };
}

@Injectable()
export class AgencyContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listContent(companyId: string, query: ContentListQuery = {}) {
    const { page, limit, skip, take } = pageParams(query);
    const includeArchived = query.includeArchived === true || query.includeArchived === "true";
    const where: Prisma.MktContentItemWhereInput = {
      companyId,
      ...(includeArchived ? {} : { archived: false }),
      ...(query.status ? { status: query.status } : {}),
      ...(query.clientId ? { clientId: query.clientId } : {}),
      ...(query.campaignId ? { campaignId: query.campaignId } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.from || query.to
        ? {
            dueAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    const search = searchFilter(query.q, ["title", "titleAr", "code", "brief"]);
    if (search) where.OR = search as Prisma.MktContentItemWhereInput[];

    const orderBy = orderByOf(parseSort(query.sort, CONTENT_SORT_FIELDS, "dueAt:asc"));
    const [rows, total] = await Promise.all([
      this.prisma.mktContentItem.findMany({ where, orderBy, skip, take }),
      this.prisma.mktContentItem.count({ where }),
    ]);
    return { items: rows.map(presentContentItem), total, page, limit };
  }

  /**
   * The calendar is the same rows as the list, but ordered by the day they are
   * due and cut into days, because that is how the team plans a week.
   */
  async calendar(companyId: string, from?: string, to?: string) {
    const fromDate = from ? new Date(from) : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const toDate = to ? new Date(to) : new Date(fromDate.getTime() + 31 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      throw new BadRequestException({
        message: "Invalid calendar window",
        errors: { from: ["from and to must be ISO dates"] },
      });
    }
    const rows = await this.prisma.mktContentItem.findMany({
      where: {
        companyId,
        archived: false,
        OR: [
          { dueAt: { gte: fromDate, lte: toDate } },
          { scheduledAt: { gte: fromDate, lte: toDate } },
        ],
      },
      orderBy: [{ dueAt: "asc" }, { scheduledAt: "asc" }],
    });

    const days = new Map<string, ReturnType<typeof presentContentItem>[]>();
    const statusCounts: Record<string, number> = {};
    for (const row of rows) {
      const item = presentContentItem(row);
      const day = (item.scheduledAt ?? item.dueAt ?? "").slice(0, 10) || "unscheduled";
      days.set(day, [...(days.get(day) ?? []), item]);
      statusCounts[item.status] = (statusCounts[item.status] ?? 0) + 1;
    }
    return {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      total: rows.length,
      statusCounts,
      days: [...days.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([date, items]) => ({ date, count: items.length, items })),
    };
  }

  async getContentItem(companyId: string, id: string) {
    const item = await this.prisma.mktContentItem.findFirst({
      where: { id, companyId },
      include: {
        versions: { orderBy: { version: "desc" } },
        approvals: { orderBy: { createdAt: "desc" }, include: { comments: true } },
      },
    });
    if (!item) throw new NotFoundException("Content item not found");
    return {
      ...presentContentItem(item),
      versions: item.versions.map(presentVersion),
      approvals: item.approvals.map(presentApproval),
      latestVersion: item.versions.length > 0 ? presentVersion(item.versions[0]) : null,
    };
  }

  async createContentItem(companyId: string, actorId: string, dto: Record<string, any>) {
    if (!dto?.title || String(dto.title).trim() === "") {
      throw new BadRequestException({
        message: "Content title is required",
        errors: { title: ["title is required"] },
      });
    }
    const kind = dto?.kind ?? "post";
    if (!CONTENT_KINDS.includes(kind)) {
      throw new BadRequestException({
        message: "Unknown content kind",
        errors: { kind: [`kind must be one of: ${CONTENT_KINDS.join(", ")}`] },
      });
    }
    await assertTenantRefs(companyId, [
      { value: dto?.clientId, model: this.prisma.customer, label: "client", softDelete: true },
      { value: dto?.campaignId, model: this.prisma.mktCampaign, label: "campaign" },
      { value: dto?.projectId, model: this.prisma.project, label: "project", softDelete: true },
    ]);

    let created: any;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const count = await tx.mktContentItem.count({ where: { companyId } });
          const code = `CNT-${String(count + 1 + attempt).padStart(4, "0")}`;
          return tx.mktContentItem.create({
            data: {
              companyId,
              code,
              title: String(dto.title).trim(),
              titleAr: dto.titleAr ?? null,
              clientId: dto.clientId ?? null,
              campaignId: dto.campaignId ?? null,
              projectId: dto.projectId ?? null,
              kind,
              channel: dto.channel ?? "instagram",
              status: "idea",
              brief: dto.brief ?? null,
              assigneeId: dto.assigneeId ?? actorId,
              dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
              scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
            },
          });
        });
        break;
      } catch (error: any) {
        if (error?.code !== "P2002" || attempt === 4) throw error;
      }
    }
    if (!created) throw new ConflictException("Could not allocate a content code");

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CONTENT_CREATED",
      resourceType: "MktContentItem",
      resourceId: created.id,
      after: { code: created.code, title: created.title },
    });
    return presentContentItem(created);
  }

  async updateContentItem(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    const existing = await this.assertContentItem(companyId, id);
    if (dto.status !== undefined && dto.status !== existing.status) {
      throw new BadRequestException({
        message: "Use the transition endpoint to change a content status",
        errors: { status: ["status is changed by POST /agency/content/:id/transition"] },
      });
    }
    if (dto.kind !== undefined && !CONTENT_KINDS.includes(dto.kind)) {
      throw new BadRequestException({
        message: "Unknown content kind",
        errors: { kind: [`kind must be one of: ${CONTENT_KINDS.join(", ")}`] },
      });
    }
    await assertTenantRefs(companyId, [
      { value: dto.clientId, model: this.prisma.customer, label: "client", softDelete: true },
      { value: dto.campaignId, model: this.prisma.mktCampaign, label: "campaign" },
      { value: dto.projectId, model: this.prisma.project, label: "project", softDelete: true },
    ]);

    const updated = await this.prisma.mktContentItem.update({
      where: { id: existing.id },
      data: {
        ...(dto.title !== undefined && { title: String(dto.title).trim() }),
        ...(dto.titleAr !== undefined && { titleAr: dto.titleAr }),
        ...(dto.clientId !== undefined && { clientId: dto.clientId }),
        ...(dto.campaignId !== undefined && { campaignId: dto.campaignId }),
        ...(dto.projectId !== undefined && { projectId: dto.projectId }),
        ...(dto.kind !== undefined && { kind: dto.kind }),
        ...(dto.channel !== undefined && { channel: dto.channel }),
        ...(dto.brief !== undefined && { brief: dto.brief }),
        ...(dto.assigneeId !== undefined && { assigneeId: dto.assigneeId }),
        ...(dto.dueAt !== undefined && { dueAt: dto.dueAt ? new Date(dto.dueAt) : null }),
        ...(dto.scheduledAt !== undefined && {
          scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
        }),
        ...(dto.publishedAt !== undefined && {
          publishedAt: dto.publishedAt ? new Date(dto.publishedAt) : null,
        }),
        ...(dto.archived !== undefined && { archived: Boolean(dto.archived) }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CONTENT_UPDATED",
      resourceType: "MktContentItem",
      resourceId: id,
    });
    return presentContentItem(updated);
  }

  async transitionContent(
    companyId: string,
    actorId: string,
    id: string,
    nextStatus: string,
    note?: string,
  ) {
    const item = await this.assertContentItem(companyId, id);
    const allowed = CONTENT_TRANSITIONS[item.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException({
        message: `Invalid transition from ${item.status} to ${nextStatus}`,
        errors: {
          status: [
            allowed.length
              ? `allowed from ${item.status}: ${allowed.join(", ")}`
              : `${item.status} is final`,
          ],
        },
      });
    }
    const updated = await this.prisma.mktContentItem.update({
      where: { id: item.id },
      data: {
        status: nextStatus,
        ...(nextStatus === "published" && !item.publishedAt
          ? { publishedAt: new Date() }
          : {}),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CONTENT_STATUS_CHANGED",
      resourceType: "MktContentItem",
      resourceId: item.id,
      after: { from: item.status, to: nextStatus, note: note ?? null },
    });
    return presentContentItem(updated);
  }

  async archiveContent(companyId: string, actorId: string, id: string) {
    const item = await this.assertContentItem(companyId, id);
    const updated = await this.prisma.mktContentItem.update({
      where: { id: item.id },
      data: { archived: true },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CONTENT_ARCHIVED",
      resourceType: "MktContentItem",
      resourceId: item.id,
    });
    return presentContentItem(updated);
  }

  // ---- versions ----

  async listVersions(companyId: string, contentItemId: string) {
    await this.assertContentItem(companyId, contentItemId);
    const rows = await this.prisma.mktContentVersion.findMany({
      where: { companyId, contentItemId },
      orderBy: { version: "desc" },
    });
    return { items: rows.map(presentVersion), total: rows.length };
  }

  /**
   * A version is what the client is asked to look at. The number is the next
   * one in this item's history, allocated inside the transaction so two people
   * editing at once cannot both write version 3.
   */
  async addVersion(companyId: string, actorId: string, contentItemId: string, dto: Record<string, any>) {
    const item = await this.assertContentItem(companyId, contentItemId);
    const body = typeof dto?.body === "string" ? dto.body.trim() : "";
    const mediaUrls = Array.isArray(dto?.mediaUrls) ? dto.mediaUrls : [];
    if (!body && mediaUrls.length === 0) {
      throw new BadRequestException({
        message: "A version needs a body or media",
        errors: { body: ["body or mediaUrls is required"] },
      });
    }

    let created: any;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const latest = await tx.mktContentVersion.findFirst({
            where: { companyId, contentItemId: item.id },
            orderBy: { version: "desc" },
            select: { version: true },
          });
          return tx.mktContentVersion.create({
            data: {
              companyId,
              contentItemId: item.id,
              version: (latest?.version ?? 0) + 1,
              body: body || null,
              mediaUrls: mediaUrls as Prisma.InputJsonValue,
              notes: dto?.notes ?? null,
              createdById: actorId,
            },
          });
        });
        break;
      } catch (error: any) {
        if (error?.code !== "P2002" || attempt === 4) throw error;
      }
    }
    if (!created) throw new ConflictException("Could not allocate a content version");

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CONTENT_VERSION_CREATED",
      resourceType: "MktContentVersion",
      resourceId: created.id,
      after: { contentItemId: item.id, version: created.version },
    });
    return presentVersion(created);
  }

  // ---- approvals ----

  async listApprovals(
    companyId: string,
    query: {
      page?: number | string;
      limit?: number | string;
      status?: string;
      contentItemId?: string;
      dueBefore?: string;
    } = {},
  ) {
    const { page, limit, skip, take } = pageParams(query);
    const where: Prisma.MktApprovalWhereInput = {
      companyId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.contentItemId ? { contentItemId: query.contentItemId } : {}),
      ...(query.dueBefore ? { dueAt: { lte: new Date(query.dueBefore) } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.mktApproval.findMany({
        where,
        orderBy: [{ status: "asc" }, { dueAt: "asc" }],
        skip,
        take,
        include: { comments: true },
      }),
      this.prisma.mktApproval.count({ where }),
    ]);
    return { items: rows.map(presentApproval), total, page, limit };
  }

  async getApproval(companyId: string, id: string) {
    const approval = await this.prisma.mktApproval.findFirst({
      where: { id, companyId },
      include: { comments: { orderBy: { createdAt: "asc" } } },
    });
    if (!approval) throw new NotFoundException("Approval not found");
    return presentApproval(approval);
  }

  /**
   * Asking the client to approve: the request names the version it is about, so
   * a comment later in the thread cannot be read against the wrong draft, and a
   * second request while one is open is refused instead of splitting the thread.
   */
  async requestApproval(companyId: string, actorId: string, contentItemId: string, dto: Record<string, any>) {
    const item = await this.assertContentItem(companyId, contentItemId);
    const latest = await this.prisma.mktContentVersion.findFirst({
      where: { companyId, contentItemId: item.id },
      orderBy: { version: "desc" },
    });
    if (!latest) {
      throw new BadRequestException({
        message: "A content item needs a version before it can be sent for approval",
        errors: { version: ["add a version first"] },
      });
    }
    const open = await this.prisma.mktApproval.findFirst({
      where: { companyId, contentItemId: item.id, status: "pending" },
    });
    if (open) {
      throw new ConflictException("This content item already has an approval pending");
    }

    const created = await this.prisma.mktApproval.create({
      data: {
        companyId,
        contentItemId: item.id,
        versionId: latest.id,
        status: "pending",
        requestedById: actorId,
        dueAt: dto?.dueAt ? new Date(dto.dueAt) : null,
        note: dto?.note ?? null,
      },
    });
    if (item.status === "drafting") {
      await this.prisma.mktContentItem.update({
        where: { id: item.id },
        data: { status: "review" },
      });
    }
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_APPROVAL_REQUESTED",
      resourceType: "MktApproval",
      resourceId: created.id,
      after: { contentItemId: item.id, versionId: latest.id },
    });
    return presentApproval(created);
  }

  /**
   * The decision moves the content with it: an approved item is approved, a
   * rejection puts it back in the queue as rejected, and a change request
   * returns it to drafting so the next version is a real new draft.
   */
  async decideApproval(
    companyId: string,
    actorId: string,
    approvalId: string,
    decision: string,
    note?: string,
  ) {
    if (!APPROVAL_STATUSES.includes(decision as (typeof APPROVAL_STATUSES)[number]) || decision === "pending") {
      throw new BadRequestException({
        message: "Unknown approval decision",
        errors: { decision: ["decision must be approved, changes_requested or rejected"] },
      });
    }
    const approval = await this.prisma.mktApproval.findFirst({
      where: { id: approvalId, companyId },
    });
    if (!approval) throw new NotFoundException("Approval not found");
    if (approval.status !== "pending") {
      throw new ConflictException(`Approval is already ${approval.status}`);
    }

    const updated = await this.prisma.mktApproval.update({
      where: { id: approval.id },
      data: {
        status: decision,
        decidedById: actorId,
        decidedAt: new Date(),
        ...(note ? { note } : {}),
      },
    });

    const contentStatus =
      decision === "approved" ? "approved" : decision === "rejected" ? "rejected" : "drafting";
    await this.prisma.mktContentItem.update({
      where: { id: approval.contentItemId },
      data: { status: contentStatus },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_APPROVAL_DECIDED",
      resourceType: "MktApproval",
      resourceId: approval.id,
      after: { decision, contentItemId: approval.contentItemId, contentStatus },
    });
    return { ...presentApproval(updated), contentStatus };
  }

  async addApprovalComment(
    companyId: string,
    actorId: string,
    approvalId: string,
    dto: Record<string, any>,
  ) {
    const approval = await this.prisma.mktApproval.findFirst({
      where: { id: approvalId, companyId },
    });
    if (!approval) throw new NotFoundException("Approval not found");
    const body = typeof dto?.body === "string" ? dto.body.trim() : "";
    if (!body) {
      throw new BadRequestException({
        message: "A comment needs a body",
        errors: { body: ["body is required"] },
      });
    }
    const created = await this.prisma.mktApprovalComment.create({
      data: {
        companyId,
        approvalId: approval.id,
        authorId: dto?.authorId ?? actorId,
        authorName: dto?.authorName ?? null,
        body,
      },
    });
    return presentComment(created);
  }

  private async assertContentItem(companyId: string, id: string) {
    const item = await this.prisma.mktContentItem.findFirst({ where: { id, companyId } });
    if (!item) throw new NotFoundException("Content item not found");
    return item;
  }
}
