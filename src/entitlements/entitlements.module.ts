import { Module } from "@nestjs/common";
import { PermissionsModule } from "../permissions/permissions.module.js";
import { AuthorizationService } from "../authorization/authorization.service.js";
import { EntitlementService } from "./entitlement.service.js";
import { EntitlementGuard } from "./entitlement.guard.js";
import { ProvisioningService } from "./provisioning.service.js";
import { EntitlementsController } from "./entitlements.controller.js";
import { MeEntitlementsController } from "./me-entitlements.controller.js";
import { SupportContactController } from "./support-contact.controller.js";
import { ModuleCatalogBootstrap } from "./module-catalog.bootstrap.js";
import { SubscriptionRequestsService } from "./subscription-requests.service.js";

@Module({
  imports: [PermissionsModule],
  controllers: [EntitlementsController, MeEntitlementsController, SupportContactController],
  providers: [EntitlementService, EntitlementGuard, ProvisioningService, ModuleCatalogBootstrap, SubscriptionRequestsService, AuthorizationService],
  exports: [EntitlementService, EntitlementGuard, ProvisioningService, SubscriptionRequestsService, AuthorizationService],
})
export class EntitlementsModule {}
