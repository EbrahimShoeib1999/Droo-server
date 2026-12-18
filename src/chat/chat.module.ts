import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { ChatController } from "./chat.controller.js";
import { ChatService } from "./chat.service.js";
import { RealtimeGatewayService } from "./realtime-gateway.service.js";

@Module({
  imports: [AuthModule, NotificationsModule, EntitlementsModule],
  controllers: [ChatController],
  providers: [ChatService, RealtimeGatewayService],
  exports: [ChatService, RealtimeGatewayService],
})
export class ChatModule {}
