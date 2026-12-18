import {
  metaTimestampToDate,
  normalizeWaId,
  type NormalizedWebhookBatch,
  type WhatsAppInboundMessage,
  type WhatsAppMessageType,
  type WhatsAppStatusUpdate,
} from "../whatsapp.types.js";

const KNOWN_TYPES = new Set<string>([
  "text",
  "template",
  "image",
  "document",
  "audio",
  "video",
  "sticker",
  "location",
  "interactive",
]);

function asRecord(value: unknown): Record<string, any> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, any>) : null;
}

function normalizeType(raw: unknown): WhatsAppMessageType {
  const type = typeof raw === "string" ? raw : "unknown";
  return (KNOWN_TYPES.has(type) ? type : "unknown") as WhatsAppMessageType;
}

function extractText(message: Record<string, any>): string | undefined {
  if (typeof message.text?.body === "string") return message.text.body;
  if (typeof message.button?.text === "string") return message.button.text;
  if (typeof message.interactive?.button_reply?.title === "string") return message.interactive.button_reply.title;
  if (typeof message.interactive?.list_reply?.title === "string") return message.interactive.list_reply.title;
  return undefined;
}

function extractMedia(message: Record<string, any>): { mediaId?: string; mediaMimeType?: string } {
  for (const key of ["image", "document", "audio", "video", "sticker"]) {
    const media = asRecord(message[key]);
    if (media && typeof media.id === "string") {
      return {
        mediaId: media.id,
        mediaMimeType: typeof media.mime_type === "string" ? media.mime_type : undefined,
      };
    }
  }
  return {};
}

export interface ParsedWebhook {
  batches: NormalizedWebhookBatch[];
  /** Changes that carried no messages/statuses (delivery receipts for other fields, etc.). */
  ignoredChanges: number;
}

/**
 * Parses the Cloud API webhook envelope into per-business-number batches.
 *
 * The tenant key is `metadata.phone_number_id` — a value the caller must match
 * against a registered account. Nothing in the body is treated as a tenant
 * claim: a phone number id that is not registered is dropped, not trusted.
 */
export function parseWebhookPayload(payload: unknown): ParsedWebhook {
  const root = asRecord(payload);
  const batches: NormalizedWebhookBatch[] = [];
  let ignoredChanges = 0;
  const entries = Array.isArray(root?.entry) ? (root?.entry as unknown[]) : [];

  for (const entryRaw of entries) {
    const entry = asRecord(entryRaw);
    if (!entry) continue;
    const wabaId = typeof entry.id === "string" ? entry.id : undefined;
    const changes = Array.isArray(entry.changes) ? (entry.changes as unknown[]) : [];

    for (const changeRaw of changes) {
      const change = asRecord(changeRaw);
      const value = asRecord(change?.value);
      if (!change || change.field !== "messages" || !value) {
        ignoredChanges += 1;
        continue;
      }

      const phoneNumberId = typeof value.metadata?.phone_number_id === "string" ? value.metadata.phone_number_id : "";
      if (!phoneNumberId) {
        ignoredChanges += 1;
        continue;
      }

      const contactNames = new Map<string, string>();
      if (Array.isArray(value.contacts)) {
        for (const contactRaw of value.contacts as unknown[]) {
          const contact = asRecord(contactRaw);
          if (!contact) continue;
          const waId = normalizeWaId(String(contact.wa_id ?? ""));
          const name = typeof contact.profile?.name === "string" ? contact.profile.name : "";
          if (waId) contactNames.set(waId, name);
        }
      }

      const messages: WhatsAppInboundMessage[] = [];
      if (Array.isArray(value.messages)) {
        for (const messageRaw of value.messages as unknown[]) {
          const message = asRecord(messageRaw);
          if (!message) continue;
          const waMessageId = typeof message.id === "string" ? message.id : "";
          const from = normalizeWaId(String(message.from ?? ""));
          if (!waMessageId || !from) continue;
          const media = extractMedia(message);
          messages.push({
            waMessageId,
            from,
            profileName: contactNames.get(from),
            type: normalizeType(message.type),
            text: extractText(message),
            templateName: typeof message.template?.name === "string" ? message.template.name : undefined,
            mediaId: media.mediaId,
            mediaMimeType: media.mediaMimeType,
            occurredAt: metaTimestampToDate(message.timestamp),
            phoneNumberId,
            wabaId,
          });
        }
      }

      const statuses: WhatsAppStatusUpdate[] = [];
      if (Array.isArray(value.statuses)) {
        for (const statusRaw of value.statuses as unknown[]) {
          const status = asRecord(statusRaw);
          if (!status) continue;
          const waMessageId = typeof status.id === "string" ? status.id : "";
          const state = typeof status.status === "string" ? status.status : "";
          if (!waMessageId) continue;
          if (!["sent", "delivered", "read", "failed"].includes(state)) continue;
          const error = Array.isArray(status.errors) ? asRecord(status.errors[0]) : null;
          statuses.push({
            waMessageId,
            status: state as WhatsAppStatusUpdate["status"],
            errorCode: error && error.code !== undefined ? String(error.code) : undefined,
            errorMessage: error && typeof error.title === "string" ? error.title : undefined,
            occurredAt: metaTimestampToDate(status.timestamp),
            phoneNumberId,
          });
        }
      }

      if (messages.length === 0 && statuses.length === 0) {
        ignoredChanges += 1;
        continue;
      }

      batches.push({ phoneNumberId, wabaId, messages, statuses });
    }
  }

  return { batches, ignoredChanges };
}
