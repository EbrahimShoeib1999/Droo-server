import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { AutomationController } from "./automation.controller.js";
import { AutomationService } from "./automation.service.js";

@Module({
  imports: [NotificationsModule, EntitlementsModule],
  controllers: [AutomationController],
  providers: [AutomationService],
  exports: [AutomationService],
})
export class AutomationModule {}
