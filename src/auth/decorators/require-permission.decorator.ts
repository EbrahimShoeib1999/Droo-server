import { SetMetadata } from "@nestjs/common";

export const PERMISSIONS_KEY = "permissions";

export const RequirePermission = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

export {
  ALLOW_NO_MEMBERSHIP_KEY,
  AllowNoMembership,
} from "./allow-no-membership.decorator.js";

export {
  PLATFORM_ONLY_KEY,
  PlatformOnly,
} from "./platform-only.decorator.js";

export {
  IS_PUBLIC_KEY,
  Public,
} from "./public.decorator.js";
