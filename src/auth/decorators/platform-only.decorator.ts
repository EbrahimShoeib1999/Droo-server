import { SetMetadata } from "@nestjs/common";

export const PLATFORM_ONLY_KEY = "platformOnly";

/**
 * Decorator to indicate that an endpoint is strictly platform-scoped and requires
 * the authenticated user to be a Platform Admin (isPlatformAdmin === true).
 * Does not require tenant membership.
 */
export const PlatformOnly = () => SetMetadata(PLATFORM_ONLY_KEY, true);
