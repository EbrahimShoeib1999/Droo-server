import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import type {
  WhatsAppAccountRecord,
  WhatsAppContactRecord,
  WhatsAppConversationRecord,
  WhatsAppJobRecord,
  WhatsAppMessageRecord,
} from "../whatsapp.types.js";
import type {
  ConversationListOptions,
  ConversationWithContact,
  CreateAccountInput,
  CreateJobInput,
  CreateMessageInput,
  MessageListOptions,
  WhatsAppStore,
} from "./whatsapp-store.interface.js";

/**
 * The WhatsApp tables (`Wa*`) are added by the lead's Phase A migration, which
 * also owns `prisma/schema.prisma`. Until that migration is merged and
 * `prisma generate` has run against it, the generated client has no delegates
 * for them. The cast below is the single, isolated place that bridges that gap:
 * every query stays company-scoped and uses the exact model/field names in the
 * schema block handed to the lead, so dropping the cast later is mechanical.
 */
type Delegate = {
  findFirst(args?: unknown): Promise<any>;
  findUnique(args?: unknown): Promise<any>;
  findMany(args?: unknown): Promise<any[]>;
  create(args: unknown): Promise<any>;
  update(args: unknown): Promise<any>;
  updateMany(args: unknown): Promise<{ count: number }>;
  count(args?: unknown): Promise<number>;
  upsert(args: unknown): Promise<any>;
};

interface WaPrisma {
  waAccount: Delegate;
  waContact: Delegate;
  waConversation: Delegate;
  waMessage: Delegate;
  waTemplate: Delegate;
  waJob: Delegate;
  waWebhookEvent: Delegate;
}

@Injectable()
export class PrismaWhatsAppStore implements WhatsAppStore {
  private readonly logger = new Logger(PrismaWhatsAppStore.name);

  constructor(private readonly prisma: PrismaService) {}

  private get db(): WaPrisma {
    return this.prisma as unknown as WaPrisma;
  }

  private toAccount(row: any): WhatsAppAccountRecord {
    return {
      id: row.id,
      companyId: row.companyId,
      provider: row.provider,
      phoneNumberId: row.phoneNumberId,
      displayPhone: row.displayPhone ?? "",
      wabaId: row.wabaId ?? null,
      status: row.status,
      settings: row.settings ?? undefined,
    };
  }

  private toContact(row: any): WhatsAppContactRecord {
    return {
      id: row.id,
      companyId: row.companyId,
      accountId: row.accountId,
      waId: row.waId,
      profileName: row.profileName ?? "",
      blockedAt: row.blockedAt ?? null,
      lastInboundAt: row.lastInboundAt ?? null,
    };
  }

  private toConversation(row: any): WhatsAppConversationRecord {
    return {
      id: row.id,
      companyId: row.companyId,
      accountId: row.accountId,
      contactId: row.contactId,
      status: row.status,
      assignedUserId: row.assignedUserId ?? null,
      lastMessageAt: row.lastMessageAt ?? null,
      unreadCount: row.unreadCount ?? 0,
    };
  }

  private toMessage(row: any): WhatsAppMessageRecord {
    return {
      id: row.id,
      companyId: row.companyId,
      accountId: row.accountId,
      conversationId: row.conversationId,
      direction: row.direction,
      waMessageId: row.waMessageId,
      type: row.type,
      body: row.body ?? "",
      status: row.status,
      botHandled: row.botHandled === true,
      occurredAt: row.occurredAt ?? row.createdAt,
    };
  }

  private toJob(row: any): WhatsAppJobRecord {
    return {
      id: row.id,
      companyId: row.companyId,
      accountId: row.accountId ?? null,
      kind: row.kind,
      payload: (row.payload ?? {}) as Record<string, unknown>,
      status: row.status,
      attempts: row.attempts ?? 0,
      maxAttempts: row.maxAttempts ?? 5,
      runAt: row.runAt,
      lockedAt: row.lockedAt ?? null,
      lockedBy: row.lockedBy ?? null,
      lastError: row.lastError ?? null,
      dedupeKey: row.dedupeKey ?? null,
    };
  }

  // ── accounts ──────────────────────────────────────────────────────────────
  async findAccountByPhoneNumberId(phoneNumberId: string): Promise<WhatsAppAccountRecord | null> {
    if (!phoneNumberId) return null;
    const row = await this.db.waAccount.findFirst({ where: { phoneNumberId } });
    return row ? this.toAccount(row) : null;
  }

