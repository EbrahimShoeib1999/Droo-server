import { Logger } from "@nestjs/common";
import { safeEqual, verifySignature } from "../signature.js";
import type { WhatsAppConfig } from "../whatsapp.config.js";
import {
  isTemplateMessage,
  type WhatsAppFailureKind,
  type WhatsAppOutboundMessage,
  type WhatsAppSendResult,
  type WhatsAppTemplateMessage,
  type WhatsAppTextMessage,
} from "../whatsapp.types.js";
import type { WhatsAppProvider } from "./whatsapp-provider.interface.js";

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text?: () => Promise<string>;
}>;

/**
 * Meta Cloud API adapter (Graph `/{version}/{phone-number-id}/messages`).
 *
 * Template failures and throttling are classified so the job runner can tell a
 * transient outage (retry with backoff) from a rejected template (fall back to
 * another approved template) and from a permanent recipient error (dead-letter).
 */
export class MetaWhatsAppProvider implements WhatsAppProvider {
  readonly kind = "meta" as const;
  private readonly logger = new Logger(MetaWhatsAppProvider.name);

  constructor(
    private readonly config: WhatsAppConfig,
    private readonly phoneNumberId: string | undefined,
    private readonly fetchImpl: FetchLike = ((globalThis as unknown as { fetch: FetchLike }).fetch),
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.accessToken && this.phoneNumberId);
  }

  async send(message: WhatsAppOutboundMessage): Promise<WhatsAppSendResult> {
    return isTemplateMessage(message) ? this.sendTemplate(message) : this.sendText(message);
  }

  async sendTemplate(message: WhatsAppTemplateMessage): Promise<WhatsAppSendResult> {
    const components = message.params.length
      ? [
          {
            type: "body",
            parameters: message.params.map((text) => ({ type: "text", text })),
          },
        ]
      : undefined;

    return this.post({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: message.to,
      type: "template",
      template: {
        name: message.templateName,
        language: { code: message.language },
        ...(components ? { components } : {}),
      },
    });
  }

  async sendText(message: WhatsAppTextMessage): Promise<WhatsAppSendResult> {
    return this.post({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: message.to,
      type: "text",
      text: { body: message.body, preview_url: message.previewUrl === true },
    });
  }

  verifyChallenge(query: Record<string, unknown>): { ok: boolean; challenge?: string } {
    const mode = typeof query["hub.mode"] === "string" ? (query["hub.mode"] as string) : undefined;
    const token = typeof query["hub.verify_token"] === "string" ? (query["hub.verify_token"] as string) : undefined;
    const challenge = typeof query["hub.challenge"] === "string" ? (query["hub.challenge"] as string) : undefined;
    if (mode !== "subscribe") return { ok: false };
    if (!safeEqual(token, this.config.verifyToken)) return { ok: false };
    return { ok: true, challenge };
  }

  verifyWebhookSignature(rawBody: Buffer | string | undefined, signatureHeader: string | undefined): boolean {
    return verifySignature(rawBody, signatureHeader, this.config.appSecret);
  }

  private async post(payload: Record<string, unknown>): Promise<WhatsAppSendResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        errorCode: "provider_not_configured",
        errorMessage: "WhatsApp Cloud API credentials are not configured (BLOCKED: Meta Business credentials).",
        failureKind: "retryable",
      };
    }

    const url = `${this.config.apiBase.replace(/\/+$/, "")}/${this.config.graphVersion}/${this.phoneNumberId}/messages`;
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Cloud API request failed: ${message}`);
      return { ok: false, errorCode: "network_error", errorMessage: message, failureKind: "retryable" };
    }

    const body = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { code?: number; message?: string; type?: string; error_subcode?: number };
    };

    if (response.ok) {
      const providerMessageId = body.messages?.[0]?.id;
      if (!providerMessageId) {
        return {
          ok: false,
          errorCode: "missing_message_id",
          errorMessage: "Cloud API accepted the request but returned no message id",
          failureKind: "retryable",
        };
      }
      return { ok: true, providerMessageId };
    }

    const code = body.error?.code;
    return {
      ok: false,
      errorCode: code !== undefined ? String(code) : `http_${response.status}`,
      errorMessage: body.error?.message ?? `Cloud API responded ${response.status}`,
      failureKind: classifyFailure(response.status, code),
    };
  }
}

const RETRYABLE_CODES = new Set<number>([
  1, // unknown API error, Meta asks for a retry
  2, // service temporarily unavailable
  4, // rate limit hit
  80007, // rate limit issues
  130429, // cloud API throughput limit
  131048, // spam rate limit
  131056, // pair rate limit
  133016, // registration/throughput
]);

const TEMPLATE_CODES = new Set<number>([
  132000, // parameter count mismatch
  132001, // template does not exist in the language
  132005, // translated text too long
  132007, // template is paused / in review
  132012, // parameter format mismatch
  132015, // template paused
  132016, // template disabled
  132068, // flow blocked
  132069, // flow throttled
]);

export function classifyFailure(httpStatus: number, code?: number): WhatsAppFailureKind {
  if (code !== undefined) {
    if (TEMPLATE_CODES.has(code)) return "template_rejected";
    if (RETRYABLE_CODES.has(code)) return "retryable";
  }
  if (httpStatus === 429 || httpStatus >= 500) return "retryable";
  return "permanent";
}
