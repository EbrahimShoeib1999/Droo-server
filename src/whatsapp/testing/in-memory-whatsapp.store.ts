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
} from "../store/whatsapp-store.interface.js";

/**
 * In-memory WhatsAppStore used by the slice's tests. It keeps the same
 * company-scoping rules as the Prisma implementation, so a test that would leak
 * across tenants fails here too.
 */
export class InMemoryWhatsAppStore implements WhatsAppStore {
  accounts: WhatsAppAccountRecord[] = [];
  contacts: WhatsAppContactRecord[] = [];
  conversations: WhatsAppConversationRecord[] = [];
  messages: WhatsAppMessageRecord[] = [];
  templates: Array<{ companyId: string; accountId: string; name: string; language: string; status: string }> = [];
  jobs: WhatsAppJobRecord[] = [];
  webhookEvents: Array<Record<string, unknown> & { id: string; processedAt?: Date | null }> = [];
  timezones = new Map<string, string>();

  private seq = 0;
  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  // ── accounts ──
  async findAccountByPhoneNumberId(phoneNumberId: string): Promise<WhatsAppAccountRecord | null> {
    return this.accounts.find((account) => account.phoneNumberId === phoneNumberId) ?? null;
  }

  async getAccount(companyId: string, accountId: string): Promise<WhatsAppAccountRecord | null> {
    return this.accounts.find((account) => account.id === accountId && account.companyId === companyId) ?? null;
  }

  async listAccounts(companyId: string): Promise<WhatsAppAccountRecord[]> {
    return this.accounts.filter((account) => account.companyId === companyId);
  }

  async createAccount(input: CreateAccountInput): Promise<WhatsAppAccountRecord> {
    const account: WhatsAppAccountRecord = {
      id: this.nextId("acct"),
      companyId: input.companyId,
      provider: input.provider ?? "meta",
      phoneNumberId: input.phoneNumberId,
      displayPhone: input.displayPhone ?? "",
      wabaId: input.wabaId ?? null,
      status: "active",
      settings: input.settings,
    };
    this.accounts.push(account);
    return account;
  }

  async updateAccountStatus(companyId: string, accountId: string, status: string): Promise<WhatsAppAccountRecord | null> {
    const account = await this.getAccount(companyId, accountId);
    if (!account) return null;
    account.status = status;
    return account;
  }

  // ── contacts ──
  async upsertContact(input: {
    companyId: string;
    accountId: string;
    waId: string;
    profileName?: string;
    lastInboundAt?: Date;
  }): Promise<WhatsAppContactRecord> {
    const existing = this.contacts.find(
      (contact) => contact.accountId === input.accountId && contact.waId === input.waId,
    );
    if (existing) {
      if (input.profileName) existing.profileName = input.profileName;
      if (input.lastInboundAt) existing.lastInboundAt = input.lastInboundAt;
      return existing;
    }
    const contact: WhatsAppContactRecord = {
      id: this.nextId("contact"),
      companyId: input.companyId,
      accountId: input.accountId,
      waId: input.waId,
      profileName: input.profileName ?? "",
      blockedAt: null,
      lastInboundAt: input.lastInboundAt ?? null,
    };
    this.contacts.push(contact);
    return contact;
  }

  async setContactBlocked(companyId: string, contactId: string, blocked: boolean): Promise<void> {
    const contact = this.contacts.find((entry) => entry.id === contactId && entry.companyId === companyId);
    if (contact) contact.blockedAt = blocked ? new Date() : null;
  }

  async getContact(companyId: string, contactId: string): Promise<WhatsAppContactRecord | null> {
    return this.contacts.find((entry) => entry.id === contactId && entry.companyId === companyId) ?? null;
  }

  async findContactByWaId(companyId: string, accountId: string, waId: string): Promise<WhatsAppContactRecord | null> {
    return (
      this.contacts.find(
        (entry) => entry.companyId === companyId && entry.accountId === accountId && entry.waId === waId,
      ) ?? null
    );
  }