  async getAccount(companyId: string, accountId: string): Promise<WhatsAppAccountRecord | null> {
    const row = await this.db.waAccount.findFirst({ where: { id: accountId, companyId } });
    return row ? this.toAccount(row) : null;
  }

  async listAccounts(companyId: string): Promise<WhatsAppAccountRecord[]> {
    const rows = await this.db.waAccount.findMany({ where: { companyId }, orderBy: { createdAt: "asc" } });
    return rows.map((row) => this.toAccount(row));
  }

  async createAccount(input: CreateAccountInput): Promise<WhatsAppAccountRecord> {
    const row = await this.db.waAccount.create({
      data: {
        companyId: input.companyId,
        provider: input.provider ?? "meta",
        phoneNumberId: input.phoneNumberId,
        displayPhone: input.displayPhone ?? "",
        wabaId: input.wabaId ?? null,
        settings: input.settings ?? undefined,
      },
    });
    return this.toAccount(row);
  }

  async updateAccountStatus(companyId: string, accountId: string, status: string): Promise<WhatsAppAccountRecord | null> {
    const existing = await this.getAccount(companyId, accountId);
    if (!existing) return null;
    const row = await this.db.waAccount.update({ where: { id: accountId }, data: { status } });
    return this.toAccount(row);
  }

  // ── contacts ──────────────────────────────────────────────────────────────
  async upsertContact(input: {
    companyId: string;
    accountId: string;
    waId: string;
    profileName?: string;
    lastInboundAt?: Date;
  }): Promise<WhatsAppContactRecord> {
    const row = await this.db.waContact.upsert({
      where: { accountId_waId: { accountId: input.accountId, waId: input.waId } },
      create: {
        companyId: input.companyId,
        accountId: input.accountId,
        waId: input.waId,
        profileName: input.profileName ?? "",
        lastInboundAt: input.lastInboundAt ?? null,
      },
      update: {
        ...(input.profileName ? { profileName: input.profileName } : {}),
        ...(input.lastInboundAt ? { lastInboundAt: input.lastInboundAt } : {}),
      },
    });
    return this.toContact(row);
  }

  async setContactBlocked(companyId: string, contactId: string, blocked: boolean): Promise<void> {
    await this.db.waContact.updateMany({
      where: { id: contactId, companyId },
      data: { blockedAt: blocked ? new Date() : null },
    });
  }

  async getContact(companyId: string, contactId: string): Promise<WhatsAppContactRecord | null> {
    const row = await this.db.waContact.findFirst({ where: { id: contactId, companyId } });
    return row ? this.toContact(row) : null;
  }

  async findContactByWaId(companyId: string, accountId: string, waId: string): Promise<WhatsAppContactRecord | null> {
    const row = await this.db.waContact.findFirst({ where: { companyId, accountId, waId } });
    return row ? this.toContact(row) : null;
  }

  // ── conversations ─────────────────────────────────────────────────────────
  async getOrCreateConversation(input: {
    companyId: string;
    accountId: string;
    contactId: string;
  }): Promise<WhatsAppConversationRecord> {
    const existing = await this.db.waConversation.findFirst({
      where: { accountId: input.accountId, contactId: input.contactId, companyId: input.companyId },
    });
    if (existing) return this.toConversation(existing);
    const row = await this.db.waConversation.create({
      data: {
        companyId: input.companyId,
        accountId: input.accountId,
        contactId: input.contactId,
        status: "open",
      },
    });
    return this.toConversation(row);
  }

  async getConversation(companyId: string, conversationId: string): Promise<WhatsAppConversationRecord | null> {
    const row = await this.db.waConversation.findFirst({ where: { id: conversationId, companyId } });
    return row ? this.toConversation(row) : null;
  }

