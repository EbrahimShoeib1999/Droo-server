import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementService } from "./entitlement.service.js";
import { EntitlementGuard } from "./entitlement.guard.js";

@Module({
  providers: [PrismaService, EntitlementService, EntitlementGuard],
  exports: [EntitlementService, EntitlementGuard],
})
export class EntitlementsModule {}
