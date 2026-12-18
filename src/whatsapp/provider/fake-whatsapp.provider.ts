import { safeEqual, verifySignature } from "../signature.js";
import type { WhatsAppConfig } from "../whatsapp.config.js";
import {
  isTemplateMessage,
  type WhatsAppOutboundMessage,
  type WhatsAppSendResult,
  type WhatsAppTemplateMessage,
  type WhatsAppTextMessage,
} from "../whatsapp.types.js";
import type { WhatsAppProvider } from "./whatsapp-provider.interface.js";

export interface FakeSentMessage {
  kind: "template" | "text";
  to: string;
  templateName?: string;
  language?: string;
  params?: string[];
  body?: string;
  providerMessageId: string;
  at: Date;
}

/**
 * In-process provider used by every test and by any deployment without Meta
 * credentials. It records what would have been sent and can be scripted to
 * fail, reject a template or throw a network error.
 */
export class FakeWhatsAppProvider implements WhatsAppProvider {
  readonly kind = "fake" as const;
  readonly sent: FakeSentMessage[] = [];
  private scripted: WhatsAppSendResult[] = [];
  private rejectedTemplates = new Set<string>();
  private counter = 0;

  constructor(private readonly config: Partial<WhatsAppConfig> = {}) {}

  isConfigured(): boolean {
    return true;
  }

  /** Queue the next results (consumed in order before the default success). */
  queueResults(...results: WhatsAppSendResult[]): void {
    this.scripted.push(...results);
  }

  /** Every send of this template name is rejected as an unapproved template. */
  rejectTemplate(name: string): void {
    this.rejectedTemplates.add(name);
  }

  reset(): void {
    this.sent.length = 0;
    this.scripted = [];
    this.rejectedTemplates.clear();
    this.counter = 0;
  }

  async send(message: WhatsAppOutboundMessage): Promise<WhatsAppSendResult> {
    return isTemplateMessage(message) ? this.sendTemplate(message) : this.sendText(message);
  }

  async sendTemplate(message: WhatsAppTemplateMessage): Promise<WhatsAppSendResult> {
    const scripted = this.scripted.shift();
    if (scripted) return scripted;

    if (this.rejectedTemplates.has(message.templateName)) {
      return {
        ok: false,
        errorCode: "132001",
        errorMessage: `Template ${message.templateName} does not exist or is not approved`,
        failureKind: "template_rejected",
      };
    }

    const providerMessageId = `wamid.FAKE.${++this.counter}`;
    this.sent.push({
      kind: "template",
      to: message.to,
      templateName: message.templateName,
      language: message.language,
      params: [...message.params],
      providerMessageId,
      at: new Date(),
    });
    return { ok: true, providerMessageId };
  }

  async sendText(message: WhatsAppTextMessage): Promise<WhatsAppSendResult> {
    const scripted = this.scripted.shift();
    if (scripted) return scripted;

    const providerMessageId = `wamid.FAKE.${++this.counter}`;
    this.sent.push({
      kind: "text",
      to: message.to,
      body: message.body,
      providerMessageId,
      at: new Date(),
    });
    return { ok: true, providerMessageId };
  }

  verifyChallenge(query: Record<string, unknown>): { ok: boolean; challenge?: string } {
    const mode = typeof query["hub.mode"] === "string" ? (query["hub.mode"] as string) : undefined;
    const token = typeof query["hub.verify_token"] === "string" ? (query["hub.verify_token"] as string) : undefined;
    const challenge = typeof query["hub.challenge"] === "string" ? (query["hub.challenge"] as string) : undefined;
    if (mode !== "subscribe") return { ok: false };
    if (!this.config.verifyToken) return { ok: true, challenge };
    if (!safeEqual(token, this.config.verifyToken)) return { ok: false };
    return { ok: true, challenge };
  }

  verifyWebhookSignature(rawBody: Buffer | string | undefined, signatureHeader: string | undefined): boolean {
    if (!this.config.appSecret) return signatureHeader === "fake";
    return verifySignature(rawBody, signatureHeader, this.config.appSecret);
  }
}