  async updateConversation(
    companyId: string,
    conversationId: string,
    patch: {
      status?: string;
      assignedUserId?: string | null;
      lastMessagePreview?: string;
      lastMessageAt?: Date;
      unreadCount?: number;
    },
  ): Promise<WhatsAppConversationRecord | null> {
    const existing = await this.getConversation(companyId, conversationId);
    if (!existing) return null;
    const row = await this.db.waConversation.update({
      where: { id: conversationId },
      data: {
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.assignedUserId !== undefined ? { assignedUserId: patch.assignedUserId } : {}),
        ...(patch.lastMessagePreview !== undefined ? { lastMessagePreview: patch.lastMessagePreview } : {}),
        ...(patch.lastMessageAt ? { lastMessageAt: patch.lastMessageAt } : {}),
        ...(patch.unreadCount !== undefined ? { unreadCount: patch.unreadCount } : {}),
      },
    });
    return this.toConversation(row);
  }

  async listConversations(companyId: string, options: ConversationListOptions = {}): Promise<ConversationWithContact[]> {
    const rows = await this.db.waConversation.findMany({
      where: { companyId, ...(options.status ? { status: options.status } : {}) },
      orderBy: [{ lastMessageAt: "desc" }, { createdAt: "desc" }],
      take: Math.min(Math.max(options.limit ?? 50, 1), 200),
      include: { contact: { select: { id: true, waId: true, profileName: true } } },
    });
    return rows.map((row: any) => ({
      ...this.toConversation(row),
      contact: {
        id: row.contact?.id ?? row.contactId,
        waId: row.contact?.waId ?? "",
        profileName: row.contact?.profileName ?? "",
      },
    }));
  }

  // ── messages ──────────────────────────────────────────────────────────────
  async createMessage(input: CreateMessageInput): Promise<WhatsAppMessageRecord> {
    try {
      const row = await this.db.waMessage.create({
        data: {
          companyId: input.companyId,
          accountId: input.accountId,
          conversationId: input.conversationId,
          direction: input.direction,
          waMessageId: input.waMessageId,
          type: input.type ?? "text",
          body: input.body ?? "",
          templateName: input.templateName ?? null,
          templateLanguage: input.templateLanguage ?? null,
          templateParams: (input.templateParams ?? undefined) as never,
          mediaId: input.mediaId ?? null,
          mediaMimeType: input.mediaMimeType ?? null,
          status: input.status ?? (input.direction === "inbound" ? "received" : "queued"),
          errorCode: input.errorCode ?? null,
          errorMessage: input.errorMessage ?? null,
          sentByUserId: input.sentByUserId ?? null,
          botHandled: input.botHandled === true,
          occurredAt: input.occurredAt ?? new Date(),
        },
      });
      return this.toMessage(row);
    } catch (error) {
      // Unique (accountId, waMessageId) — a duplicate delivery loses the race.
      const existing = await this.findMessageByWaId(input.accountId, input.waMessageId);
      if (existing) return existing;
      throw error;
    }
  }

  async findMessageByWaId(accountId: string, waMessageId: string): Promise<WhatsAppMessageRecord | null> {
    const row = await this.db.waMessage.findFirst({ where: { accountId, waMessageId } });
    return row ? this.toMessage(row) : null;
  }

  async updateMessageStatus(
    accountId: string,
    waMessageId: string,
    status: string,
    error?: { code?: string; message?: string },
  ): Promise<boolean> {
    const result = await this.db.waMessage.updateMany({
      where: { accountId, waMessageId },
      data: {
        status,
        ...(error?.code ? { errorCode: error.code } : {}),
        ...(error?.message ? { errorMessage: error.message } : {}),
      },
    });
    return result.count > 0;
  }

  async setMessageBotHandled(messageId: string, handled: boolean): Promise<void> {
    await this.db.waMessage.updateMany({ where: { id: messageId }, data: { botHandled: handled } });
  }

  async listMessages(
    companyId: string,
    conversationId: string,
    options: MessageListOptions = {},
  ): Promise<WhatsAppMessageRecord[]> {
    const rows = await this.db.waMessage.findMany({
      where: {
        companyId,
        conversationId,
        ...(options.before ? { createdAt: { lt: options.before } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(options.limit ?? 50, 1), 200),
    });
    return rows.map((row: any) => this.toMessage(row));
  }

  // ── templates ─────────────────────────────────────────────────────────────
  async getTemplateStatus(accountId: string, name: string, language: string): Promise<string | null> {
    const row = await this.db.waTemplate.findFirst({ where: { accountId, name, language } });
    return row ? (row.status as string) : null;
  }

  async upsertTemplate(input: {
    companyId: string;
    accountId: string;
    name: string;
    language: string;
    category?: string;
    status: string;
    rejectionReason?: string | null;
    components?: unknown;
  }): Promise<void> {
    await this.db.waTemplate.upsert({
      where: { accountId_name_language: { accountId: input.accountId, name: input.name, language: input.language } },
      create: {
        companyId: input.companyId,
        accountId: input.accountId,
        name: input.name,
        language: input.language,
        category: input.category ?? "UTILITY",
        status: input.status,
        rejectionReason: input.rejectionReason ?? null,
        components: (input.components ?? undefined) as never,
        lastSyncedAt: new Date(),
      },
      update: {
        status: input.status,
        category: input.category ?? "UTILITY",
        rejectionReason: input.rejectionReason ?? null,
        components: (input.components ?? undefined) as never,
        lastSyncedAt: new Date(),
      },
    });
  }

  // ── jobs ──────────────────────────────────────────────────────────────────
  async createJob(input: CreateJobInput): Promise<WhatsAppJobRecord> {
    if (input.dedupeKey) {
      const existing = await this.findJobByDedupeKey(input.dedupeKey);
      if (existing) return existing;
    }
    try {
      const row = await this.db.waJob.create({
        data: {
          companyId: input.companyId,
          accountId: input.accountId ?? null,
          kind: input.kind,
          payload: input.payload as never,
          status: "pending",
          runAt: input.runAt ?? new Date(),
          maxAttempts: input.maxAttempts ?? 5,
          dedupeKey: input.dedupeKey ?? null,
        },
      });
      return this.toJob(row);
    } catch (error) {
      if (input.dedupeKey) {
        const existing = await this.findJobByDedupeKey(input.dedupeKey);
        if (existing) return existing;
      }
      throw error;
    }
  }

  async findJobByDedupeKey(dedupeKey: string): Promise<WhatsAppJobRecord | null> {
    const row = await this.db.waJob.findFirst({ where: { dedupeKey } });
    return row ? this.toJob(row) : null;
  }

  async claimNextDueJob(workerId: string, now: Date): Promise<WhatsAppJobRecord | null> {
    const candidate = await this.db.waJob.findFirst({
      where: { status: "pending", runAt: { lte: now } },
      orderBy: { runAt: "asc" },
    });
    if (!candidate) return null;

    const claimed = await this.db.waJob.updateMany({
      where: { id: candidate.id, status: "pending" },
      data: {
        status: "processing",
        lockedAt: now,
        lockedBy: workerId,
        attempts: { increment: 1 },
      },
    });
    if (claimed.count === 0) return null;

    return this.toJob({
      ...candidate,
      status: "processing",
      attempts: (candidate.attempts ?? 0) + 1,
      lockedAt: now,
      lockedBy: workerId,
    });
  }

  async completeJob(jobId: string): Promise<void> {
    await this.db.waJob.updateMany({
      where: { id: jobId },
      data: { status: "done", lockedAt: null, lockedBy: null, lastError: null },
    });
  }

  async rescheduleJob(jobId: string, runAt: Date, lastError: string): Promise<void> {
    await this.db.waJob.updateMany({
      where: { id: jobId },
      data: { status: "pending", runAt, lockedAt: null, lockedBy: null, lastError },
    });
  }

  async deadLetterJob(jobId: string, lastError: string): Promise<void> {
    await this.db.waJob.updateMany({
      where: { id: jobId },
      data: { status: "dead", lockedAt: null, lockedBy: null, lastError },
    });
  }

  async reclaimStuckJobs(lockedBefore: Date): Promise<number> {
    const result = await this.db.waJob.updateMany({
      where: { status: "processing", lockedAt: { lt: lockedBefore } },
      data: { status: "pending", lockedAt: null, lockedBy: null },
    });
    return result.count;
  }

  async countJobs(companyId: string, status?: string): Promise<number> {
    return this.db.waJob.count({ where: { companyId, ...(status ? { status } : {}) } });
  }

  // ── webhook log ───────────────────────────────────────────────────────────
  async recordWebhookEvent(input: {
    accountId?: string | null;
    companyId?: string | null;
    eventType?: string;
    waMessageId?: string | null;
    signatureValid: boolean;
    payload: unknown;
    error?: string | null;
  }): Promise<string> {
    const row = await this.db.waWebhookEvent.create({
      data: {
        accountId: input.accountId ?? null,
        companyId: input.companyId ?? null,
        eventType: input.eventType ?? "message",
        waMessageId: input.waMessageId ?? null,
        signatureValid: input.signatureValid,
        payload: (input.payload ?? {}) as never,
        error: input.error ?? null,
      },
    });
    return row.id as string;
  }

  async markWebhookEventProcessed(eventId: string, error?: string | null): Promise<void> {
    await this.db.waWebhookEvent.updateMany({
      where: { id: eventId },
      data: { processedAt: new Date(), error: error ?? null },
    });
  }

  // ── tenant context ────────────────────────────────────────────────────────
  async getCompanyTimezone(companyId: string): Promise<string> {
    try {
      const company = await this.prisma.company.findUnique({
        where: { id: companyId },
        select: { timezone: true },
      });
      return company?.timezone || "Asia/Riyadh";
    } catch (error) {
      this.logger.warn(`Timezone lookup failed for ${companyId}: ${error instanceof Error ? error.message : String(error)}`);
      return "Asia/Riyadh";
    }
  }
}
