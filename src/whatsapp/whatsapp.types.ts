/**
 * Domain types for the WhatsApp slice (S9).
 *
 * Nothing here imports Prisma: the provider, template, job, bot and webhook
 * layers are pure TypeScript so they can be tested against the fake provider
 * without a database. Persistence lives behind `WhatsAppStore`.
 */

export type WhatsAppDirection = "inbound" | "outbound";

export type WhatsAppMessageType =
  | "text"
  | "template"
  | "image"
  | "document"
  | "audio"
  | "video"
  | "sticker"
  | "location"
  | "interactive"
  | "unknown";

export type WhatsAppMessageStatus =
  | "received"
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed";

export interface WhatsAppTemplateMessage {
  to: string;
  templateName: string;
  language: string;
  /** Ordered body parameters (`{{1}}`, `{{2}}`, ...). */
  params: string[];
  /** Optional header parameters, when the template has a text header variable. */
  headerParams?: string[];
}

export interface WhatsAppTextMessage {
  to: string;
  body: string;
  previewUrl?: boolean;
}

export type WhatsAppOutboundMessage = WhatsAppTemplateMessage | WhatsAppTextMessage;

export function isTemplateMessage(
  message: WhatsAppOutboundMessage,
): message is WhatsAppTemplateMessage {
  return (message as WhatsAppTemplateMessage).templateName !== undefined;
}

/** Failure classes the dispatcher acts on: retry, fall back to another template, or give up. */
export type WhatsAppFailureKind = "retryable" | "template_rejected" | "permanent";

export interface WhatsAppSendResult {
  ok: boolean;
  providerMessageId?: string;
  errorCode?: string;
  errorMessage?: string;
  failureKind?: WhatsAppFailureKind;
}

export interface WhatsAppInboundMessage {
  /** Provider message id — the idempotency key. */
  waMessageId: string;
  /** Sender WhatsApp id (digits only). */
  from: string;
  profileName?: string;
  type: WhatsAppMessageType;
  text?: string;
  templateName?: string;
  mediaId?: string;
  mediaMimeType?: string;
  occurredAt: Date;
  /** The business phone number id that received the message (tenant routing key). */
  phoneNumberId: string;
  wabaId?: string;
}

export interface WhatsAppStatusUpdate {
  waMessageId: string;
  status: "sent" | "delivered" | "read" | "failed";
  errorCode?: string;
  errorMessage?: string;
  occurredAt: Date;
  phoneNumberId: string;
}

export interface NormalizedWebhookBatch {
  phoneNumberId: string;
  wabaId?: string;
  messages: WhatsAppInboundMessage[];
  statuses: WhatsAppStatusUpdate[];
}

export interface WhatsAppAccountRecord {
  id: string;
  companyId: string;
  provider: string;
  phoneNumberId: string;
  displayPhone: string;
  wabaId?: string | null;
  status: string;
  settings?: unknown;
}

export interface WhatsAppContactRecord {
  id: string;
  companyId: string;
  accountId: string;
  waId: string;
  profileName: string;
  blockedAt?: Date | null;
  lastInboundAt?: Date | null;
}

export interface WhatsAppConversationRecord {
  id: string;
  companyId: string;
  accountId: string;
  contactId: string;
  status: string;
  assignedUserId?: string | null;
  lastMessageAt?: Date | null;
  unreadCount: number;
}

export interface WhatsAppMessageRecord {
  id: string;
  companyId: string;
  accountId: string;
  conversationId: string;
  direction: WhatsAppDirection;
  waMessageId: string;
  type: string;
  body: string;
  status: string;
  botHandled: boolean;
  occurredAt: Date;
}

export type WhatsAppJobKind = "send_template" | "send_text" | "sync_templates";

export interface WhatsAppJobRecord {
  id: string;
  companyId: string;
  accountId?: string | null;
  kind: string;
  payload: Record<string, unknown>;
  status: string;
  attempts: number;
  maxAttempts: number;
  runAt: Date;
  lockedAt?: Date | null;
  lockedBy?: string | null;
  lastError?: string | null;
  dedupeKey?: string | null;
}

/** Digits-only WhatsApp id. Keeps a leading `+` and separators out of the key. */
export function normalizeWaId(raw: string): string {
  let digits = (raw ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  return digits;
}

/** Last 9 digits — how a stored phone is matched to an inbound WhatsApp id. */
export function phoneMatchKey(raw: string): string {
  const digits = normalizeWaId(raw);
  return digits.length > 9 ? digits.slice(-9) : digits;
}

/** Meta sends unix seconds in webhook payloads. */
export function metaTimestampToDate(value: string | number | undefined): Date {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return new Date();
  return new Date(seconds * 1000);
}
