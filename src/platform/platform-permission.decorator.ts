import { SetMetadata } from "@nestjs/common";
import type { PlatformPermission } from "./platform-permissions.js";

export const PLATFORM_PERMISSION_KEY = "platform_permission";

/** Declares the platform permission required to call a route. */
export const RequirePlatformPermission = (permission: PlatformPermission) =>
  SetMetadata(PLATFORM_PERMISSION_KEY, permission);