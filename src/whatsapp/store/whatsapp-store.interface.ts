import type {
  WhatsAppAccountRecord,
  WhatsAppContactRecord,
  WhatsAppConversationRecord,
  WhatsAppJobRecord,
  WhatsAppMessageRecord,
} from "../whatsapp.types.js";

export interface CreateAccountInput {
  companyId: string;
  provider?: string;
  phoneNumberId: string;
  displayPhone?: string;
  wabaId?: string;
  settings?: Record<string, unknown>;
}

export interface CreateMessageInput {
  companyId: string;
  accountId: string;
  conversationId: string;
  direction: "inbound" | "outbound";
  waMessageId: string;
  type?: string;
  body?: string;
  templateName?: string;
  templateLanguage?: string;
  templateParams?: unknown;
  mediaId?: string;
  mediaMimeType?: string;
  status?: string;
  errorCode?: string;
  errorMessage?: string;
  sentByUserId?: string;
  botHandled?: boolean;
  occurredAt?: Date;
}

export interface CreateJobInput {
  companyId: string;
  accountId?: string | null;
  kind: string;
  payload: Record<string, unknown>;
  runAt?: Date;
  maxAttempts?: number;
  dedupeKey?: string | null;
}

export interface ConversationListOptions {
  status?: string;
  limit?: number;
}

export interface MessageListOptions {
  limit?: number;
  before?: Date;
}

export interface ConversationWithContact extends WhatsAppConversationRecord {
  contact: Pick<WhatsAppContactRecord, "id" | "waId" | "profileName">;
}

/**
 * Persistence port for the WhatsApp slice. Every query is company-scoped: a
 * method that takes `companyId` always filters on it, so a wrong id can never
 * read another tenant's inbox.
 */
export interface WhatsAppStore {
  // accounts
  findAccountByPhoneNumberId(phoneNumberId: string): Promise<WhatsAppAccountRecord | null>;
  getAccount(companyId: string, accountId: string): Promise<WhatsAppAccountRecord | null>;
  listAccounts(companyId: string): Promise<WhatsAppAccountRecord[]>;
  createAccount(input: CreateAccountInput): Promise<WhatsAppAccountRecord>;
  updateAccountStatus(companyId: string, accountId: string, status: string): Promise<WhatsAppAccountRecord | null>;

  // contacts
  upsertContact(input: {
    companyId: string;
    accountId: string;
    waId: string;
    profileName?: string;
    lastInboundAt?: Date;
  }): Promise<WhatsAppContactRecord>;
  setContactBlocked(companyId: string, contactId: string, blocked: boolean): Promise<void>;
  getContact(companyId: string, contactId: string): Promise<WhatsAppContactRecord | null>;
  findContactByWaId(companyId: string, accountId: string, waId: string): Promise<WhatsAppContactRecord | null>;

  // conversations
  getOrCreateConversation(input: {
    companyId: string;
    accountId: string;
    contactId: string;
  }): Promise<WhatsAppConversationRecord>;
  getConversation(companyId: string, conversationId: string): Promise<WhatsAppConversationRecord | null>;
  updateConversation(
    companyId: string,
    conversationId: string,
    patch: {
      status?: string;
      assignedUserId?: string | null;
      lastMessagePreview?: string;
      lastMessageAt?: Date;
      unreadCount?: number;
    },
  ): Promise<WhatsAppConversationRecord | null>;
  listConversations(companyId: string, options?: ConversationListOptions): Promise<ConversationWithContact[]>;

  // messages
  createMessage(input: CreateMessageInput): Promise<WhatsAppMessageRecord>;
  findMessageByWaId(accountId: string, waMessageId: string): Promise<WhatsAppMessageRecord | null>;
  updateMessageStatus(
    accountId: string,
    waMessageId: string,
    status: string,
    error?: { code?: string; message?: string },
  ): Promise<boolean>;
  setMessageBotHandled(messageId: string, handled: boolean): Promise<void>;
  listMessages(companyId: string, conversationId: string, options?: MessageListOptions): Promise<WhatsAppMessageRecord[]>;

  // templates (the approved/unapproved state Meta reports back)
  getTemplateStatus(accountId: string, name: string, language: string): Promise<string | null>;
  upsertTemplate(input: {
    companyId: string;
    accountId: string;
    name: string;
    language: string;
    category?: string;
    status: string;
    rejectionReason?: string | null;
    components?: unknown;
  }): Promise<void>;

  // jobs
  createJob(input: CreateJobInput): Promise<WhatsAppJobRecord>;
  findJobByDedupeKey(dedupeKey: string): Promise<WhatsAppJobRecord | null>;
  claimNextDueJob(workerId: string, now: Date): Promise<WhatsAppJobRecord | null>;
  completeJob(jobId: string): Promise<void>;
  rescheduleJob(jobId: string, runAt: Date, lastError: string): Promise<void>;
  deadLetterJob(jobId: string, lastError: string): Promise<void>;
  reclaimStuckJobs(lockedBefore: Date): Promise<number>;
  countJobs(companyId: string, status?: string): Promise<number>;

  // raw webhook log
  recordWebhookEvent(input: {
    accountId?: string | null;
    companyId?: string | null;
    eventType?: string;
    waMessageId?: string | null;
    signatureValid: boolean;
    payload: unknown;
    error?: string | null;
  }): Promise<string>;
  markWebhookEventProcessed(eventId: string, error?: string | null): Promise<void>;

  // tenant context the bot needs to answer in the company's own clock
  getCompanyTimezone(companyId: string): Promise<string>;
}

export const WHATSAPP_STORE = Symbol("WHATSAPP_STORE");
