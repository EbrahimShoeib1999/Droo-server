import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";

export interface CreateNotificationInput {
  companyId: string;
  userId: string;
  title: string;
  message: string;
  type?: string;
  link?: string;
  titleKey?: string;
  bodyKey?: string;
  params?: Record<string, string>;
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
