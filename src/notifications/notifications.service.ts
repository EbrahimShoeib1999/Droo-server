import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";

export interface CreateNotificationInput {
  companyId: string;
  userId: string;
  /** English fallback the screen can show when it has no translation. */
  title: string;
  message: string;
  /** Machine key the screen translates, e.g. "bill_needs_approval". */
  type?: string;
  link?: string;
  titleKey?: string;
  bodyKey?: string;
  /** The values the screen needs to build its own sentence. */
  params?: Record<string, unknown>;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Tenant-isolation guard: a missing companyId must never silently remove the
   * Prisma tenant filter (which would expose cross-tenant data). Platform admins
   * have no company membership and therefore cannot use tenant-scoped endpoints.
   */
  private assertCompany(companyId: string | undefined | null): asserts companyId is string {
    if (!companyId) {
      throw new ForbiddenException("Company context required");
    }
  }

  /**
   * A notification is company-scoped: the recipient must be an active member of
   * the sender's own company. Without this check a member could address any user
   * id in the database and reach across tenants.
   */
  async assertSameCompanyRecipient(companyId: string, userId: string, actorId?: string): Promise<void> {
    if (actorId && userId === actorId) return;
    const membership = await this.prisma.companyMembership.findFirst({
      where: { userId, companyId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!membership) {
      throw new ForbiddenException("A notification can only be sent to an active member of your own company");
    }
  }

  async create(input: CreateNotificationInput) {
    this.assertCompany(input.companyId);
    return this.prisma.appNotification.create({
      data: {
        companyId: input.companyId,
        userId: input.userId,
        title: input.title,
        message: input.message,
        type: input.type ?? "general",
        link: input.link,
        titleKey: input.titleKey,
        bodyKey: input.bodyKey,
        params: input.params ? (input.params as Prisma.InputJsonValue) : undefined,
      },
    });
  }

  /**
   * The people who run the company: the owner and every active ADMIN member.
   * Operational events (an invoice was issued, a payroll run was posted, a leave
   * request is waiting) go to them, never to a made-up recipient.
   */
  async companyAdminIds(companyId: string, excludeUserId?: string) {
    const [company, members] = await Promise.all([
      this.prisma.company.findUnique({ where: { id: companyId }, select: { ownerId: true } }),
      this.prisma.companyMembership.findMany({
        where: { companyId, status: "ACTIVE", role: { in: ["ADMIN"] } },
        select: { userId: true },
      }),
    ]);
    const ids = new Set<string>();
    if (company?.ownerId) ids.add(company.ownerId);
    for (const member of members) ids.add(member.userId);
    if (excludeUserId) ids.delete(excludeUserId);
    return [...ids];
  }

  /** Fan a real event out to the company's admins in one call. */
  async notifyCompanyAdmins(
    input: Omit<CreateNotificationInput, "userId"> & { excludeUserId?: string },
  ) {
    const { excludeUserId, ...rest } = input;
    const userIds = await this.companyAdminIds(input.companyId, excludeUserId);
    if (userIds.length === 0) return [];
    return this.prisma.appNotification.createManyAndReturn
      ? this.prisma.appNotification.createManyAndReturn({
          data: userIds.map((userId) => ({
            companyId: rest.companyId,
            userId,
            title: rest.title,
            message: rest.message,
            type: rest.type ?? "general",
            link: rest.link ?? null,
            titleKey: rest.titleKey ?? null,
            bodyKey: rest.bodyKey ?? null,
            params: rest.params ? (rest.params as Prisma.InputJsonValue) : undefined,
          })),
        })
      : Promise.all(userIds.map((userId) => this.create({ ...rest, userId })));
  }

  /** One person, when the event has an obvious recipient (an approver, a manager). */
  async notifyUser(input: CreateNotificationInput) {
    return this.create(input);
  }

  async listForUser(
    companyId: string,
    userId: string,
    opts: { page?: number; limit?: number; unreadOnly?: boolean; type?: string } = {},
  ) {
    this.assertCompany(companyId);
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const where: Prisma.AppNotificationWhereInput = {
      companyId,
      userId,
      ...(opts.unreadOnly ? { isRead: false } : {}),
      ...(opts.type ? { type: opts.type } : {}),
    };

    const [items, total, unreadCount] = await Promise.all([
      this.prisma.appNotification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.appNotification.count({ where }),
      this.prisma.appNotification.count({ where: { companyId, userId, isRead: false } }),
    ]);

    return { items, total, page, limit, unreadCount };
  }

  async getUnreadCount(companyId: string, userId: string) {
    this.assertCompany(companyId);
    const unreadCount = await this.prisma.appNotification.count({
      where: { companyId, userId, isRead: false },
    });
    return { unreadCount };
  }

  async markRead(companyId: string, userId: string, id: string) {
    this.assertCompany(companyId);
    const existing = await this.prisma.appNotification.findFirst({
      where: { id, companyId, userId },
    });
    if (!existing) {
      throw new NotFoundException("Notification not found");
    }
    if (existing.isRead) return existing;
    return this.prisma.appNotification.update({
      where: { id: existing.id },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllRead(companyId: string, userId: string) {
    this.assertCompany(companyId);
    const res = await this.prisma.appNotification.updateMany({
      where: { companyId, userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updatedCount: res.count };
  }

  async getPreferences(companyId: string, userId: string) {
    this.assertCompany(companyId);
    const pref = await this.prisma.notificationPreference.findUnique({
      where: { companyId_userId: { companyId, userId } },
    });
    return (
      pref ?? {
        companyId,
        userId,
        emailEnabled: true,
        pushEnabled: true,
        inAppEnabled: true,
        chatMentionsOnly: false,
        mutedTypes: [],
      }
    );
  }

  async updatePreferences(
    companyId: string,
    userId: string,
    data: {
      emailEnabled?: boolean;
      pushEnabled?: boolean;
      inAppEnabled?: boolean;
      chatMentionsOnly?: boolean;
      mutedTypes?: string[];
    },
  ) {
    this.assertCompany(companyId);
    return this.prisma.notificationPreference.upsert({
      where: { companyId_userId: { companyId, userId } },
      create: {
        companyId,
        userId,
        emailEnabled: data.emailEnabled ?? true,
        pushEnabled: data.pushEnabled ?? true,
        inAppEnabled: data.inAppEnabled ?? true,
        chatMentionsOnly: data.chatMentionsOnly ?? false,
        mutedTypes: data.mutedTypes ?? [],
      },
      update: {
        ...(data.emailEnabled !== undefined && { emailEnabled: data.emailEnabled }),
        ...(data.pushEnabled !== undefined && { pushEnabled: data.pushEnabled }),
        ...(data.inAppEnabled !== undefined && { inAppEnabled: data.inAppEnabled }),
        ...(data.chatMentionsOnly !== undefined && { chatMentionsOnly: data.chatMentionsOnly }),
        ...(data.mutedTypes !== undefined && { mutedTypes: data.mutedTypes }),
      },
    });
  }
}
