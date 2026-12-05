import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PLATFORM_PERMISSION_KEY } from "./platform-permission.decorator.js";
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
    // No permission declared → base platform-admin gate is sufficient.
    if (!required) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user ?? {};
    const role = resolvePlatformRole(user);
    if (!roleHasPermission(role, required)) {
      throw new ForbiddenException(`Platform role lacks permission: ${required}`);
    }
    return true;
  }
}