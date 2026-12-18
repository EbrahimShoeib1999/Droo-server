import type {
  WhatsAppOutboundMessage,
  WhatsAppSendResult,
  WhatsAppTemplateMessage,
  WhatsAppTextMessage,
} from "../whatsapp.types.js";

/**
 * The only surface the rest of the slice uses to talk to WhatsApp. Swapping
 * Meta for another BSP (or for the fake in tests) touches nothing else.
 */
export interface WhatsAppProvider {
  readonly kind: "meta" | "fake";
  /** False when the deployment lacks the credentials this provider needs. */
  isConfigured(): boolean;
  sendTemplate(message: WhatsAppTemplateMessage): Promise<WhatsAppSendResult>;
  sendText(message: WhatsAppTextMessage): Promise<WhatsAppSendResult>;
  send(message: WhatsAppOutboundMessage): Promise<WhatsAppSendResult>;
  /** The GET subscription handshake Meta performs once per callback URL. */
  verifyChallenge(query: Record<string, unknown>): { ok: boolean; challenge?: string };
  /** HMAC verification of an inbound POST body. */
  verifyWebhookSignature(rawBody: Buffer | string | undefined, signatureHeader: string | undefined): boolean;
}

export const WHATSAPP_PROVIDER = Symbol("WHATSAPP_PROVIDER");
export const WHATSAPP_PROVIDER_FACTORY = Symbol("WHATSAPP_PROVIDER_FACTORY");
