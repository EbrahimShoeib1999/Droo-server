import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { ChatController } from "./chat.controller.js";
import { ChatService } from "./chat.service.js";
import { RealtimeGatewayService } from "./realtime-gateway.service.js";

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [ChatController],
  providers: [ChatService, RealtimeGatewayService, PrismaService],
  exports: [ChatService, RealtimeGatewayService],
})
export class ChatModule {}
