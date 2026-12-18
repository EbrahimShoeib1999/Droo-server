import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PLATFORM_PERMISSION_KEY } from "./platform-permission.decorator.js";
import { roleHasAnyWrite } from "./platform-permissions.js";
import { resolvePlatformRole, roleHasPermission, type PlatformPermission } from "./platform-permissions.js";

/**
 * Enforces granular platform permissions declared via @RequirePlatformPermission.
 * Runs after PlatformAdminGuard (which guarantees isPlatformAdmin). The role is
 * resolved from req.user (populated by JwtStrategy). Fails closed.
 */
@Injectable()
export class PlatformPermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PlatformPermission | undefined>(
      PLATFORM_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    // No permission declared. Reads may fall back to the base platform gate,
    // but a write never can: that fallback is what let an AUDITOR call write
    // routes that had simply forgotten their decorator.
    if (!required) {
      const method = String(context.switchToHttp().getRequest()?.method ?? "GET").toUpperCase();
      const isWrite = method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
      if (!isWrite) return true;
      const writeRole = resolvePlatformRole(context.switchToHttp().getRequest().user ?? {});
      if (!roleHasAnyWrite(writeRole)) {
        throw new ForbiddenException("Platform role is read-only: this route requires a write permission.");
      }
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const user = req.user ?? {};
    const role = resolvePlatformRole(user);
    if (!roleHasPermission(role, required)) {
      throw new ForbiddenException(`Platform role lacks permission: ${required}`);
    }
    return true;
  }
}