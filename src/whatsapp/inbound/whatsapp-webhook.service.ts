import { Inject, Injectable, Logger } from "@nestjs/common";
import { WhatsAppBotService } from "../bot/whatsapp-bot.service.js";
import { WhatsAppOutboundService } from "../outbound/whatsapp-outbound.service.js";
import { WhatsAppProviderFactory } from "../provider/whatsapp-provider.factory.js";
import { WHATSAPP_STORE, type WhatsAppStore } from "../store/whatsapp-store.interface.js";
import { WHATSAPP_CONFIG, type WhatsAppConfig } from "../whatsapp.config.js";
import { parseWebhookPayload } from "./webhook-payload.js";

export interface WebhookOutcome {
  status: number;
  body: Record<string, unknown>;
}

export interface WebhookRequestContext {
  rawBody?: Buffer | string;
  signatureHeader?: string;
}

/**
 * Inbound webhook: verify → resolve tenant by registered number → dedupe by
 * provider message id → store → let the bot answer inside its boundaries.
 *
 * A webhook is never allowed to fail loudly: Meta retries any non-2xx, which
 * would replay the whole batch. Only an invalid signature is refused (401);
 * every other problem is recorded on `WaWebhookEvent` and acknowledged.
 */
@Injectable()
export class WhatsAppWebhookService {
  private readonly logger = new Logger(WhatsAppWebhookService.name);

  constructor(
    @Inject(WHATSAPP_STORE) private readonly store: WhatsAppStore,
    @Inject(WHATSAPP_CONFIG) private readonly config: WhatsAppConfig,
    private readonly providers: WhatsAppProviderFactory,
    private readonly outbound: WhatsAppOutboundService,
    private readonly bot: WhatsAppBotService,
  ) {}

  verifyChallenge(query: Record<string, unknown>): { ok: boolean; challenge?: string } {
    return this.providers.verifier().verifyChallenge(query);
  }

  private signatureIsValid(payload: unknown, context: WebhookRequestContext): boolean {
    const verifier = this.providers.verifier();
    if (verifier.verifyWebhookSignature(context.rawBody, context.signatureHeader)) return true;

    // Only when the HTTP layer did not capture raw bytes AND the deployment
    // explicitly opted in (never in production) do we fall back to the
    // re-serialised body. It cannot prove authenticity, so it is off by default.
    if (this.config.allowReserializedSignature && !context.rawBody && context.signatureHeader) {
      return verifier.verifyWebhookSignature(JSON.stringify(payload ?? {}), context.signatureHeader);
    }
    return false;
  }

  async handle(payload: unknown, context: WebhookRequestContext): Promise<WebhookOutcome> {
    if (!this.signatureIsValid(payload, context)) {
      await this.store
        .recordWebhookEvent({ signatureValid: false, payload, error: "invalid_signature" })
        .catch((error: unknown) =>
          this.logger.warn(`Could not record rejected webhook: ${error instanceof Error ? error.message : String(error)}`),
        );
      return { status: 401, body: { error: "invalid_signature" } };
    }

    const parsed = parseWebhookPayload(payload);
    let processedMessages = 0;
    let duplicates = 0;
    let processedStatuses = 0;
    let unknownAccounts = 0;

    for (const batch of parsed.batches) {
      const account = await this.store.findAccountByPhoneNumberId(batch.phoneNumberId);
      if (!account || account.status !== "active") {
        unknownAccounts += 1;
        await this.store
          .recordWebhookEvent({
            accountId: account?.id ?? null,
            companyId: account?.companyId ?? null,
            eventType: "message",
            signatureValid: true,
            payload: { phoneNumberId: batch.phoneNumberId, messages: batch.messages.length, statuses: batch.statuses.length },
            error: account ? "account_inactive" : "unknown_account",
          })
          .catch(() => undefined);
        continue;
      }

      for (const status of batch.statuses) {
        const updated = await this.store.updateMessageStatus(account.id, status.waMessageId, status.status, {
          code: status.errorCode,
          message: status.errorMessage,
        });
        if (updated) processedStatuses += 1;
      }

      for (const message of batch.messages) {
        const existing = await this.store.findMessageByWaId(account.id, message.waMessageId);
        if (existing) {
          duplicates += 1;
          continue;
        }
        try {
          await this.handleInboundMessage(account.id, account.companyId, message);
          processedMessages += 1;
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          this.logger.warn(`Inbound ${message.waMessageId} failed: ${reason}`);
          await this.store.recordWebhookEvent({
            accountId: account.id,
            companyId: account.companyId,
            eventType: "message",
            waMessageId: message.waMessageId,
            signatureValid: true,
            payload: message,
            error: reason,
          });
        }
      }
    }

    return {
      status: 200,
      body: {
        received: true,
        messages: processedMessages,
        duplicates,
        statuses: processedStatuses,
        unknownAccounts,
      },
    };
  }

  private async handleInboundMessage(
    accountId: string,
    companyId: string,
    message: {
      waMessageId: string;
      from: string;
      profileName?: string;
      type: string;
      text?: string;
      mediaId?: string;
      mediaMimeType?: string;
      occurredAt: Date;
    },
  ): Promise<void> {
    const account = await this.store.getAccount(companyId, accountId);
    if (!account) throw new Error("account_missing_after_resolution");

    const contact = await this.store.upsertContact({
      companyId,
      accountId,
      waId: message.from,
      profileName: message.profileName,
      lastInboundAt: message.occurredAt,
    });
    const conversation = await this.store.getOrCreateConversation({ companyId, accountId, contactId: contact.id });

    const bodyText = message.text ?? (message.type === "unknown" ? "" : `[${message.type}]`);
    const stored = await this.store.createMessage({
      companyId,
      accountId,
      conversationId: conversation.id,
      direction: "inbound",
      waMessageId: message.waMessageId,
      type: message.type,
      body: bodyText,
      mediaId: message.mediaId,
      mediaMimeType: message.mediaMimeType,
      status: "received",
      occurredAt: message.occurredAt,
    });

    await this.store.updateConversation(companyId, conversation.id, {
      lastMessageAt: message.occurredAt,
      lastMessagePreview: bodyText.slice(0, 140),
      unreadCount: conversation.unreadCount + 1,
    });

    // A blocked contact is stored for the record but never answered.
    if (contact.blockedAt) return;
    if (!message.text) return;

    const reply = await this.bot.handle({ account, contact, text: message.text });
    await this.store.setMessageBotHandled(stored.id, true);

    if (reply.intent === "opt_out") {
      await this.store.setContactBlocked(companyId, contact.id, true);
    }
    if (reply.handoff) {
      await this.store.updateConversation(companyId, conversation.id, { status: "pending_human" });
    }

    await this.outbound.sendText({
      companyId,
      accountId,
      to: message.from,
      body: reply.reply,
      conversationId: conversation.id,
      dedupeKey: `bot:${accountId}:${message.waMessageId}`,
    });
  }
}
