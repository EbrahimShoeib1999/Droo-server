import { applyDecorators, UseGuards, SetMetadata } from "@nestjs/common";
import { JwtAuthGuard } from "../guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../guards/permissions.guard.js";
import { PERMISSIONS_KEY, RequirePermission } from "./require-permission.decorator.js";
import { IS_PUBLIC_KEY, Public } from "./public.decorator.js";
import { PLATFORM_ONLY_KEY, PlatformOnly } from "./platform-only.decorator.js";
import { ALLOW_NO_MEMBERSHIP_KEY, AllowNoMembership } from "./allow-no-membership.decorator.js";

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
