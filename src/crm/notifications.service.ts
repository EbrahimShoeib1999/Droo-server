import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";

export class CreateNotificationDto {
  userId!: string;
  type?: string;
  title!: string;
  body!: string;
  entityType?: string;
  entityId?: string;
  read?: boolean;
  params?: Record<string, unknown>;
}

/**
 * The CRM notification routes are the same inbox as /notifications: one table
 * (AppNotification), one envelope, the same type/params/keys. The old CRM table
 * is gone; these methods only translate the CRM screen's field names
 * (body/read/entityType/entityId) onto the shared row.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Machine key: a CRM type like DEAL_STAGE becomes deal_stage. */
  static toTypeKey(type?: string | null): string {
    if (!type || !type.trim()) return "general";
    return type.trim().toLowerCase();
  }

  private present(row: any) {
    const params = (row.params ?? {}) as Record<string, unknown>;
    return {
      id: row.id,
      companyId: row.companyId,
      userId: row.userId,
      type: row.type,
      title: row.title,
      message: row.message,
      // the CRM screen's own field names, kept so it keeps working
      body: row.message,
      read: row.isRead,
      entityType: (params.entityType as string) ?? null,
      entityId: (params.entityId as string) ?? null,
      params,
      titleKey: row.titleKey,
      bodyKey: row.bodyKey,
      link: row.link,
      isRead: row.isRead,
      readAt: row.readAt,
      createdAt: row.createdAt,
    };
  }

  async findAll(companyId: string, userId: string, opts: { page?: number; limit?: number; unreadOnly?: boolean; type?: string } = {}) {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const where: any = { companyId, userId };
    if (opts.unreadOnly) where.isRead = false;
    if (opts.type) where.type = opts.type;
    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.appNotification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.appNotification.count({ where }),
      this.prisma.appNotification.count({ where: { companyId, userId, isRead: false } }),
    ]);
    return { items: rows.map((row) => this.present(row)), total, page, limit, unreadCount };
  }

  async findOne(companyId: string, userId: string, id: string) {
    const row = await this.prisma.appNotification.findFirst({ where: { id, companyId, userId } });
    if (!row) throw new NotFoundException("Notification not found");
    return this.present(row);
  }

  async getUnreadCount(companyId: string, userId: string) {
    const count = await this.prisma.appNotification.count({ where: { companyId, userId, isRead: false } });
    return { count, unreadCount: count };
  }

  async markAsRead(id: string, companyId: string, userId: string) {
    const existing = await this.prisma.appNotification.findFirst({ where: { id, companyId, userId } });
    if (!existing) throw new NotFoundException("Notification not found");
    const updated = await this.prisma.appNotification.update({
      where: { id },
      data: { isRead: true, readAt: new Date() },
    });
    return this.present(updated);
  }

  async markAllAsRead(companyId: string, userId: string) {
    const result = await this.prisma.appNotification.updateMany({
      where: { companyId, userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { count: result.count, success: true };
  }

  async create(data: CreateNotificationDto, companyId: string, actorUserId: string) {
    if (!data.userId || typeof data.userId !== "string") {
      throw new BadRequestException("Target userId is required");
    }
    if (!data.title || typeof data.title !== "string" || !data.title.trim()) {
      throw new BadRequestException("Notification title is required");
    }
    if (!data.body || typeof data.body !== "string") {
      throw new BadRequestException("Notification body is required");
    }

    const member = await this.prisma.companyMembership.findFirst({
      where: { companyId, userId: data.userId, status: "ACTIVE" },
    });
    if (!member) throw new BadRequestException("Target user does not belong to your company");

    const actorMembership = await this.prisma.companyMembership.findFirst({
      where: { companyId, userId: actorUserId, status: "ACTIVE" },
    });
    const allowedRoles = ["ADMIN", "SUPER_ADMIN", "MANAGER"];
    if (!actorMembership || !allowedRoles.includes(actorMembership.role)) {
      throw new ForbiddenException("Insufficient permissions to create notifications");
    }

    const type = NotificationsService.toTypeKey(data.type);
    const params: Record<string, unknown> = { ...(data.params ?? {}) };
    if (data.entityType) params.entityType = data.entityType;
    if (data.entityId) params.entityId = data.entityId;

    const created = await this.prisma.appNotification.create({
      data: {
        companyId,
        userId: data.userId,
        title: data.title.trim(),
        message: data.body.trim(),
        type,
        titleKey: `notifications.${type}.title`,
        bodyKey: `notifications.${type}.body`,
        params: Object.keys(params).length > 0 ? (params as any) : undefined,
        isRead: data.read ?? false,
      },
    });
    return this.present(created);
  }

  async remove(id: string, companyId: string, userId: string) {
    const existing = await this.prisma.appNotification.findFirst({ where: { id, companyId, userId } });
    if (!existing) throw new NotFoundException("Notification not found");
    await this.prisma.appNotification.delete({ where: { id } });
    return { removed: true };
  }

  /** Who may be notified in this company: the caller's own company, never a client id. */
  async getUserInfo(targetUserId: string, callerCompanyId: string | undefined, requestedCompanyId?: string) {
    if (!callerCompanyId) throw new BadRequestException("Company context not found for caller");
    if (requestedCompanyId && requestedCompanyId !== callerCompanyId) {
      throw new BadRequestException("companyId does not match your company context");
    }
    if (!targetUserId || typeof targetUserId !== "string") {
      throw new BadRequestException("Target userId is required");
    }
    const member = await this.prisma.companyMembership.findFirst({
      where: { companyId: callerCompanyId, userId: targetUserId, status: "ACTIVE" },
    });
    if (!member) throw new BadRequestException("Target user does not belong to your company");
    const userInfo = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, email: true, name: true },
    });
    if (!userInfo) throw new NotFoundException("User not found");
    return { user: userInfo };
  }

  async getAdmins(callerCompanyId: string | undefined, actorUserId: string, requestedCompanyId?: string) {
    if (!callerCompanyId) throw new BadRequestException("Company context not found for caller");
    if (requestedCompanyId && requestedCompanyId !== callerCompanyId) {
      throw new BadRequestException("companyId does not match your company context");
    }
    const member = await this.prisma.companyMembership.findFirst({
      where: { companyId: callerCompanyId, userId: actorUserId, status: "ACTIVE" },
    });
    if (!member) throw new BadRequestException("You do not belong to this company");
    const adminMemberships = await this.prisma.companyMembership.findMany({
      where: {
        companyId: callerCompanyId,
        role: { in: ["ADMIN", "SUPER_ADMIN"] },
        status: "ACTIVE",
        user: { deletedAt: null },
      },
      include: { user: { select: { id: true, email: true, name: true } } },
    });
    return {
      admins: adminMemberships.map((m) => ({ id: m.user.id, email: m.user.email, name: m.user.name, role: m.role })),
    };
  }
}
