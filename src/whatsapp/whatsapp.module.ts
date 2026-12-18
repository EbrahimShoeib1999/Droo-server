import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { WhatsAppInboxController } from "./admin/whatsapp-inbox.controller.js";
import { WhatsAppAdminService } from "./admin/whatsapp-admin.service.js";
import { WhatsAppSettingsController } from "./admin/whatsapp-settings.controller.js";
import { PrismaTenantData } from "./bot/prisma-tenant-data.js";
import { TENANT_DATA_PORT } from "./bot/tenant-data.port.js";
import { WhatsAppBotService } from "./bot/whatsapp-bot.service.js";
import { WhatsAppWebhookController } from "./inbound/whatsapp-webhook.controller.js";
import { WhatsAppWebhookService } from "./inbound/whatsapp-webhook.service.js";
import { WhatsAppDispatcherService } from "./outbound/whatsapp-dispatcher.service.js";
import { WhatsAppJobService } from "./outbound/whatsapp-job.service.js";
import { WhatsAppOutboundService } from "./outbound/whatsapp-outbound.service.js";
import { WhatsAppProviderFactory } from "./provider/whatsapp-provider.factory.js";
import { PrismaWhatsAppStore } from "./store/prisma-whatsapp.store.js";
import { WHATSAPP_STORE } from "./store/whatsapp-store.interface.js";
import { WHATSAPP_CONFIG, loadWhatsAppConfig } from "./whatsapp.config.js";

/**
 * WhatsApp (Meta Cloud API) — provider-isolated messaging plus the inbound bot.
 *
 * Everything that talks to Meta goes through `WhatsAppProvider`, so the whole
 * slice runs (and is tested) against `FakeWhatsAppProvider` with no credentials.
 * Missing Meta credentials are reported by `GET /whatsapp/status` and recorded as
 * BLOCKED in docs/PROGRESS-whatsapp.md — they never disable the module.
 */
@Module({
  imports: [EntitlementsModule, AuditModule],
  controllers: [WhatsAppWebhookController, WhatsAppSettingsController, WhatsAppInboxController],
  providers: [
    PrismaService,
    { provide: WHATSAPP_CONFIG, useFactory: () => loadWhatsAppConfig() },
    { provide: WHATSAPP_STORE, useClass: PrismaWhatsAppStore },
    { provide: TENANT_DATA_PORT, useClass: PrismaTenantData },
    WhatsAppProviderFactory,
    WhatsAppJobService,
    WhatsAppOutboundService,
    WhatsAppDispatcherService,
    WhatsAppBotService,
    WhatsAppWebhookService,
    WhatsAppAdminService,
  ],
  exports: [WhatsAppOutboundService, WhatsAppJobService],
})
export class WhatsAppModule {}
