import { SetMetadata } from "@nestjs/common";

export const REQUIRE_FEATURE_KEY = "requireFeature";

/**
 * Declares the feature inside a module that this route needs.
 *
 * The module is implied by the feature (see feature-keys.ts), so a route states
 * only the finer grain; the guard still checks the module first, then the plan's
 * feature list for it.
 */
export const RequireFeature = (featureKey: string) => SetMetadata(REQUIRE_FEATURE_KEY, featureKey);
