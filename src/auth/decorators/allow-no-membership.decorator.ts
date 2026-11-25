import { SetMetadata } from "@nestjs/common";

export const ALLOW_NO_MEMBERSHIP_KEY = "allowNoMembership";

/**
 * Decorator to indicate that an endpoint does not require an active company membership,
 * even when PermissionsGuard is applied (e.g. for initial company onboarding).
 */
export const AllowNoMembership = () => SetMetadata(ALLOW_NO_MEMBERSHIP_KEY, true);