  // ── conversations ──
  async getOrCreateConversation(input: {
    companyId: string;
    accountId: string;
    contactId: string;
  }): Promise<WhatsAppConversationRecord> {
    const existing = this.conversations.find(
      (conversation) =>
        conversation.accountId === input.accountId &&
        conversation.contactId === input.contactId &&
        conversation.companyId === input.companyId,
    );
    if (existing) return existing;
    const conversation: WhatsAppConversationRecord = {
      id: this.nextId("conv"),
      companyId: input.companyId,
      accountId: input.accountId,
      contactId: input.contactId,
      status: "open",
      assignedUserId: null,
      lastMessageAt: null,
      unreadCount: 0,
    };
    this.conversations.push(conversation);
    return conversation;
  }

  async getConversation(companyId: string, conversationId: string): Promise<WhatsAppConversationRecord | null> {
    return (
      this.conversations.find(
        (conversation) => conversation.id === conversationId && conversation.companyId === companyId,
      ) ?? null
    );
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
    const conversation = await this.getConversation(companyId, conversationId);
    if (!conversation) return null;
    if (patch.status !== undefined) conversation.status = patch.status;
    if (patch.assignedUserId !== undefined) conversation.assignedUserId = patch.assignedUserId;
    if (patch.lastMessageAt !== undefined) conversation.lastMessageAt = patch.lastMessageAt;
    if (patch.unreadCount !== undefined) conversation.unreadCount = patch.unreadCount;
    return conversation;
  }

  async listConversations(companyId: string, options: ConversationListOptions = {}): Promise<ConversationWithContact[]> {
    return this.conversations
      .filter(
        (conversation) =>
          conversation.companyId === companyId && (!options.status || conversation.status === options.status),
      )
      .slice(0, options.limit ?? 50)
      .map((conversation) => {
        const contact = this.contacts.find((entry) => entry.id === conversation.contactId);
        return {
          ...conversation,
          contact: {
            id: contact?.id ?? conversation.contactId,
            waId: contact?.waId ?? "",
            profileName: contact?.profileName ?? "",
          },
        };
      });
  }

  // ── messages ──
  async createMessage(input: CreateMessageInput): Promise<WhatsAppMessageRecord> {
    const duplicate = this.messages.find(
      (message) => message.accountId === input.accountId && message.waMessageId === input.waMessageId,
    );
    if (duplicate) return duplicate;
    const message: WhatsAppMessageRecord = {
      id: this.nextId("msg"),
      companyId: input.companyId,
      accountId: input.accountId,
      conversationId: input.conversationId,
      direction: input.direction,
      waMessageId: input.waMessageId,
      type: input.type ?? "text",
      body: input.body ?? "",
      status: input.status ?? (input.direction === "inbound" ? "received" : "queued"),
      botHandled: input.botHandled === true,
      occurredAt: input.occurredAt ?? new Date(),
    };
    this.messages.push(message);
    return message;
  }

  async findMessageByWaId(accountId: string, waMessageId: string): Promise<WhatsAppMessageRecord | null> {
    return (
      this.messages.find((message) => message.accountId === accountId && message.waMessageId === waMessageId) ?? null
    );
  }

  async updateMessageStatus(
    accountId: string,
    waMessageId: string,
    status: string,
    error?: { code?: string; message?: string },
  ): Promise<boolean> {
    const message = this.messages.find(
      (entry) => entry.accountId === accountId && entry.waMessageId === waMessageId,
    );
    if (!message) return false;
    message.status = status;
    if (error?.code) (message as unknown as Record<string, unknown>).errorCode = error.code;
    if (error?.message) (message as unknown as Record<string, unknown>).errorMessage = error.message;
    return true;
  }

  async setMessageBotHandled(messageId: string, handled: boolean): Promise<void> {
    const message = this.messages.find((entry) => entry.id === messageId);
    if (message) message.botHandled = handled;
  }

  async listMessages(
    companyId: string,
    conversationId: string,
    options: MessageListOptions = {},
  ): Promise<WhatsAppMessageRecord[]> {
    return this.messages
      .filter((message) => message.companyId === companyId && message.conversationId === conversationId)
      .slice(0, options.limit ?? 50);
  }

