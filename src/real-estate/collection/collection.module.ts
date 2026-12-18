import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { PrismaService } from "../../common/prisma.service.js";
import { EntitlementsModule } from "../../entitlements/entitlements.module.js";
import { NotificationsModule } from "../../notifications/notifications.module.js";
import { CollectionService } from "./collection.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule, NotificationsModule],
  providers: [CollectionService, PrismaService],
  exports: [CollectionService],
})
export class CollectionModule {}
