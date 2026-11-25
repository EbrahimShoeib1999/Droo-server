import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { EntitlementService } from "./entitlement.service";
import { EntitlementGuard } from "./entitlement.guard";

@Module({
  providers: [PrismaService, EntitlementService, EntitlementGuard],
  exports: [EntitlementService, EntitlementGuard],
})
export class EntitlementsModule {}
