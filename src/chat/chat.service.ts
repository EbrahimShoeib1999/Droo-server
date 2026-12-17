import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { RealtimeGatewayService } from "./realtime-gateway.service.js";

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGatewayService,
    private readonly notifications: NotificationsService,
  ) {}

  async listConversations(companyId: string, userId: string) {
    const memberships = await this.prisma.chatParticipant.findMany({
      where: {
        userId,
        conversation: { companyId, archivedAt: null },
      },
      include: {
        conversation: {
          include: {
            participants: { select: { userId: true, role: true, lastReadAt: true } },
          },
        },
      },
      orderBy: { conversation: { lastMessageAt: "desc" } },
    });

    return memberships.map((m) => ({
      ...m.conversation,
      memberIds: m.conversation.participants.map((p) => p.userId),
      myLastReadAt: m.lastReadAt,
    }));
  }

  async listPublicChannels(companyId: string) {
    return this.prisma.chatConversation.findMany({
      where: { companyId, type: "channel", visibility: "public", archivedAt: null },
      include: { participants: { select: { userId: true } } },
      orderBy: { name: "asc" },
    });
  }

  async createDm(companyId: string, userId: string, targetUserId: string) {
    if (!targetUserId || targetUserId === userId) {
      throw new BadRequestException("Valid targetUserId is required");
    }

    const targetMembership = await this.prisma.companyMembership.findFirst({
      where: { companyId, userId: targetUserId, status: "ACTIVE" },
    });
    if (!targetMembership) {
      throw new NotFoundException("Target user is not an active member of this company");
    }

    const participantKey = [userId, targetUserId].sort().join("_");
    const existing = await this.prisma.chatConversation.findFirst({
      where: { companyId, type: "dm", participantKey },
      include: { participants: { select: { userId: true, role: true, lastReadAt: true } } },
    });
    if (existing) {
      return { ...existing, memberIds: existing.participants.map((p) => p.userId) };
    }

    const created = await this.prisma.chatConversation.create({
      data: {
        companyId,
        type: "dm",
        participantKey,
        createdBy: userId,
        participants: {
          create: [
            { userId, role: "member" },
            { userId: targetUserId, role: "member" },
          ],
        },
      },
      include: { participants: { select: { userId: true, role: true, lastReadAt: true } } },
    });

    return { ...created, memberIds: created.participants.map((p) => p.userId) };
  }

  async createChannel(
    companyId: string,
    userId: string,
    dto: {
      name: string;
      topic?: string;
      visibility?: "public" | "private";
      readOnly?: boolean;
      memberIds?: string[];
    },
  ) {
    const slug = dto.name
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);

    const uniqueMembers = Array.from(new Set([userId, ...(dto.memberIds ?? [])]));
    const validMembers = await this.prisma.companyMembership.findMany({
      where: { companyId, userId: { in: uniqueMembers }, status: "ACTIVE" },
      select: { userId: true },
    });
    const allowedIds = Array.from(new Set([userId, ...validMembers.map((m) => m.userId)]));

    const created = await this.prisma.chatConversation.create({
      data: {
        companyId,
        type: "channel",
        name: dto.name,
        slug: slug || "channel",
        topic: dto.topic ?? "",
        visibility: dto.visibility ?? "public",
        readOnly: dto.readOnly ?? false,
        createdBy: userId,
        participants: {
          create: allowedIds.map((uid) => ({
            userId: uid,
            role: uid === userId ? "owner" : "member",
          })),
        },
      },
      include: { participants: { select: { userId: true, role: true, lastReadAt: true } } },
    });

    return { ...created, memberIds: created.participants.map((p) => p.userId) };
  }

  async joinChannel(companyId: string, userId: string, conversationId: string) {
    const conv = await this.prisma.chatConversation.findFirst({
      where: { id: conversationId, companyId, type: "channel", archivedAt: null },
    });
    if (!conv) throw new NotFoundException("Channel not found");
    if (conv.visibility !== "public") {
      throw new ForbiddenException("Cannot join a private channel without an invitation");
    }
    await this.prisma.chatParticipant.upsert({
      where: { conversationId_userId: { conversationId, userId } },
      create: { conversationId, userId, role: "member" },
      update: {},
    });
    return { joined: true, conversationId };
  }

  async leaveChannel(companyId: string, userId: string, conversationId: string) {
    const conv = await this.prisma.chatConversation.findFirst({
      where: { id: conversationId, companyId, type: "channel" },
    });
    if (!conv) throw new NotFoundException("Channel not found");
    await this.prisma.chatParticipant.deleteMany({
      where: { conversationId, userId },
    });
    return { left: true, conversationId };
  }

  private async assertParticipant(companyId: string, userId: string, conversationId: string) {
    const conv = await this.prisma.chatConversation.findFirst({
      where: { id: conversationId, companyId },
      include: { participants: true },
    });
    if (!conv) throw new NotFoundException("Conversation not found");
    const participant = conv.participants.find((p) => p.userId === userId);
    if (!participant) {
      throw new ForbiddenException("You are not a participant of this conversation");
    }
    return { conv, participant };
  }

  async listMessages(
    companyId: string,
    userId: string,
    conversationId: string,
    opts: { page?: number; limit?: number; parentMessageId?: string } = {},
  ) {
    await this.assertParticipant(companyId, userId, conversationId);
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 50));

    const where: Prisma.ChatMessageWhereInput = {
      conversationId,
      deletedAt: null,
      parentMessageId: opts.parentMessageId ?? null,
    };

    const [items, total] = await Promise.all([
      this.prisma.chatMessage.findMany({
        where,
        orderBy: { createdAt: "asc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.chatMessage.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async sendMessage(
    companyId: string,
    userId: string,
    userRole: string,
    conversationId: string,
    dto: {
      body?: string;
      messageType?: "text" | "file" | "image" | "audio";
      attachments?: Array<{ url: string; name: string; mimeType: string; sizeBytes: number; durationMs?: number }>;
      mentionedUserIds?: string[];
      mentionsEveryone?: boolean;
      parentMessageId?: string;
    },
  ) {
    const { conv } = await this.assertParticipant(companyId, userId, conversationId);
    if (conv.readOnly && !["SUPER_ADMIN", "ADMIN"].includes(userRole)) {
      throw new ForbiddenException("Only admins can post in this announcement channel");
    }

    const body = (dto.body ?? "").trim();
    if (!body && (!dto.attachments || dto.attachments.length === 0)) {
      throw new BadRequestException("Message body or attachments are required");
    }

    const preview = body || (dto.attachments?.[0]?.name ? `Attachment: ${dto.attachments[0].name}` : "Attachment");

    const message = await this.prisma.$transaction(async (tx) => {
      if (dto.parentMessageId) {
        const parent = await tx.chatMessage.findFirst({
          where: { id: dto.parentMessageId, conversationId },
          select: { id: true },
        });
        if (!parent) {
          throw new BadRequestException("The message you are replying to is not in this conversation");
        }
      }
      const created = await tx.chatMessage.create({
        data: {
          conversationId,
          senderId: userId,
          body,
          messageType: dto.messageType ?? "text",
          attachments: dto.attachments ? (dto.attachments as Prisma.InputJsonValue) : undefined,
          mentionedUserIds: dto.mentionedUserIds ?? [],
          mentionsEveryone: dto.mentionsEveryone ?? false,
          parentMessageId: dto.parentMessageId ?? null,
        },
      });

      await tx.chatConversation.update({
        where: { id: conversationId },
        data: {
          lastMessageAt: created.createdAt,
          lastMessagePreview: preview.slice(0, 200),
        },
      });

      if (dto.parentMessageId) {
        await tx.chatMessage.updateMany({
          where: { id: dto.parentMessageId, conversationId },
          data: {
            replyCount: { increment: 1 },
            lastReplyAt: created.createdAt,
          },
        });
      }

      return created;
    });

    const participantIds = conv.participants.map((p) => p.userId);
    this.realtime.emitToUsers(companyId, participantIds, "chat:message", message);

    const mentionTargets = (dto.mentionedUserIds ?? []).filter(
      (id) => id !== userId && participantIds.includes(id),
    );
    await Promise.all(
      mentionTargets.map((targetId) =>
        this.notifications
          .create({
            companyId,
            userId: targetId,
            title: "إشارة جديدة في المحادثة",
            message: preview.slice(0, 140),
            type: "chat_mention",
            link: `/chat/${conversationId}`,
          })
          .then((notif) => this.realtime.emitToUsers(companyId, [targetId], "notification:new", notif)),
      ),
    );

    return message;
  }

  async editMessage(companyId: string, userId: string, messageId: string, body: string) {
    const msg = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, conversation: { companyId }, deletedAt: null },
      include: { conversation: { include: { participants: true } } },
    });
    if (!msg) throw new NotFoundException("Message not found");
    if (msg.senderId !== userId) {
      throw new ForbiddenException("Only the sender can edit this message");
    }

    const updated = await this.prisma.chatMessage.update({
      where: { id: messageId },
      data: { body: body.trim(), editedAt: new Date() },
    });

    const participantIds = msg.conversation.participants.map((p) => p.userId);
    this.realtime.emitToUsers(companyId, participantIds, "chat:message_edited", updated);
    return updated;
  }

  async deleteMessage(companyId: string, userId: string, userRole: string, messageId: string) {
    const msg = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, conversation: { companyId }, deletedAt: null },
      include: { conversation: { include: { participants: true } } },
    });
    if (!msg) throw new NotFoundException("Message not found");
    if (msg.senderId !== userId && !["SUPER_ADMIN", "ADMIN"].includes(userRole)) {
      throw new ForbiddenException("Insufficient permissions to delete this message");
    }

    const updated = await this.prisma.chatMessage.update({
      where: { id: messageId },
      data: { deletedAt: new Date() },
    });

    const participantIds = msg.conversation.participants.map((p) => p.userId);
    this.realtime.emitToUsers(companyId, participantIds, "chat:message_deleted", {
      id: updated.id,
      conversationId: updated.conversationId,
    });
    return { deleted: true, id: updated.id };
  }

  async markRead(companyId: string, userId: string, conversationId: string) {
    const { conv } = await this.assertParticipant(companyId, userId, conversationId);
    const now = new Date();
    await this.prisma.chatParticipant.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { lastReadAt: now },
    });
    this.realtime.emitToUsers(
      companyId,
      conv.participants.map((p) => p.userId),
      "chat:read",
      { conversationId, userId, lastReadAt: now.toISOString() },
    );
    return { conversationId, lastReadAt: now.toISOString() };
  }

  async updatePresence(
    companyId: string,
    userId: string,
    status: "online" | "away" | "busy" | "offline",
  ) {
    const presence = await this.prisma.userPresence.upsert({
      where: { userId },
      create: { userId, companyId, status, lastSeenAt: new Date() },
      update: { companyId, status, lastSeenAt: new Date() },
    });
    this.realtime.emitToCompany(companyId, "presence:update", presence);
    return presence;
  }

  async getCompanyPresence(companyId: string) {
    return this.prisma.userPresence.findMany({
      where: { companyId },
      orderBy: { lastSeenAt: "desc" },
    });
  }
}
