import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { EntitlementService } from "./entitlement.service.js";
import { blockedAccessMessage } from "./subscription-access.js";
import { REQUIRE_MODULE_KEY } from "./require-module.decorator.js";
import { REQUIRE_FEATURE_KEY } from "./require-feature.decorator.js";

/**
 * The one place a request is told what it may not reach, and why.
 *
 * A route declares a module (@RequireModule) or a feature inside a module
 * (@RequireFeature); this guard asks the resolver and turns the answer into a
 * refusal a client can switch on. Hiding a button is not enforcement: a direct
 * call to the endpoint has to hit this.
 */
@Injectable()
export class EntitlementGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const moduleKey = this.reflector.getAllAndOverride<string>(REQUIRE_MODULE_KEY, targets);
    const featureKey = this.reflector.getAllAndOverride<string>(REQUIRE_FEATURE_KEY, targets);
    if (!moduleKey && !featureKey) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user;
    const companyId = user?.companyId;
    if (!companyId) {
      throw new ForbiddenException({
        message: "This endpoint belongs to a tenant module",
        code: "MODULE_DISABLED",
        moduleKey: moduleKey ?? null,
        featureKey: featureKey ?? null,
        reason: "NO_TENANT",
      });
    }

    const access = featureKey
      ? await this.entitlements.explainFeature(companyId, featureKey)
      : await this.entitlements.explainAccess(companyId, moduleKey as string);

    if (access.allowed) return true;

    // Explain, not just deny: the app needs to tell "module off" apart from
    // "not on your plan", "subscription expired" and "no permission".
    //
    // A suspended company or a lapsed subscription is not "this module is not on
    // your plan": the person has to read the fact that closed the whole account,
    // not a module message that sends them to the wrong screen.
    const accountLevel = /^(COMPANY_|SUBSCRIPTION_|TRIAL_|NO_SUBSCRIPTION)/.test(access.reason);
    const blocked = accountLevel ? blockedAccessMessage(access.reason) : null;
    const resolvedModuleKey = featureKey ? access.moduleKey : moduleKey;

    if (blocked) {
      throw new ForbiddenException({
        message: blocked.message,
        code: blocked.code,
        moduleKey: resolvedModuleKey ?? null,
        featureKey: featureKey ?? null,
        reason: access.reason,
      });
    }

    if (featureKey) {
      throw new ForbiddenException({
        message:
          access.reason === "FEATURE_NOT_INCLUDED"
            ? "الميزة دي مش ضمن خطتك. ارفع الخطة عشان تفتحها"
            : access.reason === "UNKNOWN_FEATURE"
              ? "الميزة دي غير معروفة في النظام"
              : "الميزة دي مش متاحة للشركة دلوقتي",
        code: access.reason === "UNKNOWN_FEATURE" ? "FEATURE_NOT_INCLUDED" : access.reason,
        moduleKey: resolvedModuleKey ?? null,
        featureKey,
        reason: access.reason,
      });
    }

    throw new ForbiddenException({
      message:
        access.reason === "PLAN_NOT_INCLUDED"
          ? "الموديول ده مش ضمن خطة الشركة الحالية. ارفع الخطة عشان تفتحه"
          : access.reason === "COMPANY_DISABLED"
            ? "الموديول ده مقفول للشركة. فعّله من إعدادات الموديولات"
            : access.reason === "PLATFORM_DENY"
              ? "الموديول ده موقوف من إدارة المنصة. كلّم الدعم"
              : "الموديول ده مش متاح للشركة دلوقتي",
      code: "MODULE_DISABLED",
      moduleKey: resolvedModuleKey ?? null,
      reason: access.reason,
    });
  }
}