  // ── templates ──
  async getTemplateStatus(accountId: string, name: string, language: string): Promise<string | null> {
    const row = this.templates.find(
      (template) => template.accountId === accountId && template.name === name && template.language === language,
    );
    return row ? row.status : null;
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
    const row = this.templates.find(
      (template) =>
        template.accountId === input.accountId &&
        template.name === input.name &&
        template.language === input.language,
    );
    if (row) {
      row.status = input.status;
      return;
    }
    this.templates.push({
      companyId: input.companyId,
      accountId: input.accountId,
      name: input.name,
      language: input.language,
      status: input.status,
    });
  }

  // ── jobs ──
  async createJob(input: CreateJobInput): Promise<WhatsAppJobRecord> {
    if (input.dedupeKey) {
      const existing = await this.findJobByDedupeKey(input.dedupeKey);
      if (existing) return existing;
    }
    const job: WhatsAppJobRecord = {
      id: this.nextId("job"),
      companyId: input.companyId,
      accountId: input.accountId ?? null,
      kind: input.kind,
      payload: input.payload,
      status: "pending",
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 5,
      runAt: input.runAt ?? new Date(),
      lockedAt: null,
      lockedBy: null,
      lastError: null,
      dedupeKey: input.dedupeKey ?? null,
    };
    this.jobs.push(job);
    return job;
  }

  async findJobByDedupeKey(dedupeKey: string): Promise<WhatsAppJobRecord | null> {
    return this.jobs.find((job) => job.dedupeKey === dedupeKey) ?? null;
  }

  async claimNextDueJob(workerId: string, now: Date): Promise<WhatsAppJobRecord | null> {
    const candidate = this.jobs.find((job) => job.status === "pending" && job.runAt.getTime() <= now.getTime());
    if (!candidate) return null;
    candidate.status = "processing";
    candidate.attempts += 1;
    candidate.lockedAt = now;
    candidate.lockedBy = workerId;
    return candidate;
  }

  async completeJob(jobId: string): Promise<void> {
    const job = this.jobs.find((entry) => entry.id === jobId);
    if (job) {
      job.status = "done";
      job.lockedAt = null;
      job.lockedBy = null;
      job.lastError = null;
    }
  }

  async rescheduleJob(jobId: string, runAt: Date, lastError: string): Promise<void> {
    const job = this.jobs.find((entry) => entry.id === jobId);
    if (job) {
      job.status = "pending";
      job.runAt = runAt;
      job.lockedAt = null;
      job.lockedBy = null;
      job.lastError = lastError;
    }
  }

  async deadLetterJob(jobId: string, lastError: string): Promise<void> {
    const job = this.jobs.find((entry) => entry.id === jobId);
    if (job) {
      job.status = "dead";
      job.lockedAt = null;
      job.lockedBy = null;
      job.lastError = lastError;
    }
  }

  async reclaimStuckJobs(lockedBefore: Date): Promise<number> {
    const stuck = this.jobs.filter(
      (job) => job.status === "processing" && job.lockedAt != null && job.lockedAt < lockedBefore,
    );
    for (const job of stuck) {
      job.status = "pending";
      job.lockedAt = null;
      job.lockedBy = null;
    }
    return stuck.length;
  }

  async countJobs(companyId: string, status?: string): Promise<number> {
    return this.jobs.filter((job) => job.companyId === companyId && (!status || job.status === status)).length;
  }

  // ── webhook log ──
  async recordWebhookEvent(input: {
    accountId?: string | null;
    companyId?: string | null;
    eventType?: string;
    waMessageId?: string | null;
    signatureValid: boolean;
    payload: unknown;
    error?: string | null;
  }): Promise<string> {
    const id = this.nextId("evt");
    this.webhookEvents.push({ id, ...input, processedAt: null });
    return id;
  }

  async markWebhookEventProcessed(eventId: string, error?: string | null): Promise<void> {
    const event = this.webhookEvents.find((entry) => entry.id === eventId);
    if (event) {
      event.processedAt = new Date();
      if (error) event.error = error;
    }
  }

  // ── tenant context ──
  async getCompanyTimezone(companyId: string): Promise<string> {
    return this.timezones.get(companyId) ?? "Asia/Riyadh";
  }
}
