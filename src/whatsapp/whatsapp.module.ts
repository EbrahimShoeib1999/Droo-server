import { Module } from "@nestjs/common";

/**
 * WhatsApp (Meta Cloud API) — provider-isolated messaging and the inbound bot.
 *
 * Owned by the `slice/whatsapp` agent: it adds providers, controller, service and
 * the job runner here. This file exists so AppModule can import it before the
 * slice lands; the slice owns it from here on.
 */
@Module({})
export class WhatsAppModule {}
