import { applyDecorators, UseGuards, SetMetadata } from "@nestjs/common";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { PermissionsGuard } from "../guards/permissions.guard";
import { PERMISSIONS_KEY, RequirePermission } from "./require-permission.decorator";
import { IS_PUBLIC_KEY, Public } from "./public.decorator";
import { PLATFORM_ONLY_KEY, PlatformOnly } from "./platform-only.decorator";
import { ALLOW_NO_MEMBERSHIP_KEY, AllowNoMembership } from "./allow-no-membership.decorator";

export const RequireAuth = () => UseGuards(JwtAuthGuard);

export const RequirePermissions = (...permissions: string[]) =>
  applyDecorators(
    UseGuards(JwtAuthGuard, PermissionsGuard),
    SetMetadata(PERMISSIONS_KEY, permissions),
  );

export {
  PERMISSIONS_KEY,
  RequirePermission,
  IS_PUBLIC_KEY,
  Public,
  PLATFORM_ONLY_KEY,
  PlatformOnly,
  ALLOW_NO_MEMBERSHIP_KEY,
  AllowNoMembership,
};
