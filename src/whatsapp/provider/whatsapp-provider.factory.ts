import { Inject, Injectable } from "@nestjs/common";
import { FakeWhatsAppProvider } from "./fake-whatsapp.provider.js";
import { MetaWhatsAppProvider } from "./meta-whatsapp.provider.js";
import type { WhatsAppProvider } from "./whatsapp-provider.interface.js";
import { WHATSAPP_CONFIG, isMetaConfigured, type WhatsAppConfig } from "../whatsapp.config.js";

/**
 * One provider instance per business phone number id. The fake is a single
 * shared instance so a test can assert on everything that was sent.
 */
@Injectable()
export class WhatsAppProviderFactory {
  private readonly fake: FakeWhatsAppProvider;
  private readonly metaByPhoneNumberId = new Map<string, WhatsAppProvider>();

  constructor(@Inject(WHATSAPP_CONFIG) private readonly config: WhatsAppConfig) {
    this.fake = new FakeWhatsAppProvider(config);
  }

  get mode(): "meta" | "fake" {
    return this.config.provider;
  }

  /** The shared fake — exposed so tests and the settings screen can inspect it. */
  get fakeProvider(): FakeWhatsAppProvider {
    return this.fake;
  }

  forAccount(account?: { phoneNumberId?: string | null } | null): WhatsAppProvider {
    if (this.config.provider === "fake") return this.fake;
    const phoneNumberId = account?.phoneNumberId ?? this.config.defaultPhoneNumberId;
    if (!phoneNumberId) {
      // No routing key: return an unconfigured Meta provider so the job fails
      // with a clear "not configured" result instead of throwing at construction.
      return new MetaWhatsAppProvider(this.config, undefined);
    }
    const existing = this.metaByPhoneNumberId.get(phoneNumberId);
    if (existing) return existing;
    const provider = new MetaWhatsAppProvider(this.config, phoneNumberId);
    this.metaByPhoneNumberId.set(phoneNumberId, provider);
    return provider;
  }

  /** Signature/challenge checks are app-wide, not per number. */
  verifier(): WhatsAppProvider {
    return this.forAccount(null);
  }

  isLive(): boolean {
    return this.config.provider === "meta" && isMetaConfigured(this.config);
  }
}
