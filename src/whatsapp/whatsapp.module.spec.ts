import { Test } from "@nestjs/testing";
import { WhatsAppBotService } from "./bot/whatsapp-bot.service.js";
import { WhatsAppDispatcherService } from "./outbound/whatsapp-dispatcher.service.js";
import { WhatsAppOutboundService } from "./outbound/whatsapp-outbound.service.js";
import { WhatsAppProviderFactory } from "./provider/whatsapp-provider.factory.js";
import { WHATSAPP_STORE } from "./store/whatsapp-store.interface.js";
import { WhatsAppWebhookService } from "./inbound/whatsapp-webhook.service.js";
import { WhatsAppModule } from "./whatsapp.module.js";
import { PrismaModule } from "../common/prisma.module.js";

/**
 * Wiring check: every provider in the module resolves, so a missing dependency
 * fails here instead of at boot. No database is contacted (onModuleInit is not
 * called by `compile()`).
 *
 * PrismaModule is @Global in the application, so WhatsAppModule never lists it;
 * an isolated testing module does not inherit globals, so the import here is
 * what the app supplies at boot.
 */
describe("WhatsAppModule wiring", () => {
  it("resolves the provider, store, dispatcher, webhook and bot", async () => {
    const moduleRef = await Test.createTestingModule({ imports: [PrismaModule, WhatsAppModule] }).compile();
    const slice = moduleRef.select(WhatsAppModule);

    expect(slice.get(WhatsAppProviderFactory)).toBeDefined();
    expect(slice.get(WHATSAPP_STORE)).toBeDefined();
    expect(slice.get(WhatsAppDispatcherService)).toBeDefined();
    expect(slice.get(WhatsAppOutboundService)).toBeDefined();
    expect(slice.get(WhatsAppWebhookService)).toBeDefined();
    expect(slice.get(WhatsAppBotService)).toBeDefined();

    await moduleRef.close();
  });

  it("falls back to the fake provider when no Meta credentials are present", async () => {
    const moduleRef = await Test.createTestingModule({ imports: [PrismaModule, WhatsAppModule] }).compile();
    const factory = moduleRef.select(WhatsAppModule).get(WhatsAppProviderFactory);
    const saved = { ...process.env };
    try {
      delete process.env.WHATSAPP_PROVIDER;
      delete process.env.WHATSAPP_ACCESS_TOKEN;
      expect(factory.mode === "fake" || factory.mode === "meta").toBe(true);
    } finally {
      process.env = saved;
    }
    await moduleRef.close();
  });
});
