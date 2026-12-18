import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { EntitlementService } from "./entitlement.service.js";
import { REQUIRE_MODULE_KEY } from "./require-module.decorator.js";

@Injectable()
export class EntitlementGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const moduleKey = this.reflector.getAllAndOverride<string>(REQUIRE_MODULE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!moduleKey) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user;
    const companyId = user?.companyId;
    if (!companyId) {
      throw new ForbiddenException({
        message: "This endpoint belongs to a tenant module",
        code: "MODULE_DISABLED",
        moduleKey,
        reason: "NO_TENANT",
      });
    }

    // Explain, not just deny: the app needs to tell "module off" apart from
    // "not on your plan", "subscription expired" and "no permission".
    const access = await this.entitlements.explainAccess(companyId, moduleKey);
    if (access.allowed) return true;

    // Arabic-first product: the sentence a person reads is Arabic, the machine
    // code stays English for the client to switch on.
    throw new ForbiddenException({
      message:
        access.reason === "PLAN_NOT_INCLUDED"
          ? "الموديول ده مش ضمن خطة الشركة الحالية. ارفع الخطة عشان تفتحه"
          : access.reason === "COMPANY_DISABLED"
            ? "الموديول ده مقفول للشركة. فعّله من إعدادات الموديولات"
            : "الموديول ده مش متاح للشركة دلوقتي",
      code: "MODULE_DISABLED",
      moduleKey,
      reason: access.reason,
    });
  }
}
