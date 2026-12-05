import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { EntitlementService } from "./entitlement.service.js";
import { REQUIRE_MODULE_KEY } from "./require-module.decorator.js";

@Injectable()
export class EntitlementGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly entitlements: EntitlementService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const moduleKey = this.reflector.getAllAndOverride<string>(REQUIRE_MODULE_KEY, [context.getHandler(), context.getClass()]);
    if (!moduleKey) return true;
    const req = context.switchToHttp().getRequest();
    const user = req.user;
    const companyId = user?.companyId;
    if (!companyId) return false;
    return this.entitlements.hasModuleAccess(companyId, moduleKey);
  }
}
