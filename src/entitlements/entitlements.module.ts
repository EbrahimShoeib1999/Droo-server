import { Module } from "@nestjs/common";
import { PermissionsModule } from "../permissions/permissions.module.js";
import { EntitlementService } from "./entitlement.service.js";
import { EntitlementGuard } from "./entitlement.guard.js";
import { ProvisioningService } from "./provisioning.service.js";
import { EntitlementsController } from "./entitlements.controller.js";
import { MeEntitlementsController } from "./me-entitlements.controller.js";
import { SupportContactController } from "./support-contact.controller.js";
import { ModuleCatalogBootstrap } from "./module-catalog.bootstrap.js";

@Module({
  imports: [PermissionsModule],
  controllers: [EntitlementsController, MeEntitlementsController, SupportContactController],
  providers: [EntitlementService, EntitlementGuard, ProvisioningService, ModuleCatalogBootstrap],
  exports: [EntitlementService, EntitlementGuard, ProvisioningService],
})
export class EntitlementsModule {}
